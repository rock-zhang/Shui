//! 桌面优雅退出。
//!
//! 桌面负责提醒时如果直接退出，房间里的 `primaryDevice` 还指着它、presence
//! 也冻结在最后一次心跳上：手机要么等 18 分钟不可达阈值才敢接手，要么整段
//! 时间两端都不响。退出前给前端一个短窗口把「本机不可用」心跳写进 Firestore，
//! 手机就能立刻接管。
//!
//! 只协调桌面。移动端由系统冻结/杀进程，没有「主动退出交还提醒」这条路径。

use std::sync::atomic::{AtomicU8, Ordering};
#[cfg(desktop)]
use tauri::Emitter;

const IDLE: u8 = 0;
const PREPARING: u8 = 1;
const READY: u8 = 2;

/// 前端最长有多少时间把心跳写进 Firestore。到点照常退出：同步卡住不能
/// 变成「App 关不掉」。
pub const EXIT_WAIT: std::time::Duration = std::time::Duration::from_millis(2000);

#[derive(Debug)]
pub struct ExitState {
    value: AtomicU8,
}

impl ExitState {
    pub const fn new() -> Self {
        Self {
            value: AtomicU8::new(IDLE),
        }
    }

    /// 首次退出请求返回 true；并发的重复请求返回 false，避免广播多次事件。
    pub fn claim_prepare(&self) -> bool {
        self.value
            .compare_exchange(IDLE, PREPARING, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    }

    /// 走到「可以真正退出」这一步。只有第一次调用返回 true：前端回执和
    /// 超时兜底可能同时到达，不能各自调一次 `app.exit()`。
    pub fn finish_ready(&self) -> bool {
        self.value.swap(READY, Ordering::AcqRel) != READY
    }

    pub fn is_ready(&self) -> bool {
        self.value.load(Ordering::Acquire) == READY
    }
}

impl Default for ExitState {
    fn default() -> Self {
        Self::new()
    }
}

static EXIT_STATE: ExitState = ExitState::new();

/// 本次退出是否已经走到「可以真退」：真正的 ExitRequested 到来时据此放行。
#[cfg(desktop)]
pub fn is_ready() -> bool {
    EXIT_STATE.is_ready()
}

/// 拦到系统/托盘的退出请求后调用：广播给前端，并挂超时兜底。
#[cfg(desktop)]
pub fn begin_exit(app: &tauri::AppHandle) {
    if !EXIT_STATE.claim_prepare() {
        return;
    }
    let handle = app.clone();
    // 前端没监听（未配对/未加载同步层）时 emit 不会报错，最坏走超时兜底。
    let _ = app.emit("shui:prepare-exit", ());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(EXIT_WAIT).await;
        if EXIT_STATE.finish_ready() {
            eprintln!("[shui] graceful exit timed out; forcing quit");
            handle.exit(0);
        }
    });
}

/// 前端确认心跳已落盘（或确认无需写）后调用。
#[cfg(desktop)]
pub fn exit_ready(app: &tauri::AppHandle) {
    if EXIT_STATE.finish_ready() {
        app.exit(0);
    }
}

/// macOS 上 Cmd+Q / 菜单 Quit / 托盘 Quit 走的是 AppKit 的
/// `-[NSApplication terminate:]`，不会经过 Tauri 的 `RunEvent::ExitRequested`。
/// 不拦它的话进程直接消失，presence 冻结在最后一次心跳上（available=true），
/// 手机要等 18 分钟「不可达」阈值才敢接手，期间谁都不响。
///
/// 这里把 `terminate:` 换成我们的入口：先走同一条优雅退出（让前端把
/// `available:false, reason:exiting` 写进房间），完成后由 `exit_ready` 或
/// 超时兜底的 `app.exit(0)` 结束进程。
#[cfg(target_os = "macos")]
mod macos_terminate {
    use super::EXIT_STATE;
    use objc::runtime::{
        class_getInstanceMethod, method_getImplementation, method_setImplementation, Imp, Method,
        Object, Sel,
    };
    use objc::{class, sel, sel_impl};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::OnceLock;

    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
    static ORIGINAL: OnceLock<Imp> = OnceLock::new();
    static INSTALLED: AtomicBool = AtomicBool::new(false);

    extern "C" fn hooked_terminate(this: &Object, cmd: Sel) {
        if EXIT_STATE.is_ready() {
            // 已经完成交接：放行原生 terminate（正常情况下 exit_ready /
            // 超时兜底会直接 app.exit(0)，这里是并发重复请求的保险）。
            if let Some(original) = ORIGINAL.get() {
                let original: extern "C" fn(&Object, Sel) =
                    unsafe { std::mem::transmute(*original) };
                original(this, cmd);
            }
            return;
        }
        if let Some(app) = APP.get() {
            // 连按 Cmd+Q 由 claim_prepare 去重：只广播一次、只等一轮超时。
            super::begin_exit(app);
        }
    }

    pub fn install(app: &tauri::AppHandle) {
        let _ = APP.set(app.clone());
        if INSTALLED.swap(true, Ordering::SeqCst) {
            return;
        }
        unsafe {
            let method =
                class_getInstanceMethod(class!(NSApplication), sel!(terminate:)) as *mut Method;
            if method.is_null() {
                return;
            }
            let original = method_getImplementation(method);
            let _ = ORIGINAL.set(original);
            let hook: extern "C" fn(&Object, Sel) = hooked_terminate;
            let imp: Imp = std::mem::transmute(hook);
            method_setImplementation(method, imp);
        }
    }
}

/// 安装 macOS 退出拦截（幂等）。在桌面 setup 里调用一次。
#[cfg(target_os = "macos")]
pub fn install_macos_hook(app: &tauri::AppHandle) {
    macos_terminate::install(app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_first_request_broadcasts() {
        let state = ExitState::new();
        assert!(state.claim_prepare());
        assert!(!state.claim_prepare());
        assert!(!state.is_ready());
    }

    #[test]
    fn only_the_first_ready_exits() {
        let state = ExitState::new();
        assert!(state.claim_prepare());
        assert!(state.finish_ready());
        assert!(state.is_ready());
        // 前端回执与超时兜底不能各退一次。
        assert!(!state.finish_ready());
    }

    #[test]
    fn ready_without_prepare_is_also_idempotent() {
        let state = ExitState::new();
        assert!(state.finish_ready());
        assert!(!state.finish_ready());
    }
}
