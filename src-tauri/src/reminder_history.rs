use crate::reminder_session::{ClosedSession, Outcome};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use tauri::Listener;
use tauri_plugin_store::StoreExt;

const STORE: &str = "reminder_history_store.json";

#[derive(Default, Serialize, Deserialize, Clone)]
#[serde(default, rename_all = "camelCase")]
struct HourCounts {
    completed: u64,
    confirmed: u64,
    skipped: u64,
    timed_out: u64,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct DaySummary {
    completed: u64,
    confirmed: u64,
    skipped: u64,
    timed_out: u64,
    display_seconds: u64,
    /// 按提醒开始小时聚合的结果，键为两位小时 `"00"`–`"23"`。
    /// 旧版本没有该字段，反序列化时为空表，统计侧据此判断是否具备小时级样本。
    hours: BTreeMap<String, HourCounts>,
}

impl DaySummary {
    fn record(&mut self, outcome: Outcome, seconds: u64, hour: u32) {
        self.completed += 1;
        match outcome {
            Outcome::Confirmed => self.confirmed += 1,
            Outcome::Skipped => self.skipped += 1,
            Outcome::TimedOut => self.timed_out += 1,
        }
        self.display_seconds += seconds.min(30);

        let entry = self.hours.entry(format!("{:02}", hour % 24)).or_default();
        entry.completed += 1;
        match outcome {
            Outcome::Confirmed => entry.confirmed += 1,
            Outcome::Skipped => entry.skipped += 1,
            Outcome::TimedOut => entry.timed_out += 1,
        }
    }
}

pub fn init(app: &tauri::AppHandle) {
    let handle = app.clone();
    app.listen("reminder-session-closed", move |event| {
        let result = (|| -> Result<(), String> {
            let session: ClosedSession =
                serde_json::from_str(event.payload()).map_err(|e| e.to_string())?;
            let store = handle.store(STORE).map_err(|e| e.to_string())?;
            let previous = store.get(&session.day);
            let mut day: DaySummary = previous
                .clone()
                .map(serde_json::from_value)
                .transpose()
                .map_err(|e| e.to_string())?
                .unwrap_or_default();
            day.record(session.outcome, session.display_seconds, session.hour);
            store.set(
                &session.day,
                serde_json::to_value(day).map_err(|e| e.to_string())?,
            );
            if let Err(error) = store.save() {
                match previous {
                    Some(value) => store.set(&session.day, value),
                    None => {
                        store.delete(&session.day);
                    }
                }
                return Err(error.to_string());
            }
            Ok(())
        })();
        if let Err(error) = result {
            eprintln!("保存提醒统计失败: {error}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outcomes_accumulate_and_roundtrip() {
        let mut day = DaySummary::default();
        day.record(Outcome::Confirmed, 12, 14);
        day.record(Outcome::Skipped, 3, 14);
        day.record(Outcome::TimedOut, 30, 15);
        let restored: DaySummary =
            serde_json::from_value(serde_json::to_value(day).unwrap()).unwrap();
        assert_eq!(
            (
                restored.completed,
                restored.confirmed,
                restored.skipped,
                restored.timed_out
            ),
            (3, 1, 1, 1)
        );
        assert_eq!(restored.display_seconds, 45);
    }

    #[test]
    fn hourly_buckets_accumulate_per_hour() {
        let mut day = DaySummary::default();
        day.record(Outcome::Confirmed, 10, 14);
        day.record(Outcome::Skipped, 10, 14);
        day.record(Outcome::TimedOut, 10, 14);
        day.record(Outcome::Confirmed, 10, 9);

        let restored: DaySummary =
            serde_json::from_value(serde_json::to_value(day).unwrap()).unwrap();
        let afternoon = restored.hours.get("14").expect("14 点槽存在");
        assert_eq!(
            (
                afternoon.completed,
                afternoon.confirmed,
                afternoon.skipped,
                afternoon.timed_out
            ),
            (3, 1, 1, 1)
        );
        let morning = restored.hours.get("09").expect("09 点槽存在");
        assert_eq!((morning.completed, morning.confirmed), (1, 1));
        assert_eq!(restored.hours.len(), 2);
    }

    #[test]
    fn legacy_day_without_hours_still_deserializes() {
        let legacy = serde_json::json!({
            "completed": 4,
            "confirmed": 2,
            "skipped": 1,
            "timedOut": 1,
            "displaySeconds": 30
        });
        let restored: DaySummary = serde_json::from_value(legacy).unwrap();
        assert_eq!(restored.completed, 4);
        assert!(restored.hours.is_empty());
    }

    #[test]
    fn suspended_time_is_capped() {
        let mut day = DaySummary::default();
        day.record(Outcome::TimedOut, 7200, 3);
        assert_eq!(day.display_seconds, 30);
    }
}
