use crate::core::window;
use crate::core::{store::settings::AppSettings, util};
use crate::timer;
use crate::reminder_session::{self, Outcome};
use serde::Serialize;
use std::sync::atomic::Ordering;

// Remove this line since we don't need it
// use tauri::api::version::Version;
use tauri::{Emitter, Manager};
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use timer::IS_RUNNING;
use tokio::time::{sleep, Duration};

use std::sync::Mutex;
use tokio::sync::mpsc;

// 只保留 channel 相关的静态变量
static REMINDER_PAGE_COUNTDOWN_SENDER: Mutex<Option<mpsc::Sender<()>>> = Mutex::new(None);

/// 把 Esc 的注册放在 Rust 侧：即使提醒页 JS 崩溃或白屏，快捷键依然可用。
/// 回调里不在当前线程直接关窗（可能死锁 UI 线程），转异步任务执行。
#[cfg(desktop)]
fn register_escape_shortcut(app: &tauri::AppHandle) {
    if app.global_shortcut().is_registered("Esc") {
        return;
    }
    let _ = app
        .global_shortcut()
        .on_shortcut("Esc", |app, _shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if reminder_session::close(&app, None, Outcome::Skipped) {
                    reset_timer();
                    crate::desktop_analytics::log_event(
                        &app,
                        "reminder_outcome",
                        serde_json::json!({ "outcome": "skipped", "trigger": "desktop" }),
                    );
                    crate::desktop_analytics::log_event(
                        &app,
                        "fullscreen_skip",
                        serde_json::json!({ "trigger": "desktop" }),
                    );
                } else {
                    // 会话已经结束（例如页面异常时倒计时兜底先关过一次）但 Esc 仍
                    // 注册着：这里顺手注销，避免全局快捷键被永久占用。
                    let _ = app.global_shortcut().unregister("Esc");
                }
            });
        });
}

#[cfg(desktop)]
fn countdown_async(app_handle: tauri::AppHandle) {
    let token = reminder_session::current_id();
    // 取消之前的倒计时
    if let Some(sender) = REMINDER_PAGE_COUNTDOWN_SENDER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .take()
    {
        let _ = sender.try_send(());
    }

    // 创建新的 channel
    let (tx, mut rx) = mpsc::channel(1);
    *REMINDER_PAGE_COUNTDOWN_SENDER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(tx);

    // 只在需要移动所有权到异步闭包时才 clone
    let app_handle = app_handle.clone();
    tauri::async_runtime::spawn(async move {
        let mut countdown = 30;
        let _ = app_handle.emit("countdown", countdown);

        loop {
            tokio::select! {
                _ = rx.recv() => {
                    break; // 收到取消信号
                }
                _ = sleep(Duration::from_secs(1)) => {
                    countdown -= 1;
                    let _ = app_handle.emit("countdown", countdown);
                    if countdown <= 0 {
                        if reminder_session::close(&app_handle, token.as_deref(), Outcome::TimedOut) {
                            crate::desktop_analytics::log_event(
                                &app_handle,
                                "reminder_outcome",
                                serde_json::json!({ "outcome": "timedOut", "trigger": "desktop" }),
                            );
                            crate::desktop_analytics::log_event(
                                &app_handle,
                                "fullscreen_timeout",
                                serde_json::json!({ "trigger": "desktop" }),
                            );
                            reset_timer();
                        }
                        break;
                    }
                }
            }
        }
    });
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
#[tauri::command]
pub fn call_reminder(app_handle: tauri::AppHandle) -> bool {
    if !reminder_session::begin() { return true; }
    println!("call_reminder");

    // 到点停表，但不记为「手动暂停」：提醒结束后 reset_timer 会重新放行。
    timer::suspend_for_reminder();
    window::show_reminder_windows(&app_handle);
    register_escape_shortcut(&app_handle);

    countdown_async(app_handle);

    true
}

#[cfg(target_os = "windows")]
// windows的command居然要加async，笑死，浪费我2个晚上的时间
// https://github.com/tauri-apps/wry/issues/583
#[tauri::command]
pub async fn call_reminder(app_handle: tauri::AppHandle) -> bool {
    if !reminder_session::begin() { return true; }
    println!("call_reminder");

    // 到点停表，但不记为「手动暂停」：提醒结束后 reset_timer 会重新放行。
    timer::suspend_for_reminder();
    // 直接传递引用，避免不必要的 clone
    window::show_reminder_windows(&app_handle);
    register_escape_shortcut(&app_handle);

    countdown_async(app_handle);

    true
}

/// 达标庆祝期间暂停自动关闭：只停倒计时，窗口留给前端关闭。
///
/// 全屏提醒默认 30 秒后自动收起，如果用户在最后几秒才记录达标，庆祝层会被
/// 「时间到」直接抢走。这里取消倒计时，由庆祝结束后的 hide_reminder_windows 收尾。
pub(crate) fn cancel_reminder_countdown() {
    if let Some(sender) = REMINDER_PAGE_COUNTDOWN_SENDER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .take()
    {
        let _ = sender.try_send(());
    }
}

#[cfg(desktop)]
#[tauri::command]
pub fn hold_reminder_countdown() {
    cancel_reminder_countdown();
}

#[tauri::command]
pub async fn hide_reminder_windows(
    app_handle: tauri::AppHandle,
    outcome: Option<Outcome>,
    expected_session: Option<String>,
) {
    let closed = reminder_session::close(
        &app_handle,
        expected_session.as_deref(),
        outcome.unwrap_or(Outcome::Skipped),
    );
    if closed {
        #[cfg(desktop)]
        reset_timer();
        #[cfg(mobile)]
        crate::mobile::reset_timer(app_handle.clone());
        cancel_reminder_countdown();
        return;
    }

    // 有活动会话时不要抢着隐藏：可能正在保存，或这是另一个新会话的窗口。
    if reminder_session::is_active() {
        return;
    }

    // 会话已经结束但窗口还可见（超时/Esc 与保存竞争、锁中毒等）：无条件收掉，
    // 避免留下一个没有倒计时、也没有 Esc 的全屏僵尸窗口。
    cancel_reminder_countdown();
    crate::core::window::hide_reminder_windows(&app_handle);
    #[cfg(desktop)]
    let _ = app_handle.global_shortcut().unregister("Esc");
    let _ = app_handle.emit("reminder_already_hidden", ());
}

#[tauri::command]
pub fn hide_reminder_window(app_handle: tauri::AppHandle, label: &str) {
    // 单窗口隐藏不经过 reminder_session::close，必须在这里注销全局 Esc，
    // 否则多屏切换 / 热插拔隐藏窗口后，Esc 会在系统范围内一直被占用。
    #[cfg(desktop)]
    {
        let _ = app_handle.global_shortcut().unregister("Esc");
        let _ = app_handle.emit("reminder_already_hidden", ());
    }
    window::hide_reminder_window(&app_handle, &label);
}

// Android 下同名命令由 mobile/android.rs 提供（会顺带重建原生闹钟）。
#[cfg(desktop)]
#[tauri::command]
pub fn reset_timer() {
    // 重置计时器：先停一秒让线程从头开始，再按「手动暂停 / 锁屏」两道闸门放行。
    IS_RUNNING.store(false, Ordering::SeqCst);

    tauri::async_runtime::spawn(async move {
        sleep(Duration::from_millis(1000)).await;
        timer::refresh_gate();
        // 重排后下一次提醒时间会变：让前端重新上报 presence，
        // 否则托盘与另一台设备要等 15 分钟心跳才看到新时间。
        sleep(Duration::from_millis(500)).await;
        timer::notify_sync_state();
    });
}

#[cfg(desktop)]
#[tauri::command]
pub fn pause_timer() {
    // 只有用户主动暂停才写 MANUAL_PAUSED；锁屏/到点提醒都不走这里。
    timer::pause_manually();
}

#[cfg(desktop)]
#[tauri::command]
pub fn start_timer() {
    timer::resume_manually();
}

#[tauri::command]
pub async fn quit(app_handle: tauri::AppHandle) {
    app_handle.exit(0);
}

#[derive(Serialize)]
pub struct SettingResponse {
    screen: i32,
}

#[tauri::command]
pub fn setting(app_handle: tauri::AppHandle) -> SettingResponse {
    let main_window = app_handle.get_webview_window("main").unwrap();
    let main_window_size = main_window.inner_size().unwrap();
    println!("main_window_size: {:?}", main_window_size);

    SettingResponse { screen: 2 }
}

#[derive(Serialize, Debug)]
pub struct AppRuntimeInfoResponse {
    is_running: bool,
    app_settings: AppSettings,
    version: String,
    os_version: String,
    os_arch: String,
    chip_info: String,
}

#[tauri::command(async)]
pub async fn get_app_runtime_info(
    app_handle: tauri::AppHandle,
) -> Result<AppRuntimeInfoResponse, String> {
    let app_settings = AppSettings::load_from_store::<tauri::Wry>(&app_handle);
    let is_running = IS_RUNNING.load(Ordering::SeqCst);
    let version = app_handle.package_info().version.to_string();

    // 获取操作系统信息
    let os_info = format!("{} {}", std::env::consts::OS, std::env::consts::ARCH);
    let os_arch = std::env::consts::ARCH.to_string();

    // 获取芯片信息
    let chip_info = {
        #[cfg(target_os = "macos")]
        {
            let output = std::process::Command::new("sysctl")
                .args(["-n", "machdep.cpu.brand_string"])
                .output()
                .map_err(|e| e.to_string())?;
            String::from_utf8_lossy(&output.stdout).trim().to_string()
        }
        #[cfg(not(target_os = "macos"))]
        {
            "Unknown".to_string()
        }
    };

    Ok(AppRuntimeInfoResponse {
        app_settings,
        is_running,
        version,
        os_version: os_info,
        os_arch,
        chip_info,
    })
}

#[tauri::command]
pub async fn get_installed_apps(app: tauri::AppHandle) -> Vec<String> {
    util::get_installed_apps(&app).await
}
