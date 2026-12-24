//! Shared reminder lifecycle; consumers may observe closed sessions without
//! depending on either the drink-recording or statistics feature.
use chrono::{Local, Timelike};
use serde::{Deserialize, Serialize};
use std::{
    sync::{Mutex, MutexGuard},
    time::Instant,
};
use tauri::{AppHandle, Emitter};

use crate::localization::t;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    Confirmed,
    Skipped,
    TimedOut,
}

struct Session {
    id: String,
    day: String,
    /// 会话开始时的本地小时（0–23），供统计页按 2 小时槽分析提醒结果。
    hour: u32,
    started: Instant,
    confirmed: bool,
    /// 正在写饮水记录。写入期间不允许结束会话，否则会出现「数据已写入、
    /// 结果却按超时/跳过结算」或窗口先收起再被庆祝层重新打开。
    saving: bool,
    /// 写入期间收到的关闭请求（超时、Esc、跳过），等写入结束后统一收尾。
    pending_close: Option<Outcome>,
}

#[derive(Default)]
struct Tracker {
    active: Option<Session>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClosedSession {
    pub day: String,
    pub outcome: Outcome,
    pub display_seconds: u64,
    /// 开始提醒的本地小时；旧版本事件没有该字段，反序列化时回退为 0。
    #[serde(default)]
    pub hour: u32,
}

impl Tracker {
    fn begin(&mut self) -> bool {
        if self.active.is_some() {
            return false;
        }
        self.active = Some(Session {
            id: format!(
                "{}-{}",
                std::process::id(),
                Local::now().timestamp_nanos_opt().unwrap_or_default()
            ),
            day: Local::now().format("%Y%m%d").to_string(),
            hour: Local::now().hour(),
            started: Instant::now(),
            confirmed: false,
            saving: false,
            pending_close: None,
        });
        true
    }

    fn finish(&mut self, expected: Option<&str>, outcome: Outcome) -> Option<ClosedSession> {
        let session = self.active.as_ref()?;
        if expected.is_some_and(|id| id != session.id) {
            return None;
        }
        let session = self.active.take()?;
        Some(ClosedSession {
            day: session.day,
            outcome: if session.confirmed {
                Outcome::Confirmed
            } else {
                outcome
            },
            display_seconds: session.started.elapsed().as_secs().min(30),
            hour: session.hour,
        })
    }
}

static TRACKER: Mutex<Tracker> = Mutex::new(Tracker { active: None });

/// 会话状态是提醒窗口能否关闭的唯一依据，任何一次 panic 导致的锁中毒都不能
/// 让后续关闭逻辑永久失效，因此统一从中毒状态里恢复。
fn tracker() -> MutexGuard<'static, Tracker> {
    TRACKER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn begin() -> bool {
    tracker().begin()
}

pub fn current_id() -> Option<String> {
    tracker().active.as_ref().map(|session| session.id.clone())
}

pub fn is_active() -> bool {
    tracker().active.is_some()
}

/// 开始一次写饮水记录：只校验会话并打上「保存中」标记，真正的磁盘写入
/// 在锁外执行，避免慢 IO 阻塞超时关闭或污染全局会话锁。
pub fn begin_save(id: &str) -> Result<(), String> {
    let mut tracker = tracker();
    let session = tracker
        .active
        .as_mut()
        .filter(|session| session.id == id)
        .ok_or(t("err.reminder_session_ended"))?;
    if session.saving {
        return Err(t("err.reminder_save_busy").to_string());
    }
    session.saving = true;
    Ok(())
}

/// 结束一次写饮水记录。若写入期间已经收到关闭请求（超时/Esc/跳过），
/// 在这里统一结束会话并隐藏窗口，避免出现没有任何关闭触发源的僵尸窗口。
pub fn end_save(app: &AppHandle, id: &str, success: bool) -> Option<ClosedSession> {
    let closed = {
        let mut tracker = tracker();
        let Some(session) = tracker.active.as_mut().filter(|session| session.id == id) else {
            return None;
        };
        session.saving = false;
        if success {
            session.confirmed = true;
        }
        let pending = session.pending_close.take();
        pending.and_then(|outcome| tracker.finish(Some(id), outcome))
    };

    let Some(closed) = closed else {
        return None;
    };
    finish_side_effects(app, &closed);

    #[cfg(desktop)]
    {
        crate::commands::cancel_reminder_countdown();
        crate::commands::reset_timer();
        if closed.outcome == Outcome::TimedOut {
            // 与 commands.rs 同一口径：只记 reminder_outcome，避免双算。
            crate::desktop_analytics::log_event(
                app,
                "reminder_outcome",
                serde_json::json!({ "outcome": "timedOut", "trigger": "desktop" }),
            );
        }
    }
    #[cfg(mobile)]
    crate::mobile::reset_timer(app.clone());

    Some(closed)
}

fn finish_side_effects(app: &AppHandle, closed: &ClosedSession) {
    // Never hold TRACKER while calling native window/shortcut APIs: these can
    // wait on the UI thread, which can itself be handling a session command.
    crate::core::window::hide_reminder_windows(app);
    #[cfg(target_os = "macos")]
    crate::commands::unregister_escape_shortcut(app);
    let _ = app.emit("reminder_already_hidden", ());
    let _ = app.emit("reminder-session-closed", closed.clone());
}

pub fn close(app: &AppHandle, expected: Option<&str>, outcome: Outcome) -> bool {
    let closed = {
        let mut tracker = tracker();
        let Some(session) = tracker.active.as_mut() else {
            return false;
        };
        if expected.is_some_and(|id| id != session.id) {
            return false;
        }
        if session.saving {
            // 写入期间不能结束会话：先记住关闭意图，等 end_save 统一收尾。
            if session.pending_close.is_none() {
                session.pending_close = Some(outcome);
            }
            return false;
        }
        tracker.finish(expected, outcome)
    };

    let Some(closed) = closed else {
        return false;
    };
    finish_side_effects(app, &closed);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multiple_monitors_share_one_session_and_close_once() {
        let mut tracker = Tracker::default();
        assert!(tracker.begin());
        assert!(!tracker.begin());
        assert!(tracker.finish(None, Outcome::Skipped).is_some());
        assert!(tracker.finish(None, Outcome::Skipped).is_none());
    }

    #[test]
    fn stale_close_does_not_end_a_new_session() {
        let mut tracker = Tracker::default();
        tracker.begin();
        assert!(tracker
            .finish(Some("old-session"), Outcome::TimedOut)
            .is_none());
        assert!(tracker.active.is_some());
    }

    #[test]
    fn saved_drink_wins_over_timeout_and_keeps_start_day() {
        let mut tracker = Tracker::default();
        tracker.begin();
        let session = tracker.active.as_mut().unwrap();
        session.confirmed = true;
        session.day = "20261022".into();
        session.started -= std::time::Duration::from_secs(7200);
        let closed = tracker.finish(None, Outcome::TimedOut).unwrap();
        assert_eq!(closed.outcome, Outcome::Confirmed);
        assert_eq!(closed.day, "20261022");
        assert_eq!(closed.display_seconds, 30);
    }
}

#[tauri::command]
pub fn get_reminder_session() -> Option<String> {
    current_id()
}

#[tauri::command]
pub async fn record_reminder_drink(
    app_handle: AppHandle,
    amount: u64,
    session: String,
) -> Result<crate::drink_store::Receipt, String> {
    begin_save(&session)?;
    let saved = crate::drink_store::save_drink(&app_handle, amount, &format!("reminder:{session}"));
    let _closed = end_save(&app_handle, &session, saved.is_ok());
    #[allow(unused_mut)]
    let mut receipt = saved?;
    // 全屏提醒里点「喝一杯」也是一次水量更新，同样重置下一杯时间。
    #[cfg(mobile)]
    if receipt.added {
        receipt.next_at = crate::mobile::reanchor_after_drink(&app_handle);
    }
    Ok(receipt)
}
