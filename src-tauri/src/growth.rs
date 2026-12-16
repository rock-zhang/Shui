//! 徽章墙：10 枚徽章由饮水账本实时派生。
//!
//! 全部由饮水账本实时派生，**不存快照**：改目标、补签、跨端合并账本之后
//! 重新算一遍就对齐，不会出现「徽章和账本两套账」。落盘的只有两样去重标记
//! （徽章解锁日期、已看过的徽章），写在 `growth_store.json`。
//!
//! 规则只做正反馈，不设失败态：徽章解锁即永久，未解锁的也照常给出进度，
//! 作为下一步目标。不设等级、XP 与每日任务（2026-12-16 去掉）。

use chrono::{DateTime, Local, NaiveDate, Timelike};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use tauri_plugin_store::StoreExt;

const GROWTH_STORE: &str = "growth_store.json";
const UNLOCKED_KEY: &str = "unlockedBadges";
const SEEN_BADGES_KEY: &str = "seenBadges";
/// 是否做过首次基线 ack：老用户升级后历史账本能一次解锁多枚徽章，
/// 首读静默补一次基线，之后才弹解锁提示。
const BASELINE_KEY: &str = "baselineAck";

/// 「分散补水」徽章要求的时段数。
const SPREAD_PERIODS: u32 = 3;
/// 早间徽章的截止小时（不含）。
const MORNING_HOUR: u32 = 7;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum BadgeKind {
    /// 历史最长连续达标天数。
    Streak,
    /// 累计饮水量（升）。
    Volume,
    /// 单日最多杯数。
    Cups,
    /// 早于 07:00 的第一杯（布尔徽章，目标 1）。
    Morning,
    /// 单日覆盖 3 个时段（布尔徽章，目标 1）。
    Periods,
}

impl BadgeKind {
    fn as_str(self) -> &'static str {
        match self {
            BadgeKind::Streak => "streak",
            BadgeKind::Volume => "volume",
            BadgeKind::Cups => "cups",
            BadgeKind::Morning => "morning",
            BadgeKind::Periods => "periods",
        }
    }
}

struct BadgeSpec {
    id: &'static str,
    /// 徽章名统一英文（和称号同一条决定），需求文案由前端按 kind + target 拼。
    name: &'static str,
    kind: BadgeKind,
    target: u64,
}

/// 首批 10 枚。加徽章只改这张表：进度、解锁、墙上的顺序都跟着它走。
const BADGES: [BadgeSpec; 10] = [
    BadgeSpec { id: "streak7", name: "Seven Ember", kind: BadgeKind::Streak, target: 7 },
    BadgeSpec { id: "streak30", name: "Thirty Crest", kind: BadgeKind::Streak, target: 30 },
    BadgeSpec { id: "streak100", name: "Hundred Crown", kind: BadgeKind::Streak, target: 100 },
    BadgeSpec { id: "streak365", name: "Year Diamond", kind: BadgeKind::Streak, target: 365 },
    BadgeSpec { id: "volume100", name: "Hundred Litres", kind: BadgeKind::Volume, target: 100 },
    BadgeSpec { id: "volume500", name: "Half Kilotonne", kind: BadgeKind::Volume, target: 500 },
    BadgeSpec { id: "volume1000", name: "Kilolitre Club", kind: BadgeKind::Volume, target: 1000 },
    BadgeSpec { id: "cups8", name: "Eight Cups", kind: BadgeKind::Cups, target: 8 },
    BadgeSpec { id: "morning", name: "First Light", kind: BadgeKind::Morning, target: 1 },
    BadgeSpec { id: "periods", name: "Full Spectrum", kind: BadgeKind::Periods, target: 1 },
];

/// 单日账本：总量 + 每笔记录的本地小时。
///
/// 旧格式（只有总量、没有明细）拿不到时间，`hours` 为空，杯数按 1 杯计，
/// 这样老用户升级后不会凭空解锁早晨 / 时段徽章。
#[derive(Debug, Clone, Default)]
pub(crate) struct DayLog {
    pub(crate) total: u64,
    pub(crate) hours: Vec<u32>,
}

impl DayLog {
    fn cups(&self) -> u32 {
        if self.hours.is_empty() {
            u32::from(self.total > 0)
        } else {
            self.hours.len() as u32
        }
    }

    /// 覆盖了几个时段：凌晨 0-5、上午 6-11、下午 12-17、晚间 18-23。
    fn periods(&self) -> u32 {
        let buckets: BTreeSet<u32> = self.hours.iter().map(|hour| period_of(*hour)).collect();
        buckets.len() as u32
    }

    fn morning(&self) -> bool {
        self.hours.iter().any(|hour| *hour < MORNING_HOUR)
    }
}

fn period_of(hour: u32) -> u32 {
    match hour {
        0..=5 => 0,
        6..=11 => 1,
        12..=17 => 2,
        _ => 3,
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Badge {
    pub(crate) id: &'static str,
    pub(crate) name: &'static str,
    pub(crate) kind: &'static str,
    pub(crate) target: u64,
    pub(crate) progress: u64,
    pub(crate) unlocked: bool,
    /// `YYYY-MM-DD`，首次观察到解锁那天（未解锁为 null）。
    pub(crate) unlocked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GrowthProfile {
    pub(crate) badges: Vec<Badge>,
    pub(crate) unlocked_badges: u32,
    pub(crate) total_badges: u32,
    pub(crate) total_liters: u64,
    pub(crate) active_days: u32,
    pub(crate) streak_current: u32,
    pub(crate) streak_best: u32,
    /// 有未看过的新徽章 id（首读恒为空，避免老用户升级即弹一串提示）。
    pub(crate) new_badges: Vec<String>,
    /// 是否做过首次基线 ack；false 时前端静默补一次基线，不弹历史徽章。
    pub(crate) baseline_seen: bool,
}

/// 账本条目 → 每日账本。只认 `YYYYMMDD` 键，数字与对象两种旧格式都兼容。
pub(crate) fn parse_days(entries: Vec<(String, Value)>) -> BTreeMap<NaiveDate, DayLog> {
    entries
        .into_iter()
        .filter_map(|(key, value)| {
            let date = NaiveDate::parse_from_str(&key, "%Y%m%d").ok()?;
            if let Some(total) = value.as_u64() {
                return Some((date, DayLog { total, hours: Vec::new() }));
            }
            // total 可能是数字，也可能是旧版本写成的字符串。
            let Some(total) = value.get("total").and_then(|total| {
                total
                    .as_u64()
                    .or_else(|| total.as_str().and_then(|text| text.parse().ok()))
            }) else {
                return None;
            };
            let hours = value
                .get("entries")
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|entry| {
                            let stamp = entry.get("timestamp").and_then(Value::as_str)?;
                            let parsed = DateTime::parse_from_rfc3339(stamp).ok()?;
                            Some(parsed.with_timezone(&Local).hour())
                        })
                        .collect()
                })
                .unwrap_or_default();
            Some((date, DayLog { total, hours }))
        })
        .collect()
}

/// 纯计算，便于单测覆盖徽章进度、解锁与首读口径。
pub(crate) fn compute(
    days: &BTreeMap<NaiveDate, DayLog>,
    makeups: &BTreeSet<NaiveDate>,
    today: NaiveDate,
    goal: u64,
    unlocked: &BTreeMap<String, String>,
    seen_badges: &BTreeSet<String>,
    baseline_seen: bool,
) -> GrowthProfile {
    let totals: BTreeMap<NaiveDate, u64> = days
        .iter()
        .map(|(date, log)| (*date, log.total))
        .collect();
    // 连续天数只信 streak 那一套口径：补签算达标、今日未达标不算断连。
    let streak = crate::streak::compute(&totals, makeups, today, goal, 0);

    let mut total_ml: u64 = 0;
    let mut active_days: u32 = 0;
    let mut max_cups: u32 = 0;
    let mut any_morning = false;
    let mut any_spread = false;

    for log in days.values() {
        total_ml = total_ml.saturating_add(log.total);
        if log.total > 0 || !log.hours.is_empty() {
            active_days += 1;
        }
        max_cups = max_cups.max(log.cups());
        any_morning |= log.morning();
        any_spread |= log.periods() >= SPREAD_PERIODS;
    }
    // 只有补签、当天没留下任何记录的日期也算活跃天。
    for date in makeups {
        if !days.contains_key(date) {
            active_days += 1;
        }
    }

    let total_liters = total_ml / 1000;
    let badges: Vec<Badge> = BADGES
        .iter()
        .map(|spec| {
            let progress = match spec.kind {
                BadgeKind::Streak => u64::from(streak.best),
                BadgeKind::Volume => total_liters,
                BadgeKind::Cups => u64::from(max_cups),
                BadgeKind::Morning => u64::from(any_morning),
                BadgeKind::Periods => u64::from(any_spread),
            };
            let unlocked_now = spec.target > 0 && progress >= spec.target;
            Badge {
                id: spec.id,
                name: spec.name,
                kind: spec.kind.as_str(),
                target: spec.target,
                progress,
                unlocked: unlocked_now,
                unlocked_at: if unlocked_now {
                    unlocked.get(spec.id).cloned()
                } else {
                    None
                },
            }
        })
        .collect();

    let unlocked_badges = badges.iter().filter(|badge| badge.unlocked).count() as u32;
    // 首次读取（还没 ack 过基线）不报「新徽章」：老用户第一次打开这个版本，
    // 历史账本能一次解锁七八枚，全弹一遍就变成噪音。前端照常 ack，之后才提醒。
    let new_badges = if baseline_seen {
        badges
            .iter()
            .filter(|badge| badge.unlocked && !seen_badges.contains(badge.id))
            .map(|badge| badge.id.to_string())
            .collect()
    } else {
        Vec::new()
    };

    GrowthProfile {
        badges,
        unlocked_badges,
        total_badges: BADGES.len() as u32,
        total_liters,
        active_days,
        streak_current: streak.current,
        streak_best: streak.best,
        new_badges,
        baseline_seen,
    }
}

fn read_unlocked(app: &tauri::AppHandle) -> BTreeMap<String, String> {
    app.store(GROWTH_STORE)
        .ok()
        .and_then(|store| store.get(UNLOCKED_KEY))
        .and_then(|value| value.as_object().cloned())
        .map(|map| {
            map.into_iter()
                .filter_map(|(id, date)| Some((id, date.as_str()?.to_string())))
                .collect()
        })
        .unwrap_or_default()
}

fn read_baseline_seen(app: &tauri::AppHandle) -> bool {
    app.store(GROWTH_STORE)
        .ok()
        .and_then(|store| store.get(BASELINE_KEY))
        .and_then(|value| value.as_bool())
        .unwrap_or(false)
}

fn read_seen_badges(app: &tauri::AppHandle) -> BTreeSet<String> {
    app.store(GROWTH_STORE)
        .ok()
        .and_then(|store| store.get(SEEN_BADGES_KEY))
        .and_then(|value| value.as_array().cloned())
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// 首次观察到解锁时补写日期：之后即使账本被修（撤销记录）也不会丢解锁时间。
/// 返回是否真的写入了新日期，调用方据此决定要不要重算一遍拿 unlockedAt。
fn persist_unlocked(app: &tauri::AppHandle, profile: &GrowthProfile) -> Result<bool, String> {
    let existing = read_unlocked(app);
    let today = Local::now().date_naive().to_string();
    let mut changed = false;
    let mut next = existing.clone();
    for badge in &profile.badges {
        if badge.unlocked && !next.contains_key(badge.id) {
            next.insert(badge.id.to_string(), today.clone());
            changed = true;
        }
    }
    if !changed {
        return Ok(false);
    }
    let store = app.store(GROWTH_STORE).map_err(|error| error.to_string())?;
    let map: serde_json::Map<String, Value> = next
        .into_iter()
        .map(|(id, date)| (id, Value::from(date)))
        .collect();
    store.set(UNLOCKED_KEY, Value::Object(map));
    store.save().map_err(|error| error.to_string())?;
    Ok(true)
}

fn snapshot(app: &tauri::AppHandle) -> Result<GrowthProfile, String> {
    let goal = crate::drink_store::goal_amount(app);
    let days = {
        let store = app
            .store("drink_history_store.json")
            .map_err(|error| error.to_string())?;
        parse_days(store.entries())
    };
    let makeups = crate::streak::read_makeups(app);
    let today = Local::now().date_naive();
    let profile = compute(
        &days,
        &makeups,
        today,
        goal,
        &read_unlocked(app),
        &read_seen_badges(app),
        read_baseline_seen(app),
    );
    // 只在新记下解锁日期时重算一次，让返回的 unlockedAt 带上刚写的日期；
    // 平时读到已解锁徽章不该为此多算一遍。
    if !persist_unlocked(app, &profile)? {
        return Ok(profile);
    }
    Ok(compute(
        &days,
        &makeups,
        today,
        goal,
        &read_unlocked(app),
        &read_seen_badges(app),
        read_baseline_seen(app),
    ))
}

/// 徽章墙：徽章进度、解锁日期与累计统计，一次读全。
#[tauri::command]
pub fn get_growth_profile(app: tauri::AppHandle) -> Result<GrowthProfile, String> {
    snapshot(&app)
}

/// 标记「已看过」的徽章，只影响庆祝去重，不影响任何数值。
#[tauri::command]
pub fn ack_growth(app: tauri::AppHandle, badges: Vec<String>) -> Result<(), String> {
    let store = app.store(GROWTH_STORE).map_err(|error| error.to_string())?;
    store.set(BASELINE_KEY, Value::from(true));
    let mut seen = read_seen_badges(&app);
    let before = seen.len();
    seen.extend(badges.into_iter().filter(|id| !id.is_empty()));
    if seen.len() != before {
        store.set(
            SEEN_BADGES_KEY,
            Value::Array(seen.iter().map(|id| Value::from(id.as_str())).collect()),
        );
    }
    store.save().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(year: i32, month: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(year, month, day).unwrap()
    }

    fn log(total: u64, hours: &[u32]) -> DayLog {
        DayLog {
            total,
            hours: hours.to_vec(),
        }
    }

    fn profile_of(
        days: &BTreeMap<NaiveDate, DayLog>,
        today: NaiveDate,
        goal: u64,
    ) -> GrowthProfile {
        compute(
            days,
            &BTreeSet::new(),
            today,
            goal,
            &BTreeMap::new(),
            &BTreeSet::new(),
            true,
        )
    }

    #[test]
    fn legacy_totals_do_not_unlock_timing_badges() {
        // 旧格式没有明细：按 1 杯算，早上/时段徽章不凭空解锁。
        let legacy = log(1200, &[]);
        assert_eq!(legacy.cups(), 1);
        assert_eq!(legacy.periods(), 0);
        assert!(!legacy.morning());
    }

    #[test]
    fn badges_track_progress_and_unlock() {
        let today = day(2026, 3, 10);
        let days = BTreeMap::from([
            (today, log(2000, &[6, 13, 20, 21, 22, 23, 23, 23])),
            (day(2026, 3, 9), log(1200, &[8])),
        ]);
        let profile = profile_of(&days, today, 1000);
        let badge = |id: &str| profile.badges.iter().find(|item| item.id == id).unwrap();

        // 连续 2 天：7 天徽章还在路上，进度可见。
        assert!(!badge("streak7").unlocked);
        assert_eq!(badge("streak7").progress, 2);
        // 累计 3.2 L：100 L 徽章连零头都不够。
        assert_eq!(profile.total_liters, 3);
        assert_eq!(badge("volume100").progress, 3);
        // 单日 8 杯 + 三个时段 + 早晨第一杯。
        assert!(badge("cups8").unlocked);
        assert!(badge("morning").unlocked);
        assert!(badge("periods").unlocked);
        assert_eq!(profile.unlocked_badges, 3);
        assert_eq!(profile.total_badges, 10);
    }

    #[test]
    fn streak_badges_use_best_streak() {
        let today = day(2026, 3, 31);
        let days: BTreeMap<_, _> = (0..31)
            .map(|offset| {
                let date = today.checked_sub_days(chrono::Days::new(offset)).unwrap();
                (date, log(1500, &[7, 13, 20]))
            })
            .collect();
        let profile = profile_of(&days, today, 1000);
        assert_eq!(profile.streak_best, 31);
        let badge = |id: &str| profile.badges.iter().find(|item| item.id == id).unwrap();
        assert!(badge("streak7").unlocked);
        assert!(badge("streak30").unlocked);
        assert!(!badge("streak100").unlocked);
        // 31 个活跃天。
        assert_eq!(profile.active_days, 31);
    }

    #[test]
    fn makeup_day_counts_as_active_day() {
        let today = day(2026, 3, 3);
        let mut makeups = BTreeSet::new();
        makeups.insert(day(2026, 3, 2));
        let days = BTreeMap::from([(today, log(1000, &[8]))]);
        let profile = compute(
            &days,
            &makeups,
            today,
            1000,
            &BTreeMap::new(),
            &BTreeSet::new(),
            true,
        );
        assert_eq!(profile.active_days, 2);
    }

    #[test]
    fn first_read_never_reports_celebrations() {
        let today = day(2026, 3, 10);
        let days: BTreeMap<_, _> = (0..10)
            .map(|offset| {
                (
                    today.checked_sub_days(chrono::Days::new(offset)).unwrap(),
                    log(1500, &[7, 13, 20]),
                )
            })
            .collect();
        // 未 ack 基线：老用户第一次打开，徽章不该弹。
        let profile = compute(
            &days,
            &BTreeSet::new(),
            today,
            1000,
            &BTreeMap::new(),
            &BTreeSet::new(),
            false,
        );
        assert!(profile.new_badges.is_empty());
        assert!(profile.unlocked_badges >= 2);

        // 已经看过基线之后，再解锁才提醒；看过的徽章不重复报。
        let seen: BTreeSet<String> = ["streak7"].iter().map(|id| id.to_string()).collect();
        let next = compute(
            &days,
            &BTreeSet::new(),
            today,
            1000,
            &BTreeMap::new(),
            &seen,
            true,
        );
        assert!(!next.new_badges.iter().any(|id| id == "streak7"));
        assert!(next.new_badges.iter().any(|id| id != "streak7"));
    }

    #[test]
    fn empty_ledger_has_no_badges() {
        let profile = profile_of(&BTreeMap::new(), day(2026, 3, 10), 1000);
        assert_eq!(profile.unlocked_badges, 0);
        assert_eq!(profile.total_badges, 10);
        assert_eq!(profile.total_liters, 0);
        assert_eq!(profile.active_days, 0);
        assert!(profile.badges.iter().all(|badge| !badge.unlocked));
        assert!(profile.new_badges.is_empty());
    }
}
