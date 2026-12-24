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
#[cfg(desktop)]
static MANUAL_PAUSED: AtomicBool = AtomicBool::new(false);

/// 系统层面不可用（锁屏、显示器关闭、会话锁定）。
#[cfg(desktop)]
static SYSTEM_INACTIVE: AtomicBool = AtomicBool::new(false);

/// 根据两个独立来源重算最终闸门。
#[cfg(desktop)]
pub fn refresh_gate() {
    let paused = MANUAL_PAUSED.load(Ordering::SeqCst);
    let inactive = SYSTEM_INACTIVE.load(Ordering::SeqCst);
    let suppressed = SYNC_SUPPRESSED.load(Ordering::SeqCst);
    IS_RUNNING.store(!paused && !inactive && !suppressed, Ordering::SeqCst);
}

/// 同步层设置/解除桌面提醒抑制。解锁与临时接管到期由前端调用。
pub fn set_sync_suppressed(suppressed: bool) {
    SYNC_SUPPRESSED.store(suppressed, Ordering::SeqCst);
    #[cfg(desktop)]
    refresh_gate();
    notify_sync_state();
}

pub fn is_sync_suppressed() -> bool {
    SYNC_SUPPRESSED.load(Ordering::SeqCst)
}

pub fn set_next_reminder_at(ms: i64) {
    SYNC_NEXT_REMINDER_AT.store(ms, Ordering::SeqCst);
}

/// 交接时继承的提醒锚点：本机接任后，下一次提醒要落在哪个绝对时刻（毫秒）。
/// 0 表示没有待处理的继承请求。
pub static PENDING_NEXT_AT: AtomicI64 = std::sync::atomic::AtomicI64::new(0);

/// 同步层交接时调用：把下一次提醒对齐到上一任承诺的那一刻。
///
/// 两端的「下次提醒」各自算：桌面用进程内的计时器，手机用账本文件。
/// 交接那一刻不把时刻传过去，新主设备会从自己的旧账本重算，两端显示的
/// 时间就分叉了。
pub fn set_next_reminder_anchor(next_at: i64) {
    PENDING_NEXT_AT.store(next_at.max(0), Ordering::SeqCst);
    notify_sync_state();
}

/// 计时线程取走待继承的锚点，换算成「已经过去多少秒」。
///
/// 只生效一次（取走即清零）。已经过去的时刻不继承：那种交接（对方早就
/// 掉线）本来就该重新走一个完整间隔，而不是立刻补一次。
pub fn take_anchor_elapsed_secs(gap_secs: u64) -> u64 {
    let next_at = PENDING_NEXT_AT.swap(0, Ordering::SeqCst);
    anchor_elapsed_secs(next_at, gap_secs, now_millis())
}

/// 当前时间的毫秒时间戳。
pub fn now_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// 把「下一杯要落在哪个绝对时刻」换算成计时器已经过去的秒数。纯函数，便于单测。
///
/// 返回 0 表示不继承：目标时刻已经过去（重新走一个完整间隔）、或者比一个
/// 间隔还远（桌面的排期模型最多只等一个间隔，接不住更远的时刻）。
fn anchor_elapsed_secs(next_at: i64, gap_secs: u64, now_ms: i64) -> u64 {
    if next_at <= 0 || gap_secs == 0 {
        return 0;
    }
    if next_at <= now_ms {
        return 0;
    }
    let delta = ((next_at - now_ms) / 1000) as u64;
    if delta >= gap_secs {
        return 0;
    }
    gap_secs - delta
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
#[cfg(desktop)]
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
#[cfg(desktop)]
pub fn pause_manually() {
    MANUAL_PAUSED.store(true, Ordering::SeqCst);
    refresh_gate();
    notify_sync_state();
}

/// 托盘「重新计时」：解除手动暂停（锁屏期间仍然不跑）。
#[cfg(desktop)]
pub fn resume_manually() {
    MANUAL_PAUSED.store(false, Ordering::SeqCst);
    refresh_gate();
    notify_sync_state();
}

/// 锁屏 / 显示器关闭等系统状态变化。
#[cfg(desktop)]
pub fn set_system_inactive(inactive: bool) {
    SYSTEM_INACTIVE.store(inactive, Ordering::SeqCst);
    refresh_gate();
    notify_sync_state();
}

/// 供桌面小组件巡检线程读取：锁屏/息屏时小窗也要跟着隐藏。
#[cfg(desktop)]
pub fn is_system_inactive() -> bool {
    SYSTEM_INACTIVE.load(Ordering::SeqCst)
}

/// 到点弹提醒时停表。这不是用户意图的暂停，所以不写 `MANUAL_PAUSED`；
/// 提醒结束后的 `reset_timer` 会按两个来源重新放行。
#[cfg(desktop)]
pub fn suspend_for_reminder() {
    IS_RUNNING.store(false, Ordering::SeqCst);
}

#[cfg(all(test, desktop))]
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

    /// 交接时继承的锚点：下一次提醒要落在上一任承诺的那一刻上。
    #[test]
    fn anchor_elapsed_lands_on_the_inherited_instant() {
        let now = 1_800_000_000_000i64;
        // 目标在 10 分钟后、间隔 20 分钟 → 计时器已经过去 10 分钟。
        assert_eq!(anchor_elapsed_secs(now + 600_000, 1200, now), 600);
        // 目标就在此刻 → 不继承（那会让本机立刻响一次）。
        assert_eq!(anchor_elapsed_secs(now, 1200, now), 0);
        // 目标已经过去 → 不继承，重新走一个完整间隔。
        assert_eq!(anchor_elapsed_secs(now - 60_000, 1200, now), 0);
        // 比一个间隔还远 → 桌面接不住更远的时刻，走自己的完整间隔。
        assert_eq!(anchor_elapsed_secs(now + 1300_000, 1200, now), 0);
        // 没有待继承的锚点。
        assert_eq!(anchor_elapsed_secs(0, 1200, now), 0);
        assert_eq!(anchor_elapsed_secs(now + 60_000, 0, now), 0);
    }

    /// 锚点只生效一次：取走即清零，避免下一轮计时又叠加一次。
    #[test]
    fn pending_anchor_is_consumed_once() {
        // 这里走真实时钟：锚点的换算本来就以「现在」为基准。
        let now = now_millis();
        PENDING_NEXT_AT.store(now + 600_000, Ordering::SeqCst);
        let first = take_anchor_elapsed_secs(1200);
        assert!(first > 0, "第一次取走应当拿到换算结果");
        let second = take_anchor_elapsed_secs(1200);
        assert_eq!(second, 0, "锚点只能生效一次");
    }
}
