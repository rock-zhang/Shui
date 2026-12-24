use crate::core::window;
use crate::core::{store::settings::AppSettings, util};
use crate::timer;
use crate::reminder_session::{self, Outcome};
use serde::Serialize;
use std::sync::atomic::Ordering;

// Remove this line since we don't need it
// use tauri::api::version::Version;
use tauri::{Emitter, Manager};
#[cfg(target_os = "macos")]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use timer::IS_RUNNING;
#[cfg(desktop)]
use tokio::time::{sleep, Duration};

use std::sync::Mutex;
use tokio::sync::mpsc;

// 只保留 channel 相关的静态变量
static REMINDER_PAGE_COUNTDOWN_SENDER: Mutex<Option<mpsc::Sender<()>>> = Mutex::new(None);

/// 把 Esc 的注册放在 Rust 侧：即使提醒页 JS 崩溃或白屏，快捷键依然可用。
/// 回调里不在当前线程直接关窗（可能死锁 UI 线程），转异步任务执行。
///
/// **仅 macOS 使用全局 Esc**：提醒面板是 NSPanel（UtilityWindow），默认不成为
/// key window、收不到键盘事件，只能靠 Carbon `RegisterEventHotKey` 响应 Esc。
/// Linux 与 Windows 的提醒窗口可聚焦，改为窗口内 keydown 处理 Esc；窗口隐藏后
/// 自然收不到按键，彻底避免 XGrabKey / RegisterHotKey 漏注销吞掉其他应用的
/// ESC（issue #67 / #40 / #30）。
#[cfg(target_os = "macos")]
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
                } else {
                    // 会话已经结束（例如页面异常时倒计时兜底先关过一次）但 Esc 仍
                    // 注册着：这里顺手注销，避免全局快捷键被永久占用。
                    unregister_escape_shortcut(&app);
                }
            });
        });
}

/// 统一注销入口：把「检查 + 注销」整体投递到主线程执行，由主线程天然串行化，
/// 避免巡检/会话收尾并发注销打出误导性的失败日志。
///
/// 不能在外面持锁再调用插件：插件内部 `run_main_thread!` 会阻塞等待主线程执行，
/// 而 `macos.rs` 的隐藏闭包也在主线程调用本函数，持锁跨线程等待会互相卡死。
/// 未注册时直接返回，避免重复注销把底层「无效热键」错误刷进日志。
#[cfg(target_os = "macos")]
pub(crate) fn unregister_escape_shortcut(app: &tauri::AppHandle) {
    let app_for_task = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        if !app_for_task.global_shortcut().is_registered("Esc") {
            return;
        }
        if let Err(error) = app_for_task.global_shortcut().unregister("Esc") {
            eprintln!("[shortcut] unregister Esc failed: {error}");
        }
    }) {
        eprintln!("[shortcut] schedule unregister Esc failed: {error}");
    }
}

/// macOS 全局 Esc 的最后一道兜底：常驻低频巡检，会话已结束却仍注册着 Esc 时
/// 立即释放。覆盖注销失败、saving 挂起 pending_close、倒计时与关闭竞态等路径，
/// 保证 Shui 不会在提醒结束后继续占用系统 Esc。
#[cfg(target_os = "macos")]
pub(crate) fn start_escape_shortcut_watchdog(app: &tauri::AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            sleep(Duration::from_secs(2)).await;
            if !reminder_session::is_active() && app.global_shortcut().is_registered("Esc") {
                eprintln!("[shortcut] stale Esc registration detected, sweeping");
                unregister_escape_shortcut(&app);
            }
        }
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
                            // 超时只记 reminder_outcome 一条，outcome 参数已能区分
                            // timedOut；不再重复发 fullscreen_timeout。
                            crate::desktop_analytics::log_event(
                                &app_handle,
                                "reminder_outcome",
                                serde_json::json!({ "outcome": "timedOut", "trigger": "desktop" }),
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
    // Linux / Windows 由提醒窗口聚焦后的页面 keydown 处理 Esc，不占用系统级按键。
    #[cfg(target_os = "macos")]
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
    // Windows 提醒窗口可聚焦，Esc 由页面本地 keydown 处理，不注册系统级热键。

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
    #[cfg(target_os = "macos")]
    unregister_escape_shortcut(&app_handle);
    let _ = app_handle.emit("reminder_already_hidden", ());
}

#[tauri::command]
pub fn hide_reminder_window(app_handle: tauri::AppHandle, label: &str) {
    // 注意：多屏热插拔或范围切换可能只隐藏其中一块屏，此时提醒会话仍活跃，
    // 绝不能在这里无条件注销 macOS 的全局 Esc（否则其余屏的提醒关不掉）。
    // 隐藏后的 Esc 注销统一由各平台 hide_reminder_single 按「会话是否仍活跃」
    // 判断，macOS 侧另有 2s 巡检与窗口隐藏兜底。
    #[cfg(desktop)]
    let _ = app_handle.emit("reminder_already_hidden", ());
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
pub fn sync_set_next_at(next_at: i64) {
    // 交接时继承上一任承诺的提醒时刻：桌面用自己的进程内计时器，
    // 收到目标时刻后换算成「已经过去多少秒」，下一次提醒正好落在那里。
    timer::set_next_reminder_anchor(next_at);
    // 计时线程要等下一次循环（约 1 秒）才吃下锚点并刷新下一次提醒时间，
    // 那之后让前端重报一次 presence，对端才能立刻看到对齐后的时刻，
    // 而不是等 15 分钟心跳。
    tauri::async_runtime::spawn(async move {
        sleep(Duration::from_millis(1200)).await;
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
    // 托盘的退出菜单和 Cmd+Q 都走同一条优雅退出：先给前端窗口把
    // 「本机不可用」心跳写到房间，手机才能立刻接手提醒。
    #[cfg(desktop)]
    crate::graceful_exit::begin_exit(&app_handle);
    #[cfg(not(desktop))]
    app_handle.exit(0);
}

/// 前端写完退出心跳后的回执。超时兜底与它竞速，谁先到谁退，且只退一次。
#[cfg(desktop)]
#[tauri::command]
pub fn exit_ready(app_handle: tauri::AppHandle) {
    crate::graceful_exit::exit_ready(&app_handle);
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

/// 桌面小组件与托盘共用的计时器状态。
///
/// 小组件之前用 `now + gap` 自己推算「预计下一杯」，忽略了当前这一轮已经流逝的
/// 计时进度，托盘却是按「锚点 + gap」倒计时的，两边结束时间自然对不上。
/// 这里把托盘真正在用的那个绝对时间点交给前端，保证两处显示同一时刻。
#[cfg(desktop)]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopTimerState {
    /// 托盘此刻是否正在显示本地倒计时：暂停 / 达标 / 非工作日 / 时段外 / 白名单暂停都为 false。
    counting: bool,
    /// 倒计时结束的绝对时间（毫秒），与托盘倒计时同一锚点；未倒计时为 0。
    next_at: i64,
    /// 这台电脑让出了主设备身份，本地不再倒计时，改由另一台设备负责提醒。
    suppressed: bool,
    /// 另一台设备承诺的下一次提醒时间（毫秒），0 表示未知。
    remote_at: i64,
}

#[cfg(desktop)]
#[tauri::command]
pub fn get_desktop_timer_state(app_handle: tauri::AppHandle) -> DesktopTimerState {
    // 同步抑制时本地表已停，唯一有意义的时间由同步层写入。
    if timer::is_sync_suppressed() {
        return DesktopTimerState {
            counting: false,
            next_at: 0,
            suppressed: true,
            remote_at: timer::remote_reminder_at(),
        };
    }

    let settings = AppSettings::load_from_store::<tauri::Wry>(&app_handle);
    let today_total = crate::drink_store::today_amount_with_remote(&app_handle);
    // 口径与 core::setup::run_timer 完全一致：只有内层计时循环走到倒计时分支，
    // 托盘标题才是剩余时间；其余状态托盘根本没有「结束时间」可比。
    let whitelist_paused =
        settings.whitelist_behavior == crate::core::store::settings::WhitelistBehavior::Pause
            && util::is_frontapp_in_whitelist(&settings.whitelist_apps);
    let counting = IS_RUNNING.load(Ordering::SeqCst)
        && !whitelist_paused
        && settings.should_run_timer_after(today_total);

    DesktopTimerState {
        counting,
        next_at: if counting {
            timer::next_reminder_at()
        } else {
            0
        },
        suppressed: false,
        remote_at: 0,
    }
}

#[tauri::command]
pub async fn get_installed_apps(app: tauri::AppHandle) -> Vec<String> {
    util::get_installed_apps(&app).await
}
