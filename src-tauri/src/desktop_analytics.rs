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
static SESSION_ID: OnceLock<u64> = OnceLock::new();
static CONFIG: OnceLock<Option<Ga4Config>> = OnceLock::new();
static WARNED: OnceLock<()> = OnceLock::new();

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

fn session_id() -> u64 {
    *SESSION_ID.get_or_init(|| chrono::Local::now().timestamp_millis() as u64 / 1000)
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

/// 写入与 Android 完全一致的用户级计数器。
fn apply_side_effects(state: &mut State, name: &str, params: &Map<String, Value>) {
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
        _ => {}
    }
}

fn user_properties(state: &State) -> Value {
    let mut map = Map::new();
    for (key, value) in &state.counters {
        map.insert(key.clone(), json!({ "value": value.to_string() }));
    }
    map.insert(
        "app_platform".to_string(),
        json!({ "value": PLATFORM }),
    );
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

/// 距离上一条事件过去了多久（毫秒）。
///
/// GA4 会把每条事件的 `engagement_time_msec` 累加进会话参与度。以前固定写
/// 100ms，等于把所有人的会话时长都压成同一个假值，`user_engagement` /
/// 平均会话时长全部失真。这里按「距上一条事件的间隔」上报，更接近真实。
fn engagement_time_msec() -> u64 {
    static LAST_EVENT_AT: OnceLock<Mutex<Option<Instant>>> = OnceLock::new();
    let now = Instant::now();
    let lock = LAST_EVENT_AT.get_or_init(|| Mutex::new(None));
    let mut last = lock
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let millis = match *last {
        // 首个事件没有参照点：给一个保守值，避免 0 被 GA4 忽略。
        None => 1_000,
        // 上限 30 分钟，防止长时间挂机后一条事件把参与度撑爆。
        Some(prev) => now
            .duration_since(prev)
            .as_millis()
            .min(30 * 60 * 1000) as u64,
    };
    *last = Some(now);
    millis.max(1)
}

fn base_params() -> Map<String, Value> {
    let mut params = Map::new();
    params.insert("app_platform".to_string(), json!(PLATFORM));
    params.insert(
        "app_env".to_string(),
        json!(if cfg!(debug_assertions) { "debug" } else { "release" }),
    );
    params.insert("app_version".to_string(), json!(env!("CARGO_PKG_VERSION")));
    params.insert("os".to_string(), json!(std::env::consts::OS));
    params.insert("session_id".to_string(), json!(session_id()));
    params.insert("engagement_time_msec".to_string(), json!(engagement_time_msec()));
    if cfg!(debug_assertions) {
        params.insert("debug_mode".to_string(), json!(1));
    }
    params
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

    let (client_id, properties, batch) = {
        let state = state(app);
        if state.pending.is_empty() {
            flushing.store(false, Ordering::SeqCst);
            return;
        }
        let take = state.pending.len().min(MAX_BATCH);
        let batch: Vec<PendingEvent> = state.pending[..take].to_vec();
        (state.client_id.clone(), user_properties(&state), batch)
    };

    let ids: Vec<u64> = batch.iter().map(|event| event.id).collect();
    let events: Vec<Value> = batch
        .iter()
        .map(|event| json!({ "name": event.name, "params": event.params }))
        .collect();
    let payload = json!({
        "client_id": client_id,
        "user_properties": properties,
        "events": events,
    });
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

    let mut state = state(app);
    if !state.enabled {
        return;
    }

    let mut incoming = params.as_object().cloned().unwrap_or_default();
    if safe_name == "app_open" {
        let today = today();
        let is_first_open = state.first_open_date.is_none();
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
    }
    apply_side_effects(&mut state, &safe_name, &incoming);
    let install_channel = ensure_install_channel(app, &mut state);
    #[cfg(target_os = "ios")]
    let properties = user_properties(&state);

    let mut event_params = base_params();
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
        persist(app, &state);
        return;
    }

    if mp_config.is_some() {
        // 先落盘进离线队列，再异步批量发送：发送失败也不会丢事件。
        enqueue(&mut state, safe_name, event_params_value);
        persist(app, &state);
        drop(state);
        flush(app);
    } else {
        persist(app, &state);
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
) {
    let before = (today_total_after - amount).max(0);
    log_event(
        app,
        "drink_recorded",
        json!({
            "amount_bucket": amount_bucket(amount),
            "source": source,
            "progress_bucket": progress_bucket(today_total_after, goal),
            "goal_reached": goal_reached,
            "deferred": deferred,
            "is_first_today": before == 0 && amount > 0
        }),
    );
    if goal_reached && goal > 0 && before < goal {
        log_event(
            app,
            "drink_goal_reached",
            json!({
                "progress_bucket": progress_bucket(today_total_after, goal),
                "source": source
            }),
        );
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
