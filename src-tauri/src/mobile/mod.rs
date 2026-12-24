//! 移动端桥接层（Android / iOS）。
//!
//! 桌面用托盘 + 多窗口 + 线程计时；移动端换成：
//!  - 前台：Rust 计时线程 emit `timer-complete`，App 内全屏 overlay 承接；
//!  - 后台：原生通知（Android 是 AlarmManager，iOS 是 UNUserNotificationCenter）；
//!  - 通知里记的水先落 `pending_drinks.json`，由这里 drain 进同一套 store。
//! 业务代码（饮水记录、统计、备份校验）全部复用，没有第二套口径。
//!
//! 平台差异收在 `android.rs` / `ios.rs`，本文件只放两端共用的部分：
//! 原生插件句柄、跨端一致的数据结构，以及「上次提醒时间」账本。

#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "ios")]
mod ios;

#[cfg(target_os = "android")]
pub use android::*;
#[cfg(target_os = "ios")]
pub use ios::*;

use chrono::{DateTime, Datelike, Local, TimeZone, Timelike};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Emitter, Runtime};
use tauri_plugin_store::StoreExt;

use crate::core::store::settings::AppSettings;

/// 由 `lib.rs` 的自定义移动端插件注册，供各 command 调用原生侧能力。
pub struct MobileBridge<R: Runtime>(pub tauri::plugin::PluginHandle<R>);

/// 调用原生插件命令。桥未注册时统一返回「原生服务未就绪」，
/// 与平台无关，避免每个 command 各写一份错误文案。
///
/// 只允许在**非主线程**上调用：iOS 的原生桥需要主线程执行 JS 才能拿回返回值，
/// 在主线程序列化调用会自己等自己。命令层请改用 [`native_async`]，
/// 结果不关心的同步代码请改用 [`native_detached`]。
pub(crate) fn native<T: DeserializeOwned + Send + 'static>(
    app: &tauri::AppHandle,
    command: &str,
    payload: impl Serialize + Send + 'static,
) -> Result<T, String> {
    native_inner::<T>(app, command, payload)
}

/// 调用原生插件命令并异步等待结果，给 `async fn` 命令用。
///
/// iOS 的原生桥要靠主线程执行 JS 才能拿回返回值，所以在主线程同步等待
/// 就是自己等自己（启动时表现为整屏白）。异步命令跑在 async runtime 上，
/// 用非阻塞的 `run_mobile_plugin_async` 等结果，主线程全程空着处理 JS 回调。
pub(crate) async fn native_async<T>(
    app: &tauri::AppHandle,
    command: &str,
    payload: impl Serialize,
) -> Result<T, String>
where
    T: DeserializeOwned,
{
    use tauri::Manager;
    // 先把 handle 克隆出来：State 的借用不能跨 await。
    let handle = {
        let bridge = app
            .try_state::<MobileBridge<tauri::Wry>>()
            .ok_or_else(|| crate::localization::t("err.native_service_not_ready").to_string())?;
        bridge.0.clone()
    };
    handle
        .run_mobile_plugin_async::<T>(command, payload)
        .await
        .map_err(|error| error.to_string())
}

/// 结果不关心的原生调用的统一入口（仅 iOS 需要，Android 的桥本身就是同步的）。
///
/// `sync_schedule` / `update_widget` 这类辅助函数被启动路径、计时线程和命令层
/// 共同调用，签名必须保持同步；但它们发起的调用不需要返回值。丢给一条串行
/// 执行线程即可：主线程立刻返回，且执行顺序与发起顺序一致。
#[cfg(target_os = "ios")]
pub(crate) fn native_detached(
    app: &tauri::AppHandle,
    command: &str,
    payload: impl Serialize,
) {
    type Call = (tauri::AppHandle, String, serde_json::Value);
    static SENDER: std::sync::OnceLock<std::sync::mpsc::Sender<Call>> =
        std::sync::OnceLock::new();
    let Ok(payload) = serde_json::to_value(payload) else {
        return;
    };
    let sender = SENDER.get_or_init(|| {
        let (sender, receiver) = std::sync::mpsc::channel::<Call>();
        let _ = std::thread::Builder::new()
            .name("ios-native-bridge".into())
            .spawn(move || {
                for (app, command, payload) in receiver {
                    let _ = native_inner::<serde_json::Value>(&app, &command, payload);
                }
            });
        sender
    });
    let _ = sender.send((app.clone(), command.to_string(), payload));
}

fn native_inner<T: DeserializeOwned>(
    app: &tauri::AppHandle,
    command: &str,
    payload: impl Serialize,
) -> Result<T, String> {
    use tauri::Manager;
    let bridge = app
        .try_state::<MobileBridge<tauri::Wry>>()
        .ok_or_else(|| crate::localization::t("err.native_service_not_ready").to_string())?;
    bridge
        .0
        .run_mobile_plugin::<T>(command, payload)
        .map_err(|error| error.to_string())
}

/// 与原生调度共享的「上次提醒时间」账本：内容为毫秒时间戳。
/// 前台全屏与后台通知写同一份账本，任一路触发后另一路在 gap 内不再重复；
/// 同时取代前台 timer 里会被后台冻结时长一次性撑爆的 elapsed 累加。
const LAST_REMINDER_FILE: &str = "last_reminder_at.txt";

fn ledger_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join(LAST_REMINDER_FILE))
}

pub(crate) fn last_reminder_at(app: &tauri::AppHandle) -> i64 {
    ledger_path(app)
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|raw| raw.trim().parse::<i64>().ok())
        .unwrap_or(0)
}

/// 把账本锚点写成指定值（毫秒）。
///
/// 写临时文件再原子替换，避免与原生侧并发写时读到半截数字。
pub(crate) fn write_ledger(app: &tauri::AppHandle, value: i64) -> bool {
    let Some(path) = ledger_path(app) else {
        return false;
    };
    let Some(parent) = path.parent() else {
        return false;
    };
    if std::fs::create_dir_all(parent).is_err() {
        return false;
    }
    let tmp = path.with_extension("tmp");
    if std::fs::write(&tmp, value.to_string()).is_ok() {
        return std::fs::rename(&tmp, &path).is_ok();
    }
    false
}

pub(crate) fn mark_reminder(app: &tauri::AppHandle) {
    let now = Local::now().timestamp_millis();
    write_ledger(app, now);
}

/// 当前提醒间隔（毫秒）。交接继承锚点时要按它把「下一杯」换算成账本值。
pub(crate) fn plan_gap_ms(app: &tauri::AppHandle) -> i64 {
    load_plan_with_suppression(app, true).gap_ms
}

/// 交接时继承上一任承诺的提醒时刻（毫秒，0 表示不继承）。
///
/// 两端的「下次提醒」本来就是各自算的：桌面用进程内的计时器，手机用
/// `last_reminder_at.txt` 账本。交接那一刻谁也不通知谁「我这一轮到几点」，
/// 新主设备从自己的旧账本重算，两端显示的时间就分叉了——电脑说 22:51，
/// 手机说 22:49，两边都对、但说的不是同一杯。
#[tauri::command]
pub fn sync_set_next_at(app: tauri::AppHandle, next_at: i64) -> Result<(), String> {
    let now = Local::now().timestamp_millis();
    let gap_ms = plan_gap_ms(&app);
    let anchor = inherited_ledger_anchor(next_at, now, gap_ms, last_reminder_at(&app));
    if anchor <= 0 {
        return Ok(());
    }
    if !write_ledger(&app, anchor) {
        return Err("写入提醒账本失败".to_string());
    }
    sync_schedule(&app);
    Ok(())
}

/// 交接继承锚点的纯计算：返回要写入账本的值，0 表示不继承。
///
/// 账本只能向前挪：倒退会让已经提醒过的那一杯再响一次。目标时刻已经
/// 过去时不继承——那种交接（对方早就掉线）该重新走一个完整间隔，
/// 而不是立刻补一次。
fn inherited_ledger_anchor(next_at: i64, now_ms: i64, gap_ms: i64, current: i64) -> i64 {
    if next_at <= 0 || gap_ms <= 0 {
        return 0;
    }
    if next_at <= now_ms {
        return 0;
    }
    let anchor = next_at - gap_ms;
    if anchor <= current {
        return 0;
    }
    anchor
}

/// 通知 Action 在 WebView 未启动时记下的一杯水。
///
/// Android 落 `pending_drinks.json`、iOS 落 UserDefaults，形状一致，
/// 回灌逻辑也只写一份，避免两端记出不同口径的明细。
#[derive(Debug, Deserialize)]
pub(crate) struct PendingDrink {
    pub amount: u64,
    #[serde(default, rename = "requestId")]
    pub request_id: String,
    /// 点击通知按钮的时刻（毫秒）。一批记录要等 App 重新启动才回灌，
    /// 落库必须用它而不是回灌时刻；历史数据缺该字段时默认为 0。
    #[serde(default)]
    pub timestamp: i64,
}

/// 把一条待回灌记录写进饮水 store；返回是否真的写入。
///
/// 晚于当前时间（设备校时把过去的记录推到未来）会让明细出现
/// 「还没到就先记上」，所以只接受不超过 1 分钟时钟偏差的时间。
pub(crate) fn record_pending_drink(app: &tauri::AppHandle, item: &PendingDrink) -> bool {
    if item.amount == 0 || item.amount > 5000 {
        return false;
    }
    let now = Local::now();
    let at = if item.timestamp <= 0 {
        now
    } else {
        match Local.timestamp_millis_opt(item.timestamp) {
            chrono::LocalResult::Single(time) if time <= now + chrono::Duration::minutes(1) => time,
            _ => now,
        }
    };
    let id = if item.request_id.is_empty() {
        format!(
            "native-{}",
            Local::now().timestamp_nanos_opt().unwrap_or_default()
        )
    } else {
        item.request_id.clone()
    };
    crate::drink_store::save_drink_at(app, item.amount, &format!("manual:{id}"), at)
        .map(|receipt| receipt.added)
        .unwrap_or(false)
}

/// 记水成功后把这一笔同步到 Apple 健康。
///
/// 只在 iOS 且用户开启「同步到 Apple 健康」时调用。健康同步是附加能力，
/// 失败不影响主记账链路：Swift 侧写失败只打日志，不回调错误。
pub(crate) fn write_health_sample(
    app: &tauri::AppHandle,
    amount: u64,
    request_id: &str,
    at: DateTime<Local>,
) {
    #[cfg(target_os = "ios")]
    {
        let enabled = app
            .store("config_store.json")
            .ok()
            .and_then(|store| store.get("health"))
            .and_then(|value| value["enabled"].as_bool())
            .unwrap_or(false);
        if enabled && amount > 0 {
            native_detached(
                app,
                "healthWrite",
                json!({
                    "amount": amount,
                    "at": at.timestamp_millis() as f64,
                    "requestId": request_id,
                }),
            );
        }
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (app, amount, request_id, at);
    }
}

/// 今日页「预计下一杯」的统一形状，两端 command 都返回它。
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NextReminderState {
    /// 原生已排定的下一次提醒（毫秒时间戳）；0 表示当前没有可用的下一次。
    pub next_at: i64,
    /// 「暂停提醒」时原生会撤掉排期，返回 0。
    pub paused: bool,
    /// 限时暂停的自动恢复时刻（毫秒）；paused 为 true 且此值 >0 时对端同步页可显示剩余时长。
    #[serde(default)]
    pub paused_until: i64,
    /// 另一台设备负责提醒（同步抑制）。此时 `next_at` 只是本机排期，不应展示。
    #[serde(default)]
    pub suppressed: bool,
    /// 负责设备承诺的下一次提醒时间，用于「由电脑负责 · 14:20」；0 表示未知。
    #[serde(default)]
    pub remote_at: i64,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct NotificationPermissionState {
    pub granted: bool,
    /// 系统是否还会弹授权框。被用户拒绝后变 false，此后申请会静默失败，
    /// 只能引导去系统设置。
    #[serde(rename = "canRequest")]
    pub can_request: bool,
}

// ---------------------------------------------------------------------------
// 服务端唯一发信（Pro 跨设备提醒）
// ---------------------------------------------------------------------------

/// 「服务端唯一发信」：本机不再向系统排任何本地提醒，到点由服务端推送。
///
/// 只影响**系统级**排期（Android AlarmManager / iOS UNUserNotificationCenter），
/// 不影响 App 在前台时的整屏提醒——那一刻 App 自己就在运行，不需要推送。
///
/// 为什么要有这个开关：两端各自按自己的账本排本地通知，交接窗口、后台唤醒延迟、
/// 系统闹钟补发都会让同一杯响两次。让服务端成为唯一发信方，才可能真正「永不同响」。
pub static REMOTE_PUSH_ONLY: AtomicBool = AtomicBool::new(false);

pub fn is_remote_push_only() -> bool {
    REMOTE_PUSH_ONLY.load(Ordering::SeqCst)
}

/// 服务端推送注册结果。`platform` 让前端按平台决定是否需要上报文案。
#[derive(Debug, Deserialize, Serialize)]
pub struct PushRegistration {
    pub token: String,
    pub platform: String,
}

/// 账本停在更早的时间（App 关了很久）时直接以「现在」为锚点，
/// 避免沿几天的 gap 网格追平时排出几百个过去时刻。
const MAX_ANCHOR_AGE_MS: i64 = 8 * 24 * 60 * 60 * 1000;

fn config_general(app: &tauri::AppHandle) -> Value {
    app.store("config_store.json")
        .ok()
        .and_then(|store| store.get("general"))
        .unwrap_or_else(|| json!({}))
}

fn general_bool(general: &Value, key: &str, fallback: bool) -> bool {
    general
        .get(key)
        .and_then(|value| value.as_bool())
        .unwrap_or(fallback)
}

/// `"HH:MM"` → 当天第几分钟；解析失败按 9:00 / 0 分兜底（与 Kotlin 一致）。
fn parse_minutes(value: Option<&str>, fallback_hour: i64) -> i64 {
    let Some(raw) = value else { return fallback_hour * 60 };
    let mut parts = raw.split(':');
    let hour = parts.next().and_then(|value| value.trim().parse::<i64>().ok());
    let minute = parts.next().and_then(|value| value.trim().parse::<i64>().ok());
    let hour = hour.unwrap_or(fallback_hour).clamp(0, 23);
    let minute = minute.unwrap_or(0).clamp(0, 59);
    hour * 60 + minute
}

/// 时间窗口判定：`end <= start` 表示跨夜（如 22:00–07:00）。
fn in_window(value: i64, start: i64, end: i64) -> bool {
    if end <= start {
        value >= start || value <= end
    } else {
        (start..=end).contains(&value)
    }
}

/// 排期所需的全部输入。读完一次就固定，循环里不再反复读 store。
pub(crate) struct ReminderPlan {
    gap_ms: i64,
    weekdays: Vec<u64>,
    start_minute: i64,
    end_minute: i64,
    quiet: Option<(i64, i64)>,
    paused: bool,
    /// 另一台设备负责提醒（跨端同步抑制）。此时本机不该再排任何通知，
    /// 否则两端会在同一分钟各响一次。
    suppressed: bool,
    notifications: bool,
    goal_reached: bool,
    /// iOS 的排期 payload 要用它决定是否带提示音；Android 的通知渠道由
    /// Kotlin 自己按配置选，这里只是同一份快照里的冗余字段。
    #[allow(dead_code)]
    sound: bool,
}

/// iOS 直接读这份快照；Android 的排期在 Kotlin 侧，只在算 `upcoming_slots`
/// 时走 `load_plan_with_suppression`，所以这个包装只在 iOS 编译。
#[cfg(target_os = "ios")]
pub(crate) fn load_plan(app: &tauri::AppHandle) -> ReminderPlan {
    load_plan_with_suppression(app, true)
}

/// `respect_suppression=false` 用于「上报给服务端的未来时刻」：
/// 非主设备也要把自己的节奏报上去，主设备失效时服务端才有依据补发。
fn load_plan_with_suppression(app: &tauri::AppHandle, respect_suppression: bool) -> ReminderPlan {
    let settings = AppSettings::load_from_store::<tauri::Wry>(app);
    let general = config_general(app);
    // gap 在设置里以秒存储，也以秒暴露给前端；这里换算成毫秒。
    let gap_ms = (settings.gap as i64).clamp(60, 720 * 60) * 1000;
    let quiet_enabled = general_bool(&general, "quietEnabled", false);
    let quiet = quiet_enabled.then(|| {
        (
            parse_minutes(general.get("quietStart").and_then(Value::as_str), 22),
            parse_minutes(general.get("quietEnd").and_then(Value::as_str), 7),
        )
    });
    ReminderPlan {
        gap_ms,
        weekdays: settings.meta.weekdays.clone(),
        start_minute: settings.meta.time_start.hour() as i64 * 60
            + settings.meta.time_start.minute() as i64,
        end_minute: settings.meta.time_end.hour() as i64 * 60
            + settings.meta.time_end.minute() as i64,
        quiet,
        paused: settings.is_paused,
        suppressed: respect_suppression && crate::timer::is_sync_suppressed(),
        notifications: general_bool(&general, "isNotification", true),
        goal_reached: settings.gold > 0
            && crate::drink_store::today_amount_with_remote(app) >= settings.gold,
        sound: general_bool(&general, "isSound", true),
    }
}

/// 算出未来若干个可提醒时刻（毫秒时间戳），按时间升序。
///
/// 与 Kotlin `ReminderReceiver.scheduleNext` 的步进规则一一对应：
/// 沿「上次提醒 + gap」的网格前进；跨出时段时对齐到下一个时段起点，
/// 而不是继续沿网格硬走（否则次日第一个提醒会带着昨天的偏移且永不自愈）。
/// 调用方要的通常是「这台设备此刻负责提醒时的节奏」，因此默认尊重同步抑制。
pub(crate) fn next_slots(app: &tauri::AppHandle, limit: usize) -> Vec<i64> {
    next_slots_inner(app, limit, true)
}

/// 上报给服务端的未来时刻：忽略同步抑制（非主设备也要报），其余判定一致。
pub(crate) fn upcoming_slots(app: &tauri::AppHandle, limit: usize) -> Vec<i64> {
    next_slots_inner(app, limit, false)
}

fn next_slots_inner(app: &tauri::AppHandle, limit: usize, respect_suppression: bool) -> Vec<i64> {
    let plan = load_plan_with_suppression(app, respect_suppression);
    if plan.paused || plan.suppressed || !plan.notifications {
        return Vec::new();
    }
    let now = Local::now();
    let now_ms = now.timestamp_millis();
    let ledger = last_reminder_at(app);
    let anchor_ms = if ledger <= 0 || now_ms - ledger > MAX_ANCHOR_AGE_MS {
        now_ms
    } else {
        ledger
    };
    let mut cursor = anchor_ms + plan.gap_ms;
    while cursor <= now_ms {
        cursor += plan.gap_ms;
    }
    let mut cursor: DateTime<Local> = Local
        .timestamp_millis_opt(cursor)
        .earliest()
        .unwrap_or(now);
    let today = now.date_naive();

    // gap==1 是测试档：绕过工作日/时段/勿扰，只排「一分钟后」这一条，
    // 让用户随时能验证通知链路，其余时刻交给前台计时线程。
    // 达标不绕过：今日已完成就该安静，要再验证链路先撤销几杯水。
    let test_mode = plan.gap_ms == 60_000;

    let mut slots: Vec<i64> = Vec::new();
    // 最多向后找 8 天，覆盖「只在周一提醒」这类配置；每次迭代至少前进 gap。
    let max_steps = 8 * 24 * 60;
    for _ in 0..max_steps {
        if slots.len() >= limit {
            break;
        }
        let minute = cursor.hour() as i64 * 60 + cursor.minute() as i64;
        let weekday = cursor.weekday().num_days_from_sunday() as u64;
        let in_work = in_window(minute, plan.start_minute, plan.end_minute);
        let in_quiet = plan
            .quiet
            .map(|(start, end)| in_window(minute, start, end))
            .unwrap_or(false);
        // 今日已达标：今天不再提醒，明天的排期照常（goal 每天重新计）。
        let goal_blocked = plan.goal_reached && cursor.date_naive() == today;
        let allowed = (test_mode && !goal_blocked)
            || (plan.weekdays.contains(&weekday) && in_work && !in_quiet && !goal_blocked);

        if allowed {
            slots.push(cursor.timestamp_millis());
            if test_mode {
                break;
            }
            cursor += chrono::Duration::milliseconds(plan.gap_ms);
            continue;
        }
        if in_work && !goal_blocked {
            // 时段内被勿扰挡住：沿网格继续走，走到勿扰结束即可恢复。
            cursor += chrono::Duration::milliseconds(plan.gap_ms);
            continue;
        }
        // 时段外 / 今日已达标：对齐到下一个时段起点。
        let next_start = if !goal_blocked && minute < plan.start_minute {
            cursor.date_naive()
        } else {
            cursor.date_naive() + chrono::Duration::days(1)
        };
        let Some(start_time) = chrono::NaiveTime::from_hms_opt(
            (plan.start_minute / 60) as u32,
            (plan.start_minute % 60) as u32,
            0,
        ) else {
            break;
        };
        let Some(next) = next_start.and_time(start_time).and_local_timezone(Local).earliest()
        else {
            break;
        };
        cursor = next;
    }
    slots
}

/// 同步层用：本机负责提醒时，把这个时刻交给托盘/小组件展示。
#[cfg(target_os = "ios")]
pub(crate) fn next_slot_at(app: &tauri::AppHandle) -> i64 {
    next_slots(app, 1).first().copied().unwrap_or(0)
}

// ---------------------------------------------------------------------------
// 推送相关 commands
// ---------------------------------------------------------------------------

/// 取未来若干个提醒时刻，供同步层上报给服务端（服务端据此择时推送）。
///
/// 有意忽略「本机此刻是否主设备」：非主设备上报节奏，主设备掉线时服务端
/// 才能接上它，而不必等 45 分钟失联判定。
#[tauri::command]
pub fn get_reminder_slots(app: tauri::AppHandle, limit: Option<usize>) -> Result<Vec<i64>, String> {
    let limit = limit.unwrap_or(32).clamp(1, 48);
    Ok(upcoming_slots(&app, limit))
}

/// 进程冷启动标记：App 进程内第一次被问到时返回 true。
///
/// 手机端 WebView 在部分场景（从系统设置改权限返回、Activity 重建）会整页重载，
/// React 树整体重挂载，前端据此恢复上次停留的 tab。但用户真正杀掉 App 再打开时
/// 期望回到今日页——两者在 JS 侧长得一模一样，只有 Rust 的进程状态能区分：
/// 进程起来后第一次询问必定是冷启动，之后的询问都是重载。
static COLD_START_PENDING: AtomicBool = AtomicBool::new(true);

/// 消费冷启动标记，读一次即翻转。
#[tauri::command]
pub fn consume_cold_start() -> bool {
    COLD_START_PENDING.swap(false, Ordering::SeqCst)
}

/// 切换「服务端唯一发信」。开启后立刻撤掉系统里已排的本地提醒；
/// 关闭后按当前配置重新排回来，用户不会因为一次配对失败就永远收不到提醒。
#[tauri::command]
pub fn set_remote_push_only(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let changed = REMOTE_PUSH_ONLY.swap(enabled, Ordering::SeqCst) != enabled;
    if changed {
        // 平台各自实现：Android 下发 remoteSuppressed 让 Kotlin 撤闹钟，
        // iOS 直接 cancel 掉已排的通知。
        crate::mobile::sync_schedule(&app);
        crate::timer::notify_sync_state();
    }
    Ok(())
}

/// 原生侧交给 Rust 的「通知栏暂停提醒」标记；读一次即消费。
fn take_pending_pause(app: &tauri::AppHandle) -> Option<i64> {
    #[cfg(target_os = "android")]
    {
        android::take_pending_pause(app)
    }
    #[cfg(target_os = "ios")]
    {
        ios::take_pending_pause(app)
    }
}

/// 把通知栏点的「暂停提醒」写进唯一事实源 config_store。
///
/// 原生侧点按钮时 WebView 往往没运行，只能先改自己的配置快照、撤掉当前通知，
/// 并落下「暂停到何时」的标记。Rust 在启动、定时线程或下一次排期前消费它：
/// 更新 store（前端读到的暂停状态、AppSettings 的 is_paused、presence 的
/// manual_pause 都由此而来），广播给前端刷新界面，并通知同步层重报 presence。
/// 返回 true 表示这次确实消费到了新的暂停请求。
pub(crate) fn apply_pending_pause(app: &tauri::AppHandle) -> bool {
    let Some(until) = take_pending_pause(app) else {
        return false;
    };
    let Ok(store) = app.store("config_store.json") else {
        return false;
    };
    let mut general = store
        .get("general")
        .and_then(|value| value.as_object().cloned())
        .unwrap_or_default();
    general.insert("isPaused".into(), Value::Bool(true));
    general.insert("pausedUntil".into(), json!(until));
    store.set("general", Value::Object(general));
    let _ = store.save();
    let _ = app.emit("reminder-paused-from-notification", until);
    crate::timer::notify_sync_state();
    true
}

/// 注册远程推送，返回 FCM token。失败表示这台设备收不到服务端推送，
/// 前端据此继续使用本地排期，绝不因此静默。
///
/// 两端命令名不同：iOS 的 `pushRegister` 还要顺带注册通知动作按钮（系统在
/// 后台直接展示推送，冷启动点开时按钮必须已经在 category 里），Android 的
/// `pushToken` 只取 token，通知由 Kotlin 在同一套构建里现算。
#[tauri::command]
pub async fn push_register(
    app: tauri::AppHandle,
    amounts: Vec<u64>,
) -> Result<PushRegistration, String> {
    #[cfg(target_os = "ios")]
    {
        native_async::<PushRegistration>(
            &app,
            "pushRegister",
            json!({
                "amounts": amounts.iter().map(|amount| *amount as i64).collect::<Vec<i64>>(),
                // 接管通知分类里「暂停提醒」按钮的文案，按 App 当前语言下发。
                "pauseTitle": crate::localization::t("notification.takeover.pause"),
            }),
        )
        .await
    }
    #[cfg(target_os = "android")]
    {
        let _ = amounts;
        native_async::<PushRegistration>(&app, "pushToken", json!({})).await
    }
}


#[cfg(test)]
mod tests {
    use super::inherited_ledger_anchor;

    /// 交接时继承上一任的提醒时刻：账本要挪到「下一杯之前一个间隔」，
    /// 这样本机的下一次提醒正好落在对方承诺的那一刻上。
    #[test]
    fn ledger_anchor_lands_on_the_inherited_instant() {
        let now = 1_800_000_000_000i64;
        let gap = 20 * 60 * 1000i64;
        // 上一任承诺 22:51，本机在 22:49 接手 → 账本挪到 22:31。
        let next_at = now + 2 * 60 * 1000;
        assert_eq!(inherited_ledger_anchor(next_at, now, gap, 0), next_at - gap);
        // 账本已经更新（更靠后）时不继承：倒退会让已提醒过的那一杯再响一次。
        assert_eq!(inherited_ledger_anchor(next_at, now, gap, next_at - gap + 1), 0);
        assert_eq!(inherited_ledger_anchor(next_at, now, gap, next_at - gap), 0);
        // 目标时刻已经过去 → 不继承，重新走一个完整间隔。
        assert_eq!(inherited_ledger_anchor(now - 1000, now, gap, 0), 0);
        assert_eq!(inherited_ledger_anchor(now, now, gap, 0), 0);
        // 非法输入。
        assert_eq!(inherited_ledger_anchor(0, now, gap, 0), 0);
        assert_eq!(inherited_ledger_anchor(next_at, now, 0, 0), 0);
    }
}
