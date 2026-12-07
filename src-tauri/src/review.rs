//! 应用内评分（In-App Review）的触发资格判定与状态。
//!
//! 这里只回答「现在该不该问」，真正拉起评分弹窗是前端 + 原生侧的事
//! （Android 是 Play In-App Review，iOS 是 StoreKit）。
//!
//! 几条硬约束决定了实现形态：
//! - Play 有配额，且**不告诉我们弹了没有**（`launchReviewFlow` 回调成功只代表
//!   流程走完，用户是否评分、给了几星一概不可知）。App Store 同理，一年最多三次。
//!   所以这里的计数记的是「请求过几次」，不是「弹过几次」，绝不能拿它当评分结果做奖励。
//! - 状态必须落在 store 而不是 localStorage：清 WebView 缓存会重置计数，
//!   等于把冷却期抹掉，变成无限追问。
//! - 判定要能单测，所以把纯函数 `decide` 与读写 store 的部分分开。

#![cfg_attr(not(any(target_os = "android", target_os = "ios")), allow(dead_code))]

use chrono::{Local, NaiveDate};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use tauri_plugin_store::StoreExt;

const REVIEW_STORE: &str = "review_store.json";
const ASK_COUNT_KEY: &str = "askCount";
const LAST_ASKED_KEY: &str = "lastAskedAt";

/// 连续达标门槛的默认值：跨过 2 天就够。
///
/// 最初设的是 7 天（等用户趟过「通知到底响不响」的验证期），但评分数量还在个位数
/// 阶段时，7 天意味着绝大多数真实用户永远等不到弹窗。下调到 2 天后，靠
/// 「90 天冷却 + 最多 2 次」兜住打扰频率，换来更早攒够前 20 条评分。
///
/// 便宜的保护：连续 2 天达标必然跨自然日，装机当天不可能触发。
pub(crate) const DEFAULT_MIN_STREAK_DAYS: u32 = 2;
/// 门槛可调范围。越界（0 或 >30）视为配置错误，回落默认值而不是照单全收——
/// 0 会让首次启动就弹，30 等于永远不弹，两个极端都不是我们想要的。
pub(crate) const MIN_STREAK_RANGE: std::ops::RangeInclusive<u32> = 1..=30;
/// `config_store.json` 里覆盖连续达标门槛的键。
///
/// 存在意义是「调档不发版」：2 天太激进时，把它改成 4 即可，不用重新出包。
/// 当前 App 内没有 UI 入口，写入路径只有两条——调试包 `adb shell run-as` 改
/// config_store，或等远程配置接入后下发。读不到就回落默认值，不会因为缺键出问题。
const MIN_STREAK_OVERRIDE_KEY: &str = "reviewMinStreak";
/// 累计达标天数门槛：与连续天数同步下调，只保留「防补签堆连续天数」的意义。
pub(crate) const MIN_COMPLETED_DAYS: usize = 2;
/// 系统通知被彻底关掉时，连续门槛额外加的天数。
pub(crate) const DEGRADED_PENALTY_DAYS: u32 = 2;
/// 两次询问的最小间隔。
pub(crate) const COOLDOWN_MS: i64 = 90 * 24 * 60 * 60 * 1000;
/// 生命周期内最多询问次数。Play 端本身有配额，问多了只是浪费触发机会。
pub(crate) const MAX_ASKS: u32 = 2;

/// 读出来的原始状态。字段缺失一律按「没问过」处理，兼容首装与老版本。
#[derive(Debug, Default, Clone, PartialEq)]
struct ReviewState {
    ask_count: u32,
    last_asked_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewDecision {
    /// 是否应当请求评分弹窗。
    pub should_prompt: bool,
    /// 判定结果的原因码，只用于埋点与排查，不展示给用户。
    pub reason: String,
    /// 当前连续达标天数，随结果一起带回，避免前端再查一次。
    pub streak: u32,
    /// 已请求过的次数。
    pub ask_count: u32,
    /// 本次生效的连续达标门槛（config 覆盖 + 通知健康度调整后），用于排查。
    pub min_streak: u32,
}

/// 纯判定：给定当前进度与历史状态，返回是否该弹及原因。
///
/// `min_streak` 由调用方算好传进来（config 覆盖 + 通知健康度调整），这里只做比较，
/// 保持可测；`now_ms` 同理显式传入，方便单测覆盖冷却期边界。
pub(crate) fn decide(
    streak: u32,
    completed_days: usize,
    min_streak: u32,
    ask_count: u32,
    last_asked_at: i64,
    now_ms: i64,
) -> (bool, &'static str) {
    // 没有「用户拒绝」这个状态：Play 的弹窗只有「评分 / 取消」，取消不回调，
    // 我们永远拿不到「他不想评」这个事实。打扰频率只能靠次数上限与冷却控制。
    if ask_count >= MAX_ASKS {
        return (false, "exhausted");
    }
    // 系统时间被往回拨时 saturating_sub 会给 0，等价于「刚问过」，保守跳过。
    if last_asked_at > 0 && now_ms.saturating_sub(last_asked_at) < COOLDOWN_MS {
        return (false, "cooldown");
    }
    if streak < min_streak {
        return (false, "streak");
    }
    if completed_days < MIN_COMPLETED_DAYS {
        return (false, "depth");
    }
    (true, "ok")
}

/// 把 config 里的原始覆盖值收敛成合法门槛：缺键、非法、越界一律回落默认值。
pub(crate) fn clamp_override(raw: Option<u64>) -> u32 {
    raw.filter(|value| *value <= u32::MAX as u64)
        .map(|value| value as u32)
        .filter(|value| MIN_STREAK_RANGE.contains(value))
        .unwrap_or(DEFAULT_MIN_STREAK_DAYS)
}

/// 系统通知被彻底关掉时，用户根本收不到提醒，此时要评分更容易拿差评。
///
/// 只认 `!notifications_enabled` 这一个信号：它是唯一「100% 收不到」的硬失败。
/// 横幅被关、精确闹钟没给、电池优化没进白名单，都只影响「及不及时」，不算数——
/// 把它们一并算进来，绝大多数 Android 用户的门槛都会被抬到 4 天，等于白降。
#[cfg(target_os = "android")]
async fn notifications_disabled(app: &tauri::AppHandle) -> bool {
    crate::mobile::get_notification_health(app.clone())
        .map(|health| !health.notifications_enabled)
        // 取不到快照（桥接异常）时不惩罚：偶发故障不该变成永久抬门槛。
        .unwrap_or(false)
}

/// iOS 只有「授权 / 未授权」两态，没有 Android 那一堆「横幅关了但通知还在」
/// 的中间档，所以判定更简单：拿不到授权就是 100% 收不到提醒。
#[cfg(target_os = "ios")]
async fn notifications_disabled(app: &tauri::AppHandle) -> bool {
    crate::mobile::notification_permission_state(app.clone())
        .await
        .map(|state| !state.granted)
        .unwrap_or(false)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
async fn notifications_disabled(_app: &tauri::AppHandle) -> bool {
    false
}

/// 当前生效的连续达标门槛：config 覆盖优先，通知被关掉的设备再加一档。
async fn min_streak_days(app: &tauri::AppHandle) -> u32 {
    let raw = app
        .store("config_store.json")
        .ok()
        .and_then(|store| store.get(MIN_STREAK_OVERRIDE_KEY))
        .and_then(|value| value.as_u64());
    let base = clamp_override(raw);
    if notifications_disabled(app).await {
        base + DEGRADED_PENALTY_DAYS
    } else {
        base
    }
}

fn read_state(app: &tauri::AppHandle) -> ReviewState {
    let Some(store) = app.store(REVIEW_STORE).ok() else {
        return ReviewState::default();
    };
    let ask_count = store
        .get(ASK_COUNT_KEY)
        .and_then(|value| value.as_u64())
        .filter(|value| *value <= u32::MAX as u64)
        .map(|value| value as u32)
        .unwrap_or(0);
    let last_asked_at = store
        .get(LAST_ASKED_KEY)
        .and_then(|value| value.as_i64())
        .unwrap_or(0);
    ReviewState {
        ask_count,
        last_asked_at,
    }
}

fn write_state(app: &tauri::AppHandle, state: &ReviewState) -> Result<(), String> {
    let store = app.store(REVIEW_STORE).map_err(|error| error.to_string())?;
    store.set(ASK_COUNT_KEY, Value::from(state.ask_count));
    store.set(LAST_ASKED_KEY, Value::from(state.last_asked_at));
    store.save().map_err(|error| error.to_string())
}

/// 达标天数：当日总量 >= 目标。补签只影响连续天数、不写饮水量，
/// 所以这里天然不计入——门槛要的是真实喝水的天数。
fn completed_days(totals: &BTreeMap<NaiveDate, u64>, goal: u64) -> usize {
    if goal == 0 {
        return 0;
    }
    totals.values().filter(|total| **total >= goal).count()
}

/// 当前是否该请求评分。前端在冷启动/回前台后调用，拿 `shouldPrompt` 决定要不要弹。
#[tauri::command]
pub async fn get_review_decision(app: tauri::AppHandle) -> Result<ReviewDecision, String> {
    let state = read_state(&app);
    let streak = crate::streak::get_streak(app.clone())?.current;

    let goal = crate::drink_store::goal_amount(&app);
    let completed = app
        .store("drink_history_store.json")
        .map(|store| completed_days(&crate::streak::totals_from_entries(store.entries()), goal))
        .unwrap_or(0);

    let now_ms = Local::now().timestamp_millis();
    let min_streak = min_streak_days(&app).await;
    let (should_prompt, reason) = decide(
        streak,
        completed,
        min_streak,
        state.ask_count,
        state.last_asked_at,
        now_ms,
    );

    Ok(ReviewDecision {
        should_prompt,
        reason: reason.to_string(),
        streak,
        ask_count: state.ask_count,
        min_streak,
    })
}

/// 记一次「已请求评分」。
///
/// 注意语义：Play 不给展示回执，所以只要请求链路走通就记一次并开始计时冷却。
/// 即使实际没弹（配额用完），也按消耗一次处理，避免每次启动都白试。
#[tauri::command]
pub fn ack_review_prompt(app: tauri::AppHandle) -> Result<(), String> {
    let mut state = read_state(&app);
    state.ask_count = state.ask_count.saturating_add(1);
    state.last_asked_at = Local::now().timestamp_millis();
    write_state(&app, &state)
}

/// 由 `lib.rs` 注册的 Android 插件句柄，供命令调用 Kotlin 侧的评分弹窗。
#[cfg(target_os = "android")]
pub struct ReviewBridge<R: tauri::Runtime>(pub tauri::plugin::PluginHandle<R>);

/// 拉起 Play 评分弹窗，成功后计入一次请求。
///
/// 必须在页面可见时调用：Activity 不在前台时 `requestReviewFlow` 会直接失败。
/// 返回 `Ok` 只代表流程走完，**不代表用户看到或提交了评分**。
///
/// `run_mobile_plugin` 只在 android target 上存在，所以整个命令跟着平台走；
/// 桌面端没有商店评分 API，本来也不需要它。
#[cfg(target_os = "android")]
#[tauri::command]
pub fn request_in_app_review(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;

    let bridge = app
        .try_state::<ReviewBridge<tauri::Wry>>()
        .ok_or_else(|| "review_unavailable".to_string())?;
    bridge
        .0
        .run_mobile_plugin::<()>("requestReview", serde_json::json!({}))
        .map_err(|error| error.to_string())?;

    // 只有请求链路真正走完才计入次数，避免把「Play 服务缺失」当成已问过。
    ack_review_prompt(app)
}

/// 拉起 App Store 评分弹窗（StoreKit `AppStore.requestReview`）。
///
/// 与 Play 同一套语义：系统配额用完时调用不会报错也不会弹，我们无法感知；
/// 因此只要原生侧受理就算一次请求，冷却期照常开始。
///
/// 必须在 App 处于前台时调用：`requestReview(in:)` 需要一个前台活跃的
/// `UIWindowScene`，后台调用会被系统静默忽略。
#[cfg(target_os = "ios")]
#[tauri::command]
pub async fn request_in_app_review(app: tauri::AppHandle) -> Result<(), String> {
    crate::mobile::native_async::<Value>(&app, "requestReview", serde_json::json!({}))
        .await
        .map_err(|error| error.to_string())?;
    ack_review_prompt(app)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_700_000_000_000;
    /// 默认门槛，等价于 config 没覆盖、通知也正常的情况。
    const GATE: u32 = DEFAULT_MIN_STREAK_DAYS;

    #[test]
    fn prompts_when_all_gates_pass() {
        assert_eq!(decide(2, 2, GATE, 0, 0, NOW), (true, "ok"));
        assert_eq!(decide(30, 20, GATE, 1, 0, NOW), (true, "ok"));
    }

    #[test]
    fn skips_single_day_streak() {
        assert_eq!(decide(1, 20, GATE, 0, 0, NOW), (false, "streak"));
        assert_eq!(decide(0, 20, GATE, 0, 0, NOW), (false, "streak"));
    }

    #[test]
    fn skips_shallow_usage_even_with_long_streak() {
        // 补签可以把连续天数堆起来，但真实达标天数不够时仍然不问。
        assert_eq!(decide(9, 1, GATE, 0, 0, NOW), (false, "depth"));
    }

    #[test]
    fn raised_gate_blocks_the_same_user() {
        // 同一份进度（连续 2 天），把门槛调到 4 之后就该闭嘴——这是「调档不发版」的落点。
        assert_eq!(decide(2, 2, GATE, 0, 0, NOW), (true, "ok"));
        assert_eq!(decide(2, 2, 4, 0, 0, NOW), (false, "streak"));
    }

    #[test]
    fn respects_cooldown_boundary() {
        let just_inside = NOW - (COOLDOWN_MS - 1);
        assert_eq!(
            decide(9, 9, GATE, 1, just_inside, NOW),
            (false, "cooldown")
        );
        let exactly = NOW - COOLDOWN_MS;
        assert_eq!(decide(9, 9, GATE, 1, exactly, NOW), (true, "ok"));
    }

    #[test]
    fn clock_moved_backwards_is_treated_as_cooldown() {
        let future = NOW + 86_400_000;
        assert_eq!(decide(9, 9, GATE, 1, future, NOW), (false, "cooldown"));
    }

    #[test]
    fn skips_after_max_asks() {
        assert_eq!(
            decide(30, 30, GATE, MAX_ASKS, 0, NOW),
            (false, "exhausted")
        );
        // 差一次时仍然可以问，别把上限算成 off-by-one。
        assert_eq!(
            decide(30, 30, GATE, MAX_ASKS - 1, 0, NOW),
            (true, "ok")
        );
    }

    #[test]
    fn override_is_clamped_to_sane_range() {
        assert_eq!(clamp_override(None), DEFAULT_MIN_STREAK_DAYS);
        assert_eq!(clamp_override(Some(4)), 4);
        // 0 会让首次启动就弹，31 以上等于永不弹，都属于配置错误。
        assert_eq!(clamp_override(Some(0)), DEFAULT_MIN_STREAK_DAYS);
        assert_eq!(clamp_override(Some(31)), DEFAULT_MIN_STREAK_DAYS);
        assert_eq!(clamp_override(Some(u64::MAX)), DEFAULT_MIN_STREAK_DAYS);
    }

    #[test]
    fn completed_days_counts_only_days_reaching_goal() {
        let mut totals = BTreeMap::new();
        totals.insert(NaiveDate::from_ymd_opt(2026, 11, 20).unwrap(), 1000);
        totals.insert(NaiveDate::from_ymd_opt(2026, 11, 21).unwrap(), 1200);
        totals.insert(NaiveDate::from_ymd_opt(2026, 11, 22).unwrap(), 999);
        assert_eq!(completed_days(&totals, 1000), 2);
        // 目标为 0（未配置）时不把任何一天算作达标，避免除零式的假阳。
        assert_eq!(completed_days(&totals, 0), 0);
    }
}
