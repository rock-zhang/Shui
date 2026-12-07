use tauri::{LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder};

use super::{is_reminder_target, reminder_target_indexes, reminder_window_labels};

pub fn show_reminder(app_handle: &tauri::AppHandle) {
    println!("[windows] show_reminder");

    let Ok(monitors) = app_handle.available_monitors() else {
        return;
    };
    let targets = reminder_target_indexes(app_handle, &monitors);

    // 用户把范围从「所有显示器」改成「主显示器」后，上一轮铺在副屏上的窗口
    // 必须收起来，否则会一直盖在副屏上。
    hide_non_target_windows(app_handle, &targets);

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
                );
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
        .inner_size(width, height)
        .maximizable(false)
        .resizable(false)
        .minimizable(false)
        .position(position.x as f64, position.y as f64)
        // 先不上屏，等页面加载完成后再显示，避免透明全屏窗口先于首帧出现。
        .visible(false)
        .on_page_load(|window, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Finished
                && crate::reminder_session::current_id().is_some()
            {
                let _ = window.show();
            }
        })
        .build()
        .expect(&format!("failed to create reminder window {}", label));
}

pub fn hide_reminder(app_handle: &tauri::AppHandle) {
    for label in reminder_window_labels(app_handle) {
        if let Some(window) = app_handle.get_webview_window(&label) {
            let _ = window.hide();
        }
    }
}

pub fn hide_reminder_single(app_handle: &tauri::AppHandle, label: &str) {
    if let Some(window) = app_handle.get_webview_window(label) {
        let _ = window.hide();
    }
}
