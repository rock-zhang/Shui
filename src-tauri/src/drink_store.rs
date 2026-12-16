use chrono::{DateTime, Local};
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri_plugin_store::{Store, StoreExt};

use crate::localization::t;

pub(crate) static WRITER: Mutex<()> = Mutex::new(());

/// 记录支持的饮品类型，必须与前端 `src/lib/drink-types.ts` 的 DRINK_TYPES 一致。
pub(crate) const DRINK_TYPES: [&str; 16] = [
    "water",
    "sparkling",
    "tea",
    "coffee",
    "milk",
    "yogurt",
    "soy_milk",
    "coconut",
    "juice",
    "soda",
    "bubble_tea",
    "energy",
    "beer",
    "wine",
    "soup",
    "other",
];

pub(crate) fn is_drink_type(value: &str) -> bool {
    DRINK_TYPES.contains(&value)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Receipt {
    date: String,
    pub(crate) total: u64,
    pub(crate) goal: u64,
    pub added: bool,
    pub(crate) goal_reached: bool,
    /// 重锚后原生排定的下一次提醒（毫秒）。0 表示非 Android、没重排或已达标。
    /// 前端拿到就能直接刷新「预计下一杯」，不必等 refresh 广播再往返读一次。
    pub(crate) next_at: i64,
}

pub(crate) trait History {
    fn entries(&self) -> Vec<(String, Value)>;
    fn get(&self, key: &str) -> Option<Value>;
    fn set(&self, key: &str, value: Value);
    fn delete(&self, key: &str);
    fn save(&self) -> Result<(), String>;
}

impl History for Store<tauri::Wry> {
    fn entries(&self) -> Vec<(String, Value)> {
        self.entries()
    }
    fn get(&self, key: &str) -> Option<Value> {
        self.get(key)
    }
    fn set(&self, key: &str, value: Value) {
        self.set(key, value);
    }
    fn delete(&self, key: &str) {
        self.delete(key);
    }
    fn save(&self) -> Result<(), String> {
        self.save().map_err(|e| e.to_string())
    }
}

// Every entry point takes this same lock, including read, deduplication and save.
pub(crate) fn record<S: History>(
    store: &S,
    amount: u64,
    request_id: &str,
    drink_type: &str,
    goal: u64,
    now: DateTime<Local>,
) -> Result<Receipt, String> {
    let _guard = WRITER.lock().map_err(|_| t("err.write_unavailable"))?;
    // 单笔允许 10~1000ml 且为 10 的倍数，与前端 normalizeQuickAmounts 和
    // Android ReminderScheduler.drinkActions 的档位规则一致。不能写死
    // [50,100,200,300]：用户长按卡片自定义杯量（如 60/120ml）后，写死的
    // 白名单会把整笔记录拒绝，前端表现为「保存未确认」。
    if !(10..=1000).contains(&amount) || amount % 10 != 0 {
        return Err(t("err.unsupported_amount").into());
    }
    if !is_drink_type(drink_type) {
        return Err(t("err.unsupported_drink_type").into());
    }
    if request_id.is_empty() || request_id.len() > 160 || !request_id.is_ascii() {
        return Err(t("err.invalid_request_id").into());
    }
    // Search persisted IDs across days as retries can arrive after midnight/restart.
    for (date, value) in store.entries() {
        if value["revokedRequestIds"]
            .as_array()
            .is_some_and(|ids| ids.iter().any(|id| id.as_str() == Some(request_id)))
        {
            return Err(t("err.already_undone").into());
        }
        if let Some(entries) = value.get("entries").and_then(Value::as_array) {
            if entries
                .iter()
                .any(|entry| entry.get("requestId").and_then(Value::as_str) == Some(request_id))
            {
                return Ok(Receipt {
                    date,
                    total: value["total"].as_u64().ok_or(t("err.invalid_record_format"))?,
                    goal,
                    added: false,
                    goal_reached: false,
                    next_at: 0,
                });
            }
        }
    }
    let date = now.format("%Y%m%d").to_string();
    let previous = store.get(&date);
    let mut next = match &previous {
        None => json!({ "schemaVersion": 1, "total": 0, "entries": [] }),
        Some(value) if value.is_u64() => {
            json!({ "schemaVersion": 1, "total": value, "entries": [] })
        }
        Some(value)
            if value["schemaVersion"] == 1
                && value["total"].is_u64()
                && value["entries"].is_array() =>
        {
            value.clone()
        }
        _ => return Err(t("err.unsupported_record_format").into()),
    };
    let before = next["total"].as_u64().ok_or(t("err.invalid_total"))?;
    let total = before
        .checked_add(amount)
        .filter(|n| *n <= 9_007_199_254_740_991)
        .ok_or(t("err.total_out_of_range"))?;
    next["total"] = json!(total);
    next["goal"] = json!(goal);
    next["entries"].as_array_mut().unwrap().push(json!({
        "amount": amount, "timestamp": now.to_rfc3339(), "requestId": request_id,
        "type": drink_type,
    }));
    store.set(&date, next);
    if let Err(error) = store.save() {
        match previous {
            Some(value) => store.set(&date, value),
            None => store.delete(&date),
        }
        return Err(crate::localization::format_message(
            t("err.save_failed"),
            &[("error", error)],
        ));
    }
    Ok(Receipt {
        date,
        total,
        goal,
        added: true,
        goal_reached: goal > 0 && before < goal && total >= goal,
        next_at: 0,
    })
}

pub(crate) fn save_drink(
    app: &tauri::AppHandle,
    amount: u64,
    request_id: &str,
) -> Result<Receipt, String> {
    save_drink_at(app, amount, request_id, Local::now())
}

/// 指定记录时间写入一笔饮水。
///
/// 通知栏记水在进程被杀后先落 `pending_drinks.json`，要等 App 重新打开才回灌；
/// 回灌若用 `Local::now()`，整批补记会共用「打开 App 的那一刻」，明细时间全一样，
/// 跨零点的记录也会落到打开当天。所以这类延迟落库必须带上点击当时的时间。
pub(crate) fn save_drink_at(
    app: &tauri::AppHandle,
    amount: u64,
    request_id: &str,
    now: DateTime<Local>,
) -> Result<Receipt, String> {
    save_drink_typed(app, amount, request_id, "water", now)
}

/// 带饮品类型写入；快捷通道（通知栏、托盘、全屏提醒）仍走上面的默认水。
pub(crate) fn save_drink_with_type(
    app: &tauri::AppHandle,
    amount: u64,
    request_id: &str,
    drink_type: &str,
) -> Result<Receipt, String> {
    save_drink_typed(app, amount, request_id, drink_type, Local::now())
}

fn save_drink_typed(
    app: &tauri::AppHandle,
    amount: u64,
    request_id: &str,
    drink_type: &str,
    now: DateTime<Local>,
) -> Result<Receipt, String> {
    let goal = goal_amount(app);
    // 时间戳要在 now 被移进 record 之前取出来。
    #[cfg(desktop)]
    let stamped_at = now.timestamp_millis();
    let store = app
        .store("drink_history_store.json")
        .map_err(|e| e.to_string())?;
    let receipt = record(store.as_ref(), amount, request_id, drink_type, goal, now)?;
    // 桌面端主窗口常常隐藏在托盘，WebView 里的同步层跑不起来。这里复用通知栏
    // 记水的设备级密钥直传，保证这一杯不依赖 WebView 也能到云端。
    // 只直传 `manual:` 前缀的记录：Worker 固定写成 `manual:<requestId>`，
    // 其它前缀（如 reminder:）本地 id 对不上，交给主窗口的常规上传处理。
    #[cfg(desktop)]
    if receipt.added {
        if let Some(relay_id) = request_id.strip_prefix("manual:") {
            crate::desktop_relay::relay_drink(
                app,
                amount,
                stamped_at,
                relay_id,
                receipt.total,
            );
        }
    }
    // Apple 健康同步：只写真正新增的那一笔，幂等命中（added=false）直接跳过，
    // 不会重复写入。必须放在这里而不是 record()——record 只拿到 store，
    // 没有 AppHandle，写健康数据需要它。
    #[cfg(mobile)]
    if receipt.added {
        crate::mobile::write_health_sample(app, amount, request_id, now);
    }
    Ok(receipt)
}

/// 每日目标；读不到时与 `record` 的兜底保持一致。
pub(crate) fn goal_amount(app: &tauri::AppHandle) -> u64 {
    app.store("config_store.json")
        .ok()
        .and_then(|config| {
            config.get("alert").and_then(|value| {
                value["gold"]
                    .as_str()
                    .and_then(|s| s.parse().ok())
                    .or_else(|| value["gold"].as_u64())
            })
        })
        .filter(|value| *value > 0)
        .unwrap_or(1000)
}

/// 今日已喝量与每日目标，供桌面通知的文案分档与进度副标题使用。
///
/// 与通知栏记水共用同一份账本，不另开数据源；跨端配对后算上对端水量，
/// 与 App 今日页、小组件、通知进度保持同一口径。
pub(crate) fn today_progress(app: &tauri::AppHandle) -> (u64, u64) {
    (today_amount_with_remote(app), goal_amount(app))
}

/// Web 层写入 `cross_device_today_store.json` 的对端今日水量（免费同步）。
///
/// Pro 版对端记录会合并进本机账本，接管同步时缓存会被清空，不会重复计算。
pub(crate) fn remote_today_amount(app: &tauri::AppHandle) -> u64 {
    let today = Local::now().format("%Y%m%d").to_string();
    app.store("cross_device_today_store.json")
        .ok()
        .and_then(|store| store.get("today"))
        .and_then(|value| {
            if value["dateKey"].as_str() != Some(today.as_str()) {
                return None;
            }
            // pendingAmount 是对端记水后静默推送写入的增量：App 没打开时
            // Web 层缓存还停在旧值，展示口径要把这一段补上。
            let remote = value["remoteAmount"].as_u64().unwrap_or(0);
            let pending = value["pendingAmount"].as_u64().unwrap_or(0);
            Some(remote.saturating_add(pending))
        })
        .unwrap_or(0)
}

/// Apple 健康里「非 Shui 来源」的今日饮水量。
///
/// 由 iOS 侧读取 HealthKit 后写在这份缓存里（见 `mobile::ios::health_sync`），
/// 桌面端与 Android 上没有这个文件，恒为 0。和 `remote_today_amount` 一样带
/// 日期校验，跨天后旧值自动失效，不会把昨天的量算进今天。
pub(crate) fn health_today_amount(app: &tauri::AppHandle) -> u64 {
    let today = Local::now().format("%Y%m%d").to_string();
    app.store("health_today_store.json")
        .ok()
        .and_then(|store| store.get("today"))
        .and_then(|value| {
            if value["dateKey"].as_str() != Some(today.as_str()) {
                return None;
            }
            value["remoteAmount"].as_u64()
        })
        .unwrap_or(0)
}

/// 本机账本 + 对端水量 + 健康里读回的水量：所有「今日进度」展示与达标判定统一走这里。
pub(crate) fn today_amount_with_remote(app: &tauri::AppHandle) -> u64 {
    let local = app
        .store("drink_history_store.json")
        .ok()
        .and_then(|store| store.get(&Local::now().format("%Y%m%d").to_string()))
        .map(|value| {
            value
                .as_u64()
                .or_else(|| value["total"].as_u64())
                .unwrap_or(0)
        })
        .unwrap_or(0);
    local
        .saturating_add(remote_today_amount(app))
        .saturating_add(health_today_amount(app))
}

#[cfg(test)]
pub(crate) mod test_support {
    use super::*;
    use std::{
        collections::HashMap,
        sync::atomic::{AtomicBool, Ordering},
    };
    #[derive(Default)]
    pub(crate) struct Memory {
        data: Mutex<HashMap<String, Value>>,
        pub(crate) fail: AtomicBool,
    }
    impl History for Memory {
        fn entries(&self) -> Vec<(String, Value)> {
            self.data
                .lock()
                .unwrap()
                .iter()
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect()
        }
        fn get(&self, key: &str) -> Option<Value> {
            self.data.lock().unwrap().get(key).cloned()
        }
        fn set(&self, key: &str, value: Value) {
            self.data.lock().unwrap().insert(key.into(), value);
        }
        fn delete(&self, key: &str) {
            self.data.lock().unwrap().remove(key);
        }
        fn save(&self) -> Result<(), String> {
            if self.fail.load(Ordering::SeqCst) {
                Err("disk full".into())
            } else {
                Ok(())
            }
        }
    }
    pub(crate) fn now() -> DateTime<Local> {
        DateTime::parse_from_rfc3339("2026-10-23T12:00:00+08:00")
            .unwrap()
            .with_timezone(&Local)
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::*;
    use super::*;
    use std::sync::{atomic::Ordering, Arc};
    #[test]
    fn upgrades_legacy_and_notifies_only_on_crossing() {
        let store = Memory::default();
        let date = now().format("%Y%m%d").to_string();
        store.set(&date, json!(800));
        let result = record(&store, 200, "one", "water", 1000, now()).unwrap();
        assert_eq!(result.total, 1000);
        assert!(result.goal_reached);
        assert!(
            !record(&store, 100, "two", "water", 1000, now())
                .unwrap()
                .goal_reached
        );
        assert_eq!(
            store.get(&date).unwrap()["entries"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
    }
    #[test]
    fn concurrent_unique_requests_do_not_lose_updates() {
        let store = Arc::new(Memory::default());
        let threads: Vec<_> = (0..20)
            .map(|i| {
                let store = store.clone();
                std::thread::spawn(move || {
                    record(store.as_ref(), 50, &format!("id-{i}"), "water", 1000, now()).unwrap()
                })
            })
            .collect();
        for thread in threads {
            thread.join().unwrap();
        }
        assert_eq!(
            store.get(&now().format("%Y%m%d").to_string()).unwrap()["total"],
            1000
        );
    }
    #[test]
    fn concurrent_session_requests_only_record_once_and_retry_across_days() {
        let store = Arc::new(Memory::default());
        let threads: Vec<_> = (0..10)
            .map(|_| {
                let store = store.clone();
                std::thread::spawn(move || {
                    record(store.as_ref(), 100, "reminder-session", "water", 1000, now())
                        .unwrap()
                        .added
                })
            })
            .collect();
        let added = threads
            .into_iter()
            .map(|t| usize::from(t.join().unwrap()))
            .sum::<usize>();
        assert_eq!(added, 1);
        assert!(
            !record(
                store.as_ref(),
                100,
                "reminder-session",
                "water",
                1000,
                now() + chrono::Duration::days(1)
            )
            .unwrap()
            .added
        );
    }
    #[test]
    fn failed_save_restores_memory_and_retry_adds_once() {
        let store = Memory::default();
        let date = now().format("%Y%m%d").to_string();
        store.set(&date, json!(500));
        store.fail.store(true, Ordering::SeqCst);
        assert!(record(&store, 100, "retry", "water", 1000, now()).is_err());
        assert_eq!(store.get(&date), Some(json!(500)));
        store.fail.store(false, Ordering::SeqCst);
        assert_eq!(
            record(&store, 100, "retry", "water", 1000, now()).unwrap().total,
            600
        );
    }
    #[test]
    fn invalid_inputs_and_unknown_schema_leave_data_intact() {
        let store = Memory::default();
        assert!(record(&store, 0, "id", "water", 1000, now()).is_err());
        assert!(record(&store, 100, "", "water", 1000, now()).is_err());
        let date = now().format("%Y%m%d").to_string();
        let bad = json!({ "schemaVersion": 9, "total": 500 });
        store.set(&date, bad.clone());
        assert!(record(&store, 100, "id", "water", 1000, now()).is_err());
        assert_eq!(store.get(&date), Some(bad));
    }

    #[test]
    fn accepts_customized_quick_amounts_and_rejects_out_of_range() {
        let store = Memory::default();
        // 用户自定义的杯量（10~1000、10 的倍数）必须能记账，默认四档也照常。
        for amount in [10, 50, 60, 120, 200, 300, 750, 1000] {
            assert!(
                record(&store, amount, &format!("custom-{amount}"), "water", 1000, now()).is_ok(),
                "自定义杯量 {amount} 应被接受"
            );
        }
        // 出界或非 10 倍数的值拒绝且不动数据。
        let date = now().format("%Y%m%d").to_string();
        let before = store.get(&date);
        for amount in [0u64, 5, 15, 1005, 1010] {
            assert!(record(&store, amount, "bad", "water", 1000, now()).is_err());
        }
        assert_eq!(store.get(&date), before);
    }

    #[test]
    fn stores_drink_type_and_rejects_unknown_type() {
        let store = Memory::default();
        record(&store, 200, "coffee-one", "coffee", 1000, now()).unwrap();
        let date = now().format("%Y%m%d").to_string();
        assert_eq!(
            store.get(&date).unwrap()["entries"][0]["type"],
            "coffee"
        );
        let before = store.get(&date);
        assert!(record(&store, 100, "bad-type", "unknown", 1000, now()).is_err());
        assert_eq!(store.get(&date), before);
    }
}
