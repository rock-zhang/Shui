use parking_lot::Mutex;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Instant;
use tauri::Emitter;

lazy_static::lazy_static! {
    pub static ref TIMER_STATE: Arc<Mutex<Instant>> = Arc::new(Mutex::new(Instant::now()));
    pub static ref IS_RUNNING: Arc<AtomicBool> = Arc::new(AtomicBool::new(true));
}

/// 桌面失去主设备身份时的同步闸门：停表且不 emit timer-complete，防双响。
/// 和锁屏、手动暂停并列为第三个独立暂停来源。
pub static SYNC_SUPPRESSED: AtomicBool = AtomicBool::new(false);

/// 桌面下一次提醒的毫秒时间戳（由 run_timer 写入），供 presence 上报给另一台设备。
pub static SYNC_NEXT_REMINDER_AT: AtomicI64 = std::sync::atomic::AtomicI64::new(0);

/// 另一台设备（主设备）承诺的下一次提醒时间，由同步层写入。
/// 桌面被抑制时托盘不显示本地倒计时，改显示这个时间 + 负责设备。
pub static SYNC_REMOTE_REMINDER_AT: AtomicI64 = std::sync::atomic::AtomicI64::new(0);

static APP_HANDLE: OnceLock<tauri::AppHandle> = OnceLock::new();

pub fn bind_app_handle(app: tauri::AppHandle) {
    let _ = APP_HANDLE.set(app);
}

/// 锁屏 / 暂停 / 同步身份变化通知前端立即上报 presence，不等 15 分钟保活心跳。
pub fn notify_sync_state() {
    if let Some(app) = APP_HANDLE.get() {
        let _ = app.emit("shui:sync-state-changed", ());
    }
}

/// 用户在托盘里主动点的「暂停计时」。和锁屏是两条独立的暂停来源：
/// 锁屏只该临时停表，解锁要恢复；手动暂停必须一直保持到用户重新计时。
/// Android 的计时由原生闹钟驱动，用不上这套闸门。
#[cfg(not(target_os = "android"))]
static MANUAL_PAUSED: AtomicBool = AtomicBool::new(false);

/// 系统层面不可用（锁屏、显示器关闭、会话锁定）。
#[cfg(not(target_os = "android"))]
static SYSTEM_INACTIVE: AtomicBool = AtomicBool::new(false);

/// 根据两个独立来源重算最终闸门。
#[cfg(not(target_os = "android"))]
pub fn refresh_gate() {
    let paused = MANUAL_PAUSED.load(Ordering::SeqCst);
    let inactive = SYSTEM_INACTIVE.load(Ordering::SeqCst);
    let suppressed = SYNC_SUPPRESSED.load(Ordering::SeqCst);
    IS_RUNNING.store(!paused && !inactive && !suppressed, Ordering::SeqCst);
}

/// 同步层设置/解除桌面提醒抑制。解锁与临时接管到期由前端调用。
pub fn set_sync_suppressed(suppressed: bool) {
    SYNC_SUPPRESSED.store(suppressed, Ordering::SeqCst);
    #[cfg(not(target_os = "android"))]
    refresh_gate();
    notify_sync_state();
}

pub fn is_sync_suppressed() -> bool {
    SYNC_SUPPRESSED.load(Ordering::SeqCst)
}

pub fn set_next_reminder_at(ms: i64) {
    SYNC_NEXT_REMINDER_AT.store(ms, Ordering::SeqCst);
}

pub fn next_reminder_at() -> i64 {
    SYNC_NEXT_REMINDER_AT.load(Ordering::SeqCst)
}

/// 同步层写入/清空「另一台设备负责的下一次提醒」，0 表示未知。
pub fn set_remote_reminder_at(ms: i64) {
    SYNC_REMOTE_REMINDER_AT.store(ms, Ordering::SeqCst);
}

pub fn remote_reminder_at() -> i64 {
    SYNC_REMOTE_REMINDER_AT.load(Ordering::SeqCst)
}

/// 桌面当前可用性：锁屏 / 手动暂停任一为真即不可用。
///
/// 同步抑制（SYNC_SUPPRESSED）不算不可用：它是「让出主设备」的结果而不是原因，
/// 上报成不可用会让 desiredPrimary 在手机接管到期后仍选手机（桌面既被认为
/// 不可用，心跳又因非主设备停写而过期），「2 小时接管」就变成永久接管。
/// 抑制只通过 refresh_gate 停本地计时，不影响 presence 上报的可用性。
#[cfg(not(target_os = "android"))]
pub fn desktop_availability() -> (bool, &'static str) {
    if SYSTEM_INACTIVE.load(Ordering::SeqCst) {
        (false, "locked")
    } else if MANUAL_PAUSED.load(Ordering::SeqCst) {
        (false, "manual_pause")
    } else {
        (true, "active")
    }
}

/// 托盘「暂停计时」：手动暂停，直到用户点「重新计时」。
#[cfg(not(target_os = "android"))]
pub fn pause_manually() {
    MANUAL_PAUSED.store(true, Ordering::SeqCst);
    refresh_gate();
    notify_sync_state();
}

/// 托盘「重新计时」：解除手动暂停（锁屏期间仍然不跑）。
#[cfg(not(target_os = "android"))]
pub fn resume_manually() {
    MANUAL_PAUSED.store(false, Ordering::SeqCst);
    refresh_gate();
    notify_sync_state();
}

/// 锁屏 / 显示器关闭等系统状态变化。
#[cfg(not(target_os = "android"))]
pub fn set_system_inactive(inactive: bool) {
    SYSTEM_INACTIVE.store(inactive, Ordering::SeqCst);
    refresh_gate();
    notify_sync_state();
}

/// 供桌面小组件巡检线程读取：锁屏/息屏时小窗也要跟着隐藏。
#[cfg(not(target_os = "android"))]
pub fn is_system_inactive() -> bool {
    SYSTEM_INACTIVE.load(Ordering::SeqCst)
}

/// 到点弹提醒时停表。这不是用户意图的暂停，所以不写 `MANUAL_PAUSED`；
/// 提醒结束后的 `reset_timer` 会按两个来源重新放行。
#[cfg(not(target_os = "android"))]
pub fn suspend_for_reminder() {
    IS_RUNNING.store(false, Ordering::SeqCst);
}

#[cfg(all(test, not(target_os = "android")))]
mod tests {
    use super::*;

    /// 两个来源共用一个全局闸门，放在同一个测试里顺序验证，避免并行互相干扰。
    #[test]
    fn manual_pause_and_lock_are_independent() {
        set_sync_suppressed(false);
        resume_manually();
        set_system_inactive(false);
        assert!(IS_RUNNING.load(Ordering::SeqCst));

        // 手动暂停后锁屏、解锁，暂停不能被解锁顺手解除。
        pause_manually();
        set_system_inactive(true);
        set_system_inactive(false);
        assert!(!IS_RUNNING.load(Ordering::SeqCst), "手动暂停必须保持");

        // 锁屏期间点「重新计时」，要等解锁后才真正恢复。
        resume_manually();
        set_system_inactive(true);
        assert!(!IS_RUNNING.load(Ordering::SeqCst), "锁屏期间不能恢复计时");

        set_system_inactive(false);
        assert!(IS_RUNNING.load(Ordering::SeqCst));

        // 同步抑制独立生效，且手动暂停 / 锁屏恢复后仍保持抑制。
        set_sync_suppressed(true);
        assert!(!IS_RUNNING.load(Ordering::SeqCst), "非主设备必须停表");
        resume_manually();
        assert!(!IS_RUNNING.load(Ordering::SeqCst), "暂停恢复不能越过同步抑制");
        // 抑制中的桌面必须上报「可用」：接管到期后 desiredPrimary 靠它把
        // 提醒交回电脑；报成不可用会让手机永久占住提醒。
        let (available, reason) = desktop_availability();
        assert!(available, "同步抑制不能算设备不可用");
        assert_eq!(reason, "active");
        set_sync_suppressed(false);
        assert!(IS_RUNNING.load(Ordering::SeqCst), "恢复主设备后放行");
    }
}
