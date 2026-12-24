use tauri::{LogicalPosition, LogicalSize, Manager};
use tauri_nspanel::cocoa::appkit::NSWindowCollectionBehavior;
use tauri_nspanel::{ManagerExt, WebviewWindowExt};

use super::{is_reminder_target, reminder_target_indexes, reminder_window_labels};

const NSWindowStyleMaskUtilityWindow: i32 = 1 << 7;

// 窗口度量结构体
#[derive(Debug, Clone)]
struct WindowMetrics {
    scaled_width: f64,
    scaled_height: f64,
    scaled_position: LogicalPosition<f64>,
}

// 统一的窗口度量计算函数，提供精确的缩放和舍入
fn calculate_window_metrics(monitor: &tauri::Monitor) -> WindowMetrics {
    let size = monitor.size();
    let scale_factor = monitor.scale_factor();
    let position = monitor.position();

    // 添加舍入处理，确保像素对齐
    let scaled_width = (size.width as f64 / scale_factor).round();
    let scaled_height = (size.height as f64 / scale_factor).round();
    let scaled_position = LogicalPosition::new(
        (position.x as f64 / scale_factor).round(),
        (position.y as f64 / scale_factor).round(),
    );

    WindowMetrics {
        scaled_width,
        scaled_height,
        scaled_position,
    }
}

pub fn show_reminder(app_handle: &tauri::AppHandle) {
    println!("[macos] show_reminder");

    let Ok(monitors) = app_handle.available_monitors() else {
        return;
    };
    let targets = reminder_target_indexes(app_handle, &monitors);

    // 用户把范围从「所有显示器」改成「主显示器」后，上一轮铺在副屏上的面板
    // 必须收起来，否则会一直盖在副屏上。
    hide_non_target_panels(app_handle, &targets);

    for index in targets {
        let Some(monitor) = monitors.get(index) else {
            continue;
        };
        let reminder_label = format!("reminder_{}", index);

        println!("[macos] show_reminder_windows: {}", reminder_label);

        let metrics = calculate_window_metrics(monitor);

        // 启动时已预创建好的面板直接复用；只有显示器热插拔等新出现的下标才现场补建。
        let panel = match app_handle.get_webview_panel(&reminder_label) {
            Ok(panel) => panel,
            Err(_) => create_reminder_panel(app_handle, &reminder_label, &metrics),
        };

        // 同时更新尺寸和位置，确保占满全屏
        if let Some(win) = app_handle.get_webview_window(&reminder_label) {
            println!(
                "更新窗口 {}: 新尺寸=({:.0}, {:.0}), 新位置={:?}",
                reminder_label, metrics.scaled_width, metrics.scaled_height, metrics.scaled_position
            );
            let _ = win.set_size(LogicalSize::new(metrics.scaled_width, metrics.scaled_height));
            let _ = win.set_position(metrics.scaled_position);
        }
        panel.show();
    }
}

/// 启动阶段预创建每块屏幕的提醒面板并保持隐藏。
///
/// 提醒窗口原本是「到点才创建」，而 `build()` 会立刻把窗口显示出来：在页面首帧
/// 绘制完成之前，用户看到的只是一块透明但拦截点击的全屏窗口（dev 模式下路由还要
/// 现场编译，空白会持续数秒）。预创建之后，到点只需 `show()`，内容已经在 webview 里。
pub fn prewarm_reminder(app_handle: &tauri::AppHandle) {
    println!("[macos] prewarm_reminder");

    let Ok(monitors) = app_handle.available_monitors() else {
        return;
    };

    for (index, monitor) in monitors.iter().enumerate() {
        let reminder_label = format!("reminder_{}", index);
        if app_handle.get_webview_panel(&reminder_label).is_ok() {
            continue;
        }
        let metrics = calculate_window_metrics(monitor);
        create_reminder_panel(app_handle, &reminder_label, &metrics);
    }
}

fn create_reminder_panel(
    app_handle: &tauri::AppHandle,
    reminder_label: &str,
    metrics: &WindowMetrics,
) -> tauri_nspanel::Panel {
    println!(
        "创建窗口 {}: 位置={:?}, scaled_size=({:.0}, {:.0})",
        reminder_label, metrics.scaled_position, metrics.scaled_width, metrics.scaled_height
    );

    let window = tauri::WebviewWindowBuilder::new(
        app_handle,
        reminder_label,
        tauri::WebviewUrl::App("reminder/".into()),
    )
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .visible_on_all_workspaces(true)
    // 先不上屏：等调用方在需要提醒时 `show()`，避免透明空窗口先挡住用户操作。
    .visible(false)
    .inner_size(metrics.scaled_width, metrics.scaled_height)
    .position(metrics.scaled_position.x, metrics.scaled_position.y)
    .build()
    .expect(&format!("failed to create reminder window {}", reminder_label));

    let panel = window.to_panel().unwrap();
    panel.set_level(26);

    panel.set_style_mask(NSWindowStyleMaskUtilityWindow);

    // // 在各个桌面空间、全屏中共享窗口
    panel.set_collection_behaviour(
        NSWindowCollectionBehavior::NSWindowCollectionBehaviorCanJoinAllSpaces
            | NSWindowCollectionBehavior::NSWindowCollectionBehaviorFullScreenAuxiliary
            | NSWindowCollectionBehavior::NSWindowCollectionBehaviorIgnoresCycle,
    );

    panel
}

fn hide_non_target_panels(app_handle: &tauri::AppHandle, targets: &[usize]) {
    for (label, _window) in app_handle.webview_windows() {
        if label.starts_with("reminder_") && !is_reminder_target(&label, targets) {
            if let Ok(panel) = app_handle.get_webview_panel(&label) {
                panel.order_out(None);
            }
        }
    }
}

// AppKit 只允许在主线程操作窗口，而命令（如 hide_reminder_windows）可能是 async 的，
// 会运行在 tokio 工作线程上，因此这里必须把 NSPanel 操作调度回主线程。
fn on_main_thread(app_handle: &tauri::AppHandle, task: impl FnOnce(&tauri::AppHandle) + Send + 'static) {
    let app = app_handle.clone();
    if let Err(error) = app_handle.run_on_main_thread(move || task(&app)) {
        eprintln!("[macos] 主线程调度失败: {}", error);
    }
}

pub fn hide_reminder(app_handle: &tauri::AppHandle) {
    on_main_thread(app_handle, |app| {
        for label in reminder_window_labels(app) {
            println!("hide_reminder_windows: {}", label);

            if let Ok(panel) = app.get_webview_panel(&label) {
                panel.order_out(None);
            }
        }
        // 窗口隐藏兜底：即使会话收尾异常，所有提醒面板都已收起，也不该继续
        // 占用系统级 Esc（Carbon RegisterEventHotKey 会吞掉其他应用的按键）。
        crate::commands::unregister_escape_shortcut(app);
    });
}

pub fn hide_reminder_single(app_handle: &tauri::AppHandle, label: &str) {
    let label = label.to_string();
    on_main_thread(app_handle, move |app| {
        if let Ok(panel) = app.get_webview_panel(&label) {
            panel.order_out(None);
        }
        // 单屏隐藏时若已经没有活跃会话，顺手释放可能残留的全局 Esc；
        // 会话仍活跃（其他屏还在提醒）则不动，否则会打断 Esc 关闭提醒。
        if !crate::reminder_session::is_active() {
            crate::commands::unregister_escape_shortcut(app);
        }
    });
}
