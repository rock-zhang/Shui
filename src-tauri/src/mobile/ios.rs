//! iOS 桥接层。
//!
//! 与 Android 共用同一份「上次提醒时间」账本和同一套业务命令，差异在原生能力：
//! iOS 没有 AlarmManager / 精确闹钟 / 自启动白名单，后台提醒只能靠
//! `UNUserNotificationCenter` 的本地通知，且系统不保证在秒级唤醒 App。
//!
//! 因此排期策略与 Android 不同：Android 每次只排一条、到点由 Kotlin 再排下一条；
//! iOS 后台不执行我们的代码，所以由 Rust 一次算出未来若干个可提醒时刻，
//! 整批交给 Swift 排成一次性本地通知（`mobile/schedule`），App 回到前台或水量
//! 变化时再整批重排。判定口径（工作日 / 时段 / 勿扰 / 测试档）与 Kotlin
//! `ReminderReceiver.scheduleNext` 完全一致，两端不会给出不同的「下一杯」。
//!
//! 前台仍由 Rust 计时线程按账本 + gap 到点 emit `timer-complete`，
//! App 内全屏 overlay 承接；两条通道写同一份账本，gap 内不会重复打扰。

use crate::core::store::settings::AppSettings;
use crate::localization::{self, format_message, reminder_copy_pool, t};
use crate::reminder_session::{self, Outcome};
use crate::timer::IS_RUNNING;
use chrono::Local;
use serde_json::{json, Value};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::Emitter;
use tauri_plugin_store::StoreExt;

use super::{
    in_window, is_remote_push_only, last_reminder_at, load_plan, mark_reminder, native,
    native_async, native_detached, next_slot_at, next_slots, NextReminderState,
    NotificationPermissionState,
};

/// 一次最多排多少条本地通知。iOS 对单个 App 的待投递通知有数量上限（64），
/// 留出余量给即时通知；按 20 分钟间隔也足够覆盖一整天的节奏。
const MAX_SCHEDULED: usize = 48;

/// 待投递本地通知的总上限（系统 64 条）。给即时通知留 4 条余量。
/// 重复触发的通知同样只占 1 条，所以「每个工作日 × 每个时刻」的重复排期
/// 能把「48 次用完就断」变成「无限天覆盖」，代价是条数随工作日增长。
const MAX_PENDING: usize = 60;

/// 「每周重复」的一条：周一至周日 × 某个时分。
///
/// iOS 的 `UNCalendarNotificationTrigger(dateMatching:repeats:)` 无法表达
/// 「每 N 分钟一次、且只在 9:00–22:00」，只能把时段内的每个时刻拆成独立的一条。
#[derive(serde::Serialize)]
struct RepeatSlot {
    /// `DateComponents.weekday`：1 = 周日 … 7 = 周六（与 chrono 的 0 = 周日差 1）。
    weekday: u32,
    hour: u32,
    minute: u32,
}

/// 生成「每周重复」排期。返回空表示当前配置不适合重复触发，调用方退回批量排期。
///
/// 为什么优先用重复通知：批量排期是「一次算 48 个绝对时刻」，两天不打开 App
/// 就用完了，第三天起彻底静默。重复触发的每条只占一个待投递名额，只要
/// `时刻数 × 工作日数 ≤ 60`，就能一直响下去，不依赖 App 被打开。
///
/// 以下情况刻意不用重复触发：
///  - 今日已达标：重复通知无法排除「今天」，会在达标后继续响；
///  - 跨夜时段（22:00–07:00）：`周几 + 时分` 表达不了跨午夜；
///  - 测试档（gap=1 分钟）：只该响一次，交给批量；
///  - 容量超限：均匀抽样，宁可每天少响一次也要保住长期覆盖。
fn repeat_plan(app: &tauri::AppHandle) -> Vec<RepeatSlot> {
    let plan = load_plan(app);
    if plan.paused || plan.suppressed || !plan.notifications {
        return Vec::new();
    }
    if plan.goal_reached || plan.end_minute <= plan.start_minute {
        return Vec::new();
    }
    if plan.gap_ms == 60_000 || plan.weekdays.is_empty() {
        return Vec::new();
    }

    // 时段内按 gap 对齐的时刻（分钟）。跨出时段即停，与批量排期的步进口径一致。
    let gap_min = (plan.gap_ms / 60_000).max(1);
    let mut minutes: Vec<i64> = Vec::new();
    let mut cursor = plan.start_minute;
    while cursor <= plan.end_minute {
        let quiet = plan
            .quiet
            .map(|(start, end)| in_window(cursor, start, end))
            .unwrap_or(false);
        if !quiet {
            minutes.push(cursor);
        }
        cursor += gap_min;
    }
    if minutes.is_empty() {
        return Vec::new();
    }

    let days = plan.weekdays.len();
    if minutes.len() * days > MAX_PENDING {
        let keep = (MAX_PENDING / days).max(1);
        if keep < minutes.len() {
            let mut reduced = Vec::with_capacity(keep);
            for index in 0..keep {
                let pick = index * minutes.len() / keep;
                let minute = minutes[pick];
                if reduced.last() != Some(&minute) {
                    reduced.push(minute);
                }
            }
            minutes = reduced;
        }
    }

    let mut slots = Vec::with_capacity(minutes.len() * days);
    for weekday in &plan.weekdays {
        let weekday = (*weekday).min(6) as u32 + 1;
        for minute in &minutes {
            slots.push(RepeatSlot {
                weekday,
                hour: (*minute / 60) as u32,
                minute: (*minute % 60) as u32,
            });
        }
    }
    slots
}

/// 提醒正文：按今日完成度取一条文案池里的句子（与 Android 同一份文案池）。
///
/// 与 Android 的差别：iOS 的通知内容是排期时就固定下来的，系统到点不会再问我们
/// 一句「今天喝了多少」。因此这里刻意不用带数字的 `notification.progress`，
/// 避免半天后弹出一条过期进度；文案池里的句子不带数字，长期有效。
fn reminder_body(app: &tauri::AppHandle) -> String {
    let settings = AppSettings::load_from_store::<tauri::Wry>(app);
    let total = crate::drink_store::today_amount_with_remote(app);
    let ratio = if settings.gold > 0 {
        total as f64 / settings.gold as f64
    } else {
        0.0
    };
    let bucket = if ratio >= 0.75 {
        3
    } else if ratio >= 0.5 {
        2
    } else if ratio >= 0.25 {
        1
    } else {
        0
    };
    let pool = reminder_copy_pool(localization::current_locale(), bucket);
    if pool.is_empty() {
        return String::new();
    }
    // 用「当前分钟」挑句子：同一次排期里所有通知共用一句，重排后换一句。
    let index = (Local::now().timestamp() / 60).unsigned_abs() as usize % pool.len();
    pool[index].to_string()
}

/// 通知快捷按钮的杯量：读今日页同步过来的 `quickAmounts`，升序取最小三档。
///
/// 与 Kotlin `ReminderScheduler.drinkActions` 同口径——升序不是随便定的，
/// 通知收起态只露出一两个按钮，最小档被误点的代价最小。
fn drink_amounts(app: &tauri::AppHandle) -> Vec<u64> {
    let amounts: Vec<u64> = app
        .store("config_store.json")
        .ok()
        .and_then(|store| store.get("alert"))
        .and_then(|alert| alert.get("quickAmounts").cloned())
        .and_then(|value| value.as_array().cloned())
        .map(|array| {
            array
                .iter()
                .filter_map(|value| value.as_u64())
                .map(|value| value.clamp(10, 1000))
                .collect()
        })
        .unwrap_or_default();
    if amounts.len() < 3 {
        return vec![50, 100, 200];
    }
    let mut amounts = amounts;
    amounts.sort_unstable();
    amounts.truncate(3);
    amounts
}

/// 通知副标题：与 Android `ReminderReceiver.showNotification` 的 subText 同一口径
/// ——「已喝 / 目标 ml · 百分比 · 连续 N 天」，未设置目标时为空（只留正文）。
///
/// 百分比与 Android 一样封顶 99%：1999/2000 向上取整成 100% 会显得已达标，
/// 而达标通知并没有发。
fn progress_subtitle(app: &tauri::AppHandle) -> String {
    let settings = AppSettings::load_from_store::<tauri::Wry>(app);
    let total = crate::drink_store::today_amount_with_remote(app);
    let goal = settings.gold;
    if goal == 0 {
        return String::new();
    }
    let percent = if total >= goal {
        100
    } else {
        ((total as f64 / goal as f64) * 100.0).clamp(0.0, 99.0) as u64
    };
    let streak = crate::streak::get_streak(app.clone())
        .map(|info| info.current)
        .unwrap_or(0);
    let streak_text = if streak > 0 {
        format!(" · {}", format_message(t("notification.streak"), &[("days", streak.to_string())]))
    } else {
        String::new()
    };
    format!("{total} / {goal}ml · {percent}%{streak_text}")
}

/// 按当前配置整批重排本地通知。重复调用结果一致（锚点相同则时刻相同）。
pub fn sync_schedule(app: &tauri::AppHandle) {
    if is_remote_push_only() {
        // 服务端唯一发信：一条本地通知都不排（空列表会把上一轮排期整批撤掉）。
        // 仍然走 schedule 而不是 cancel，是为了把「全屏提醒」开关一起带过去：
        // 前台收到推送时 Swift 的 willPresent 按 silentInForeground 决定弹不弹，
        // 不更新就会一直沿用上一次排期时的值。
        let full_screen = AppSettings::load_from_store::<tauri::Wry>(app).is_full_screen;
        native_detached(
            app,
            "schedule",
            json!({
                "at": Vec::<f64>::new(),
                "repeats": Vec::<Value>::new(),
                "title": t("notification.title"),
                "body": "",
                "sound": true,
                "silentInForeground": full_screen,
                "drinkAmounts": drink_amounts(app),
            }),
        );
        return;
    }
    let repeats = repeat_plan(app);
    // 重复排期已经覆盖了所有工作日的所有时刻，再排绝对时刻会让同一分钟响两次。
    let slots = if repeats.is_empty() {
        next_slots(app, MAX_SCHEDULED)
    } else {
        Vec::new()
    };
    if repeats.is_empty() && slots.is_empty() {
        native_detached(app, "cancel", json!({}));
        return;
    }
    let plan = load_plan(app);
    let body = reminder_body(app);
    let full_screen = AppSettings::load_from_store::<tauri::Wry>(app).is_full_screen;
    // 重复通知的副标题会一直停在排期那一刻，带今日进度就是长期过期的数字；
    // 正文本来就用不带数字的文案池，副标题在重复模式下同样留空。
    let subtitle = if repeats.is_empty() {
        progress_subtitle(app)
    } else {
        String::new()
    };
    native_detached(
        app,
        "schedule",
        json!({
            // Swift 侧按毫秒解析，避免浮点秒在不同语言间来回换算。
            "at": slots.iter().map(|value| *value as f64).collect::<Vec<f64>>(),
            // 每周重复的时刻；非空时 at 必为空。
            "repeats": repeats,
            "title": t("notification.title"),
            "body": body,
            // 与 Android 的 subText 对齐：今日进度 + 连续天数。水量变化会整批重排，
            // 所以这条快照不会长期停在旧值上。
            "subtitle": subtitle,
            "sound": plan.sound,
            // 「全屏提醒」开着时前台已经有整屏页，别再叠一条系统横幅。
            "silentInForeground": full_screen,
            // 通知按钮：与 Android 一致的三档快捷杯量，不含「稍后再说」
            // （Android 三个按钮已占满系统名额，划掉通知即忽略）。
            "drinkAmounts": drink_amounts(app),
        }),
    );
}

/// 水量真正发生变化后重置提醒节奏，返回重锚后的绝对时间。
/// 只在 receipt.added / undone 为真时调用，重复点击同一按钮不会推后提醒。
pub fn reanchor_after_drink(app: &tauri::AppHandle) -> i64 {
    mark_reminder(app);
    sync_schedule(app);
    update_widget(app);
    crate::timer::notify_sync_state();
    next_slot_at(app)
}

/// 把今日进度推进 App Group，让 WidgetKit 重绘。
///
/// 小组件在独立进程里读不到 Rust 的 store，只能由这里在水量变化后主动推一次；
/// 没变化时不推，避免触发 WidgetKit 的刷新配额限制。
fn update_widget(app: &tauri::AppHandle) {
    let settings = AppSettings::load_from_store::<tauri::Wry>(app);
    native_detached(
        app,
        "widgetUpdateSnapshot",
        json!({
            "total": crate::drink_store::today_amount_with_remote(app),
            "goal": settings.gold,
            "nextAt": next_slot_at(app),
            "paused": settings.is_paused,
        }),
    );
}

/// 是否已添加小组件。WidgetKit 没有查询 API，Swift 恒返回 false，
/// 今日页的引导卡因此照常出现，由用户手动「知道了」收起。
#[derive(Debug, serde::Deserialize, serde::Serialize)]
pub struct WidgetStatus {
    pub installed: bool,
}

#[tauri::command]
pub async fn get_widget_status(app: tauri::AppHandle) -> Result<WidgetStatus, String> {
    native_async::<WidgetStatus>(&app, "widgetStatus", json!({})).await
}

/// 跨端同步拿到对端水量后刷新小组件：与 Android 的 `updateWidget` 同一语义。
#[tauri::command]
pub fn refresh_widget(app: tauri::AppHandle) -> Result<(), String> {
    update_widget(&app);
    Ok(())
}

/// 回灌通知 Action 记下的水。
///
/// 与 Android 读 `pending_drinks.json` 是同一件事：用户点通知按钮时 App 可能
/// 完全没运行，Swift 只能先把记录落下来，由这里写进与 App 内记水相同的 store。
fn drain_pending_drinks(app: &tauri::AppHandle) {
    #[derive(serde::Deserialize)]
    struct PendingList {
        #[serde(default)]
        items: Vec<super::PendingDrink>,
    }
    let Ok(list) = native::<PendingList>(app, "consumePendingDrinks", json!({})) else {
        return;
    };
    let mut recorded = false;
    for item in &list.items {
        if super::record_pending_drink(app, item) {
            recorded = true;
        }
    }
    if recorded {
        // 通知栏记的水同样是一次真实补水：先把账本锚点重置到「现在」，
        // 再通知前端——它收到事件后读到的才是新排期。
        reanchor_after_drink(app);
        let _ = app.emit("drink-recorded-from-notification", ());
    }
}

pub fn setup(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    // 原生侧错误文案与前端共用同一份语言缓存。
    crate::localization::init(app);
    crate::localization::watch_store_changes(app);

    // 前台计时：以共享账本为唯一时间锚点。iOS 上后台不计时，
    // 回到前台后按「上次提醒 + gap」判断是否该立刻补一次。
    let timer_handle = app.clone();
    std::thread::Builder::new()
        .name("mobile-timer".into())
        .spawn(move || loop {
            if !IS_RUNNING.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(500));
                continue;
            }
            // 首次启动把账本初始化为当前时间，避免一进 App 就补弹历史提醒。
            if last_reminder_at(&timer_handle) == 0 {
                mark_reminder(&timer_handle);
            }
            while IS_RUNNING.load(Ordering::SeqCst) {
                let settings = AppSettings::load_from_store::<tauri::Wry>(&timer_handle);
                // gap==1 是测试档：绕过工作日/时段/达标判断，但仍尊重「暂停」
                // 与「全屏提醒」两个显式开关。
                let test_gap = settings.meta.gap_minutes == 1;
                let allowed = if crate::timer::is_sync_suppressed() {
                    false
                } else if test_gap {
                    !settings.is_paused && settings.is_full_screen
                } else {
                    settings.should_run_timer_after(crate::drink_store::today_amount_with_remote(
                        &timer_handle,
                    )) && settings.is_full_screen
                };
                if !allowed {
                    std::thread::sleep(Duration::from_secs(1));
                    continue;
                }
                let now_ms = Local::now().timestamp_millis();
                if now_ms - last_reminder_at(&timer_handle) >= settings.gap as i64 * 1000 {
                    IS_RUNNING.store(false, Ordering::SeqCst);
                    reminder_session::begin();
                    let _ = timer_handle.emit("timer-complete", ());
                    // 账本前移后再整批重排：后台那一批通知必须跟着挪，
                    // 否则回到桌面几分钟内会再响一次同一条提醒。
                    mark_reminder(&timer_handle);
                    sync_schedule(&timer_handle);
                    break;
                }
                std::thread::sleep(Duration::from_secs(1));
            }
        })?;

    // 通知 Action 记的水：Swift 落在 UserDefaults，这里轮询回灌进同一套 store。
    let drain_handle = app.clone();
    std::thread::Builder::new()
        .name("pending-drinks".into())
        .spawn(move || loop {
            drain_pending_drinks(&drain_handle);
            std::thread::sleep(Duration::from_secs(2));
        })?;

    // 首次安装：把默认配置写进 config_store，再下发排期。
    AppSettings::load_from_store::<tauri::Wry>(app);
    sync_schedule(app);
    // 冷启动补一次小组件快照：用户可能几天没记水，桌面上的数字得对上。
    update_widget(app);

    // 冷启动计入 app_open：Android 由 Kotlin 在 Activity 生命周期里记，
    // iOS 没有等价回调，进程每次真正拉起时记一次即可（回到前台不重复）。
    crate::desktop_analytics::log_event(
        app,
        "app_open",
        json!({ "launch_source": "icon", "cold_start": true }),
    );
    Ok(())
}

// ---------------------------------------------------------------------------
// commands（只注册在 iOS 的 invoke_handler 里）
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn call_reminder(app: tauri::AppHandle) -> bool {
    if !reminder_session::begin() {
        return true;
    }
    let _ = app.emit("mobile-reminder", ());
    true
}

#[tauri::command]
pub fn begin_mobile_reminder() -> bool {
    reminder_session::begin()
}

#[tauri::command]
pub fn finalize_mobile_reminder(app: tauri::AppHandle, outcome: Option<Outcome>) {
    reminder_session::close(&app, None, outcome.unwrap_or(Outcome::Skipped));
    IS_RUNNING.store(true, Ordering::SeqCst);
    sync_schedule(&app);
}

#[tauri::command]
pub fn reset_timer(app: tauri::AppHandle) {
    // 记水后重新计时：账本锚点改到「现在」，下一杯从这一刻重新累加。
    mark_reminder(&app);
    IS_RUNNING.store(true, Ordering::SeqCst);
    sync_schedule(&app);
    crate::timer::notify_sync_state();
}

#[tauri::command]
pub fn pause_timer(app: tauri::AppHandle) {
    IS_RUNNING.store(false, Ordering::SeqCst);
    // 暂停要立刻撤掉后台排期，并在下一次 sync 前就告诉对端本机已不可用。
    native_detached(&app, "cancel", json!({}));
    crate::timer::notify_sync_state();
}

#[tauri::command]
pub fn start_timer(app: tauri::AppHandle) {
    IS_RUNNING.store(true, Ordering::SeqCst);
    sync_schedule(&app);
    crate::timer::notify_sync_state();
}

#[tauri::command]
pub fn sync_reminder_schedule(app: tauri::AppHandle) -> Result<(), String> {
    sync_schedule(&app);
    Ok(())
}

#[tauri::command]
pub fn sync_reminder_config(app: tauri::AppHandle) -> Result<(), String> {
    // Android 只是把配置快照存进 SharedPreferences，到点由 Kotlin 自己判断；
    // iOS 的判定在建排期时就完成了，所以这里必须真的重排一次——否则关掉
    // 「系统通知」或改了勿扰时段之后，已经排在系统里的通知还会照旧响。
    // 重排以账本为锚点，配置没改变节奏时算出的时刻不变，不会推迟下一次提醒。
    sync_schedule(&app);
    Ok(())
}

#[tauri::command]
pub fn get_next_reminder(app: tauri::AppHandle) -> Result<NextReminderState, String> {
    let paused = !IS_RUNNING.load(Ordering::SeqCst);
    Ok(NextReminderState {
        next_at: next_slot_at(&app),
        paused,
        suppressed: crate::timer::is_sync_suppressed(),
        remote_at: crate::timer::remote_reminder_at(),
    })
}

/// 上报给服务端的推送文案。
///
/// iOS 的远程提醒由系统直接展示 APNs 负载，那一刻我们的代码不在运行，系统也不会
/// 回来问「今天喝了多少」，所以文案只能在注册推送时定好。用与本地排期同一套
/// 文案池（不带数字），半天后也不会弹出过期进度。
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderCopy {
    pub title: String,
    pub body: String,
}

#[tauri::command]
pub fn get_reminder_copy(app: tauri::AppHandle) -> ReminderCopy {
    ReminderCopy {
        title: t("notification.title").to_string(),
        body: reminder_body(&app),
    }
}

/// 提醒页「测试通知」：立即投递一条，内容和真实提醒同形。
#[tauri::command]
pub async fn send_mobile_notification(app: tauri::AppHandle) -> Result<(), String> {
    native_async::<Value>(
        &app,
        "showNotification",
        json!({
            "title": t("notification.test.title"),
            "body": t("notification.test.body"),
            "subtitle": progress_subtitle(&app),
            // 与 Android 一致：测试通知也带计水按钮，方便在通知中心就地验证。
            "drinkAmounts": drink_amounts(&app),
            "sound": true,
        }),
    )
    .await
    .map(|_| ())
}

/// 达成每日目标后的系统通知：正文带上今日进度。
#[tauri::command]
pub async fn show_goal_notification(
    app: tauri::AppHandle,
    total: u32,
    goal: u32,
) -> Result<(), String> {
    let body = if goal > 0 {
        let percent = (total as f64 / goal as f64 * 100.0).round() as u32;
        format_message(
            t("notification.progress"),
            &[
                ("total", total.to_string()),
                ("goal", goal.to_string()),
                ("percent", percent.to_string()),
            ],
        )
    } else {
        format_message(
            t("notification.progress_no_goal"),
            &[("total", total.to_string())],
        )
    };
    native_async::<Value>(
        &app,
        "showNotification",
        json!({
            "title": t("notification.title"),
            "body": body,
            "sound": true,
        }),
    )
    .await
    .map(|_| ())
}

#[tauri::command]
pub async fn notification_permission_state(
    app: tauri::AppHandle,
) -> Result<NotificationPermissionState, String> {
    native_async::<NotificationPermissionState>(&app, "notificationPermissionState", json!({}))
        .await
}

#[tauri::command]
pub async fn request_notification_permission(
    app: tauri::AppHandle,
    source: Option<String>,
) -> Result<(), String> {
    native_async::<Value>(
        &app,
        "requestNotificationPermission",
        json!({ "source": source.unwrap_or_else(|| "unknown".to_string()) }),
    )
    .await
    .map(|_| ())
}

/// 权限被永久拒绝后唯一的出路：跳本 App 的系统设置页。
#[tauri::command]
pub async fn open_notification_settings(app: tauri::AppHandle) -> Result<(), String> {
    native_async::<Value>(&app, "openNotificationSettings", json!({}))
        .await
        .map(|_| ())
}

/// `open_app_settings` 在 iOS 上与通知设置是同一个页面（App 设置页）。
#[tauri::command]
pub async fn open_app_settings(app: tauri::AppHandle) -> Result<(), String> {
    open_notification_settings(app).await
}

/// iOS 不允许 App 主动退到后台，返回 false 让前端保持当前页。
#[tauri::command]
pub fn minimize_app(_app: tauri::AppHandle) -> Result<bool, String> {
    Ok(false)
}

/// iOS 的 `env(safe-area-inset-top)` 已由 WebView 正确上报，不需要原生补高度。
#[tauri::command]
pub fn get_status_bar_inset(_app: tauri::AppHandle) -> Result<f64, String> {
    Ok(0.0)
}

/// 系统栏明暗跟随 App 内主题。iOS 没有 Android 那套状态栏 API，
/// 改为设置窗口的 `overrideUserInterfaceStyle`：状态栏图标与 WebView 的
/// `prefers-color-scheme` 会一起跟着变，避免手动选深色时状态栏还是深色字。
#[tauri::command]
pub fn set_system_bar_theme(app: tauri::AppHandle, dark: bool) -> Result<(), String> {
    native_detached(&app, "setSystemBarTheme", json!({ "dark": dark }));
    Ok(())
}

/// 原生触感反馈。WKWebView 没有 `navigator.vibrate`，前端统一走这里。
///
/// 反馈是「发生即忘」的：不等原生返回（发完就没有后续动作），用
/// `native_detached` 丢给串行队列，避免主线程为了震一下再等一次 IPC。
#[tauri::command]
pub fn haptic(app: tauri::AppHandle, style: Option<String>) -> Result<(), String> {
    native_detached(
        &app,
        "haptic",
        json!({ "style": style.unwrap_or_else(|| "light".to_string()) }),
    );
    Ok(())
}

/// 系统字号倍率（Dynamic Type）：前端据此缩放关键文案。
///
/// 原生失败时返回 1.0 而不是报错：字号只是观感，取不到就按系统默认排版，
/// 不该让页面为了一个装饰性能力弹错误。
#[tauri::command]
pub async fn text_scale(app: tauri::AppHandle) -> Result<f64, String> {
    #[derive(serde::Deserialize)]
    struct TextScale {
        scale: f64,
    }
    Ok(native_async::<TextScale>(&app, "textScale", json!({}))
        .await
        .map(|value| value.scale)
        .unwrap_or(1.0))
}

/// 点通知主体进入 App：由 Swift 在 UserDefaults 里留一次性标记，
/// 这里消费掉并交给前端弹全屏提醒（冷启动时事件早于页面挂载，只能轮询）。
#[tauri::command]
pub async fn consume_pending_reminder(app: tauri::AppHandle) -> bool {
    #[derive(serde::Deserialize)]
    struct Pending {
        pending: bool,
    }
    let pending = native_async::<Pending>(&app, "consumePendingReminder", json!({}))
        .await
        .map(|value| value.pending)
        .unwrap_or(false);
    if pending {
        // 与 Android 的 `notification_opened` 同名同口径；iOS 拿不到排期时刻，
        // 延迟按未知上报，避免造一个假数值。
        crate::desktop_analytics::log_event(
            &app,
            "notification_opened",
            json!({ "cold_start": true, "delay_seconds": -1 }),
        );
    }
    pending
}

// ───────────────────────── Sign in with Apple ─────────────────────────
// 授权弹窗必须在 UIKit 主线程，所以整条链路（nonce 生成、ASAuthorization
// Controller）都在 Swift；Rust 只把 identityToken + rawNonce 原样交给前端，
// 由 Firebase JS SDK 换取账号——三端最终落到同一个 uid。

/// Apple 授权返回的凭据。`rawNonce` 是未哈希的原值，Firebase 校验用。
#[derive(Debug, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppleCredential {
    pub identity_token: String,
    pub raw_nonce: String,
    #[serde(default)]
    pub user_identifier: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub full_name: Option<String>,
}

#[tauri::command]
pub async fn apple_sign_in(app: tauri::AppHandle) -> Result<AppleCredential, String> {
    native_async::<AppleCredential>(&app, "appleSignIn", json!({})).await
}

#[tauri::command]
pub async fn apple_sign_in_available(app: tauri::AppHandle) -> Result<bool, String> {
    #[derive(serde::Deserialize)]
    struct Available {
        available: bool,
    }
    native_async::<Available>(&app, "appleSignInAvailable", json!({}))
        .await
        .map(|state| state.available)
}

// ───────────────────────── StoreKit 内购桥 ─────────────────────────
// 与 Android 的 `crate::pro::billing` 命令同名同形：Swift 只负责 StoreKit 2
// 的商品查询、购买、恢复与 finish，权益仍然只由服务端写入。
// 只在 `--features pro` 下注册，公开仓没有这条链路。

#[cfg(feature = "pro")]
#[tauri::command]
pub async fn billing_status(app: tauri::AppHandle) -> Result<Value, String> {
    native_async::<Value>(&app, "billingStatus", json!({})).await
}

#[cfg(feature = "pro")]
#[tauri::command]
pub async fn billing_product(app: tauri::AppHandle) -> Result<Value, String> {
    native_async::<Value>(&app, "billingProduct", json!({})).await
}

#[cfg(feature = "pro")]
#[tauri::command]
pub async fn billing_query(app: tauri::AppHandle) -> Result<Value, String> {
    native_async::<Value>(&app, "billingQuery", json!({})).await
}

#[cfg(feature = "pro")]
#[tauri::command]
pub async fn billing_purchase(app: tauri::AppHandle, uid: String) -> Result<Value, String> {
    native_async::<Value>(&app, "billingPurchase", json!({ "uid": uid })).await
}

#[cfg(feature = "pro")]
#[tauri::command]
pub async fn billing_ack(app: tauri::AppHandle, token: String) -> Result<(), String> {
    native_async::<Value>(&app, "billingAck", json!({ "token": token }))
        .await
        .map(|_| ())
}

// ───────────────────────── Firebase 埋点桥 ─────────────────────────
// 事件语义（事件名、参数、用户属性、漏斗口径）全部由 `crate::desktop_analytics`
// 计算，与 Android / 桌面是同一份定义；iOS 只换传输层：
//  - bundle 里有 `GoogleService-Info.plist` → Firebase iOS SDK（App Analytics）；
//  - 没有该文件 → 退回 GA4 Measurement Protocol（同一套 measurement_id）。
//
// 判据只认这一个文件：Swift 侧 `FirebaseSupport.ready` 看的也是它，
// 两边结论必然一致，不会出现「Rust 以为发了、Swift 静默丢弃」的半丢状态。

/// Firebase SDK 是否可用：bundle 里是否存在 `GoogleService-Info.plist`。
///
/// 只查一次并缓存：该文件是构建期资源，运行期不会变化。
pub fn firebase_available(app: &tauri::AppHandle) -> bool {
    use tauri::Manager;
    static AVAILABLE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *AVAILABLE.get_or_init(|| {
        app.path()
            .resource_dir()
            .map(|dir| dir.join("GoogleService-Info.plist").exists())
            .unwrap_or(false)
    })
}

/// 把一份已经算好的事件交给 Firebase SDK。返回 false 表示应该回落到 MP。
pub fn firebase_log_event(
    app: &tauri::AppHandle,
    name: &str,
    params: &Value,
    properties: &Value,
) -> bool {
    if !firebase_available(app) {
        return false;
    }
    // GA4 的 user_properties 是 `{key: {"value": "..."}}`，SDK 要扁平的键值。
    let mut flat = serde_json::Map::new();
    if let Some(map) = properties.as_object() {
        for (key, value) in map {
            if let Some(text) = value.get("value").and_then(Value::as_str) {
                flat.insert(key.clone(), Value::String(text.to_string()));
            }
        }
    }
    native_detached(
        app,
        "analyticsLog",
        json!({
            "name": name,
            // Tauri 的 Swift 侧没有通用 JSON 类型，两边用字符串传字典。
            "params": params.to_string(),
            "properties": Value::Object(flat).to_string(),
        }),
    );
    true
}

/// 同步统计开关到 Firebase SDK（关掉后 SDK 不再上传任何事件）。
pub fn firebase_set_enabled(app: &tauri::AppHandle, enabled: bool) {
    if !firebase_available(app) {
        return;
    }
    native_detached(app, "analyticsSetEnabled", json!({ "enabled": enabled }));
}

#[tauri::command]
pub fn analytics_log(
    app: tauri::AppHandle,
    name: String,
    params: Option<Value>,
) -> Result<(), String> {
    crate::desktop_analytics::log_event(&app, &name, params.unwrap_or_else(|| json!({})));
    Ok(())
}

#[tauri::command]
pub fn analytics_sync_properties(_app: tauri::AppHandle) -> Result<(), String> {
    // 用户属性随每个事件一起下发，没有单独的同步步骤。
    Ok(())
}

#[tauri::command]
pub fn analytics_is_enabled(app: tauri::AppHandle) -> Result<bool, String> {
    Ok(crate::desktop_analytics::is_enabled(&app))
}

#[tauri::command]
pub fn analytics_set_enabled(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<(), String> {
    crate::desktop_analytics::set_enabled(&app, enabled);
    firebase_set_enabled(&app, enabled);
    Ok(())
}

#[tauri::command]
pub fn analytics_record_exception(
    app: tauri::AppHandle,
    message: Option<String>,
    stack: Option<String>,
    screen: Option<String>,
) -> Result<(), String> {
    crate::desktop_analytics::record_exception(
        &app,
        &message.unwrap_or_default(),
        &stack.unwrap_or_default(),
        &screen.unwrap_or_default(),
    );
    Ok(())
}

// ───────────────────────── 文件导出 / 导入 ─────────────────────────
// 与 Android 共用同一套业务：备份字节由 `data_backup` 生成，校验与合并也只有
// 一份；iOS 只多两个系统出口——分享面板（UIActivityViewController）与文件
// 选择器（UIDocumentPickerViewController）。

/// 写进缓存目录再交给系统分享面板。
///
/// 分享面板起来即视为导出成功：用户最终存到「文件」、发给自己还是 AirDrop
/// 我们不可知，与 Android 的 ACTION_SEND 同语义。
fn share_bytes(app: &tauri::AppHandle, name: &str, bytes: &[u8]) -> Result<Option<String>, String> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?
        .join("exports");
    std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let path = dir.join(name);
    std::fs::write(&path, bytes).map_err(|error| error.to_string())?;
    let path_string = path.to_string_lossy().into_owned();
    native::<Value>(app, "shareFile", json!({ "path": path_string })).map_err(|error| {
        crate::localization::format_message(
            crate::localization::t("err.share_unavailable"),
            &[("error", error.to_string())],
        )
    })?;
    Ok(Some(path_string))
}

#[tauri::command]
pub async fn save_drink_history_csv(
    app: tauri::AppHandle,
    content: String,
) -> Result<Option<String>, String> {
    let name = format!(
        "shui-drink-history-{}.csv",
        Local::now().format("%Y%m%d")
    );
    share_bytes(&app, &name, content.as_bytes())
}

#[tauri::command]
pub async fn export_drink_backup(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let bytes = crate::data_backup::build_backup_bytes(&app)?;
    let name = format!(
        "shui-drink-backup-{}.json",
        Local::now().format("%Y%m%d")
    );
    share_bytes(&app, &name, &bytes)
}

#[tauri::command]
pub async fn preview_drink_import(
    app: tauri::AppHandle,
) -> Result<Option<crate::data_backup::ImportPreview>, String> {
    let picked = native::<String>(&app, "pickBackup", json!({}))?;
    // 空字符串代表用户在系统选择器里点了取消，不是错误。
    if picked.is_empty() {
        return Ok(None);
    }
    let path = std::path::PathBuf::from(picked);
    let (file_name, bytes) = crate::data_backup::read_backup_file(&path)?;
    if crate::data_backup::is_encrypted_backup(&bytes) {
        // 加密备份要靠口令解密，先记下文件位置，由前端问完口令再回来。
        crate::data_backup::remember_encrypted_pending(file_name, path);
        return Err("backup_needs_passphrase".into());
    }
    crate::data_backup::clear_encrypted_pending();
    crate::data_backup::preview_backup_from_bytes(&app, file_name, &bytes)
}

/// 用口令解一份 Android 自动备份后再预览。
///
/// 命令名与 Android 侧保持一致，前端 `previewEncryptedImport` 不需要按平台分叉；
/// 解密在 Swift 侧完成（PBKDF2-HMAC-SHA256 + AES-256-GCM），这里只负责解 base64
/// 与沿用同一套合并口径。
#[tauri::command]
pub async fn auto_backup_import_encrypted(
    app: tauri::AppHandle,
    passphrase: String,
) -> Result<crate::data_backup::ImportPreview, String> {
    use base64::Engine as _;

    #[derive(serde::Deserialize)]
    struct Decrypted {
        plaintext: String,
    }

    let (file_name, path) = crate::data_backup::peek_encrypted_pending()
        .ok_or_else(|| "backup_needs_source".to_string())?;
    let decrypted = native::<Decrypted>(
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
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(decrypted.plaintext)
        .map_err(|_| "backup_invalid".to_string())?;
    let preview = crate::data_backup::preview_backup_from_bytes(&app, file_name, &bytes)?
        .ok_or_else(|| "backup_invalid".to_string())?;
    crate::data_backup::clear_encrypted_pending();
    Ok(preview)
}
