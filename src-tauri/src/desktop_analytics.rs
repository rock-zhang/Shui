//! 桌面端 / iOS 的 GA4 上报（Measurement Protocol）。
//!
//! Firebase Analytics 没有 Windows/Linux/macOS 原生 SDK，桌面端改用 GA4
//! Measurement Protocol。它与 Android 的 Firebase Analytics 落在同一个 GA4
//! 数据属性下，事件名、参数名保持一致，通过 `app_platform` 区分。
//!
//! iOS 也走这条通道：Firebase iOS SDK 必须绑定 `GoogleService-Info.plist`
//! 里那份 iOS App 注册信息，缺了它 `FirebaseApp.configure()` 直接失败；
//! 而 Measurement Protocol 用的是同一套 measurement_id / api_secret，
//! 事件照样落在同一个 GA4 属性里，且不需要新增凭据、不增加安装包体积。
//!
//! 配置来源（缺一不可，缺失时整个模块静默 no-op）：
//!   - 编译期环境变量：`SHUI_GA4_MEASUREMENT_ID` / `SHUI_GA4_API_SECRET`
//!   - 运行期同名环境变量（优先级更高，便于本地调试）
//!
//! Measurement Protocol 文档：
//! https://developers.google.com/analytics/devguides/collection/protocol/ga4

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Manager};

const STATE_FILE: &str = "desktop-analytics.json";
/// 安装渠道标记文件：由 Windows NSIS 安装钩子写入（见 installer-hooks.nsh），
/// 与 GA4 的 `install_channel` 维度对应。
const CHANNEL_FILE: &str = "install-channel";
/// iOS Swift 原生事件落盘队列：Swift 无法直接调用 Rust Tauri 命令，
/// 原生通知 / 权限 / 崩溃事件先写 JSONL，Rust 在每次进入时拖取并走统一口径。
const NATIVE_QUEUE_FILE: &str = "native-analytics.jsonl";
/// 提醒与记水关联窗口：30 分钟内的一次记水归入最近一次提醒。
const REMINDER_CORRELATION_WINDOW_MS: u64 = 30 * 60 * 1000;
const COLLECT_URL: &str = "https://www.google-analytics.com/mp/collect";
const MAX_PARAMS: usize = 25;
const MAX_STRING: usize = 100;
const MAX_CHANNEL: usize = 32;
/// GA4 Measurement Protocol 单次请求最多 25 条事件。
const MAX_BATCH: usize = 25;
/// 离线队列上限：超过就丢最旧的，避免状态文件无限膨胀。
const MAX_PENDING: usize = 200;

/// 上报里区分端的维度值。不能叫 `platform`：GA4 自带同名维度会覆盖自定义值。
#[cfg(desktop)]
const PLATFORM: &str = "desktop";
#[cfg(target_os = "ios")]
const PLATFORM: &str = "ios";

/// 一条待上报的事件。落盘后即便弱网 / 断网也不会丢，下次启动继续补发。
#[derive(Clone, Serialize, Deserialize)]
struct PendingEvent {
    id: u64,
    name: String,
    params: Value,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
struct State {
    client_id: String,
    enabled: bool,
    first_open_date: Option<String>,
    last_active_date: Option<String>,
    active_days: u64,
    goal_day: Option<String>,
    guide_status: String,
    install_channel: Option<String>,
    counters: BTreeMap<String, i64>,
    /// GA4 的 user_id：首次启动为本机匿名 ID，登录后切到 Firebase uid，
    /// 让同一用户在三端、跨设备漏斗里保持同一身份。
    user_id: Option<String>,
    /// 是否已合成过 user_activated，保证一个用户只激活一次。
    activated: bool,
    first_open_at_ms: Option<u64>,
    /// 最近一次「健康状态快照」的参数 JSON，用于流失归因：
    /// 沉默后回来时带上流失前最后的权限 / 提醒模式 / 目标 / 进度。
    last_state_snapshot: Option<String>,
    /// 最近一次提醒的关联 ID 与时间，用于把「提醒 → 记水」串成一条链。
    last_reminder_id: Option<String>,
    last_reminder_at_ms: u64,
    /// 离线队列：上报失败的事件留在这里，按批重试。
    pending: Vec<PendingEvent>,
    next_event_id: u64,
}

impl Default for State {
    fn default() -> Self {
        Self {
            client_id: String::new(),
            enabled: true,
            first_open_date: None,
            last_active_date: None,
            active_days: 0,
            goal_day: None,
            guide_status: "not_shown".to_string(),
            install_channel: None,
            counters: BTreeMap::new(),
            user_id: None,
            activated: false,
            first_open_at_ms: None,
            last_state_snapshot: None,
            last_reminder_id: None,
            last_reminder_at_ms: 0,
            pending: Vec::new(),
            next_event_id: 0,
        }
    }
}

struct Ga4Config {
    measurement_id: String,
    api_secret: String,
}

static STATE: OnceLock<Mutex<State>> = OnceLock::new();
static STATE_PATH: OnceLock<PathBuf> = OnceLock::new();
static CONFIG: OnceLock<Option<Ga4Config>> = OnceLock::new();
static WARNED: OnceLock<()> = OnceLock::new();

/// GA4 的会话超时：空闲超过 30 分钟，下一条事件就算新会话。
const SESSION_TIMEOUT: Duration = Duration::from_secs(30 * 60);

/// 进程内的会话状态。
///
/// Measurement Protocol 不会像原生 SDK 那样帮我们切分会话：以前 session_id
/// 在进程启动时固定，桌面端常驻几天也只有一个会话，会话时长被撑成几天。
/// 这里按 30 分钟空闲轮换 id，并在换会话时补一条 `session_start`。
struct SessionState {
    id: u64,
    last_event: Option<Instant>,
}

static SESSION: OnceLock<Mutex<SessionState>> = OnceLock::new();

/// 事件合批窗口：这段时间内的多条事件合成一次请求（GA4 单请求上限 25 条）。
const FLUSH_DELAY: Duration = Duration::from_secs(2);
/// 状态落盘去抖：连续事件只写一次文件，退出时用 `flush_state` 兜底。
const PERSIST_DELAY: Duration = Duration::from_millis(800);

static FLUSH_SCHEDULED: AtomicBool = AtomicBool::new(false);
static PERSIST_SCHEDULED: AtomicBool = AtomicBool::new(false);

fn state_path(app: &AppHandle) -> PathBuf {
    STATE_PATH
        .get_or_init(|| {
            let dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir());
            let _ = fs::create_dir_all(&dir);
            dir.join(STATE_FILE)
        })
        .clone()
}

fn state(app: &AppHandle) -> MutexGuard<'static, State> {
    let path = state_path(app);
    STATE
        .get_or_init(|| {
            let mut loaded = fs::read_to_string(&path)
                .ok()
                .and_then(|text| serde_json::from_str::<State>(&text).ok())
                .unwrap_or_default();
            if loaded.client_id.is_empty() {
                loaded.client_id = uuid::Uuid::new_v4().to_string();
            }
            Mutex::new(loaded)
        })
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn persist(app: &AppHandle, state: &State) {
    let path = state_path(app);
    if let Ok(text) = serde_json::to_string_pretty(state) {
        if let Err(error) = fs::write(&path, text) {
            eprintln!("[analytics] 写入本地状态失败: {error}");
        }
    }
}

fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

/// 渠道值只保留小写字母、数字、下划线和连字符，避免把安装参数原样带进上报。
fn normalize_channel(raw: &str) -> Option<String> {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || *ch == '_' || *ch == '-')
        .take(MAX_CHANNEL)
        .collect();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned.to_ascii_lowercase())
    }
}

/// 依次判定安装来源：
/// 1. 环境变量（本地调试 / 特殊分发）；
/// 2. 安装钩子写入的标记文件（winget 等带 `/CHANNEL=` 的静默安装）；
/// 3. 可执行文件位于 `WindowsApps` 下，说明是 Microsoft Store 的 MSIX 包；
/// 4. 其余都按 GitHub Release 直下处理。
fn detect_install_channel(app: &AppHandle) -> String {
    if let Ok(raw) = std::env::var("SHUI_INSTALL_CHANNEL") {
        if let Some(channel) = normalize_channel(&raw) {
            return channel;
        }
    }

    let marker = state_path(app).with_file_name(CHANNEL_FILE);
    if let Ok(raw) = fs::read_to_string(&marker) {
        if let Some(channel) = normalize_channel(&raw) {
            return channel;
        }
    }

    #[cfg(windows)]
    {
        if let Ok(exe) = std::env::current_exe() {
            if exe
                .to_string_lossy()
                .to_ascii_lowercase()
                .contains("\\windowsapps\\")
            {
                return "store".to_string();
            }
        }
    }

    // iOS 没有「安装器」概念：App Store 分发就是唯一渠道，侧载包由
    // TestFlight / Xcode 直装，统一记 testflight，避免和正式包混在一起。
    #[cfg(target_os = "ios")]
    {
        return if cfg!(debug_assertions) {
            "xcode".to_string()
        } else {
            "appstore".to_string()
        };
    }

    #[allow(unreachable_code)]
    "release".to_string()
}

/// 渠道只在首次上报时判定一次，之后固定，避免用户换安装方式后历史数据漂移。
fn ensure_install_channel(app: &AppHandle, state: &mut State) -> String {
    if let Some(channel) = &state.install_channel {
        return channel.clone();
    }
    let channel = detect_install_channel(app);
    state.install_channel = Some(channel.clone());
    channel
}

fn days_between(from: &str, to: &str) -> i64 {
    let parse = |value: &str| chrono::NaiveDate::parse_from_str(value, "%Y-%m-%d").ok();
    match (parse(from), parse(to)) {
        (Some(start), Some(end)) => (end - start).num_days().max(0) + 1,
        _ => 1,
    }
}

fn now_seconds() -> u64 {
    chrono::Local::now().timestamp_millis() as u64 / 1000
}

fn now_millis() -> u64 {
    chrono::Local::now().timestamp_millis() as u64
}

/// 距上一次活跃的天数；首次启动或日期解析失败返回 0。
fn days_away(last_active: Option<&str>, today: &str) -> i64 {
    let Some(last) = last_active else {
        return 0;
    };
    match (
        chrono::NaiveDate::parse_from_str(last, "%Y-%m-%d"),
        chrono::NaiveDate::parse_from_str(today, "%Y-%m-%d"),
    ) {
        (Ok(start), Ok(end)) => (end - start).num_days().max(0),
        _ => 0,
    }
}

fn days_away_bucket(days: i64) -> &'static str {
    if days <= 1 {
        "d1"
    } else if days <= 3 {
        "d2_3"
    } else if days <= 7 {
        "d4_7"
    } else if days <= 30 {
        "d8_30"
    } else {
        "gt_30"
    }
}

fn startup_bucket(ms: u64) -> &'static str {
    if ms <= 500 {
        "le_500"
    } else if ms <= 1500 {
        "500_1500"
    } else if ms <= 3000 {
        "1500_3000"
    } else {
        "gt_3000"
    }
}

/// 从事件参数里挑出能描述「用户流失前状态」的维度，存成一份精简快照。
/// 只保留低基数维度，避免把精确数值或时间戳写进上报。
fn state_snapshot(params: &Map<String, Value>) -> Option<String> {
    // 只留「状态」类低基数维度；app_open 自带的 active_days / install_days
    // 属于统计元数据，不能覆盖真正的权限 / 提醒健康快照。
    const KEYS: &[&str] = &[
        "notification_permission",
        "notification_granted",
        "reminder_mode",
        "reminder_gap_bucket",
        "progress_bucket",
        "goal_reached",
        "is_fullscreen",
        "is_notification",
        "goal_bucket",
        "gap_bucket",
    ];
    let mut snapshot = serde_json::Map::new();
    for key in KEYS {
        if let Some(value) = params.get(*key) {
            if let Some(sanitized) = sanitize_value(value) {
                snapshot.insert((*key).to_string(), sanitized);
            }
        }
    }
    if snapshot.is_empty() {
        return None;
    }
    serde_json::to_string(&Value::Object(snapshot)).ok()
}

fn session() -> MutexGuard<'static, SessionState> {
    SESSION
        .get_or_init(|| {
            Mutex::new(SessionState {
                id: now_seconds(),
                last_event: None,
            })
        })
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// 推进会话状态：返回 (session_id, 是否新会话, 本条事件的参与时长毫秒)。
///
/// 参与度按「距上一条事件的间隔」上报（上限 30 分钟），首个事件没有参照点，
/// 给一个保守值，避免 0 被 GA4 忽略。
fn advance_session() -> (u64, bool, u64) {
    let now = Instant::now();
    let mut session = session();
    let is_new = match session.last_event {
        None => true,
        Some(prev) => now.duration_since(prev) >= SESSION_TIMEOUT,
    };
    let engagement = match session.last_event {
        None => 1_000,
        Some(prev) => now
            .duration_since(prev)
            .as_millis()
            .min(SESSION_TIMEOUT.as_millis()) as u64,
    };
    if is_new {
        session.id = now_seconds();
    }
    session.last_event = Some(now);
    (session.id, is_new, engagement.max(1))
}

fn env_or_build(runtime: &str, build: Option<&'static str>) -> Option<String> {
    std::env::var(runtime)
        .ok()
        .filter(|value| !value.trim().is_empty())
        .or_else(|| {
            build
                .map(str::to_string)
                .filter(|value| !value.trim().is_empty())
        })
}

fn config() -> Option<&'static Ga4Config> {
    CONFIG
        .get_or_init(|| {
            let measurement_id = env_or_build(
                "SHUI_GA4_MEASUREMENT_ID",
                option_env!("SHUI_GA4_MEASUREMENT_ID"),
            );
            let api_secret =
                env_or_build("SHUI_GA4_API_SECRET", option_env!("SHUI_GA4_API_SECRET"));
            match (measurement_id, api_secret) {
                (Some(measurement_id), Some(api_secret)) => Some(Ga4Config {
                    measurement_id,
                    api_secret,
                }),
                _ => None,
            }
        })
        .as_ref()
}

fn warn_missing_config() {
    WARNED.get_or_init(|| {
        eprintln!(
            "[analytics] 未配置 SHUI_GA4_MEASUREMENT_ID / SHUI_GA4_API_SECRET，桌面端统计已跳过"
        );
    });
}

fn sanitize_name(name: &str) -> Option<String> {
    let mut cleaned: String = name
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || *ch == '_')
        .take(40)
        .collect();
    if cleaned.is_empty() {
        return None;
    }
    if !cleaned
        .chars()
        .next()
        .map(|ch| ch.is_ascii_alphabetic())
        .unwrap_or(false)
    {
        cleaned.insert(0, 'e');
    }
    Some(cleaned)
}

fn truncate(value: &str) -> String {
    value.chars().take(MAX_STRING).collect()
}

fn sanitize_value(value: &Value) -> Option<Value> {
    match value {
        Value::Null => None,
        Value::String(text) => Some(json!(truncate(text))),
        Value::Bool(_) | Value::Number(_) => Some(value.clone()),
        other => Some(json!(truncate(&other.to_string()))),
    }
}

fn bump(state: &mut State, key: &str, delta: i64) {
    let counter = state.counters.entry(key.to_string()).or_insert(0);
    *counter = (*counter + delta).max(0);
}

fn mark_goal_day(state: &mut State) {
    let today = today();
    if state.goal_day.as_deref() == Some(today.as_str()) {
        return;
    }
    state.goal_day = Some(today);
    bump(state, "goal_reached_days", 1);
}

fn string_param(params: &Map<String, Value>, key: &str) -> String {
    params
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string()
}

fn number_param(params: &Map<String, Value>, key: &str) -> i64 {
    params.get(key).and_then(Value::as_i64).unwrap_or(0)
}

fn bool_param(params: &Map<String, Value>, key: &str) -> bool {
    params.get(key).and_then(Value::as_bool).unwrap_or(false)
}

/// 写入与 Android 完全一致的用户级计数器，并合成跨端归因所需的关键事件。
///
/// 返回需要紧接着补发的合成事件（如 `user_activated` / `winback_app_open`），
/// 由调用方在释放 state 锁之后再逐个 `log_event`，避免重入死锁。
fn apply_side_effects(
    state: &mut State,
    name: &str,
    params: &Map<String, Value>,
    previous_active: Option<&str>,
) -> Vec<(String, Value)> {
    let mut extra = Vec::new();

    // 记录最近一次提醒的关联 ID：后续 30 分钟内的记水事件自动带上它，
    // 从而在 GA4 里能算「提醒 → 记水」转化率，而不用改每个调用点。
    if let Some(id) = params.get("reminder_id").and_then(Value::as_str) {
        if !id.is_empty()
            && matches!(
                name,
                "fullscreen_reminder_shown"
                    | "reminder_outcome"
                    | "notification_shown"
                    | "notification_opened"
                    | "notification_action_drink"
                    | "reminder_delivered"
            )
        {
            state.last_reminder_id = Some(id.to_string());
            state.last_reminder_at_ms = now_millis();
        }
    }

    // 定期刷新「流失前状态快照」：只在有低基数维度时覆盖，避免空快照抹掉旧值。
    if matches!(
        name,
        "permission_snapshot"
            | "setting_changed"
            | "drink_recorded"
            | "app_open"
            | "user_engagement"
    ) {
        if let Some(snapshot) = state_snapshot(params) {
            state.last_state_snapshot = Some(snapshot);
        }
    }

    match name {
        "notification_shown" => bump(state, "notif_shown_count", 1),
        "notification_opened" => bump(state, "notif_opened_count", 1),
        "notification_action_drink" => bump(state, "notif_drink_count", 1),
        "fullscreen_reminder_shown" => bump(state, "fullscreen_shown_count", 1),
        "fullscreen_drink_click" => bump(state, "fullscreen_drink_count", 1),
        "drink_recorded" => {
            // 精确毫升数只留在本机，事件里只有 amount_bucket，因此这里
            // 只按次数计数（与 Android AnalyticsTracker 的口径一致）。
            bump(state, "drink_record_count", 1);
            if string_param(params, "source") == "manual_today" {
                bump(state, "manual_drink_count", 1);
            }
            if bool_param(params, "goal_reached") {
                mark_goal_day(state);
            }
            // 首次真实记水即视为「激活」：这是 Shui 用户完成的第一件有价值的事，
            // 比单纯首开更能代表安装转化，且与 Android 侧口径一致。
            if !state.activated && bool_param(params, "is_first_today") {
                state.activated = true;
                let minutes = state
                    .first_open_at_ms
                    .map(|first| now_millis().saturating_sub(first) / 1000 / 60)
                    .unwrap_or(0);
                let mut activation = json!({
                    "activation_minutes": minutes.min(60 * 24 * 30),
                    "activation_bucket": if minutes <= 5 { "le_5" }
                        else if minutes <= 30 { "6_30" }
                        else if minutes <= 24 * 60 { "31_1440" }
                        else { "gt_1440" },
                    "source": string_param(params, "source"),
                });
                if let Some(snapshot) = &state.last_state_snapshot {
                    if let Ok(value) = serde_json::from_str::<Value>(snapshot) {
                        if let Some(map) = value.as_object() {
                            for (key, val) in map {
                                activation
                                    .as_object_mut()
                                    .map(|obj| obj.insert(key.clone(), val.clone()));
                            }
                        }
                    }
                }
                extra.push(("user_activated".to_string(), activation));
            }
        }
        "drink_goal_reached" => mark_goal_day(state),
        "guide_shown" => state.guide_status = "in_progress".to_string(),
        "guide_complete" => state.guide_status = "completed".to_string(),
        "guide_dismiss" => {
            let dismiss = number_param(params, "dismiss_count") as i64;
            let stored = *state.counters.get("guide_dismiss_count").unwrap_or(&0);
            state
                .counters
                .insert("guide_dismiss_count".to_string(), stored.max(dismiss));
            if dismiss >= 3 {
                state.guide_status = "dismissed".to_string();
            }
        }
        "app_open" => {
            let today = today();
            // 必须用调用方在 track_app_open 之前快照下来的上次活跃日：
            // 此时 state.last_active_date 已经被推进成今天，读它永远算不出沉默天数。
            let away = days_away(previous_active, &today);
            if away >= 3 {
                let mut winback = json!({ "days_away": away, "days_away_bucket": days_away_bucket(away) });
                if let Some(snapshot) = &state.last_state_snapshot {
                    if let Ok(value) = serde_json::from_str::<Value>(snapshot) {
                        if let Some(map) = value.as_object() {
                            for (key, val) in map {
                                winback
                                    .as_object_mut()
                                    .map(|obj| obj.insert(key.clone(), val.clone()));
                            }
                        }
                    }
                }
                // 流失前状态快照与沉默回归一起报，用来回答「哪类配置的人最容易走」。
                extra.push(("churn_risk_snapshot".to_string(), winback.clone()));
                extra.push(("winback_app_open".to_string(), winback));
            }
        }
        _ => {}
    }

    extra
}

/// 埋点专用的版本号，拼上系统名：`1.0.1-macos` / `1.0.1-ios` / `1.0.1-android`。
///
/// Measurement Protocol 拿不到 Firebase 内置「应用版本」维度（桌面端永远是
/// `(not set)`），版本只能靠自定义维度 `app_version` 承载。系统名拼在同一个
/// 值里，一个维度就能同时按版本和平台切分，不用再注册第二个维度。
/// iOS 走原生 SDK 后内置 appVersion 是纯版本号，但自定义维度仍需保留后缀，
/// 与 Android/桌面保持同一口径。
///
/// 只用于上报：界面、反馈诊断、更新检查仍然是纯版本号。
pub fn app_version() -> String {
    format!("{}-{}", env!("CARGO_PKG_VERSION"), std::env::consts::OS)
}

fn user_properties(state: &State) -> Value {
    let mut map = Map::new();
    for (key, value) in &state.counters {
        map.insert(key.clone(), json!({ "value": value.to_string() }));
    }
    map.insert("app_platform".to_string(), json!({ "value": PLATFORM }));
    map.insert(
        "active_days".to_string(),
        json!({ "value": state.active_days.to_string() }),
    );
    // 安装天数作为用户属性常驻：漏斗按「用了多久才买」分组时，不必只依赖
    // app_open 那一条事件带的值。
    if let Some(first) = &state.first_open_date {
        map.insert(
            "install_days".to_string(),
            json!({ "value": days_between(first, &today()).to_string() }),
        );
    }
    map.insert(
        "app_env".to_string(),
        json!({ "value": if cfg!(debug_assertions) { "debug" } else { "release" } }),
    );
    // Measurement Protocol 拿不到 Firebase 内置「应用版本」维度，把版本同时
    // 写成用户属性，至少能按「用户当前版本」切分活跃用户与留存。
    map.insert("app_version".to_string(), json!({ "value": app_version() }));
    map.insert(
        "guide_status".to_string(),
        json!({ "value": state.guide_status.clone() }),
    );
    if let Some(channel) = &state.install_channel {
        map.insert(
            "install_channel".to_string(),
            json!({ "value": channel.clone() }),
        );
    }
    Value::Object(map)
}

/// 处理 `app_open`：维护首开日期、活跃天数，并把结果带回事件参数。
///
/// 返回本次是否首次启动，供 MP 通道补发 `first_open`（Firebase SDK 会自动
/// 采，不需要补）。
fn track_app_open(state: &mut State, incoming: &mut Map<String, Value>) -> bool {
    let today = today();
    let is_first_open = state.first_open_date.is_none();
    if is_first_open {
        state.first_open_at_ms = Some(now_millis());
    }
    let first_open = state.first_open_date.clone().unwrap_or_else(|| {
        state.first_open_date = Some(today.clone());
        today.clone()
    });
    if state.last_active_date.as_deref() != Some(today.as_str()) {
        state.last_active_date = Some(today.clone());
        state.active_days += 1;
    }
    incoming.insert("active_days".to_string(), json!(state.active_days));
    incoming.insert(
        "install_days".to_string(),
        json!(days_between(&first_open, &today)),
    );
    // 渠道 → 激活漏斗需要区分「首次启动」与后续启动。
    incoming.insert("is_first_open".to_string(), json!(is_first_open));
    is_first_open
}

/// 事件公共参数。`session_id` / `engagement_time_msec` 由 `advance_session`
/// 统一计算后传入，保证同一条事件的两个值来自同一次会话推进。
fn base_params(session_id: u64, engagement_msec: u64) -> Map<String, Value> {
    let mut params = Map::new();
    params.insert("app_platform".to_string(), json!(PLATFORM));
    params.insert(
        "app_env".to_string(),
        json!(if cfg!(debug_assertions) {
            "debug"
        } else {
            "release"
        }),
    );
    params.insert("app_version".to_string(), json!(app_version()));
    params.insert("os".to_string(), json!(std::env::consts::OS));
    params.insert("session_id".to_string(), json!(session_id));
    params.insert("engagement_time_msec".to_string(), json!(engagement_msec));
    if cfg!(debug_assertions) {
        params.insert("debug_mode".to_string(), json!(1));
    }
    params
}

/// 系统区域设置里的国家码（ISO 3166-1 alpha-2），如 `zh-Hans-CN` → `CN`。
///
/// Measurement Protocol 不会用请求 IP 反查地理信息：不显式给 `user_location`
/// 或 `ip_override`，GA4 的 country 维度永远是 `(not set)`，Firebase 实时地图
/// 也不会着色。桌面端拿不到真实位置，只能取系统区域设置；只有语言没有地区
/// （如 `zh`）时返回 None，宁可缺数据也不要错标国家。
fn locale_country() -> Option<&'static str> {
    static COUNTRY: OnceLock<Option<String>> = OnceLock::new();
    COUNTRY
        .get_or_init(|| sys_locale::get_locale().and_then(|tag| country_from_tag(&tag)))
        .as_deref()
}

/// 从 BCP-47 语言标签里取地区子标签。`zh-Hans-CN`、`en_US` 都能解析，
/// `zh-Hant`（只有文字系统）这类没有地区信息的返回 None。
fn country_from_tag(tag: &str) -> Option<String> {
    tag.split(|ch: char| ch == '-' || ch == '_')
        .skip(1)
        .find(|part| part.len() == 2 && part.chars().all(|ch| ch.is_ascii_alphabetic()))
        .map(str::to_ascii_uppercase)
}

/// 把事件放进离线队列。超过上限时丢最旧的，保证状态文件不无限增长。
fn enqueue(state: &mut State, name: String, params: Value) {
    let id = state.next_event_id;
    state.next_event_id = state.next_event_id.wrapping_add(1);
    state.pending.push(PendingEvent { id, name, params });
    if state.pending.len() > MAX_PENDING {
        let excess = state.pending.len() - MAX_PENDING;
        state.pending.drain(0..excess);
    }
}

/// 批量冲队列：单次最多 25 条，成功后才从队列移除；失败保留，下次事件再试。
///
/// 以前是一条事件一个 HTTP 请求、失败只打日志，弱网或离线时数据直接丢。
/// 现在改成「落盘队列 + 批量发送 + 失败保留」，离线期间的事件会在恢复网络
/// 或下次启动后补发。
fn flush(app: &AppHandle) {
    static FLUSHING: OnceLock<AtomicBool> = OnceLock::new();
    let flushing = FLUSHING.get_or_init(|| AtomicBool::new(false));
    if flushing.swap(true, Ordering::SeqCst) {
        return;
    }

    let Some(config) = config() else {
        flushing.store(false, Ordering::SeqCst);
        return;
    };

    let (client_id, user_id, properties, batch) = {
        let state = state(app);
        if state.pending.is_empty() {
            flushing.store(false, Ordering::SeqCst);
            return;
        }
        let take = state.pending.len().min(MAX_BATCH);
        let batch: Vec<PendingEvent> = state.pending[..take].to_vec();
        (
            state.client_id.clone(),
            state.user_id.clone(),
            user_properties(&state),
            batch,
        )
    };

    let ids: Vec<u64> = batch.iter().map(|event| event.id).collect();
    let events: Vec<Value> = batch
        .iter()
        .map(|event| json!({ "name": event.name, "params": event.params }))
        .collect();
    let mut payload = json!({
        "client_id": client_id,
        "user_properties": properties,
        "events": events,
    });
    if let Some(uid) = user_id {
        payload["user_id"] = json!(uid);
    }
    // 地理信息是请求级字段：带上系统区域推导的国家码，GA4 才能按国家切分，
    // Firebase 实时地图也才会着色。取不到就不传，避免错标。
    if let Some(country) = locale_country() {
        payload["user_location"] = json!({ "country_id": country });
    }
    let url = format!(
        "{}?measurement_id={}&api_secret={}",
        COLLECT_URL, config.measurement_id, config.api_secret
    );
    let handle = app.clone();

    tauri::async_runtime::spawn(async move {
        let client = match reqwest::Client::builder()
            .timeout(Duration::from_secs(8))
            .build()
        {
            Ok(client) => client,
            Err(error) => {
                eprintln!("[analytics] 创建 HTTP 客户端失败: {error}");
                flushing.store(false, Ordering::SeqCst);
                return;
            }
        };
        let delivered = match client.post(&url).json(&payload).send().await {
            Ok(response) => response.status().is_success(),
            Err(error) => {
                // 保留队列，等下一次事件或下次启动重试。
                eprintln!("[analytics] 上报失败，队列保留待重试: {error}");
                false
            }
        };
        if delivered {
            let mut state = state(&handle);
            state.pending.retain(|event| !ids.contains(&event.id));
            persist(&handle, &state);
        }
        flushing.store(false, Ordering::SeqCst);
        // 还有积压（例如离线恢复后一次补发）就继续下一批。
        if delivered {
            flush(&handle);
        }
    });
}

/// 安排一次延时发送。
///
/// 以前每条事件入队后立刻 flush，等于一条事件一个 HTTP 请求，25 条合批
/// 形同虚设。这里把 2 秒内的事件攒成一批；发送失败仍然保留队列等下次重试。
fn schedule_flush(app: &AppHandle) {
    if FLUSH_SCHEDULED.swap(true, Ordering::SeqCst) {
        return;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FLUSH_DELAY).await;
        FLUSH_SCHEDULED.store(false, Ordering::SeqCst);
        flush(&handle);
    });
}

/// 去抖落盘：事件密集时只写一次状态文件。
fn persist_soon(app: &AppHandle) {
    if PERSIST_SCHEDULED.swap(true, Ordering::SeqCst) {
        return;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(PERSIST_DELAY).await;
        PERSIST_SCHEDULED.store(false, Ordering::SeqCst);
        let state = state(&handle);
        persist(&handle, &state);
    });
}

/// 立即把状态写盘。只用于退出：去抖窗口内的变更不能只留在内存里。
pub fn flush_state(app: &AppHandle) {
    // 没有启用过统计的端（例如 Android）不要平白创建状态文件。
    if STATE.get().is_none() {
        return;
    }
    PERSIST_SCHEDULED.store(false, Ordering::SeqCst);
    let state = state(app);
    persist(app, &state);
}

/// 上报事件。Android 侧的 `AnalyticsTracker.logEvent` 与此保持同名同参数。
pub fn log_event(app: &AppHandle, name: &str, params: Value) {
    let Some(safe_name) = sanitize_name(name) else {
        return;
    };

    // iOS 有 Firebase SDK（bundle 里有 GoogleService-Info.plist）时不需要 MP 凭据，
    // 其余平台缺配置就直接 no-op，保持原有行为。
    #[cfg(target_os = "ios")]
    let native_transport = crate::mobile::firebase_available(app);
    #[cfg(not(target_os = "ios"))]
    let native_transport = false;

    let mp_config = config();
    if !native_transport && mp_config.is_none() {
        warn_missing_config();
        return;
    }

    // iOS 原生事件先落 JSONL 队列，这里统一拖取后再走同一套口径，
    // 避免 Swift 与 Rust 各写一份事件定义（也避免 Swift→Rust→Swift 递归）。
    if safe_name == "app_open" || safe_name == "analytics_log" {
        drain_native_queue(app);
    }

    let mut state = state(app);
    if !state.enabled {
        return;
    }

    // 会话 id 与参与时长必须在同一次推进里算出来，避免两条事件各自推进状态。
    let (session_id, is_new_session, engagement_msec) = advance_session();

    let mut incoming = params.as_object().cloned().unwrap_or_default();
    let is_app_open = safe_name == "app_open";
    let previous_active = state.last_active_date.clone();
    let is_first_open = is_app_open && track_app_open(&mut state, &mut incoming);
    let extra = apply_side_effects(
        &mut state,
        &safe_name,
        &incoming,
        previous_active.as_deref(),
    );
    let install_channel = ensure_install_channel(app, &mut state);

    // 记水类事件自动带回最近 30 分钟内的 reminder_id；没有就不加，避免脏关联。
    if matches!(safe_name.as_str(), "drink_recorded" | "drink_goal_reached")
        && !incoming.contains_key("reminder_id")
        && now_millis().saturating_sub(state.last_reminder_at_ms)
            <= REMINDER_CORRELATION_WINDOW_MS
    {
        if let Some(id) = &state.last_reminder_id {
            incoming.insert("reminder_id".to_string(), json!(id));
        }
    }

    let mut daily_snapshot = None;
    if is_app_open && previous_active.as_deref() != Some(today().as_str()) {
        daily_snapshot = state.last_state_snapshot.clone();
    }

    #[cfg(target_os = "ios")]
    let properties = user_properties(&state);
    #[cfg(target_os = "ios")]
    let user_id = state.user_id.clone();

    let mut event_params = base_params(session_id, engagement_msec);
    event_params.insert("install_channel".to_string(), json!(install_channel));
    for (key, value) in incoming {
        if event_params.len() >= MAX_PARAMS {
            break;
        }
        let key: String = key
            .chars()
            .filter(|ch| ch.is_ascii_alphanumeric() || *ch == '_')
            .take(40)
            .collect();
        if key.is_empty() {
            continue;
        }
        // 平台与版本这类原生维度不允许被业务参数覆盖。
        if event_params.contains_key(&key) {
            continue;
        }
        if let Some(value) = sanitize_value(&value) {
            event_params.insert(key, value);
        }
    }

    let event_params_value = Value::Object(event_params);

    // iOS 有 Firebase SDK 时改走原生通道：会话与首开由 SDK 负责，比手工凑更准。
    #[cfg(target_os = "ios")]
    if native_transport
        && crate::mobile::firebase_log_event(app, &safe_name, &event_params_value, &properties)
    {
        drop(state);
        persist_soon(app);
        crate::mobile::firebase_set_user_id(app, user_id.as_deref());
        emit_extra_events(app, extra, daily_snapshot);
        return;
    }

    if mp_config.is_some() {
        // Measurement Protocol 不会像原生 SDK 那样自动补会话与新增，这里自己补：
        //  - 空闲超过 30 分钟后的第一条事件带一条 `session_start`；
        //  - 首次启动带一条 `first_open`，否则留存 / 新增报表对 MP 端不可用。
        let mut lifecycle = base_params(session_id, 1);
        lifecycle.insert("install_channel".to_string(), json!(install_channel));
        if is_new_session {
            enqueue(
                &mut state,
                "session_start".to_string(),
                Value::Object(lifecycle.clone()),
            );
        }
        if is_first_open {
            enqueue(
                &mut state,
                "first_open".to_string(),
                Value::Object(lifecycle),
            );
        }
        // 先落盘进离线队列，再异步批量发送：发送失败也不会丢事件。
        enqueue(&mut state, safe_name, event_params_value);
        persist_soon(app);
        drop(state);
        schedule_flush(app);
        emit_extra_events(app, extra, daily_snapshot);
    } else {
        persist_soon(app);
        drop(state);
        emit_extra_events(app, extra, daily_snapshot);
    }
}

/// 补发由主事件合成的归因事件（首次激活、沉默回归、每日健康快照）。
fn emit_extra_events(
    app: &AppHandle,
    extra: Vec<(String, Value)>,
    daily_snapshot: Option<String>,
) {
    for (name, params) in extra {
        log_event(app, &name, params);
    }
    if let Some(snapshot) = daily_snapshot {
        if let Ok(value) = serde_json::from_str::<Value>(&snapshot) {
            if let Some(obj) = value.as_object() {
                let mut params = serde_json::Map::new();
                for (key, val) in obj {
                    params.insert(key.clone(), val.clone());
                }
                log_event(app, "daily_health_snapshot", Value::Object(params));
            }
        }
    }
}

/// 水量分桶：与 Android `AnalyticsTracker.amountBucket`、JS `amountBucket` 对齐。
pub fn amount_bucket(amount: i64) -> &'static str {
    if amount <= 100 {
        "le_100"
    } else if amount <= 200 {
        "le_200"
    } else if amount <= 300 {
        "le_300"
    } else {
        "gt_300"
    }
}

/// 进度分桶：与 Android `AnalyticsTracker.progressBucket`、JS `progressBucket` 对齐。
pub fn progress_bucket(total: i64, goal: i64) -> &'static str {
    if goal <= 0 {
        return "no_goal";
    }
    let ratio = total as f64 / goal as f64;
    if ratio < 0.25 {
        "lt_25"
    } else if ratio < 0.5 {
        "25_50"
    } else if ratio < 0.75 {
        "50_75"
    } else if ratio < 1.0 {
        "75_100"
    } else {
        "100"
    }
}

/// 记水统一入口：与 Android `AnalyticsTracker.logDrink` 对齐。
///
/// 只上报分桶结果，精确毫升数与今日总量留在本机计数器里，不进 GA4。
pub fn log_drink(
    app: &AppHandle,
    source: &str,
    amount: i64,
    today_total_after: i64,
    goal: i64,
    goal_reached: bool,
    deferred: bool,
    origin: Option<&str>,
) {
    let before = (today_total_after - amount).max(0);
    let mut record = json!({
        "amount_bucket": amount_bucket(amount),
        "source": source,
        "progress_bucket": progress_bucket(today_total_after, goal),
        "goal_reached": goal_reached,
        "deferred": deferred,
        "is_first_today": before == 0 && amount > 0
    });
    if let (Some(origin), Some(obj)) = (origin, record.as_object_mut()) {
        obj.insert("origin".to_string(), json!(origin));
    }
    log_event(app, "drink_recorded", record);
    if goal_reached && goal > 0 && before < goal {
        let mut reached = json!({
            "progress_bucket": progress_bucket(today_total_after, goal),
            "source": source
        });
        if let (Some(origin), Some(obj)) = (origin, reached.as_object_mut()) {
            obj.insert("origin".to_string(), json!(origin));
        }
        log_event(app, "drink_goal_reached", reached);
    }
}

pub fn is_enabled(app: &AppHandle) -> bool {
    state(app).enabled
}

/// 开关统计。iOS 与桌面的开关都落在同一份本地状态里，口径一致。
pub fn set_enabled(app: &AppHandle, enabled: bool) {
    let mut state = state(app);
    state.enabled = enabled;
    persist(app, &state);
}

/// 设置 GA4 user_id；桌面与 iOS 的 Measurement Protocol 随每条请求携带，
/// Firebase SDK 端由 `mobile::firebase_set_user_id` 同步。
pub fn set_user_id(app: &AppHandle, user_id: Option<String>) {
    let mut state = state(app);
    let cleaned = user_id
        .map(|id| id.trim().to_string())
        .filter(|id| !id.is_empty() && id.len() <= 128);
    if state.user_id == cleaned {
        return;
    }
    state.user_id = cleaned;
    persist(app, &state);
}

/// iOS Swift 原生事件的落盘队列路径；与 `app_data_dir()` 同源，无需猜系统目录。
#[cfg(target_os = "ios")]
pub fn native_queue_path(app: &AppHandle) -> Option<String> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join(NATIVE_QUEUE_FILE).to_string_lossy().to_string())
}

/// 拖取 Swift 写入的原生事件队列。先读后删，确保哪怕解析失败也不会无限重放。
pub fn drain_native_queue(app: &AppHandle) {
    let Ok(dir) = app.path().app_data_dir() else {
        return;
    };
    let path = dir.join(NATIVE_QUEUE_FILE);
    let Ok(text) = fs::read_to_string(&path) else {
        return;
    };
    let _ = fs::remove_file(&path);
    for line in text.lines() {
        let Ok(value) = serde_json::from_str::<Value>(line.trim()) else {
            continue;
        };
        let Some(name) = value.get("name").and_then(Value::as_str) else {
            continue;
        };
        let params = value
            .get("params")
            .cloned()
            .unwrap_or_else(|| json!({}));
        log_event(app, name, params);
    }
}

/// 冷启动耗时上报（只报分桶，不把精确毫秒写进 GA4）。
pub fn log_app_startup(app: &AppHandle, elapsed: std::time::Duration) {
    log_event(
        app,
        "app_startup",
        json!({
            "startup_ms_bucket": startup_bucket(elapsed.as_millis() as u64),
            "launch_source": if cfg!(debug_assertions) { "debug" } else { "cold" },
        }),
    );
}

/// JS 异常 / 非致命错误。没有 Crashlytics 的平台（桌面、iOS）作为 GA4 事件上报。
pub fn record_exception(app: &AppHandle, message: &str, stack: &str, screen: &str) {
    eprintln!("[analytics] JS 异常 screen={screen} message={message} stack={stack}");
    if is_enabled(app) {
        log_event(
            app,
            "js_error",
            json!({
                "message": truncate(message),
                "screen": truncate(screen),
                "has_stack": !stack.is_empty()
            }),
        );
    }
}

/// 原生崩溃（Rust panic / Swift 未捕获异常）兜底上报。
pub fn record_native_crash(app: &AppHandle, message: &str, stack: &str, screen: &str) {
    eprintln!("[analytics] 原生崩溃 screen={screen} message={message} stack={stack}");
    if is_enabled(app) {
        log_event(
            app,
            "native_crash",
            json!({
                "message": truncate(message),
                "screen": truncate(screen),
                "has_stack": !stack.is_empty(),
                "fatal": true,
            }),
        );
    }
}

// 命令只在桌面注册；iOS 的 command 定义在 `mobile/ios.rs`，两边同名会撞宏。
// 共用的是下面的纯函数（log_event / record_exception / set_enabled）。

#[cfg(desktop)]
#[tauri::command]
pub async fn analytics_log(app: AppHandle, name: String, params: Option<Value>) {
    log_event(&app, &name, params.unwrap_or_else(|| json!({})));
}

#[cfg(desktop)]
#[tauri::command]
pub async fn analytics_sync_properties(_app: AppHandle) {
    // Measurement Protocol 每次请求都会带上 user_properties，无需单独同步。
}

#[cfg(desktop)]
#[tauri::command]
pub async fn analytics_is_enabled(app: AppHandle) -> bool {
    is_enabled(&app)
}

#[cfg(desktop)]
#[tauri::command]
pub async fn analytics_set_enabled(app: AppHandle, enabled: bool) {
    set_enabled(&app, enabled);
}

#[cfg(desktop)]
#[tauri::command]
pub async fn analytics_set_user_id(app: AppHandle, user_id: Option<String>) {
    set_user_id(&app, user_id);
}

/// 桌面进程启动来源：自启动（由登录项带 `--silent`）或用户手动启动。
#[cfg(desktop)]
#[tauri::command]
pub fn analytics_launch_source() -> String {
    if crate::startup::is_silent_launch(std::env::args_os()) {
        "autostart".into()
    } else {
        "icon".into()
    }
}

#[cfg(desktop)]
#[tauri::command]
pub async fn analytics_record_exception(
    app: AppHandle,
    message: Option<String>,
    stack: Option<String>,
    screen: Option<String>,
) {
    record_exception(
        &app,
        &message.unwrap_or_default(),
        &stack.unwrap_or_default(),
        &screen.unwrap_or_default(),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn country_from_tag_reads_region_subtag() {
        assert_eq!(country_from_tag("zh-Hans-CN").as_deref(), Some("CN"));
        assert_eq!(country_from_tag("en-US").as_deref(), Some("US"));
        assert_eq!(country_from_tag("en_US").as_deref(), Some("US"));
        assert_eq!(country_from_tag("sr-Latn-RS").as_deref(), Some("RS"));
        assert_eq!(country_from_tag("zh-Hant"), None);
        assert_eq!(country_from_tag("en"), None);
    }

    #[test]
    fn churn_and_startup_buckets_are_low_cardinality() {
        assert_eq!(days_away_bucket(0), "d1");
        assert_eq!(days_away_bucket(3), "d2_3");
        assert_eq!(days_away_bucket(7), "d4_7");
        assert_eq!(days_away_bucket(30), "d8_30");
        assert_eq!(days_away_bucket(120), "gt_30");
        assert_eq!(startup_bucket(300), "le_500");
        assert_eq!(startup_bucket(1000), "500_1500");
        assert_eq!(startup_bucket(2500), "1500_3000");
        assert_eq!(startup_bucket(9000), "gt_3000");
        assert_eq!(days_away(Some("2026-12-01"), "2026-12-08"), 7);
        assert_eq!(days_away(None, "2026-12-08"), 0);
    }

    #[test]
    fn state_snapshot_keeps_only_known_low_cardinality_keys() {
        let params = json!({
            "notification_permission": "granted",
            "progress_bucket": "50_75",
            "goal_ml": 2000,
            "reminder_id": "desktop-123"
        });
        let parsed: Map<String, Value> = params.as_object().unwrap().clone();
        let snapshot = state_snapshot(&parsed).unwrap();
        assert!(snapshot.contains("notification_permission"));
        assert!(snapshot.contains("progress_bucket"));
        assert!(!snapshot.contains("goal_ml"));
        assert!(!snapshot.contains("reminder_id"));
    }

    #[test]
    fn first_drink_synthesizes_user_activated_once() {
        let mut state = State::default();
        state.first_open_at_ms = Some(now_millis() - 120_000);
        let params = json!({ "is_first_today": true, "source": "manual_today" });
        let map = params.as_object().unwrap().clone();
        let extra = apply_side_effects(&mut state, "drink_recorded", &map, None);
        assert_eq!(extra.len(), 1);
        assert_eq!(extra[0].0, "user_activated");
        assert_eq!(extra[0].1["activation_bucket"], "le_5");
        assert_eq!(extra[0].1["source"], "manual_today");
        // 第二次不应该再合成
        let again = apply_side_effects(&mut state, "drink_recorded", &map, None);
        assert!(again.is_empty());
    }

    #[test]
    fn app_open_after_silence_emits_churn_snapshot_and_winback() {
        let mut state = State::default();
        // 真实流程：track_app_open 会先把 last_active_date 推进到今天，
        // 所以实现只能依赖调用方传入的「上次活跃日」，不能读已更新的 state。
        state.last_active_date = Some("2026-12-08".to_string());
        state.last_state_snapshot = Some(
            json!({ "notification_permission": "denied", "progress_bucket": "lt_25" }).to_string(),
        );
        let params = json!({ "active_days": 5, "install_days": 30 });
        let map = params.as_object().unwrap().clone();
        let extra = apply_side_effects(&mut state, "app_open", &map, Some("2026-12-01"));
        assert_eq!(extra.len(), 2);
        assert_eq!(extra[0].0, "churn_risk_snapshot");
        assert_eq!(extra[1].0, "winback_app_open");
        assert_eq!(extra[1].1["notification_permission"], "denied");
        assert_eq!(extra[1].1["progress_bucket"], "lt_25");
    }
}

