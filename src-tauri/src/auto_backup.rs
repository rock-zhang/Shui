//! Android 加密自动备份。
//!
//! 职责边界：
//!  - Rust：决定备份内容（复用 `data_backup` 的饮水记录口径）、节流、把解密后的
//!    字节交给现有导入校验/合并逻辑。
//!  - Kotlin `AutoBackupPlugin`：SAF 目录、持久化授权、Android Keystore 密钥、
//!    AES-256-GCM 加解密、文件读写与轮转。
//!
//! 用户口令只在设置时交给 Kotlin 派生密钥，派生结果由 Keystore 包裹后落盘；
//! Rust 不保存口令，也不保存明文备份。

use crate::data_backup::{self, ImportPreview};
use crate::localization::t;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_store::StoreExt;

const STORE: &str = "auto_backup_store.json";
const MIN_PASSPHRASE_CHARS: usize = 8;
/// 自动备份的最小间隔；数据没变时直接跳过，避免每次回前台都写文件。
const MIN_INTERVAL_MS: i64 = 6 * 60 * 60 * 1000;

/// 冷启动、回前台与「立即备份」可能同时触发；串行化写入避免同名文件竞争。
static RUN_LOCK: Mutex<()> = Mutex::new(());

pub struct BackupBridge<R: Runtime>(pub tauri::plugin::PluginHandle<R>);

fn native<T: DeserializeOwned>(
    app: &AppHandle,
    command: &str,
    payload: impl Serialize,
) -> Result<T, String> {
    let bridge = app
        .try_state::<BackupBridge<tauri::Wry>>()
        .ok_or_else(|| t("err.native_service_not_ready").to_string())?;
    bridge
        .0
        .run_mobile_plugin::<T>(command, payload)
        .map_err(|error| error.to_string())
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FolderInfo {
    name: String,
    available: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WriteResult {
    #[allow(dead_code)]
    name: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReadResult {
    plaintext: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    name: String,
    size: u64,
    modified_at: i64,
}

#[derive(Clone, Debug, Deserialize)]
struct FileList {
    files: Vec<BackupFile>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoBackupStatus {
    enabled: bool,
    folder_name: String,
    folder_available: bool,
    last_backup_at: Option<i64>,
    file_count: usize,
    last_error: Option<String>,
}

fn bool_value(app: &AppHandle, key: &str) -> bool {
    app.store(STORE)
        .ok()
        .and_then(|store| store.get(key))
        .and_then(|value| value.as_bool())
        .unwrap_or(false)
}

fn i64_value(app: &AppHandle, key: &str) -> Option<i64> {
    app.store(STORE)
        .ok()
        .and_then(|store| store.get(key))
        .and_then(|value| value.as_i64())
}

fn string_value(app: &AppHandle, key: &str) -> Option<String> {
    app.store(STORE)
        .ok()
        .and_then(|store| store.get(key))
        .and_then(|value| value.as_str().map(str::to_owned))
}

fn set_value(app: &AppHandle, key: &str, value: Value) -> Result<(), String> {
    let store = app.store(STORE).map_err(|error| error.to_string())?;
    store.set(key, value);
    store.save().map_err(|error| error.to_string())
}

fn folder_status(app: &AppHandle) -> Result<FolderInfo, String> {
    native::<FolderInfo>(app, "folderStatus", json!({}))
}

fn list_files(app: &AppHandle) -> Result<Vec<BackupFile>, String> {
    Ok(native::<FileList>(app, "listBackups", json!({}))?.files)
}

fn status(app: &AppHandle) -> Result<AutoBackupStatus, String> {
    let enabled = bool_value(app, "enabled");
    let (folder_name, folder_available) = folder_status(app)
        .map(|info| (info.name, info.available))
        .unwrap_or_default();
    Ok(AutoBackupStatus {
        enabled,
        folder_name,
        folder_available,
        last_backup_at: i64_value(app, "lastBackupAt"),
        file_count: list_files(app).map(|files| files.len()).unwrap_or(0),
        last_error: string_value(app, "lastError"),
    })
}

fn run_backup(app: &AppHandle, force: bool) -> Result<(), String> {
    let _guard = RUN_LOCK
        .lock()
        .map_err(|_| "auto_backup_busy".to_string())?;
    if !bool_value(app, "enabled") {
        return Err("auto_backup_disabled".into());
    }
    // 还没有任何饮水记录时不生成空备份；用户先记一杯，下次回前台就会自动写入。
    let Some(fingerprint) = data_backup::history_fingerprint(app)? else {
        return Ok(());
    };
    let now = chrono::Local::now().timestamp_millis();
    let last_at = i64_value(app, "lastBackupAt").unwrap_or(0);
    if !force
        && string_value(app, "lastDigest").as_deref() == Some(fingerprint.as_str())
        && now - last_at < MIN_INTERVAL_MS
    {
        return Ok(());
    }
    let bytes = data_backup::build_backup_bytes(app)?;
    let plaintext = BASE64.encode(&bytes);
    native::<WriteResult>(app, "writeBackup", json!({ "plaintext": plaintext }))?;
    set_value(app, "lastBackupAt", json!(now))?;
    set_value(app, "lastDigest", json!(fingerprint))?;
    set_value(app, "lastError", Value::Null)?;
    Ok(())
}

#[tauri::command]
pub async fn auto_backup_status(app: AppHandle) -> Result<AutoBackupStatus, String> {
    status(&app)
}

#[tauri::command]
pub async fn auto_backup_pick_folder(app: AppHandle) -> Result<AutoBackupStatus, String> {
    native::<FolderInfo>(&app, "pickFolder", json!({}))?;
    status(&app)
}

#[tauri::command]
pub async fn auto_backup_enable(
    app: AppHandle,
    passphrase: String,
) -> Result<AutoBackupStatus, String> {
    if passphrase.chars().count() < MIN_PASSPHRASE_CHARS {
        return Err("auto_backup_passphrase_short".into());
    }
    let folder = folder_status(&app)?;
    if !folder.available {
        native::<FolderInfo>(&app, "pickFolder", json!({}))?;
    }
    native::<Value>(&app, "saveSecret", json!({ "passphrase": passphrase }))?;
    set_value(&app, "enabled", json!(true))?;
    match run_backup(&app, true) {
        Ok(()) => status(&app),
        Err(error) => {
            let _ = set_value(&app, "enabled", json!(false));
            let _ = native::<Value>(&app, "clearSecret", json!({}));
            Err(error)
        }
    }
}

#[tauri::command]
pub async fn auto_backup_run(app: AppHandle, force: Option<bool>) -> Result<AutoBackupStatus, String> {
    match run_backup(&app, force.unwrap_or(false)) {
        Ok(()) => status(&app),
        Err(error) => {
            let _ = set_value(&app, "lastError", json!(error));
            Err(error)
        }
    }
}

#[tauri::command]
pub async fn auto_backup_disable(app: AppHandle) -> Result<AutoBackupStatus, String> {
    set_value(&app, "enabled", json!(false))?;
    set_value(&app, "lastError", Value::Null)?;
    // 关闭后不保留口令；目录授权保留，重新开启时不必再选一次。
    let _ = native::<Value>(&app, "clearSecret", json!({}));
    status(&app)
}

#[tauri::command]
pub async fn auto_backup_list(app: AppHandle) -> Result<Vec<BackupFile>, String> {
    list_files(&app)
}

#[tauri::command]
pub async fn auto_backup_preview(
    app: AppHandle,
    name: String,
    passphrase: String,
) -> Result<ImportPreview, String> {
    let read = native::<ReadResult>(
        &app,
        "readBackup",
        json!({ "name": name, "passphrase": passphrase }),
    )
    .map_err(|error| {
        if error.contains("wrong_passphrase") {
            "auto_backup_wrong_passphrase".to_string()
        } else {
            error
        }
    })?;
    let bytes = BASE64
        .decode(read.plaintext)
        .map_err(|_| "auto_backup_corrupted".to_string())?;
    data_backup::preview_backup_from_bytes(&app, name, &bytes)?
        .ok_or_else(|| "auto_backup_corrupted".to_string())
}

#[tauri::command]
pub async fn auto_backup_delete(app: AppHandle, name: String) -> Result<(), String> {
    native::<Value>(&app, "deleteBackup", json!({ "name": name }))?;
    Ok(())
}

/// 「导入」入口选中加密备份后，用口令解密再走同一套预览。
///
/// 与 [`auto_backup_preview`] 的区别是文件来源：那个只能列备份文件夹里的文件，
/// 这个解的是用户刚从任意位置（系统分享、网盘、电脑传输）挑进来的副本。
#[tauri::command]
pub async fn auto_backup_import_encrypted(
    app: AppHandle,
    passphrase: String,
) -> Result<ImportPreview, String> {
    let (file_name, path) = data_backup::peek_encrypted_pending()
        .ok_or_else(|| "backup_needs_source".to_string())?;
    let read = native::<ReadResult>(
        &app,
        "decryptBackupPath",
        json!({ "path": path.to_string_lossy(), "passphrase": passphrase }),
    )
    .map_err(|error| {
        if error.contains("wrong_passphrase") {
            // 口令错误不清暂存，用户可以直接改一个再试。
            "auto_backup_wrong_passphrase".to_string()
        } else {
            error
        }
    })?;
    let bytes = BASE64
        .decode(read.plaintext)
        .map_err(|_| "backup_invalid".to_string())?;
    let preview = data_backup::preview_backup_from_bytes(&app, file_name, &bytes)?
        .ok_or_else(|| "backup_invalid".to_string())?;
    data_backup::clear_encrypted_pending();
    Ok(preview)
}
