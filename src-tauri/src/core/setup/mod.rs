// 桌面专属：托盘倒计时 + 锁屏/前台应用监听 + 主窗口关闭拦截。
// 移动端由原生通知驱动，整个模块不参与编译。
#![cfg(desktop)]

use crate::timer::IS_RUNNING;
use tauri::Manager;

use std::thread;
use std::time::Duration;

use std::sync::atomic::Ordering;

use crate::core::store::settings::{AppSettings, WhitelistBehavior};
use crate::core::util::is_frontapp_in_whitelist;
use std::time::Instant;
use tauri::Emitter;

#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_os = "macos")]
pub use macos::*;

#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
pub use windows::*;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
pub use linux::*;

struct TimerThreads {
    timer: thread::JoinHandle<()>,
    lock: thread::JoinHandle<()>,
}

pub fn default(app_handle: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let _ = app_handle.set_activation_policy(tauri::ActivationPolicy::Accessory);
    }

    let is_running = IS_RUNNING.clone();

    // 启动计时器线程
    let timer_handle = app_handle.clone();
    let timer_thread = thread::Builder::new()
        .name("timer-thread".into())
        .spawn(move || loop {
            if !is_running.load(Ordering::SeqCst) {
                thread::sleep(Duration::from_millis(100));
                continue;
            }
            run_timer(&timer_handle, &is_running);
        })
        .expect("无法创建计时器线程");

    // 启动锁屏监听线程
    let lock_thread = thread::Builder::new()
        .name("lock-monitor-thread".into())
        .spawn(monitor_lock_screen)
        .expect("无法创建锁屏监听线程");

    // 保存线程句柄
    app_handle.manage(TimerThreads {
        timer: timer_thread,
        lock: lock_thread,
    });

    // 设置窗口行为
    let main_window = app_handle.get_webview_window("main").unwrap();
    let window_handle = main_window.clone();
    main_window.on_window_event(move |event| {
        match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window_handle.hide();
                println!("窗口关闭请求被拦截");
            }
            // #[cfg(target_os = "windows")]
            // tauri::WindowEvent::Destroyed => {
            //     // Windows 下窗口最小化时隐藏窗口
            //     let _ = window_handle.hide();
            //     println!("窗口最小化，已隐藏");
            // }
            // #[cfg(target_os = "windows")]
            // tauri::WindowEvent::Focused(focused) => {
            //     if !focused {
            //         // Windows 下窗口失去焦点时保存当前状态
            //         let _ = window_handle.hide();
            //     }
            // }
            _ => {}
        }
    });
}

// 提取计时器逻辑
fn run_timer(app_handle: &tauri::AppHandle, is_running: &std::sync::atomic::AtomicBool) {
    let mut tray = app_handle.tray_by_id("main-tray");
    let mut timer = Instant::now();
    let mut elapsed_total = 0;

    while is_running.load(Ordering::SeqCst) {
        let app_settings = AppSettings::load_from_store::<tauri::Wry>(&app_handle);
        // 达标判定与今日页、通知进度同一口径：本机账本 + 跨端对端水量。
        let today_total = crate::drink_store::today_amount_with_remote(app_handle);

        // 检查非工作状态
        if !app_settings.should_run_timer_after(today_total) {
            // 暂停 / 达标 / 非工作日不该继续累加：恢复时要等满一个间隔，而不是立刻补弹。
            // 仅「不在提醒时段」保留累加——进入时段就先提醒一次，符合久坐一小时的预期。
            if app_settings.is_paused
                || !app_settings.is_work_day
                || (app_settings.gold > 0 && today_total >= app_settings.gold)
            {
                elapsed_total = 0;
                timer = Instant::now();
            }
            let (status, tooltip) = app_settings.get_status_message(today_total);
            update_tray_status(&mut tray, &status, &tooltip);
            thread::sleep(Duration::from_secs(1));
            continue;
        }

        let mut elapsed_secs = elapsed_total + timer.elapsed().as_secs();

        // 交接后本机接任：下一次提醒对齐到上一任承诺的那一刻，两端显示的
        // 「下次提醒」才不会在交接瞬间分叉。已经到点（长时间被抑制）时
        // 不继承——那种情况立刻提醒才是对的。
        let inherited = crate::timer::take_anchor_elapsed_secs(app_settings.gap);
        if inherited > 0 && elapsed_secs < app_settings.gap {
            elapsed_total = inherited;
            timer = Instant::now();
            elapsed_secs = inherited;
        }

        // 处理白名单应用。
        // 「完全暂停」保持旧行为：白名单期间不计时、不提醒，切走后重新开始；
        // 「到点仅通知」照常计时，到点把提醒降级成系统通知（见下方 timer-complete）。
        let whitelisted = is_frontapp_in_whitelist(&app_settings.whitelist_apps);
        if whitelisted && app_settings.whitelist_behavior == WhitelistBehavior::Pause {
            elapsed_total = elapsed_secs;
            update_tray_status(
                &mut tray,
                crate::localization::t("tray.whitelist_paused.title"),
                crate::localization::t("tray.whitelist_paused.tooltip"),
            );
            thread::sleep(Duration::from_secs(1));
            timer = Instant::now();
            continue;
        }

        let rest = app_settings.gap.saturating_sub(elapsed_secs);

        // 上报绝对提醒时间给另一台设备；它是唯一跨端的倒计时语义。
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        crate::timer::set_next_reminder_at(now_ms.saturating_add((rest as i64).saturating_mul(1000)));

        // 非主设备时托盘不显示倒计时，改显示由谁负责，且绝不弹窗。
        if crate::timer::is_sync_suppressed() {
            update_tray_status(&mut tray, "", "");
            std::thread::sleep(Duration::from_secs(1));
            continue;
        }

        // 更新托盘倒计时
        if app_settings.is_show_countdown {
            let countdown = format!("{}:{:02}", rest / 60, rest % 60);
            update_tray_status(&mut tray, &countdown, "");
        } else {
            update_tray_status(&mut tray, "", "");
        }

        if rest == 0 && app_settings.should_run_timer_after(today_total) {
            // 最后一道防线：即使 presence 同步延迟，此刻也不是主设备就不弹。
            if crate::timer::is_sync_suppressed() {
                update_tray_status(&mut tray, "", "");
                std::thread::sleep(Duration::from_secs(1));
                continue;
            }
            // 到点停表但不记为手动暂停：提醒结束后 reset_timer 会重新放行。
            crate::timer::suspend_for_reminder();
            // 白名单「仅通知」模式：前端据此跳过全屏，直接走系统通知。
            let reason = if whitelisted { "whitelist" } else { "timer" };
            if let Err(e) = app_handle.emit_to(
                "main",
                "timer-complete",
                serde_json::json!({ "reason": reason }),
            ) {
                eprintln!("发送提醒事件失败: {}", e);
            }
            break;
        }

        thread::sleep(Duration::from_secs(1));
    }
}

// 提取托盘状态更新逻辑
fn update_tray_status(tray: &mut Option<tauri::tray::TrayIcon>, status: &str, tooltip: &str) {
    if let Some(ref tray_handle) = tray {
        let formatted_status = if !status.is_empty() {
            // 使用等宽无衬线字体字符
            let status = status
                .replace("0", "𝟶")
                .replace("1", "𝟷")
                .replace("2", "𝟸")
                .replace("3", "𝟹")
                .replace("4", "𝟺")
                .replace("5", "𝟻")
                .replace("6", "𝟼")
                .replace("7", "𝟽")
                .replace("8", "𝟾")
                .replace("9", "𝟿")
                .replace(":", "∶");
            format!("{}", status)
        } else {
            String::new()
        };
        let _ = tray_handle.set_title(Some(&formatted_status));
        let _ = tray_handle.set_tooltip(Some(tooltip));
    }
}
