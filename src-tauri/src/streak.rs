//! 连续达标天数与里程碑。
//!
//! 账本格式在 `drink_store.rs`，这里只消费「日期键 → 当日总量」，不直接写饮水数据。
//! 规则：
//! - 当日总量 >= 每日目标即为达标；
//! - 今日尚未达标不算断连，从昨天开始回溯；
//! - 里程碑取 7 / 30 / 100 中不超过当前连续天数、且尚未庆祝过的最大值。

use chrono::{Datelike, Days, Local, NaiveDate};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use tauri_plugin_store::StoreExt;

pub(crate) const MILESTONES: [u32; 3] = [7, 30, 100];
const STREAK_STORE: &str = "streak_store.json";
const CELEBRATED_KEY: &str = "celebrated";
const MAKEUP_KEY: &str = "makeups";
/// 每个自然月可用的补签卡张数。
const MAKEUP_PER_MONTH: u32 = 1;
/// 补签窗口：不含今天的最近 3 天。
const MAKEUP_WINDOW_DAYS: u32 = 3;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StreakInfo {
    pub(crate) current: u32,
    pub(crate) best: u32,
    pub(crate) today_completed: bool,
    /// 需要弹一次庆祝的里程碑；0 表示没有新的里程碑。
    pub(crate) milestone: u32,
    /// 本月剩余补签卡张数。
    pub(crate) cards_left: u32,
    /// 本月已用于补签的日期（`YYYY-MM-DD`）。
    pub(crate) makeups: Vec<String>,
    /// 最近 3 天内可补签的日期，最近的排在最前。
    pub(crate) candidates: Vec<MakeupCandidate>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MakeupCandidate {
    /// `YYYY-MM-DD`。
    pub(crate) date: String,
    pub(crate) total: u64,
    pub(crate) missing: u64,
    /// 补上这天之后会变成的连续天数。
    pub(crate) resulting_current: u32,
}

/// 单日是否算达标：喝够目标，或被补签过。补签不写饮水量，只改判定。
fn is_completed(
    totals: &BTreeMap<NaiveDate, u64>,
    makeups: &BTreeSet<NaiveDate>,
    date: &NaiveDate,
    goal: u64,
) -> bool {
    goal > 0
        && (makeups.contains(date) || totals.get(date).is_some_and(|total| *total >= goal))
}

/// 从今天（今日未达标则从昨天）往前回溯连续达标天数。
fn current_run(
    totals: &BTreeMap<NaiveDate, u64>,
    makeups: &BTreeSet<NaiveDate>,
    today: NaiveDate,
    goal: u64,
) -> u32 {
    let mut cursor = if is_completed(totals, makeups, &today, goal) {
        Some(today)
    } else {
        today.checked_sub_days(Days::new(1))
    };
    let mut current = 0;
    while let Some(date) = cursor {
        if !is_completed(totals, makeups, &date, goal) {
            break;
        }
        current += 1;
        cursor = date.checked_sub_days(Days::new(1));
    }
    current
}

/// 本月剩余补签卡：每月固定额度减去本月已用张数。
fn cards_left(makeups: &BTreeSet<NaiveDate>, today: NaiveDate) -> u32 {
    let used = makeups
        .iter()
        .filter(|date| date.year() == today.year() && date.month() == today.month())
        .count() as u32;
    MAKEUP_PER_MONTH.saturating_sub(used)
}

/// 最近 3 天里没达标、且补上之后确实能接出一段连续（≥2 天）的日期。
///
/// 「能接上」是硬条件：全新安装的用户账本为空，前几天自然都算没达标，
/// 若不加这条，首页会挂出「补签昨天 → 连续 1 天」这种毫无意义的卡。
/// 同理，断点补不回来（补完仍是 1 天或与不补持平）也不给候选——
/// 每月只有 1 张卡，不该引着用户花在接不上的日子上。
fn makeup_candidates(
    totals: &BTreeMap<NaiveDate, u64>,
    makeups: &BTreeSet<NaiveDate>,
    today: NaiveDate,
    goal: u64,
    current: u32,
) -> Vec<MakeupCandidate> {
    if goal == 0 {
        return Vec::new();
    }
    // 账本里最早的一天之前不算断连：那是还没开始用 app 的日子。
    let first_recorded = totals.keys().next().copied();
    let mut candidates = Vec::new();
    for offset in 1..=u64::from(MAKEUP_WINDOW_DAYS) {
        let Some(date) = today.checked_sub_days(Days::new(offset)) else {
            continue;
        };
        if first_recorded.is_some_and(|first| date < first) {
            continue;
        }
        if is_completed(totals, makeups, &date, goal) {
            continue;
        }
        let total = totals.get(&date).copied().unwrap_or(0);
        let mut planned = makeups.clone();
        planned.insert(date);
        let resulting_current = current_run(totals, &planned, today, goal);
        if resulting_current < 2 || resulting_current <= current {
            continue;
        }
        candidates.push(MakeupCandidate {
            date: date.to_string(),
            total,
            missing: goal.saturating_sub(total),
            resulting_current,
        });
    }
    candidates
}

/// 从账本条目提取「日期 → 当日总量」。只认 `YYYYMMDD` 键，数字与对象两种旧格式都兼容。
pub(crate) fn totals_from_entries(entries: Vec<(String, Value)>) -> BTreeMap<NaiveDate, u64> {
    entries
        .into_iter()
        .filter_map(|(key, value)| {
            let date = NaiveDate::parse_from_str(&key, "%Y%m%d").ok()?;
            let total = value
                .as_u64()
                .or_else(|| value.get("total").and_then(Value::as_u64))?;
            Some((date, total))
        })
        .collect()
}

/// 纯计算，便于单测覆盖跨月、缺日与里程碑选值。
pub(crate) fn compute(
    totals: &BTreeMap<NaiveDate, u64>,
    makeups: &BTreeSet<NaiveDate>,
    today: NaiveDate,
    goal: u64,
    celebrated: u32,
) -> StreakInfo {
    let today_completed = is_completed(totals, makeups, &today, goal);
    let current = current_run(totals, makeups, today, goal);

    // 最长纪录按「达标日 + 补签日」合并后的连续段算。
    let mut days: BTreeSet<NaiveDate> = totals
        .iter()
        .filter(|(_, total)| goal > 0 && **total >= goal)
        .map(|(date, _)| *date)
        .collect();
    if goal > 0 {
        days.extend(makeups.iter().copied());
    }
    let mut best = 0;
    let mut run = 0;
    let mut previous: Option<NaiveDate> = None;
    for date in days {
        run = match previous {
            Some(prev) if prev.checked_add_days(Days::new(1)) == Some(date) => run + 1,
            _ => 1,
        };
        best = best.max(run);
        previous = Some(date);
    }

    let milestone = MILESTONES
        .iter()
        .rev()
        .copied()
        .find(|days| *days <= current && *days > celebrated)
        .unwrap_or(0);

    StreakInfo {
        current,
        best,
        today_completed,
        milestone,
        cards_left: cards_left(makeups, today),
        makeups: makeups.iter().map(|date| date.to_string()).collect(),
        candidates: makeup_candidates(totals, makeups, today, goal, current),
    }
}

fn read_celebrated(app: &tauri::AppHandle) -> u32 {
    app.store(STREAK_STORE)
        .ok()
        .and_then(|store| store.get(CELEBRATED_KEY))
        .and_then(|value| value.as_u64())
        .filter(|value| *value <= u32::MAX as u64)
        .map(|value| value as u32)
        .unwrap_or(0)
}

/// 读补签记录。growth 也用它判定「补签日算达标」，口径必须与这里一致。
pub(crate) fn read_makeups(app: &tauri::AppHandle) -> BTreeSet<NaiveDate> {
    app.store(STREAK_STORE)
        .ok()
        .and_then(|store| store.get(MAKEUP_KEY))
        .and_then(|value| value.as_array().cloned())
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .filter_map(|text| NaiveDate::parse_from_str(text, "%Y-%m-%d").ok())
                .collect()
        })
        .unwrap_or_default()
}

fn write_makeups(app: &tauri::AppHandle, makeups: &BTreeSet<NaiveDate>) -> Result<(), String> {
    let store = app.store(STREAK_STORE).map_err(|error| error.to_string())?;
    let list = makeups
        .iter()
        .map(|date| Value::from(date.to_string()))
        .collect();
    store.set(MAKEUP_KEY, Value::Array(list));
    store.save().map_err(|error| error.to_string())
}

/// 读账本 + 补签记录，算出当前 streak。命令与补签共用，避免两处口径不一致。
fn snapshot(app: &tauri::AppHandle) -> Result<StreakInfo, String> {
    let goal = crate::drink_store::goal_amount(app);
    let totals = {
        let store = app
            .store("drink_history_store.json")
            .map_err(|error| error.to_string())?;
        totals_from_entries(store.entries())
    };
    // 只关心今天与历史，未来日期即使有数据也不参与回溯；best 仍按全量算。
    let today = Local::now().date_naive();
    Ok(compute(&totals, &read_makeups(app), today, goal, read_celebrated(app)))
}

#[tauri::command]
pub fn get_streak(app: tauri::AppHandle) -> Result<StreakInfo, String> {
    snapshot(&app)
}

/// 用一张补签卡把窗口内的某天记为达标。只写补签记录，不动饮水量与统计。
#[tauri::command]
pub fn ack_makeup(app: tauri::AppHandle, date: String) -> Result<StreakInfo, String> {
    let target = NaiveDate::parse_from_str(&date, "%Y-%m-%d").map_err(|_| "invalid_date".to_string())?;
    let today = Local::now().date_naive();
    let earliest = today
        .checked_sub_days(Days::new(u64::from(MAKEUP_WINDOW_DAYS)))
        .unwrap_or(today);
    if target >= today || target < earliest {
        return Err("out_of_window".into());
    }

    let goal = crate::drink_store::goal_amount(&app);
    let totals = {
        let store = app
            .store("drink_history_store.json")
            .map_err(|error| error.to_string())?;
        totals_from_entries(store.entries())
    };

    let mut makeups = read_makeups(&app);
    // 重复补同一天视为成功，避免重复点击报错。
    if makeups.contains(&target) {
        return Ok(compute(&totals, &makeups, today, goal, read_celebrated(&app)));
    }
    if is_completed(&totals, &makeups, &target, goal) {
        return Err("already_completed".into());
    }
    if cards_left(&makeups, today) == 0 {
        return Err("no_cards_left".into());
    }

    makeups.insert(target);
    write_makeups(&app, &makeups)?;
    Ok(compute(&totals, &makeups, today, goal, read_celebrated(&app)))
}

/// 记录已庆祝的里程碑。传 0 表示当前断连，允许下次重新达成时再次庆祝。
#[tauri::command]
pub fn ack_streak(app: tauri::AppHandle, days: u32) -> Result<(), String> {
    let next = if days == 0 {
        0
    } else {
        read_celebrated(&app).max(days)
    };
    let store = app.store(STREAK_STORE).map_err(|error| error.to_string())?;
    store.set(CELEBRATED_KEY, Value::from(next));
    store.save().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(year: i32, month: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(year, month, day).unwrap()
    }

    fn totals(pairs: &[(NaiveDate, u64)]) -> BTreeMap<NaiveDate, u64> {
        pairs.iter().copied().collect()
    }

    #[test]
    fn counts_across_month_boundary() {
        let today = day(2026, 3, 2);
        let data = totals(&[
            (day(2026, 2, 27), 1200),
            (day(2026, 2, 28), 1200),
            (day(2026, 3, 1), 1200),
            (today, 1200),
        ]);
        let info = compute(&data, &BTreeSet::new(), today, 1000, 0);
        assert_eq!(info.current, 4);
        assert_eq!(info.best, 4);
        assert!(info.today_completed);
        assert_eq!(info.milestone, 0);
    }

    #[test]
    fn missing_day_breaks_streak() {
        let today = day(2026, 3, 3);
        // 3 月 1 日缺失，只能算 2 天。
        let data = totals(&[
            (day(2026, 2, 28), 1100),
            (day(2026, 3, 2), 1100),
            (today, 1100),
        ]);
        assert_eq!(compute(&data, &BTreeSet::new(), today, 1000, 0).current, 2);
    }

    #[test]
    fn today_not_completed_keeps_yesterdays_streak() {
        let today = day(2026, 3, 3);
        let data = totals(&[
            (day(2026, 3, 1), 1000),
            (day(2026, 3, 2), 1500),
            (today, 200),
        ]);
        let info = compute(&data, &BTreeSet::new(), today, 1000, 0);
        assert_eq!(info.current, 2);
        assert!(!info.today_completed);
        assert_eq!(info.best, 2);
    }

    #[test]
    fn yesterday_missing_means_only_today_counts() {
        let today = day(2026, 3, 3);
        // 今天达标、昨天缺失：连续只能算今天 1 天。
        let completed_today = totals(&[(today, 1500)]);
        let info = compute(&completed_today, &BTreeSet::new(), today, 1000, 0);
        assert_eq!(info.current, 1);
        assert!(info.today_completed);

        // 今天还没达标、昨天也缺失：连续为 0。
        let in_progress = totals(&[(today, 200)]);
        let info = compute(&in_progress, &BTreeSet::new(), today, 1000, 0);
        assert_eq!(info.current, 0);
        assert!(!info.today_completed);
    }

    #[test]
    fn milestone_picks_largest_uncelebrated() {
        let today = day(2026, 3, 31);
        let data: BTreeMap<_, _> = (0..31)
            .map(|offset| {
                let date = today.checked_sub_days(Days::new(offset)).unwrap();
                (date, 1500)
            })
            .collect();
        assert_eq!(compute(&data, &BTreeSet::new(), today, 1000, 0).milestone, 30);
        assert_eq!(compute(&data, &BTreeSet::new(), today, 1000, 7).milestone, 30);
        assert_eq!(compute(&data, &BTreeSet::new(), today, 1000, 30).milestone, 0);
        assert_eq!(compute(&data, &BTreeSet::new(), today, 1000, 100).milestone, 0);
    }

    #[test]
    fn zero_goal_never_completes() {
        let today = day(2026, 3, 3);
        let data = totals(&[(today, 5000)]);
        let info = compute(&data, &BTreeSet::new(), today, 0, 0);
        assert_eq!(info.current, 0);
        assert_eq!(info.best, 0);
        assert!(!info.today_completed);
    }

    #[test]
    fn makeup_fills_the_gap_in_streak() {
        let today = day(2026, 3, 3);
        // 3 月 2 日没达标，补签前只能算今天 1 天。
        let data = totals(&[(day(2026, 3, 1), 1500), (today, 1500)]);
        assert_eq!(compute(&data, &BTreeSet::new(), today, 1000, 0).current, 1);

        let makeups: BTreeSet<_> = [day(2026, 3, 2)].into_iter().collect();
        let info = compute(&data, &makeups, today, 1000, 0);
        assert_eq!(info.current, 3);
        assert_eq!(info.best, 3);
        assert_eq!(info.makeups, vec!["2026-03-02".to_string()]);
        assert_eq!(info.cards_left, 0);
    }

    #[test]
    fn cards_left_counts_only_current_month() {
        let today = day(2026, 3, 3);
        let data = totals(&[]);
        let last_month: BTreeSet<_> = [day(2026, 2, 20)].into_iter().collect();
        assert_eq!(compute(&data, &last_month, today, 1000, 0).cards_left, 1);

        let this_month: BTreeSet<_> = [day(2026, 3, 1)].into_iter().collect();
        assert_eq!(compute(&data, &this_month, today, 1000, 0).cards_left, 0);
    }

    #[test]
    fn candidates_stay_inside_three_day_window() {
        let today = day(2026, 3, 10);
        let data = totals(&[
            (day(2026, 3, 9), 1200), // 已达标，不进候选
            (day(2026, 3, 8), 300),
            (day(2026, 3, 6), 0), // 超出 3 天窗口
        ]);
        let candidates = compute(&data, &BTreeSet::new(), today, 1000, 0).candidates;
        let dates: Vec<_> = candidates.iter().map(|item| item.date.as_str()).collect();
        // 3/7 补上也只接到 1 天（3/8 仍然空着），按「必须接得上」过滤掉。
        assert_eq!(dates, vec!["2026-03-08"]);
        assert_eq!(candidates[0].total, 300);
        assert_eq!(candidates[0].missing, 700);
        assert_eq!(candidates[0].resulting_current, 2);
    }

    #[test]
    fn fresh_install_shows_no_makeup_card() {
        // 全新安装：账本为空，前三天「都没达标」是事实，但不构成断连。
        let today = day(2026, 3, 10);
        let info = compute(&totals(&[]), &BTreeSet::new(), today, 1000, 0);
        assert_eq!(info.current, 0);
        assert!(info.candidates.is_empty());
        assert_eq!(info.cards_left, 1);
    }

    #[test]
    fn unconnectable_gap_yields_no_candidate() {
        // 唯一达标的一天在窗口外，窗口内补哪一天都接不出连续段。
        let today = day(2026, 3, 10);
        let data = totals(&[(day(2026, 3, 6), 1200)]);
        assert!(compute(&data, &BTreeSet::new(), today, 1000, 0)
            .candidates
            .is_empty());
    }

    #[test]
    fn candidate_must_extend_an_existing_run() {
        // 3 月 9 日断了，今天补上昨天能接成 3 天，这才是该提示的那一刻。
        let today = day(2026, 3, 10);
        let data = totals(&[(day(2026, 3, 8), 1200), (today, 1200)]);
        let info = compute(&data, &BTreeSet::new(), today, 1000, 0);
        assert_eq!(info.current, 1);
        let dates: Vec<_> = info.candidates.iter().map(|item| item.date.as_str()).collect();
        assert_eq!(dates, vec!["2026-03-09"]);
        assert_eq!(info.candidates[0].resulting_current, 3);
    }

    #[test]
    fn no_makeup_before_first_recorded_day() {
        // 今天刚装、今天刚喝：昨天之前还没开始用，不该被提示补签。
        let today = day(2026, 3, 10);
        let data = totals(&[(today, 1200)]);
        assert!(compute(&data, &BTreeSet::new(), today, 1000, 0)
            .candidates
            .is_empty());
    }
}
