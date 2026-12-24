use chrono::{Datelike, Local, NaiveTime};
use serde::Serialize;
use tauri_plugin_store::{Store, StoreExt}; // 添加这行到文件顶部

pub mod store_files {
    pub const CONFIG: &str = "config_store.json";
    pub const DRINK_HISTORY: &str = "drink_history_store.json";
}

pub mod config_store_category {
    pub const ALERT: &str = "alert";
    pub const GENERAL: &str = "general";
}

pub mod store_fields {
    pub const GAP: &str = "gap";
    pub const GOLD: &str = "gold";
    pub const WEEKDAYS: &str = "weekdays";
    pub const WHITELIST_APPS: &str = "whitelist_apps";
    pub const TIMESTART: &str = "timeStart";
    pub const TIMEEND: &str = "timeEnd";
    pub const ISCOUNTDOWN: &str = "isCountDown";
    pub const ISFULLSCREEN: &str = "isFullScreen";
    /// 灵动岛 / 锁屏实时活动（iOS 16.1+）。仅由 iOS 桥接层读取。
    pub const ISLIVEACTIVITY: &str = "isLiveActivity";
    pub const FULLSCREEN_SCOPE: &str = "fullScreenScope";
    pub const WHITELIST_BEHAVIOR: &str = "whitelistBehavior";
    pub const ISPAUSED: &str = "isPaused";
    /// 暂停的自动恢复时刻（毫秒时间戳）；0 表示「直到手动恢复」。
    pub const PAUSEDUNTIL: &str = "pausedUntil";
    /// 勿扰时段开关；开启后时段内不提醒。
    pub const QUIETENABLED: &str = "quietEnabled";
    pub const QUIETSTART: &str = "quietStart";
    pub const QUIETEND: &str = "quietEnd";
}

/// 全屏提醒铺在哪块屏上。
///
/// 多屏用户如果在副屏办公，全屏提醒会把所有屏一起遮住；这条配置只影响
/// 「铺到哪块屏」，不改变提醒是否全屏。缺省值 `All` 与历史行为一致。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ReminderScope {
    All,
    Primary,
}

impl ReminderScope {
    pub const ALL: &'static str = "all";
    pub const PRIMARY: &'static str = "primary";

    pub fn from_store_value(value: Option<&str>) -> Self {
        match value {
            Some(Self::PRIMARY) => Self::Primary,
            _ => Self::All,
        }
    }
}

/// 白名单应用处于前台时的提醒策略。
///
/// `Notify`：计时照常累加，到点只降级为系统通知，不弹全屏；
/// `Pause`：沿用旧行为，白名单期间不计时、不提醒。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum WhitelistBehavior {
    Notify,
    Pause,
}

impl WhitelistBehavior {
    pub const NOTIFY: &'static str = "notify";
    pub const PAUSE: &'static str = "pause";

    /// 缺省即「到点仅通知」：白名单只是把全屏降级成系统通知，不该顺带停掉计时。
    /// 只有用户显式选过 `pause` 的配置才按完全暂停处理。
    pub fn from_store_value(value: Option<&str>) -> Self {
        match value {
            Some(Self::PAUSE) => Self::Pause,
            _ => Self::Notify,
        }
    }
}

#[derive(Debug, Clone, Serialize)] // 添加 Serialize
pub struct AppSettingsMeta {
    pub weekdays: Vec<u64>,
    pub current_time: NaiveTime,
    pub time_start: NaiveTime,
    pub time_end: NaiveTime,
    pub today_weekday: u64,
    pub gap_minutes: u64,
}

#[derive(Debug, Clone, Serialize)] // 添加 Serialize
pub struct AppSettings {
    pub gold: u64,
    pub gap: u64,
    pub whitelist_apps: Vec<String>,
    pub today_drink_amount: u64,
    pub is_work_day: bool,
    pub is_in_time_range: bool,
    pub is_show_countdown: bool,
    /// 「暂停提醒」：前后台都要停，前台 timer 也必须遵守。
    pub is_paused: bool,
    /// 限时暂停的自动恢复时刻（毫秒时间戳）；0 表示未暂停或暂停到手动恢复。
    pub paused_until: i64,
    /// 「全屏提醒」：前台 timer 只为全屏页服务，关掉后不该继续跑——
    /// 否则它到期会写提醒账本，把后台通知也一并抑制掉。
    pub is_full_screen: bool,
    /// 「全屏提醒」铺到所有屏还是只铺主屏。
    pub full_screen_scope: ReminderScope,
    /// 白名单应用在前台时：到点仅通知，还是完全暂停。
    pub whitelist_behavior: WhitelistBehavior,
    pub meta: AppSettingsMeta,
}

pub fn get_today_string() -> String {
    let now = Local::now();
    now.format("%Y%m%d").to_string()
}

fn drink_amount_from_value(value: &serde_json::Value) -> u64 {
    value
        .as_u64()
        .or_else(|| value.get("total").and_then(|total| total.as_u64()))
        .unwrap_or(0)
}

/// 时间窗口判定：`end <= start` 表示跨夜（如 22:00–07:00），
/// 与移动端 `mobile::in_window` 的语义保持一致。
fn in_clock_window(now: NaiveTime, start: NaiveTime, end: NaiveTime) -> bool {
    if end <= start {
        now >= start || now <= end
    } else {
        now >= start && now <= end
    }
}

/// 解析 `"HH:MM"`；非法或缺失时用兜底时刻。
fn parse_clock(value: Option<&str>, fallback: NaiveTime) -> NaiveTime {
    value
        .and_then(|raw| NaiveTime::parse_from_str(raw, "%H:%M").ok())
        .unwrap_or(fallback)
}

impl AppSettings {
    pub fn is_first_open<R: tauri::Runtime>(store: &Store<R>) -> bool {
        store.is_empty()
    }

    pub fn init_store<R: tauri::Runtime>(
        store: &Store<R>,
    ) -> Result<(), Box<dyn std::error::Error>> {
        use serde_json::json;

        // 默认白名单按界面语言给：英文用户看到中文窗口标题既看不懂，
        // 也匹配不到注册表里的英文显示名。
        // 仅桌面端有应用白名单功能；移动端下 localization 模块不参与编译，
        // 白名单恒为空数组。
        #[cfg(desktop)]
        let whitelist: Vec<&str> = {
            let preference = store
                .get(crate::localization::LANGUAGE_STORE_KEY)
                .and_then(|value| value.as_str().map(str::to_string));
            match crate::localization::resolve_preference(preference.as_deref()) {
                crate::localization::Locale::Zh => {
                    vec![
                        "腾讯会议",
                        "Zoom",
                        "Google Meet",
                        "Microsoft Teams",
                        "Webex",
                    ]
                }
                // 应用显示名以注册表英文名为准，非中文语言全部同组。
                crate::localization::Locale::En
                | crate::localization::Locale::Es
                | crate::localization::Locale::Pt
                | crate::localization::Locale::Ja
                | crate::localization::Locale::De
                | crate::localization::Locale::Fr
                | crate::localization::Locale::Ko
                | crate::localization::Locale::ZhTw => {
                    vec![
                        "Tencent Meeting",
                        "Zoom",
                        "Google Meet",
                        "Microsoft Teams",
                        "Webex",
                    ]
                }
            }
        };
        #[cfg(mobile)]
        let whitelist: Vec<&str> = Vec::new();

        // 设置默认配置
        store.set(
            config_store_category::ALERT.to_string(),
            json!({
                "gap": "20",
                "gold": "1500",
                "weekdays": [0, 1, 2, 3, 4, 5, 6],
                "timeStart": "09:00",
                "timeEnd": "18:00",
                "whitelist_apps": whitelist
            }),
        );
        store.set(
            config_store_category::GENERAL.to_string(),
            json!({
                "isAutoStart": false,
                "isCountDown": true,
                "isFullScreen": true,
                "fullScreenScope": ReminderScope::ALL,
                "whitelistBehavior": WhitelistBehavior::NOTIFY,
                "quietEnabled": false,
                "quietStart": "22:00",
                "quietEnd": "07:00"
            }),
        );
        // 保存到文件
        store.save()?;

        Ok(())
    }

    pub fn load_from_store<R: tauri::Runtime>(app_handle: &tauri::AppHandle) -> AppSettings {
        let config_store = app_handle
            .store(store_files::CONFIG)
            .expect("无法获取 Store");
        let drink_history_store = app_handle
            .store(store_files::DRINK_HISTORY)
            .expect("无法获取 Store");

        // 检查是否首次打开
        if Self::is_first_open(&config_store) {
            if let Err(e) = Self::init_store(&config_store) {
                println!("初始化配置失败: {:?}", e);
            }
        }

        let alert_config = config_store
            .get(config_store_category::ALERT)
            .and_then(|v| v.as_object().cloned());

        let alert_config = alert_config.unwrap_or_default();

        let gap_minutes = alert_config
            .get(store_fields::GAP)
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(20);

        let gold = alert_config
            .get(store_fields::GOLD)
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(1000);

        let time_start = alert_config
            .get(store_fields::TIMESTART)
            .and_then(|v| v.as_str())
            .and_then(|s| NaiveTime::parse_from_str(s, "%H:%M").ok())
            .unwrap_or(NaiveTime::from_hms_opt(9, 0, 0).unwrap());

        let time_end = alert_config
            .get(store_fields::TIMEEND)
            .and_then(|v| v.as_str())
            .and_then(|s| NaiveTime::parse_from_str(s, "%H:%M").ok())
            .unwrap_or(NaiveTime::from_hms_opt(18, 0, 0).unwrap());

        let current_time = Local::now().time();
        let in_time_range = if time_end == NaiveTime::from_hms_opt(0, 0, 0).unwrap() {
            // 如果结束时间是 00:00，表示次日 0 点
            current_time >= time_start || current_time <= time_end
        } else {
            // 普通情况
            current_time >= time_start && current_time <= time_end
        };

        // 勿扰时段：与移动端同一套语义（跨夜按 end <= start 判定），
        // 落在勿扰里等同「不在提醒时段」——计时器、通知、托盘状态一起停。
        let general_config = config_store
            .get(config_store_category::GENERAL)
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_default();
        let quiet_enabled = general_config
            .get(store_fields::QUIETENABLED)
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let quiet_start = parse_clock(
            general_config
                .get(store_fields::QUIETSTART)
                .and_then(|v| v.as_str()),
            NaiveTime::from_hms_opt(22, 0, 0).unwrap(),
        );
        let quiet_end = parse_clock(
            general_config
                .get(store_fields::QUIETEND)
                .and_then(|v| v.as_str()),
            NaiveTime::from_hms_opt(7, 0, 0).unwrap(),
        );
        let in_quiet = quiet_enabled && in_clock_window(current_time, quiet_start, quiet_end);
        let is_in_time_range = in_time_range && !in_quiet;

        let weekdays = alert_config
            .get(store_fields::WEEKDAYS)
            .and_then(|v| v.as_array())
            .map(|arr| arr.iter().filter_map(|v| v.as_u64()).collect::<Vec<u64>>())
            .unwrap_or_else(|| vec![]); // 默认为空数组
                                        // 获取今天是星期几（0-6，0 表示星期天）
        let today_weekday = Local::now().weekday().num_days_from_sunday() as u64;
        let is_work_day = weekdays.contains(&today_weekday);

        let drink_amount = drink_history_store
            .get(&get_today_string())
            .map(|value| drink_amount_from_value(&value))
            .unwrap_or(0);

        let whitelist_apps = alert_config
            .get(store_fields::WHITELIST_APPS)
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str())
                    .map(|s| s.to_string())
                    .collect::<Vec<String>>()
            })
            .unwrap_or_else(|| vec![]); // 默认为空数组

        let is_show_countdown = config_store
            .get(config_store_category::GENERAL)
            .and_then(|v| v.as_object().cloned())
            .and_then(|obj| obj.get(store_fields::ISCOUNTDOWN).cloned())
            .and_then(|v| v.as_bool())
            .unwrap_or(true);

        let is_paused_raw = config_store
            .get(config_store_category::GENERAL)
            .and_then(|v| v.as_object().cloned())
            .and_then(|obj| obj.get(store_fields::ISPAUSED).cloned())
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let paused_until = config_store
            .get(config_store_category::GENERAL)
            .and_then(|v| v.as_object().cloned())
            .and_then(|obj| obj.get(store_fields::PAUSEDUNTIL).cloned())
            .and_then(|v| v.as_i64())
            .unwrap_or(0);

        // 暂停分三态（见前端 src/lib/pause.ts）：未暂停 / 限时暂停 / 直到手动恢复。
        // 这里把「限时暂停已过期」直接折算成未暂停，而不是等前端把 isPaused 写回
        // false —— 桌面端托盘、到点拉起进程的检查都不会先跑一次归一化，读时判定
        // 才能保证「暂停 1 小时」到点就真的恢复提醒。口径与 Kotlin 的
        // ReminderReceiver.isPaused 保持一致。
        let is_paused = is_paused_raw
            && (paused_until <= 0 || Local::now().timestamp_millis() < paused_until);
        // 只有生效中的限时暂停才带恢复时刻：过期/未暂停/无限期都归零，
        // 跨端 presence 与今日页据此显示「暂停 1 小时」而不是一个过期时间。
        let paused_until = if is_paused && paused_until > 0 { paused_until } else { 0 };

        // 旧版本升级上来的用户没有这个字段，默认开启全屏（与前端 store.ts 一致）。
        let is_full_screen = config_store
            .get(config_store_category::GENERAL)
            .and_then(|v| v.as_object().cloned())
            .and_then(|obj| obj.get(store_fields::ISFULLSCREEN).cloned())
            .and_then(|v| v.as_bool())
            .unwrap_or(true);

        // 旧版本没有这个字段：默认铺满所有屏，保持历史行为。
        let full_screen_scope = ReminderScope::from_store_value(
            config_store
                .get(config_store_category::GENERAL)
                .and_then(|v| v.as_object().cloned())
                .and_then(|obj| obj.get(store_fields::FULLSCREEN_SCOPE).cloned())
                .and_then(|v| v.as_str().map(str::to_string))
                .as_deref(),
        );

        let whitelist_behavior_raw = config_store
            .get(config_store_category::GENERAL)
            .and_then(|v| v.as_object().cloned())
            .and_then(|obj| obj.get(store_fields::WHITELIST_BEHAVIOR).cloned())
            .and_then(|v| v.as_str().map(str::to_string));
        let whitelist_behavior =
            WhitelistBehavior::from_store_value(whitelist_behavior_raw.as_deref());

        AppSettings {
            gold: gold,
            gap: gap_minutes * 60,
            whitelist_apps: whitelist_apps,
            today_drink_amount: drink_amount,
            is_work_day: is_work_day,
            is_in_time_range: is_in_time_range,
            is_show_countdown: is_show_countdown,
            is_paused: is_paused,
            paused_until: paused_until,
            is_full_screen: is_full_screen,
            full_screen_scope: full_screen_scope,
            whitelist_behavior: whitelist_behavior,
            meta: AppSettingsMeta {
                weekdays,
                current_time,
                time_start,
                time_end,
                today_weekday,
                gap_minutes,
            },
        }
    }

    pub fn should_run_timer(&self) -> bool {
        self.should_run_timer_after(self.today_drink_amount)
    }

    /// 达标判定用合并后的今日总量（本机 + 对端），与今日页、通知进度同一口径。
    pub fn should_run_timer_after(&self, today_total: u64) -> bool {
        !self.is_paused && self.is_work_day && self.is_in_time_range && today_total < self.gold
    }

    // 仅桌面端使用（托盘状态文案）；移动端没有托盘。
    #[cfg(desktop)]
    pub fn get_status_message(&self, today_total: u64) -> (String, String) {
        use crate::localization::{format_message, t};
        use chrono::TimeZone;
        // 同步抑制：这台电脑此刻不负责提醒。标题必须说明「由手机提醒 · HH:MM」，
        // 否则停表后标题为空、tooltip 还写着「当前不在提醒时段」，用户会以为提醒坏了。
        if crate::timer::is_sync_suppressed() {
            let at = crate::timer::remote_reminder_at();
            let time = if at > 0 {
                Local
                    .timestamp_millis_opt(at)
                    .single()
                    .map(|stamp| stamp.format("%H:%M").to_string())
                    .unwrap_or_default()
            } else {
                String::new()
            };
            return if time.is_empty() {
                let text = t("tray.phone_reminder.title_no_time").to_string();
                (text.clone(), text)
            } else {
                let text = format_message(t("tray.phone_reminder.title"), &[("time", time)]);
                (text.clone(), text)
            };
        }
        if today_total >= self.gold {
            (
                t("status.goal_reached.title").to_string(),
                t("status.goal_reached.tooltip").to_string(),
            )
        } else if self.is_paused {
            // 手动暂停与「非工作日/非工作时间」要分开说，否则用户会以为是时段问题。
            (
                t("status.paused.title").to_string(),
                t("status.paused.tooltip").to_string(),
            )
        } else if !self.is_work_day {
            (String::new(), t("status.not_workday.tooltip").to_string())
        } else {
            (String::new(), t("status.out_of_range.tooltip").to_string())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        drink_amount_from_value, AppSettings, AppSettingsMeta, ReminderScope, WhitelistBehavior,
    };
    use chrono::NaiveTime;
    use serde_json::json;

    /// 造一份「本该跑计时器」的设置，便于单个条件逐个放开验证。
    fn running_settings() -> AppSettings {
        let time = NaiveTime::from_hms_opt(10, 0, 0).unwrap();
        AppSettings {
            gold: 1500,
            gap: 1800,
            whitelist_apps: vec![],
            today_drink_amount: 200,
            is_work_day: true,
            is_in_time_range: true,
            is_show_countdown: true,
            is_paused: false,
            paused_until: 0,
            is_full_screen: true,
            full_screen_scope: ReminderScope::All,
            whitelist_behavior: WhitelistBehavior::Pause,
            meta: AppSettingsMeta {
                weekdays: vec![1, 2, 3, 4, 5],
                current_time: time,
                time_start: time,
                time_end: time,
                today_weekday: 1,
                gap_minutes: 30,
            },
        }
    }

    #[test]
    fn timer_pauses_when_user_pauses_reminders() {
        assert!(running_settings().should_run_timer());
        // 暂停提醒是前后台共用的开关，前台 timer 也必须停。
        let paused = AppSettings {
            is_paused: true,
            ..running_settings()
        };
        assert!(!paused.should_run_timer());
    }

    #[test]
    fn timer_stops_outside_work_hours_or_after_goal() {
        let off_day = AppSettings {
            is_work_day: false,
            ..running_settings()
        };
        assert!(!off_day.should_run_timer());

        let out_of_range = AppSettings {
            is_in_time_range: false,
            ..running_settings()
        };
        assert!(!out_of_range.should_run_timer());

        let goal_met = AppSettings {
            today_drink_amount: 1500,
            ..running_settings()
        };
        assert!(!goal_met.should_run_timer());
    }

    #[test]
    fn quiet_window_matches_mobile_semantics() {
        use super::{in_clock_window, parse_clock};
        let hm = |h, m| NaiveTime::from_hms_opt(h, m, 0).unwrap();
        // 同日窗口 12:00–13:30
        assert!(in_clock_window(hm(12, 0), hm(12, 0), hm(13, 30)));
        assert!(in_clock_window(hm(13, 30), hm(12, 0), hm(13, 30)));
        assert!(!in_clock_window(hm(11, 59), hm(12, 0), hm(13, 30)));
        // 跨夜窗口 22:00–07:00
        assert!(in_clock_window(hm(23, 0), hm(22, 0), hm(7, 0)));
        assert!(in_clock_window(hm(6, 59), hm(22, 0), hm(7, 0)));
        assert!(!in_clock_window(hm(7, 1), hm(22, 0), hm(7, 0)));
        assert!(!in_clock_window(hm(12, 0), hm(22, 0), hm(7, 0)));
        // 非法值回退默认
        assert_eq!(parse_clock(Some("25:99"), hm(22, 0)), hm(22, 0));
        assert_eq!(parse_clock(None, hm(7, 0)), hm(7, 0));
    }

    #[test]
    fn whitelist_behavior_defaults_to_notify_when_unset() {
        // 缺省（旧版本没有该字段 / 未知值）一律按「到点仅通知」处理。
        assert_eq!(
            WhitelistBehavior::from_store_value(None),
            WhitelistBehavior::Notify
        );
        assert_eq!(
            WhitelistBehavior::from_store_value(Some("unknown")),
            WhitelistBehavior::Notify
        );
        assert_eq!(
            WhitelistBehavior::from_store_value(Some("notify")),
            WhitelistBehavior::Notify
        );
        // 只有用户显式选过「完全暂停」才停表。
        assert_eq!(
            WhitelistBehavior::from_store_value(Some("pause")),
            WhitelistBehavior::Pause
        );
    }

    #[test]
    fn reads_legacy_numeric_drink_amount() {
        assert_eq!(drink_amount_from_value(&json!(850)), 850);
    }

    #[test]
    fn reads_structured_drink_amount() {
        assert_eq!(
            drink_amount_from_value(&json!({
                "schemaVersion": 1,
                "total": 1050,
                "goal": 1500,
                "entries": []
            })),
            1050
        );
    }

    #[test]
    fn treats_invalid_drink_amount_as_zero() {
        assert_eq!(drink_amount_from_value(&json!({ "total": "unknown" })), 0);
    }

    #[test]
    fn reminder_scope_defaults_to_all_screens() {
        // 旧版本没有这个字段：必须保持「铺满所有屏」的历史行为。
        assert_eq!(ReminderScope::from_store_value(None), ReminderScope::All);
        assert_eq!(
            ReminderScope::from_store_value(Some("unknown")),
            ReminderScope::All
        );
        assert_eq!(
            ReminderScope::from_store_value(Some(ReminderScope::PRIMARY)),
            ReminderScope::Primary
        );
        assert_eq!(
            ReminderScope::from_store_value(Some(ReminderScope::ALL)),
            ReminderScope::All
        );
    }

    #[test]
    fn status_messages_pick_the_localized_key_for_each_state() {
        use crate::localization::t;

        // 未 init 的测试环境回退中文；这里验证每个状态取到的是对应文案的 key。
        assert_eq!(
            running_settings().get_status_message(running_settings().today_drink_amount),
            (String::new(), t("status.out_of_range.tooltip").to_string())
        );
        let paused = AppSettings {
            is_paused: true,
            ..running_settings()
        };
        assert_eq!(
            paused.get_status_message(paused.today_drink_amount),
            (
                t("status.paused.title").to_string(),
                t("status.paused.tooltip").to_string()
            )
        );
        let goal_met = AppSettings {
            today_drink_amount: 1500,
            ..running_settings()
        };
        assert_eq!(
            goal_met.get_status_message(goal_met.today_drink_amount),
            (
                t("status.goal_reached.title").to_string(),
                t("status.goal_reached.tooltip").to_string()
            )
        );
        let off_day = AppSettings {
            is_work_day: false,
            ..running_settings()
        };
        assert_eq!(
            off_day.get_status_message(off_day.today_drink_amount),
            (String::new(), t("status.not_workday.tooltip").to_string())
        );
    }
}
