use tauri::{LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder};

use super::{
    is_reminder_target, reminder_target_indexes, reminder_window_labels, start_focus_guard,
};

pub fn show_reminder(app_handle: &tauri::AppHandle) {
    println!("[windows] show_reminder");

    let Ok(monitors) = app_handle.available_monitors() else {
        return;
    };
    let targets = reminder_target_indexes(app_handle, &monitors);

    // 用户把范围从「所有显示器」改成「主显示器」后，上一轮铺在副屏上的窗口
    // 必须收起来，否则会一直盖在副屏上。
    hide_non_target_windows(app_handle, &targets);

    // 多屏时聚焦鼠标所在的目标屏，让页面本地 keydown 能收到 Esc，
    // 同时避免多个全屏窗口互相抢焦导致按键丢失。
    let rects = monitors
        .iter()
        .map(|monitor| {
            let pos = monitor.position();
            let size = monitor.size();
            (pos.x, pos.y, size.width, size.height)
        })
        .collect::<Vec<_>>();
    let cursor = app_handle
        .cursor_position()
        .ok()
        .map(|pos| (pos.x, pos.y));
    let focus_index = super::resolve_focus_index(&targets, &rects, cursor);

    for index in targets {
        let Some(monitor) = monitors.get(index) else {
            continue;
        };
        let reminder_label = format!("reminder_{}", index);
        let (scaled_width, scaled_height, scaled_position) = calculate_window_metrics(monitor);

        match app_handle.get_webview_window(&reminder_label) {
            Some(window) => {
                println!(
                    "更新窗口 {}: 新尺寸=({:.0}, {:.0}), 新位置={:?}",
                    reminder_label, scaled_width, scaled_height, scaled_position
                );
                // 同时更新尺寸和位置，确保占满全屏
                let _ = window.set_size(LogicalSize::new(scaled_width, scaled_height));
                let _ = window.set_position(LogicalPosition::new(
                    scaled_position.x as f64,
                    scaled_position.y as f64,
                ));
                let _ = window.show();
            }
            None => {
                println!(
                    "Monitor {}: position={:?}, scale_factor={:?}, scaled_size=({:?}, {:?})",
                    index,
                    monitor.position(),
                    monitor.scale_factor(),
                    scaled_width,
                    scaled_height
                );
                create_reminder_window(
                    app_handle,
                    &reminder_label,
                    scaled_width,
                    scaled_height,
                    scaled_position,
                    focus_index == Some(index),
                );
            }
        }
    }

    // 等所有窗口都上屏/布局完成后再聚焦主窗口：双屏、三屏下如果边循环边聚焦，
    // 后续窗口的 show() 会把焦点抢走，页面本地 Esc 监听就收不到按键。
    // 新建窗口由 on_page_load 在上屏后聚焦，这里只补已可见的复用窗口。
    if let Some(index) = focus_index {
        if let Some(window) = app_handle.get_webview_window(&format!("reminder_{}", index)) {
            if window.is_visible().unwrap_or(false) {
                focus_reminder_window(&window);
            }
        }
    }
}

fn hide_non_target_windows(app_handle: &tauri::AppHandle, targets: &[usize]) {
    for (label, window) in app_handle.webview_windows() {
        if label.starts_with("reminder_") && !is_reminder_target(&label, targets) {
            let _ = window.hide();
        }
    }
}

// 新增函数：计算窗口度量，提供精确的缩放和舍入
fn calculate_window_metrics(monitor: &tauri::Monitor) -> (f64, f64, tauri::PhysicalPosition<i32>) {
    let size = monitor.size();
    let scale_factor = monitor.scale_factor();
    let position = monitor.position();

    // 添加舍入处理，确保像素对齐和更好的显示效果
    let scaled_width = (size.width as f64 / scale_factor).round();
    let scaled_height = (size.height as f64 / scale_factor).round();

    // 修复位置计算，考虑缩放因子
    let scaled_position = tauri::PhysicalPosition::new(
        ((position.x as f64 / scale_factor).round()) as i32,
        ((position.y as f64 / scale_factor).round()) as i32,
    );

    (scaled_width, scaled_height, scaled_position)
}

// 新增函数：创建提醒窗口
fn create_reminder_window(
    app_handle: &tauri::AppHandle,
    label: &str,
    width: f64,
    height: f64,
    position: tauri::PhysicalPosition<i32>,
    focus: bool,
) {
    println!("width xxxxx{:?}{:?}", width, height);
    println!("position xxxxx{:?}", position);
    let _ = WebviewWindowBuilder::new(app_handle, label, WebviewUrl::App("reminder/".into()))
        .decorations(false)
        .closable(false)
        .maximized(false)
        .transparent(true)
        .always_on_top(true)
        .fullscreen(true)
        .focusable(true)
        .inner_size(width, height)
        .maximizable(false)
        .resizable(false)
        .minimizable(false)
        .position(position.x as f64, position.y as f64)
        // 先不上屏，等页面加载完成后再显示，避免透明全屏窗口先于首帧出现。
        .visible(false)
        .on_page_load(move |window, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Finished
                && crate::reminder_session::current_id().is_some()
            {
                let _ = window.show();
                // 窗口上屏后再抢焦点，让页面本地 keydown 能收到 Esc，
                // 不必用 RegisterHotKey 占用全系统的 Esc。
                if focus {
                    focus_reminder_window(&window);
                }
            }
        })
        .build()
        .expect(&format!("failed to create reminder window {}", label));
}

/// 单次聚焦动作（可能在主线程执行），不含兜底调度。
fn focus_window_once(window: &tauri::WebviewWindow) {
    let _ = window.set_focus();
}

/// 让提醒窗口真正拿到键盘焦点，使页面内的 Escape 监听生效。
/// 只在上屏后调用，隐藏后窗口自然收不到按键，不会干扰其他应用；
/// 同时启动短时失焦重聚兜底，缓解 `SetForegroundWindow` 前台锁忽略首次聚焦。
fn focus_reminder_window(window: &tauri::WebviewWindow) {
    focus_window_once(window);
    start_focus_guard(window, focus_window_once);
}

pub fn hide_reminder(app_handle: &tauri::AppHandle) {
    for label in reminder_window_labels(app_handle) {
        if let Some(window) = app_handle.get_webview_window(&label) {
            let _ = window.hide();
        }
    }
}

pub fn hide_reminder_single(app_handle: &tauri::AppHandle, label: &str) {
    let was_focused = app_handle
        .get_webview_window(label)
        .is_some_and(|window| window.is_focused().unwrap_or(false));
    if let Some(window) = app_handle.get_webview_window(label) {
        let _ = window.hide();
    }
    // 多屏热插拔单独隐藏一块屏时，若它正是持有焦点的窗口，把焦点交给另一块
    // 仍在显示的提醒窗口，否则页面本地 Esc 监听会失去按键。
    if was_focused && crate::reminder_session::is_active() {
        let visible_targets = reminder_window_labels(app_handle)
            .into_iter()
            .filter(|other| other != label)
            .filter_map(|other| {
                let index = other.strip_prefix("reminder_")?.parse::<usize>().ok()?;
                app_handle
                    .get_webview_window(&other)
                    .filter(|window| window.is_visible().unwrap_or(false))
                    .map(|_| index)
            })
            .collect::<Vec<_>>();
        if let Some(index) = super::focus_index_for_cursor(app_handle, &visible_targets) {
            if let Some(next) = app_handle.get_webview_window(&format!("reminder_{}", index)) {
                focus_reminder_window(&next);
            }
        }
    }
}
