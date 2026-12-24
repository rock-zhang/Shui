use crate::drink_store::{History, WRITER};
use crate::localization::{format_message, t};
use chrono::{DateTime, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    collections::{hash_map::DefaultHasher, BTreeMap, HashSet},
    fs::{self, File, OpenOptions},
    hash::{Hash, Hasher},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};
use tauri::AppHandle;
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_store::StoreExt;

const HISTORY: &str = "drink_history_store.json";
const CONFIG: &str = "config_store.json";
const REMINDER_HISTORY: &str = "reminder_history_store.json";
const FORMAT: &str = "shui-drink-backup";
const FORMAT_CLOUD: &str = "shui-cloud-backup";
const MAX_BYTES: u64 = 16 * 1024 * 1024;
const MAX_NUMBER: u64 = 9_007_199_254_740_991;
/// Android 加密备份（`.shui`）的信封格式标记，与明文备份的 [`FORMAT`] 区分。
const ENCRYPTED_FORMAT: &str = "shui-auto-backup";
/// 判断载体只看文件头：信封的 `format` 字段排在最前面，读 512 字节足够。
const ENVELOPE_PROBE_BYTES: usize = 512;
/// 云快照最多保留约 20 年的日期；防止异常数据把文档撑爆。
const MAX_CLOUD_DAYS: usize = 20 * 366;
type Days = BTreeMap<String, Value>;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Backup {
    format: String,
    version: u32,
    exported_at: String,
    #[serde(deserialize_with = "deserialize_days")]
    drink_history: Days,
}

fn deserialize_days<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<Days, D::Error> {
    struct Visitor;
    impl<'de> serde::de::Visitor<'de> for Visitor {
        type Value = Days;
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            f.write_str("unique drink-history dates")
        }
        fn visit_map<M: serde::de::MapAccess<'de>>(self, mut map: M) -> Result<Days, M::Error> {
            let mut days = Days::new();
            while let Some((key, value)) = map.next_entry::<String, Value>()? {
                if days.insert(key, value).is_some() {
                    return Err(serde::de::Error::custom("duplicate date"));
                }
            }
            Ok(days)
        }
    }
    deserializer.deserialize_map(Visitor)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    token: String,
    file_name: String,
    days: usize,
    new_days: usize,
    skipped_days: usize,
    new_amount: u64,
    detailed_entries: usize,
    first_date: String,
    last_date: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReceipt {
    imported_days: usize,
    skipped_days: usize,
    imported_amount: u64,
    already_imported: bool,
}

struct Pending {
    token: String,
    backup: Backup,
    receipt: Option<ImportReceipt>,
}

impl Pending {
    fn confirm(
        &mut self,
        token: &str,
        operation: impl FnOnce(&Days) -> Result<ImportReceipt, String>,
    ) -> Result<ImportReceipt, String> {
        if self.token != token {
            return Err(t("err.preview_stale").into());
        }
        if let Some(receipt) = &self.receipt {
            return Ok(ImportReceipt {
                already_imported: true,
                ..receipt.clone()
            });
        }
        let result = operation(&self.backup.drink_history)?;
        self.receipt = Some(result.clone());
        Ok(result)
    }
}

static PENDING: Mutex<Option<Pending>> = Mutex::new(None);
static SEQUENCE: AtomicU64 = AtomicU64::new(1);
/// 用户选中了加密备份、但还没输入口令时的暂存位置。
///
/// 只存应用自己复制到缓存目录的那份副本，口令到手后交给 Android 侧解密，
/// 进程内不留明文，也不会跨两次导入复用。
static PENDING_ENCRYPTED: Mutex<Option<(String, PathBuf)>> = Mutex::new(None);

/// 文件是不是 Android 加密备份（`.shui`）。
///
/// 只认 `format` 标记而不是「JSON 解析失败」来判定：解析失败既可能是加密，
/// 也可能是文件损坏，混在一起就只能给用户一句没用的「格式不支持」。
pub fn is_encrypted_backup(bytes: &[u8]) -> bool {
    let marker = ENCRYPTED_FORMAT.as_bytes();
    let head = &bytes[..bytes.len().min(ENVELOPE_PROBE_BYTES)];
    head.windows(marker.len()).any(|window| window == marker)
}

/// 记下待解密的加密备份，等前端把口令送进来。
#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn remember_encrypted_pending(file_name: String, path: PathBuf) {
    if let Ok(mut slot) = PENDING_ENCRYPTED.lock() {
        *slot = Some((file_name, path));
    }
}

/// 取走待解密的加密备份。
///
/// 用「读」而不是「取」：口令输错要能原地重试，不能逼用户重新挑一次文件。
/// 真正清空在预览成功之后（[`clear_encrypted_pending`]）。
#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn peek_encrypted_pending() -> Option<(String, PathBuf)> {
    PENDING_ENCRYPTED.lock().ok().and_then(|slot| slot.clone())
}

/// 清掉待解密的加密备份：用户取消、或改走普通导入时调用。
pub fn clear_encrypted_pending() {
    if let Ok(mut slot) = PENDING_ENCRYPTED.lock() {
        *slot = None;
    }
}

/// 读用户选中的备份文件，返回文件名与原始字节。
///
/// 加密与明文两条路都要先看内容才能分流，读取因此独立出来。
pub fn read_backup_file(path: &Path) -> Result<(String, Vec<u8>), String> {
    let file_name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    Ok((file_name, read_limited(path)?))
}

pub fn init(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    // Initialize before the timer or webviews access this Store. All drink
    // writers explicitly save; disabling debounce prevents an older automatic
    // write from racing an atomic import replacement.
    app.store_builder(HISTORY).disable_auto_save().build()?;
    Ok(())
}

fn valid_date(key: &str) -> bool {
    key.len() == 8
        && key.bytes().all(|b| b.is_ascii_digit())
        && NaiveDate::parse_from_str(key, "%Y%m%d").is_ok()
}

fn number(value: &Value) -> Option<u64> {
    value.as_u64().filter(|n| *n <= MAX_NUMBER)
}

fn add_id(ids: &mut HashSet<String>, value: &Value) -> Result<(), String> {
    let id = value
        .as_str()
        .filter(|id| !id.is_empty() && id.len() <= 160 && id.is_ascii())
        .ok_or(t("err.backup_invalid_id"))?;
    if !ids.insert(id.to_owned()) {
        return Err(t("err.backup_duplicate_id").into());
    }
    Ok(())
}

fn validate_days(days: &Days) -> Result<HashSet<String>, String> {
    let mut ids = HashSet::new();
    for (key, value) in days {
        if !valid_date(key) {
            return Err(format_message(t("err.invalid_date"), &[("key", key.to_string())]));
        }
        if number(value).is_some() {
            continue;
        }
        if value["schemaVersion"] != 1 {
            return Err(format_message(
                t("err.unsupported_entry_format"),
                &[("key", key.to_string())],
            ));
        }
        let total = number(&value["total"]).ok_or(t("err.backup_invalid_total"))?;
        // goal 可选：Pro 同步合并产物（crates/pro merge_day）在远端 goal 快照
        // 为 0 时不写该字段，一条这样的记录不能把云备份与恢复全部卡死。
        // 展示层早有兜底（normalizeDrinkDay 对缺失 goal 回落当前目标），
        // 这里缺失/null/0 一律接受；存在但非法（负数、小数、字符串、超上限）仍拒绝。
        match value.get("goal") {
            None | Some(Value::Null) => {}
            Some(goal) => {
                if goal.as_u64().filter(|n| *n <= MAX_NUMBER).is_none() {
                    return Err(t("err.backup_invalid_goal").into());
                }
            }
        }
        let entries = value["entries"]
            .as_array()
            .ok_or(t("err.backup_missing_entries"))?;
        let mut sum = 0_u64;
        for entry in entries {
            let amount = number(&entry["amount"])
                .filter(|n| *n > 0)
                .ok_or(t("err.backup_invalid_amount"))?;
            sum = sum.checked_add(amount).ok_or(t("err.backup_amount_out_of_range"))?;
            let timestamp = entry["timestamp"].as_str().ok_or(t("err.backup_missing_timestamp"))?;
            DateTime::parse_from_rfc3339(timestamp).map_err(|_| t("err.backup_invalid_timestamp"))?;
            if let Some(id) = entry.get("requestId") {
                add_id(&mut ids, id)?;
            }
        }
        if sum > total {
            return Err(format_message(
                t("err.backup_entries_exceed_total"),
                &[("key", key.to_string())],
            ));
        }
        if let Some(revoked) = value.get("revokedRequestIds") {
            for id in revoked
                .as_array()
                .ok_or(t("err.backup_invalid_revoked"))?
            {
                add_id(&mut ids, id)?;
            }
        }
    }
    Ok(ids)
}

fn parse_backup(bytes: &[u8]) -> Result<Backup, String> {
    if bytes.len() as u64 > MAX_BYTES {
        return Err(t("err.backup_too_large").into());
    }
    let backup: Backup =
        serde_json::from_slice(bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes))
            .map_err(|_| t("err.not_shui_backup"))?;
    if backup.format != FORMAT || backup.version != 1 {
        return Err(t("err.unsupported_backup_version").into());
    }
    DateTime::parse_from_rfc3339(&backup.exported_at).map_err(|_| t("err.invalid_exported_at"))?;
    if backup.drink_history.is_empty() {
        return Err(t("err.backup_empty").into());
    }
    validate_days(&backup.drink_history)?;
    Ok(backup)
}

fn merge_missing(current: &Days, incoming: &Days) -> Result<(Days, ImportReceipt), String> {
    let mut merged = current.clone();
    let mut result = ImportReceipt {
        imported_days: 0,
        skipped_days: 0,
        imported_amount: 0,
        already_imported: false,
    };
    for (key, value) in incoming {
        if current.contains_key(key) {
            result.skipped_days += 1;
            continue;
        }
        merged.insert(key.clone(), value.clone());
        result.imported_days += 1;
        let amount = number(value)
            .or_else(|| number(&value["total"]))
            .ok_or(t("err.backup_invalid_total"))?;
        result.imported_amount = result
            .imported_amount
            .checked_add(amount)
            .filter(|n| *n <= MAX_NUMBER)
            .ok_or(t("err.import_total_out_of_range"))?;
    }
    // Validate the union too: a missing day can still carry an ID already used
    // or revoked on another date. Never resurrect those requests by importing.
    validate_days(&merged)?;
    Ok((merged, result))
}

fn read_limited(path: &Path) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    File::open(path)
        .map_err(|e| format_message(t("err.read_file_failed"), &[("error", e.to_string())]))?
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format_message(t("err.read_file_failed"), &[("error", e.to_string())]))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(t("err.backup_too_large").into());
    }
    Ok(bytes)
}

fn atomic_write_with(
    path: &Path,
    write: impl FnOnce(&mut File) -> std::io::Result<()>,
) -> Result<(), String> {
    let parent = path.parent().ok_or(t("err.invalid_file_location"))?;
    fs::create_dir_all(parent)
        .map_err(|e| format_message(t("err.mkdir_failed"), &[("error", e.to_string())]))?;
    let mut temporary = None;
    for _ in 0..32 {
        let candidate = parent.join(format!(
            ".shui-backup-{}-{}.tmp",
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed)
        ));
        // The save dialog can return any filename. Cleanup must never target
        // the selected destination, including when it uses our temp prefix.
        if candidate == path {
            continue;
        }
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => {
                temporary = Some((candidate, file));
                break;
            }
            // A crash can leave an old temp file; do not overwrite or remove it.
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => {
                return Err(format_message(
                    t("err.temp_create_failed"),
                    &[("error", error.to_string())],
                ))
            }
        }
    }
    let (temp, mut file) = temporary.ok_or(t("err.temp_unique_failed"))?;
    let _cleanup = scopeguard::guard(temp.clone(), |path| {
        let _ = fs::remove_file(path);
    });
    let written = write(&mut file).and_then(|_| file.sync_all());
    drop(file);
    written
        .map_err(|e| format_message(t("err.write_replace_failed"), &[("error", e.to_string())]))?;
    fs::rename(&temp, path)
        .map_err(|e| format_message(t("err.replace_failed"), &[("error", e.to_string())]))?;
    Ok(())
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    atomic_write_with(path, |file| file.write_all(bytes))
}

fn check_export_path(selected: &Path, protected: &[std::path::PathBuf]) -> Result<(), String> {
    let resolved = fs::canonicalize(selected).unwrap_or_else(|_| selected.to_owned());
    if protected
        .iter()
        .any(|path| fs::canonicalize(path).unwrap_or_else(|_| path.clone()) == resolved)
    {
        return Err(t("err.overwrite_active_file").into());
    }
    Ok(())
}

fn persist_import(path: &Path, current: &Days, merged: &Days) -> Result<(), String> {
    // Store's loader ignores malformed-file errors. Protect unreadable or stale
    // on-disk data instead of replacing it with a possibly empty cache.
    let disk: Days = match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| t("err.local_parse_failed"))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Days::new(),
        Err(e) => {
            return Err(format_message(t("err.local_read_failed"), &[("error", e.to_string())]))
        }
    };
    if &disk != current {
        return Err(t("err.local_changed").into());
    }
    let bytes = serde_json::to_vec(merged).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(t("err.merged_too_large").into());
    }
    atomic_write(path, &bytes)
}

fn snapshot(store: &impl History) -> Days {
    store.entries().into_iter().collect()
}

fn apply_import(
    store: &impl History,
    incoming: &Days,
    persist: impl FnOnce(&Days) -> Result<(), String>,
) -> Result<ImportReceipt, String> {
    let current = snapshot(store);
    let (merged, result) = merge_missing(&current, incoming)?;
    if result.imported_days == 0 {
        return Ok(result);
    }
    persist(&merged)?;
    // Disk replacement succeeds before modifying the cache or notifying views.
    for (key, value) in incoming {
        if !current.contains_key(key) {
            store.set(key, value.clone());
        }
    }
    Ok(result)
}

/// 生成备份字节。桌面走系统保存对话框，Android 走 SAF 分享，共用同一份数据口径。
pub fn build_backup_bytes(app_handle: &AppHandle) -> Result<Vec<u8>, String> {
    build_backup_bytes_if_any(app_handle)?.ok_or_else(|| t("err.nothing_to_backup").into())
}

/// 与 [`build_backup_bytes`] 同口径，但没有任何记录时返回 `Ok(None)`。
/// 加密自动备份用它：新用户还没记水时只保存设置，不生成空文件。
fn build_backup_bytes_if_any(app_handle: &AppHandle) -> Result<Option<Vec<u8>>, String> {
    let _writer = WRITER.lock().map_err(|_| t("err.store_unavailable"))?;
    let store = app_handle.store(HISTORY).map_err(|e| e.to_string())?;
    let days = fill_missing_goals(
        snapshot(store.as_ref()),
        crate::drink_store::goal_amount(app_handle),
    );
    if days.is_empty() {
        return Ok(None);
    }
    validate_days(&days)?;
    let bytes = serde_json::to_vec_pretty(&Backup {
        format: FORMAT.into(),
        version: 1,
        exported_at: Local::now().to_rfc3339(),
        drink_history: days,
    })
    .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(t("err.export_too_large").into());
    }
    Ok(Some(bytes))
}

/// 饮水记录的稳定指纹（不含 `exportedAt`）。自动备份据此判断「数据有没有变」，
/// 避免每 6 小时都写一份内容相同的文件。
pub fn history_fingerprint(app_handle: &AppHandle) -> Result<Option<String>, String> {
    let _writer = WRITER.lock().map_err(|_| t("err.store_unavailable"))?;
    let store = app_handle.store(HISTORY).map_err(|e| e.to_string())?;
    let days = snapshot(store.as_ref());
    if days.is_empty() {
        return Ok(None);
    }
    let encoded = serde_json::to_vec(&days).map_err(|e| e.to_string())?;
    let mut hasher = DefaultHasher::new();
    encoded.hash(&mut hasher);
    Ok(Some(format!("{:016x}", hasher.finish())))
}

// 桌面走系统保存对话框；移动端同名命令在 `mobile` 里（Android 走 SAF 分享）。
#[cfg(desktop)]
#[tauri::command]
pub async fn export_drink_backup(app_handle: AppHandle) -> Result<Option<String>, String> {
    let bytes = build_backup_bytes(&app_handle)?;
    let file = app_handle
        .dialog()
        .file()
        .set_title(crate::localization::t("dialog.export_backup.title"))
        .set_file_name(format!(
            "shui-drink-backup-{}.json",
            Local::now().format("%Y%m%d")
        ))
        .add_filter(crate::localization::t("dialog.backup_filter"), &["json"])
        .blocking_save_file();
    let Some(file) = file else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let protected = [HISTORY, "config_store.json", "reminder_history_store.json"]
        .map(|name| {
            tauri_plugin_store::resolve_store_path(&app_handle, name).map_err(|e| e.to_string())
        })
        .into_iter()
        .collect::<Result<Vec<_>, _>>()?;
    check_export_path(&path, &protected)?;
    atomic_write(&path, &bytes)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[cfg(desktop)]
#[tauri::command]
pub async fn preview_drink_import(app_handle: AppHandle) -> Result<Option<ImportPreview>, String> {
    *PENDING.lock().map_err(|_| t("err.import_state_unavailable"))? = None;
    clear_encrypted_pending();
    let file = app_handle
        .dialog()
        .file()
        .set_title(crate::localization::t("dialog.import_backup.title"))
        // 同时允许选加密备份：桌面端解密不了，但能给出「去 Android 恢复」的明确指引，
        // 比让用户在筛选器里找不到文件、或读到一句「不是有效的备份」要好。
        .add_filter(crate::localization::t("dialog.backup_filter"), &["json", "shui"])
        .blocking_pick_file();
    let Some(file) = file else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let (file_name, bytes) = read_backup_file(&path)?;
    // 派生密钥要 Android Keystore 参与（口令 → PBKDF2 → 本机密钥），桌面端没有这条路。
    if is_encrypted_backup(&bytes) {
        return Err("backup_encrypted_desktop".into());
    }
    preview_backup_from_bytes(&app_handle, file_name, &bytes)
}

/// 从内存字节预览导入。加密备份在 Android 侧解密后直接走这里，
/// 避免把明文落到临时文件；普通 JSON 导入也复用同一段校验与合并逻辑。
/// 明文与加密两种载体最终都在这里汇合，合并口径因此只有一份。
pub fn preview_backup_from_bytes(
    app_handle: &AppHandle,
    file_name: String,
    bytes: &[u8],
) -> Result<Option<ImportPreview>, String> {
    // 加密信封必须先解密；走到这里说明调用方漏了载体探测，不要让它误报成「格式不支持」。
    if is_encrypted_backup(bytes) {
        return Err("backup_encrypted".into());
    }
    let backup = parse_backup(bytes)?;
    let (_, result) = {
        let _writer = WRITER.lock().map_err(|_| t("err.store_unavailable"))?;
        let store = app_handle.store(HISTORY).map_err(|e| e.to_string())?;
        merge_missing(&snapshot(store.as_ref()), &backup.drink_history)?
    };
    let token = format!(
        "{}-{}",
        Local::now().timestamp_nanos_opt().unwrap_or_default(),
        SEQUENCE.fetch_add(1, Ordering::Relaxed)
    );
    let preview = ImportPreview {
        token: token.clone(),
        file_name,
        days: backup.drink_history.len(),
        new_days: result.imported_days,
        skipped_days: result.skipped_days,
        new_amount: result.imported_amount,
        detailed_entries: backup
            .drink_history
            .values()
            .filter_map(|v| v["entries"].as_array())
            .map(Vec::len)
            .sum(),
        first_date: backup.drink_history.keys().next().unwrap().clone(),
        last_date: backup.drink_history.keys().next_back().unwrap().clone(),
    };
    *PENDING.lock().map_err(|_| t("err.import_state_unavailable"))? = Some(Pending {
        token,
        backup,
        receipt: None,
    });
    Ok(Some(preview))
}

#[tauri::command]
pub async fn confirm_drink_import(
    app_handle: AppHandle,
    token: String,
) -> Result<ImportReceipt, String> {
    let mut pending = PENDING.lock().map_err(|_| t("err.import_state_unavailable"))?;
    let pending = pending.as_mut().ok_or(t("err.preview_stale"))?;
    pending.confirm(&token, |incoming| {
        let _writer = WRITER.lock().map_err(|_| t("err.store_unavailable"))?;
        let store = app_handle.store(HISTORY).map_err(|e| e.to_string())?;
        let path = tauri_plugin_store::resolve_store_path(&app_handle, HISTORY)
            .map_err(|e| e.to_string())?;
        apply_import(store.as_ref(), incoming, |merged| {
            persist_import(&path, &snapshot(store.as_ref()), merged)
        })
    })
}

// ---------------------------------------------------------------------------
// 云备份：users/{uid} 全量快照
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSummary {
    days: usize,
    entries: usize,
    amount: u64,
    reminder_days: usize,
    config_keys: usize,
    first_date: String,
    last_date: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSnapshot {
    format: String,
    version: u32,
    exported_at: String,
    drink_history: Days,
    config: Value,
    reminder_history: Map<String, Value>,
    summary: CloudSummary,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudRestoreReceipt {
    imported_days: usize,
    skipped_days: usize,
    imported_amount: u64,
    reminder_days: usize,
    config_keys: usize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CloudBackup {
    format: String,
    version: u32,
    exported_at: String,
    #[serde(default, deserialize_with = "deserialize_days")]
    drink_history: Days,
    #[serde(default)]
    config: Value,
    #[serde(default)]
    reminder_history: Value,
}

const REMINDER_FIELDS: [&str; 5] = [
    "completed",
    "confirmed",
    "skipped",
    "timedOut",
    "displaySeconds",
];

fn reminder_day(value: &Value) -> Option<Value> {
    let source = value.as_object()?;
    let mut day = Map::new();
    for field in REMINDER_FIELDS {
        if let Some(number) = source.get(field).and_then(Value::as_u64) {
            day.insert(field.to_owned(), Value::from(number));
        }
    }
    if day.is_empty() {
        None
    } else {
        Some(Value::Object(day))
    }
}

/// `"HH:MM"` 合法性校验（与前端 `CLOCK_PATTERN` 一致）。
fn is_clock_string(value: &Value) -> bool {
    let Some(text) = value.as_str() else {
        return false;
    };
    let bytes = text.as_bytes();
    if bytes.len() != 5 || bytes[2] != b':' {
        return false;
    }
    let digits_ok = bytes
        .iter()
        .enumerate()
        .all(|(index, byte)| index == 2 || byte.is_ascii_digit());
    if !digits_ok {
        return false;
    }
    let hour = (bytes[0] - b'0') * 10 + (bytes[1] - b'0');
    let minute = (bytes[3] - b'0') * 10 + (bytes[4] - b'0');
    hour < 24 && minute < 60
}

fn is_reminder_tone(value: &Value) -> bool {
    matches!(value.as_str(), Some("default" | "office"))
}

/// 只导出可跨端复用的设置：提醒节奏、目标、音效、勿扰、语气、语言。
/// 自启 / 全屏 / 小组件 / 托盘等平台专属字段不进云快照。
fn shared_config(raw: &Map<String, Value>) -> Value {
    let mut config = Map::new();
    if let Some(source) = raw.get("alert").and_then(Value::as_object) {
        let mut alert = Map::new();
        for key in ["gap", "gold", "timeStart", "timeEnd"] {
            if let Some(value) = source.get(key).filter(|value| value.is_string()) {
                alert.insert(key.to_owned(), value.clone());
            }
        }
        if let Some(values) = source.get("weekdays").and_then(Value::as_array) {
            let days: Vec<Value> = values
                .iter()
                .filter(|value| value.as_u64().is_some_and(|day| day <= 6))
                .cloned()
                .collect();
            if !days.is_empty() && days.len() == values.len() {
                alert.insert("weekdays".to_owned(), Value::Array(days));
            }
        }
        if let Some(values) = source.get("quickAmounts").and_then(Value::as_array) {
            let amounts: Vec<Value> = values
                .iter()
                .filter(|value| {
                    value
                        .as_u64()
                        .is_some_and(|amount| (10..=2000).contains(&amount) && amount % 10 == 0)
                })
                .cloned()
                .collect();
            if !amounts.is_empty() && amounts.len() == values.len() {
                alert.insert("quickAmounts".to_owned(), Value::Array(amounts));
            }
        }
        if !alert.is_empty() {
            config.insert("alert".to_owned(), Value::Object(alert));
        }
    }
    if let Some(source) = raw.get("general").and_then(Value::as_object) {
        let mut general = Map::new();
        for key in ["isSound", "quietEnabled"] {
            if let Some(value) = source.get(key).filter(|value| value.is_boolean()) {
                general.insert(key.to_owned(), value.clone());
            }
        }
        for key in ["quietStart", "quietEnd"] {
            if let Some(value) = source.get(key).filter(|value| is_clock_string(value)) {
                general.insert(key.to_owned(), value.clone());
            }
        }
        if let Some(tone) = source.get("reminderTone").filter(|value| is_reminder_tone(value)) {
            general.insert("reminderTone".to_owned(), tone.clone());
        }
        if !general.is_empty() {
            config.insert("general".to_owned(), Value::Object(general));
        }
    }
    if let Some(language) = raw.get("language").and_then(Value::as_str) {
        config.insert("language".to_owned(), Value::String(language.to_owned()));
    }
    Value::Object(config)
}

fn cloud_summary(
    days: &Days,
    reminder_history: &Map<String, Value>,
    config: &Value,
) -> CloudSummary {
    let entries = days
        .values()
        .filter_map(|value| value["entries"].as_array())
        .map(Vec::len)
        .sum::<usize>();
    let amount = days
        .values()
        .filter_map(|value| number(value).or_else(|| number(&value["total"])))
        .fold(0_u64, u64::saturating_add);
    let config_keys = config
        .as_object()
        .map(|config| {
            config
                .get("alert")
                .and_then(Value::as_object)
                .map_or(0, |alert| alert.len())
                + if config.contains_key("general") { 1 } else { 0 }
                + if config.contains_key("language") { 1 } else { 0 }
        })
        .unwrap_or(0);
    CloudSummary {
        days: days.len(),
        entries,
        amount,
        reminder_days: reminder_history.len(),
        config_keys,
        first_date: days.keys().next().cloned().unwrap_or_default(),
        last_date: days.keys().next_back().cloned().unwrap_or_default(),
    }
}

/// 给缺失 goal 的结构化日条目补上当前目标快照。
///
/// Pro 同步合并产物可能没有 goal；云快照补上后，恢复到新设备的
/// 「是否达标」判断也有据可依。口径与展示层一致：normalizeDrinkDay
/// 对缺失 goal 同样回落到当前目标。纯数字旧记录与已有 goal 不动。
fn fill_missing_goals(mut days: Days, goal: u64) -> Days {
    if goal == 0 {
        return days;
    }
    for (_, value) in days.iter_mut() {
        // 缺失/null 与 0 等价（同步层把「未提供」导出成 0）；顺带修掉
        // 类型不对的垃圾值（字符串/负数/小数），统一补成有效快照。
        if value.is_object()
            && value
                .get("goal")
                .map_or(true, |goal| goal.as_u64().filter(|n| *n > 0).is_none())
        {
            value["goal"] = Value::from(goal);
        }
    }
    days
}

fn build_cloud_snapshot(app: &AppHandle) -> Result<CloudSnapshot, String> {
    let _writer = WRITER.lock().map_err(|_| t("err.store_unavailable"))?;
    let history = app.store(HISTORY).map_err(|error| error.to_string())?;
    let days = fill_missing_goals(
        snapshot(history.as_ref()),
        crate::drink_store::goal_amount(app),
    );
    validate_days(&days)?;

    let config_store = app.store(CONFIG).map_err(|error| error.to_string())?;
    let mut raw_config = Map::new();
    for key in ["alert", "general", "language"] {
        if let Some(value) = config_store.get(key) {
            raw_config.insert(key.to_owned(), value.clone());
        }
    }
    let config = shared_config(&raw_config);

    let reminder_store = app.store(REMINDER_HISTORY).map_err(|error| error.to_string())?;
    let mut reminder_history = Map::new();
    for key in reminder_store.keys() {
        if !valid_date(&key) {
            continue;
        }
        let Some(value) = reminder_store.get(&key) else {
            continue;
        };
        if let Some(day) = reminder_day(&value) {
            reminder_history.insert(key, day);
        }
    }

    let summary = cloud_summary(&days, &reminder_history, &config);
    Ok(CloudSnapshot {
        format: FORMAT_CLOUD.into(),
        version: 1,
        exported_at: Local::now().to_rfc3339(),
        drink_history: days,
        config,
        reminder_history,
        summary,
    })
}

#[tauri::command]
pub async fn export_cloud_snapshot(app: AppHandle) -> Result<CloudSnapshot, String> {
    build_cloud_snapshot(&app)
}

/// 单日提醒统计合并：每个字段取最大值，重复恢复同一份数据不会累加。
fn merged_reminder_day(current: Option<&Value>, remote: &Value) -> Result<(Value, bool), String> {
    let source = remote.as_object().ok_or(t("err.not_shui_backup"))?;
    let mut day = current
        .and_then(|value| value.as_object().cloned())
        .unwrap_or_default();
    let mut changed = false;
    for field in REMINDER_FIELDS {
        let Some(number) = source.get(field) else {
            continue;
        };
        let number = number.as_u64().ok_or(t("err.not_shui_backup"))?;
        if number > day.get(field).and_then(Value::as_u64).unwrap_or(0) {
            day.insert(field.to_owned(), Value::from(number));
            changed = true;
        }
    }
    Ok((Value::Object(day), changed))
}

fn merge_reminder_history(app: &AppHandle, remote: &Value) -> Result<usize, String> {
    let Some(remote) = remote.as_object().filter(|map| !map.is_empty()) else {
        return Ok(0);
    };
    if remote.len() > MAX_CLOUD_DAYS {
        return Err(t("err.backup_too_large").into());
    }
    let store = app.store(REMINDER_HISTORY).map_err(|error| error.to_string())?;
    let mut merged = 0;
    for (key, value) in remote {
        if !valid_date(key) {
            return Err(format_message(t("err.invalid_date"), &[("key", key.clone())]));
        }
        let (day, changed) = merged_reminder_day(store.get(key).as_ref(), value)?;
        if changed {
            store.set(key, day);
            merged += 1;
        }
    }
    if merged > 0 {
        store.save().map_err(|error| error.to_string())?;
    }
    Ok(merged)
}

fn apply_shared_config(app: &AppHandle, remote: &Value) -> Result<usize, String> {
    let Some(config) = remote.as_object() else {
        return Ok(0);
    };
    let store = app.store(CONFIG).map_err(|error| error.to_string())?;
    let mut applied = 0;
    if let Some(alert) = config.get("alert").and_then(Value::as_object) {
        let mut current = store
            .get("alert")
            .and_then(|value| value.as_object().cloned())
            .unwrap_or_default();
        let mut alert_applied = 0;
        for key in ["gap", "gold", "timeStart", "timeEnd"] {
            if let Some(value) = alert.get(key).filter(|value| value.is_string()) {
                current.insert(key.to_owned(), value.clone());
                alert_applied += 1;
            }
        }
        if let Some(values) = alert.get("weekdays").and_then(Value::as_array) {
            if !values.is_empty()
                && values
                    .iter()
                    .all(|value| value.as_u64().is_some_and(|day| day <= 6))
            {
                current.insert("weekdays".to_owned(), Value::Array(values.clone()));
                alert_applied += 1;
            }
        }
        if let Some(values) = alert.get("quickAmounts").and_then(Value::as_array) {
            if !values.is_empty()
                && values.iter().all(|value| {
                    value
                        .as_u64()
                        .is_some_and(|amount| (10..=2000).contains(&amount) && amount % 10 == 0)
                })
            {
                current.insert("quickAmounts".to_owned(), Value::Array(values.clone()));
                alert_applied += 1;
            }
        }
        if alert_applied > 0 {
            store.set("alert", Value::Object(current));
            applied += alert_applied;
        }
    }
    if let Some(remote_general) = config.get("general").and_then(Value::as_object) {
        let mut general = store
            .get("general")
            .and_then(|value| value.as_object().cloned())
            .unwrap_or_default();
        let mut general_applied = 0;
        for key in ["isSound", "quietEnabled"] {
            if let Some(value) = remote_general
                .get(key)
                .filter(|value| value.is_boolean())
            {
                general.insert(key.to_owned(), value.clone());
                general_applied += 1;
            }
        }
        for key in ["quietStart", "quietEnd"] {
            if let Some(value) = remote_general
                .get(key)
                .filter(|value| is_clock_string(value))
            {
                general.insert(key.to_owned(), value.clone());
                general_applied += 1;
            }
        }
        if let Some(tone) = remote_general
            .get("reminderTone")
            .filter(|value| is_reminder_tone(value))
        {
            general.insert("reminderTone".to_owned(), tone.clone());
            general_applied += 1;
        }
        if general_applied > 0 {
            store.set("general", Value::Object(general));
            applied += general_applied;
        }
    }
    if let Some(language) = config
        .get("language")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty() && value.len() <= 16)
    {
        store.set("language", Value::String(language.to_owned()));
        applied += 1;
    }
    if applied > 0 {
        store.save().map_err(|error| error.to_string())?;
    }
    Ok(applied)
}

/// 恢复云快照：饮水记录只补缺失日期，提醒统计按字段取最大值，设置只覆盖白名单。
/// 重复恢复同一份快照必须幂等。
#[tauri::command]
pub async fn restore_cloud_snapshot(
    app: AppHandle,
    payload: Value,
) -> Result<CloudRestoreReceipt, String> {
    let backup: CloudBackup =
        serde_json::from_value(payload).map_err(|_| t("err.not_shui_backup"))?;
    if backup.format != FORMAT_CLOUD || backup.version != 1 {
        return Err(t("err.unsupported_backup_version").into());
    }
    DateTime::parse_from_rfc3339(&backup.exported_at).map_err(|_| t("err.invalid_exported_at"))?;
    if backup.drink_history.len() > MAX_CLOUD_DAYS {
        return Err(t("err.backup_too_large").into());
    }
    validate_days(&backup.drink_history)?;

    let receipt = {
        let _writer = WRITER.lock().map_err(|_| t("err.store_unavailable"))?;
        let store = app.store(HISTORY).map_err(|error| error.to_string())?;
        let path =
            tauri_plugin_store::resolve_store_path(&app, HISTORY).map_err(|e| e.to_string())?;
        apply_import(store.as_ref(), &backup.drink_history, |merged| {
            persist_import(&path, &snapshot(store.as_ref()), merged)
        })?
    };
    let reminder_days = merge_reminder_history(&app, &backup.reminder_history)?;
    let config_keys = apply_shared_config(&app, &backup.config)?;
    Ok(CloudRestoreReceipt {
        imported_days: receipt.imported_days,
        skipped_days: receipt.skipped_days,
        imported_amount: receipt.imported_amount,
        reminder_days,
        config_keys,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::drink_store::{
        record,
        test_support::{now, Memory},
    };
    use serde_json::json;
    use std::sync::Arc;

    fn day() -> Value {
        json!({ "schemaVersion": 1, "total": 900, "goal": 1500,
            "entries": [{ "amount": 100, "timestamp": "2026-10-22T01:00:00Z", "requestId": "manual:one" }],
            "revokedRequestIds": ["manual:revoked"] })
    }

    /// 加密备份与明文备份要能被分流，否则用户选到 .shui 只会得到一句
    /// 「不是有效的备份」，根本不知道下一步该输口令。
    #[test]
    fn distinguishes_encrypted_envelope_from_plain_backup() {
        let encrypted = br#"{"format":"shui-auto-backup","version":1,"kdf":"PBKDF2-HMAC-SHA256","iterations":210000,"salt":"c2FsdA==","nonce":"bm9uY2U=","data":"ZGF0YQ=="}"#;
        assert!(is_encrypted_backup(encrypted));
        assert!(!is_encrypted_backup(&encode(BTreeMap::new())));
        // 损坏/截断的文件不该被误判成加密备份，仍走原来的解析报错路径。
        assert!(!is_encrypted_backup(b"{\"format\":\"shui-drink"));
        assert!(!is_encrypted_backup(b""));
    }

    fn backup(days: Days) -> Backup {
        Backup {
            format: FORMAT.into(),
            version: 1,
            exported_at: "2026-11-06T12:00:00+08:00".into(),
            drink_history: days,
        }
    }

    fn encode(days: Days) -> Vec<u8> {
        serde_json::to_vec(&backup(days)).unwrap()
    }

    fn directory() -> scopeguard::ScopeGuard<std::path::PathBuf, impl FnOnce(std::path::PathBuf)> {
        let path = std::env::temp_dir().join(format!(
            "shui-backup-test-{}-{}",
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&path).unwrap();
        scopeguard::guard(path, |path| {
            let _ = fs::remove_dir_all(path);
        })
    }

    #[test]
    fn roundtrip_preserves_legacy_totals_entries_goals_and_tombstones() {
        let days = Days::from([("20261021".into(), json!(800)), ("20261022".into(), day())]);
        assert_eq!(
            parse_backup(&encode(days.clone())).unwrap().drink_history,
            days
        );
        let mut bom = vec![0xef, 0xbb, 0xbf];
        bom.extend(encode(days.clone()));
        assert_eq!(parse_backup(&bom).unwrap().drink_history, days);
    }

    #[test]
    fn rejects_malformed_empty_wrong_format_and_future_versions() {
        for bytes in [b"not json".to_vec(), b"{}".to_vec(), encode(Days::new())] {
            assert!(parse_backup(&bytes).is_err());
        }
        let mut value =
            serde_json::to_value(backup(Days::from([("20261022".into(), day())]))).unwrap();
        value["version"] = json!(2);
        assert!(parse_backup(&serde_json::to_vec(&value).unwrap()).is_err());
        value["version"] = json!(1);
        value["format"] = json!("unrelated-app");
        assert!(parse_backup(&serde_json::to_vec(&value).unwrap()).is_err());
    }

    #[test]
    fn rejects_duplicate_dates_instead_of_silently_keeping_the_last_total() {
        let bytes = br#"{"format":"shui-drink-backup","version":1,"exportedAt":"2026-11-06T12:00:00+08:00","drinkHistory":{"20261022":100,"20261022":200}}"#;
        assert!(parse_backup(bytes).is_err());
    }

    #[test]
    fn validates_real_calendar_dates_and_size_limits() {
        assert!(parse_backup(&encode(Days::from([("20240229".into(), json!(100))]))).is_ok());
        for key in ["20230229", "20261301", "20261131", "2026-11-06", "../../xx"] {
            assert!(parse_backup(&encode(Days::from([(key.into(), json!(100))]))).is_err());
        }
        assert!(parse_backup(&vec![b' '; MAX_BYTES as usize + 1])
            .unwrap_err()
            .contains("16 MB"));
    }

    #[test]
    fn rejects_unsafe_numbers_goals_unknown_schema_and_inconsistent_totals() {
        for value in [json!(-1), json!(1.5), json!(MAX_NUMBER + 1)] {
            assert!(parse_backup(&encode(Days::from([("20261022".into(), value)]))).is_err());
        }
        for (field, bad) in [
            ("schemaVersion", json!(2)),
            ("total", json!(50)),
        ] {
            let mut value = day();
            value[field] = bad;
            assert!(parse_backup(&encode(Days::from([("20261022".into(), value)]))).is_err());
        }
    }

    #[test]
    fn accepts_goalless_days_from_sync_merge_but_rejects_illegal_goals() {
        // Pro 同步合并产物：结构化但缺 goal（或 goal=0），必须能备份与恢复，
        // 否则一条记录就把两个入口全部卡死（2026-12-20 手机端实报）。
        let goalless = json!({ "schemaVersion": 1, "total": 300, "legacyTotal": 300,
            "entries": [{ "amount": 100, "timestamp": "2026-10-22T01:00:00Z", "requestId": "manual:one" }] });
        let zero = json!({ "schemaVersion": 1, "total": 300, "goal": 0, "entries": [] });
        let days = Days::from([
            ("20261022".into(), goalless.clone()),
            ("20261023".into(), zero.clone()),
        ]);
        assert_eq!(
            parse_backup(&encode(days)).unwrap().drink_history,
            Days::from([("20261022".into(), goalless), ("20261023".into(), zero)])
        );
        // 存在但非法仍然拒绝：负数、小数、字符串、超上限。
        for bad in [json!(-1), json!(1.5), json!("1000"), json!(MAX_NUMBER + 1)] {
            let mut value = day();
            value["goal"] = bad.clone();
            assert!(
                parse_backup(&encode(Days::from([("20261022".into(), value)]))).is_err(),
                "非法 goal {bad} 必须被拒绝"
            );
        }
    }

    #[test]
    fn fill_missing_goals_only_touches_goalless_objects() {
        let days = Days::from([
            (
                "20261022".into(),
                json!({ "schemaVersion": 1, "total": 300, "entries": [] }),
            ),
            ("20261021".into(), json!(800)),
            ("20261020".into(), day()),
        ]);
        let filled = fill_missing_goals(days, 1000);
        // 缺 goal 的对象补上当前目标；纯数字旧记录与已有 goal 的不动。
        assert_eq!(filled["20261022"]["goal"], 1000);
        assert_eq!(filled["20261021"], 800);
        assert_eq!(filled["20261020"]["goal"], 1500);
        // goal=0 与缺失等价，同样补齐。
        let days = Days::from([(
            "20261022".into(),
            json!({ "schemaVersion": 1, "total": 300, "goal": 0, "entries": [] }),
        )]);
        assert_eq!(fill_missing_goals(days, 1000)["20261022"]["goal"], 1000);
        // 没有可用目标时原样返回，不引入 0 值 goal。
        let days = Days::from([
            (
                "20261022".into(),
                json!({ "schemaVersion": 1, "total": 300, "entries": [] }),
            ),
        ]);
        let untouched = fill_missing_goals(days, 0);
        assert!(untouched["20261022"].get("goal").is_none());
    }

    #[test]
    fn rejects_invalid_times_and_duplicate_or_revoked_live_ids() {
        let mut value = day();
        value["entries"][0]["timestamp"] = json!("invalid");
        assert!(parse_backup(&encode(Days::from([("20261022".into(), value)]))).is_err());
        let mut value = day();
        value["revokedRequestIds"] = json!(["manual:one"]);
        assert!(parse_backup(&encode(Days::from([("20261022".into(), value)]))).is_err());
        assert!(parse_backup(&encode(Days::from([
            ("20261021".into(), day()),
            ("20261022".into(), day())
        ])))
        .is_err());
    }

    #[test]
    fn only_adds_missing_dates_and_never_sums_or_overwrites_existing_days() {
        let store = Memory::default();
        store.set("20261021", json!(500));
        let incoming = Days::from([("20261021".into(), json!(800)), ("20261022".into(), day())]);
        let result = apply_import(&store, &incoming, |merged| {
            assert_eq!(merged["20261021"], 500);
            assert_eq!(merged["20261022"], day());
            Ok(())
        })
        .unwrap();
        assert_eq!(
            (
                result.imported_days,
                result.skipped_days,
                result.imported_amount
            ),
            (1, 1, 900)
        );
        assert_eq!(store.get("20261021"), Some(json!(500)));
        let repeated =
            apply_import(&store, &incoming, |_| panic!("repeat must not write disk")).unwrap();
        assert_eq!((repeated.imported_days, repeated.skipped_days), (0, 2));
    }

    #[test]
    fn confirmation_rechecks_dates_added_since_preview() {
        let store = Memory::default();
        let incoming = Days::from([("20261022".into(), json!(800))]);
        assert_eq!(
            merge_missing(&snapshot(&store), &incoming)
                .unwrap()
                .1
                .imported_days,
            1
        );
        store.set("20261022", json!(200));
        assert_eq!(
            apply_import(&store, &incoming, |_| panic!("new day must be skipped"))
                .unwrap()
                .skipped_days,
            1
        );
        assert_eq!(store.get("20261022"), Some(json!(200)));
    }

    #[test]
    fn rejects_request_id_collisions_across_local_and_imported_dates() {
        let store = Memory::default();
        store.set("20261021", day());
        let before = snapshot(&store);
        assert!(apply_import(
            &store,
            &Days::from([("20261022".into(), day())]),
            |_| panic!("invalid merge must not persist")
        )
        .is_err());
        assert_eq!(snapshot(&store), before);
    }

    #[test]
    fn persist_failure_does_not_mutate_cache_and_retry_succeeds() {
        let store = Memory::default();
        store.set("20261021", json!(500));
        let before = snapshot(&store);
        let incoming = Days::from([("20261022".into(), day())]);
        assert!(apply_import(&store, &incoming, |_| Err("disk full".into())).is_err());
        assert_eq!(snapshot(&store), before);
        assert_eq!(
            apply_import(&store, &incoming, |_| Ok(()))
                .unwrap()
                .imported_days,
            1
        );
    }

    #[test]
    fn real_file_partial_write_failure_preserves_original_and_cleans_temp() {
        let dir = directory();
        let path = dir.join("history.json");
        fs::write(&path, br#"{"20261021":500}"#).unwrap();
        let before = fs::read(&path).unwrap();
        assert!(atomic_write_with(&path, |file| {
            file.write_all(b"partial")?;
            Err(std::io::Error::other("simulated full disk"))
        })
        .is_err());
        assert_eq!(fs::read(&path).unwrap(), before);
        assert_eq!(fs::read_dir(&*dir).unwrap().count(), 1);
    }

    #[test]
    fn selected_backup_name_matching_temp_name_is_not_deleted() {
        let dir = directory();
        let path = dir.join(format!(
            ".shui-backup-{}-{}.tmp",
            std::process::id(),
            SEQUENCE.load(Ordering::Relaxed)
        ));
        atomic_write(&path, b"backup").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"backup");
    }

    #[test]
    fn existing_temp_files_are_preserved_and_do_not_prevent_saving() {
        let dir = directory();
        let leftover = dir.join(format!(
            ".shui-backup-{}-{}.tmp",
            std::process::id(),
            SEQUENCE.load(Ordering::Relaxed)
        ));
        fs::write(&leftover, b"leftover").unwrap();
        let path = dir.join("backup.json");
        atomic_write(&path, b"new backup").unwrap();
        assert_eq!(fs::read(&leftover).unwrap(), b"leftover");
        assert_eq!(fs::read(&path).unwrap(), b"new backup");
        assert_eq!(fs::read_dir(&*dir).unwrap().count(), 2);
    }

    #[test]
    fn real_file_import_roundtrip_and_rename_failure_are_safe() {
        let dir = directory();
        let path = dir.join("history.json");
        let incoming = Days::from([("20261022".into(), day())]);
        let store = Memory::default();
        apply_import(&store, &incoming, |merged| {
            atomic_write(&path, &serde_json::to_vec(merged).unwrap())
        })
        .unwrap();
        let reloaded: Days = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(reloaded, incoming);
        let directory_target = dir.join("directory");
        fs::create_dir(&directory_target).unwrap();
        fs::write(directory_target.join("keep"), b"original").unwrap();
        assert!(atomic_write(&directory_target, b"new").is_err());
        assert_eq!(
            fs::read(directory_target.join("keep")).unwrap(),
            b"original"
        );
        assert_eq!(fs::read_dir(&*dir).unwrap().count(), 2);
    }

    #[test]
    fn restored_ids_still_prevent_duplicate_drinks_and_resurrection() {
        let store = Memory::default();
        apply_import(
            &store,
            &Days::from([("20261022".into(), day())]),
            |_| Ok(()),
        )
        .unwrap();
        assert!(
            !record(&store, 100, "manual:one", "water", 1000, now())
                .unwrap()
                .added
        );
        assert!(record(&store, 100, "manual:revoked", "water", 1000, now()).is_err());
    }

    #[test]
    fn refuses_to_replace_corrupt_or_externally_changed_local_files() {
        let dir = directory();
        let path = dir.join("history.json");
        let merged = Days::from([("20261022".into(), day())]);
        fs::write(&path, b"corrupt").unwrap();
        assert!(persist_import(&path, &Days::new(), &merged).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"corrupt");
        fs::write(&path, br#"{"20261021":500}"#).unwrap();
        assert!(persist_import(&path, &Days::new(), &merged).is_err());
        assert_eq!(fs::read(&path).unwrap(), br#"{"20261021":500}"#);
    }

    #[test]
    fn export_cannot_replace_live_application_data_files() {
        let dir = directory();
        let path = dir.join(HISTORY);
        fs::write(&path, b"original").unwrap();
        assert!(check_export_path(&path, &[path.clone()]).is_err());
        assert!(check_export_path(&dir.join("backup.json"), &[path.clone()]).is_ok());
        #[cfg(unix)]
        {
            let alias = dir.join("alias.json");
            std::os::unix::fs::symlink(&path, &alias).unwrap();
            assert!(check_export_path(&alias, &[path.clone()]).is_err());
        }
        assert_eq!(fs::read(&path).unwrap(), b"original");
    }

    #[test]
    fn normal_recording_continues_after_importing_structured_today() {
        let store = Memory::default();
        let date = now().format("%Y%m%d").to_string();
        apply_import(&store, &Days::from([(date.clone(), day())]), |_| Ok(())).unwrap();
        assert_eq!(
            record(&store, 50, "new-after-import", "water", 1500, now())
                .unwrap()
                .total,
            950
        );
        let value = store.get(&date).unwrap();
        assert_eq!(value["entries"].as_array().unwrap().len(), 2);
        assert_eq!(value["revokedRequestIds"], json!(["manual:revoked"]));
    }

    #[test]
    fn confirmation_validates_token_retries_failures_and_returns_cached_receipt() {
        let mut pending = Pending {
            token: "valid".into(),
            backup: backup(Days::from([("20261022".into(), day())])),
            receipt: None,
        };
        assert!(pending
            .confirm("expired", |_| panic!("wrong token must not write"))
            .is_err());
        assert!(pending
            .confirm("valid", |_| Err("disk full".into()))
            .is_err());
        assert!(pending.receipt.is_none());
        assert!(
            !pending
                .confirm("valid", |_| Ok(ImportReceipt {
                    imported_days: 1,
                    skipped_days: 0,
                    imported_amount: 900,
                    already_imported: false,
                }))
                .unwrap()
                .already_imported
        );
        let retry = pending
            .confirm("valid", |_| {
                panic!("uncertain response must not import again")
            })
            .unwrap();
        assert!(retry.already_imported);
        assert_eq!((retry.imported_days, retry.imported_amount), (1, 900));
    }

    #[test]
    fn import_and_normal_recording_use_the_same_writer_lock() {
        let store = Arc::new(Memory::default());
        let date = now().format("%Y%m%d").to_string();
        let mut threads = Vec::new();
        for i in 0..20 {
            let store = store.clone();
            let date = date.clone();
            threads.push(std::thread::spawn(move || {
                if i % 2 == 0 {
                    let _writer = WRITER.lock().unwrap();
                    apply_import(
                        store.as_ref(),
                        &Days::from([(date, json!(800))]),
                        |_| Ok(()),
                    )
                    .unwrap();
                } else {
                    record(store.as_ref(), 50, &format!("concurrent-{i}"), "water", 1000, now()).unwrap();
                }
            }));
        }
        for thread in threads {
            thread.join().unwrap();
        }
        let value = store.get(&date).unwrap();
        let total = value["total"].as_u64().unwrap();
        assert!(total == 500 || total == 1300); // import won first, or was safely skipped
        assert_eq!(value["entries"].as_array().unwrap().len(), 10);
    }

    #[test]
    fn cloud_config_only_exports_cross_device_fields() {
        let raw = json!({
            "alert": {
                "gap": "60", "gold": "1500", "weekdays": [1, 2],
                "timeStart": "09:00", "timeEnd": "18:00",
                "quickAmounts": [200, 300], "isCountDown": true
            },
            "general": {
                "isSound": true, "quietEnabled": true, "quietStart": "12:00",
                "quietEnd": "13:30", "reminderTone": "office",
                "isAutoStart": true, "isDesktopWidget": true
            },
            "language": "en-US",
            "other": { "x": 1 }
        });
        let config = shared_config(raw.as_object().unwrap());
        assert_eq!(config["alert"]["gap"], "60");
        assert_eq!(config["alert"]["weekdays"], json!([1, 2]));
        assert_eq!(config["alert"]["quickAmounts"], json!([200, 300]));
        assert!(config["alert"].get("isCountDown").is_none());
        assert_eq!(
            config["general"],
            json!({
                "isSound": true, "quietEnabled": true, "quietStart": "12:00",
                "quietEnd": "13:30", "reminderTone": "office"
            })
        );
        assert_eq!(config["language"], "en-US");
        assert!(config.get("other").is_none());
    }

    #[test]
    fn cloud_config_drops_invalid_quick_amounts_and_unknown_language_shapes() {
        let raw = json!({
            "alert": { "gap": 60, "quickAmounts": [5, 2010] },
            "general": {
                "isSound": "yes", "quietEnabled": 1, "quietStart": "25:00",
                "quietEnd": "7:00", "reminderTone": "angry"
            },
            "language": 7
        });
        let config = shared_config(raw.as_object().unwrap());
        assert_eq!(config, json!({}));
    }

    #[test]
    fn cloud_reminder_merge_takes_max_and_is_idempotent() {
        let current = json!({
            "completed": 3, "confirmed": 1, "skipped": 0,
            "timedOut": 0, "displaySeconds": 20
        });
        let remote = json!({
            "completed": 5, "confirmed": 1, "skipped": 2,
            "timedOut": 0, "displaySeconds": 15
        });
        let (merged, changed) = merged_reminder_day(Some(&current), &remote).unwrap();
        assert!(changed);
        assert_eq!(merged["completed"], 5);
        assert_eq!(merged["skipped"], 2);
        assert_eq!(merged["displaySeconds"], 20);
        let (again, changed) = merged_reminder_day(Some(&merged), &remote).unwrap();
        assert!(!changed);
        assert_eq!(again, merged);
    }

    #[test]
    fn cloud_reminder_rejects_non_object_and_negative_numbers() {
        assert!(merged_reminder_day(None, &json!(100)).is_err());
        assert!(merged_reminder_day(None, &json!({ "completed": -1 })).is_err());
        assert!(merged_reminder_day(None, &json!({ "completed": 1.5 })).is_err());
    }

    #[test]
    fn cloud_summary_counts_days_entries_amount_and_config() {
        let days = Days::from([("20261021".into(), json!(800)), ("20261022".into(), day())]);
        let reminder: Map<String, Value> =
            [("20261022".to_owned(), json!({ "completed": 1 }))]
                .into_iter()
                .collect();
        let config = json!({
            "alert": { "gap": "60", "gold": "1500" },
            "general": { "isSound": true },
            "language": "zh-CN"
        });
        let summary = cloud_summary(&days, &reminder, &config);
        assert_eq!(
            (
                summary.days,
                summary.entries,
                summary.amount,
                summary.reminder_days,
                summary.config_keys
            ),
            (2, 1, 1700, 1, 4)
        );
        assert_eq!(summary.first_date, "20261021");
        assert_eq!(summary.last_date, "20261022");
    }
}
