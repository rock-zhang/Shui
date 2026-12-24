use super::ext::LinuxWindowExt;
use gtk::prelude::*;
use tauri::{LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::core::window::{
    focus_index_for_cursor, is_reminder_target, reminder_target_indexes, reminder_window_labels,
    resolve_focus_index, start_focus_guard,
};

pub fn show_reminder(app_handle: &tauri::AppHandle) {
    println!("[linux] show_reminder");

    // 检查合成器支持
    let has_compositing = LinuxWindowExt::has_compositing_support();
    if !has_compositing {
        println!("警告: 系统可能不支持窗口透明度，提醒窗口可能显示不正确");
    }

    let Ok(monitors) = app_handle.available_monitors() else {
        return;
    };
    let targets = reminder_target_indexes(app_handle, &monitors);

    // 用户把范围从「所有显示器」改成「主显示器」后，上一轮铺在副屏上的窗口
    // 必须收起来，否则会一直盖在副屏上。
    hide_non_target_windows(app_handle, &targets);

    // 检测桌面环境
    let desktop_env = LinuxWindowExt::detect_desktop_environment();
    println!("当前桌面环境: {}", desktop_env);

    // 多屏时聚焦鼠标所在的目标屏，且只让一个提醒窗口抢焦点，
    // 避免多个全屏窗口互相抢焦导致 Esc 丢失。
    let rects = monitors
        .iter()
        .map(|monitor| {
            let pos = monitor.position();
            let size = monitor.size();
            (pos.x, pos.y, size.width, size.height)
        })
        .collect::<Vec<_>>();
    let cursor = app_handle.cursor_position().ok().map(|pos| (pos.x, pos.y));
    let focus_index = resolve_focus_index(&targets, &rects, cursor);

    for index in targets {
        let Some(monitor) = monitors.get(index) else {
            continue;
        };
        let reminder_label = format!("reminder_{}", index);
        let (scaled_width, scaled_height, scaled_position) = calculate_window_metrics(monitor);

        match app_handle.get_webview_window(&reminder_label) {
            Some(window) => {
                // scaled_position 已经是缩放后的位置，直接转换为逻辑位置
                let logical_position =
                    LogicalPosition::new(scaled_position.x as f64, scaled_position.y as f64);

                println!(
                    "更新窗口 {}: 新尺寸=({:.0}, {:.0}), 新位置={:?}",
                    reminder_label, scaled_width, scaled_height, logical_position
                );

                // 同时更新尺寸和位置，确保占满全屏
                let _ = window.set_size(LogicalSize::new(scaled_width, scaled_height));
                let _ = window.set_position(logical_position);
                let _ = window.show();
                set_window_always_on_top(&window);

                // 尝试在所有工作区显示
                if let Ok(id) = window.title() {
                    let _ = LinuxWindowExt::make_visible_on_all_workspaces(&id);
                }
            }
            None => {
                println!(
                    "创建窗口 {}: size={:?}, position={:?}, scale_factor={:.2}, scaled_size=({:.0}, {:.0})",
                    index, monitor.size(), monitor.position(), monitor.scale_factor(),
                    scaled_width, scaled_height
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

fn calculate_window_metrics(monitor: &tauri::Monitor) -> (f64, f64, tauri::PhysicalPosition<i32>) {
    let size = monitor.size();
    let scale_factor = monitor.scale_factor();
    let position = monitor.position();

    // 添加舍入处理，确保像素对齐和更好的显示效果
    let scaled_width = (size.width as f64 / scale_factor).round();
    let scaled_height = (size.height as f64 / scale_factor).round();
    let scaled_position = tauri::PhysicalPosition::new(
        ((position.x as f64 / scale_factor).round()) as i32,
        ((position.y as f64 / scale_factor).round()) as i32,
    );

    (scaled_width, scaled_height, scaled_position)
}

fn create_reminder_window(
    app_handle: &tauri::AppHandle,
    label: &str,
    width: f64,
    height: f64,
    position: tauri::PhysicalPosition<i32>,
    focus: bool,
) {
    // 针对不同桌面环境调整窗口参数
    let desktop_env = LinuxWindowExt::detect_desktop_environment();
    let (use_decorations, use_transparency) = match desktop_env.as_str() {
        // GNOME和KDE通常有良好的透明度支持
        env if env.contains("GNOME") || env.contains("KDE") => (false, true),
        // 其他环境可能需要调整
        _ => {
            if LinuxWindowExt::has_compositing_support() {
                (false, true)
            } else {
                (false, false)
            }
        }
    };

    let mut builder =
        WebviewWindowBuilder::new(app_handle, label, WebviewUrl::App("reminder/".into()))
            .decorations(use_decorations)
            .transparent(use_transparency)
            .always_on_top(true) // 确保窗口总是在顶层
            .skip_taskbar(true) // 在任务栏中隐藏
            .inner_size(width, height)
            .position(position.x as f64, position.y as f64)
            // 先不上屏，等页面加载完成后再显示，避免透明全屏窗口先于首帧出现。
            .visible(false)
            .focusable(true)
            .on_page_load(move |window, payload| {
                if payload.event() == tauri::webview::PageLoadEvent::Finished
                    && crate::reminder_session::current_id().is_some()
                {
                    if let Ok(gtk_window) = window.gtk_window() {
                        gtk_window.set_keep_above(true);
                        gtk_window.stick();
                    }
                    let _ = window.show();
                    // 映射后再确认全屏，避免映射前的 fullscreen 请求被窗口管理器忽略。
                    if let Ok(gtk_window) = window.gtk_window() {
                        gtk_window.fullscreen();
                    }
                    // 窗口上屏后再抢焦点，让页面本地 keydown 能收到 Esc，
                    // 不必用 XGrabKey 占用全系统的 Esc。
                    if focus {
                        focus_reminder_window(&window);
                    }
                }
            });

    let window = builder
        .build()
        .expect(&format!("failed to create reminder window {}", label));

    // 设置窗口属性以覆盖dock
    if let Ok(gtk_window) = window.gtk_window() {
        println!("设置窗口属性");

        // 统一用普通窗口类型：Splashscreen / Utility 在部分 WM 下会被排除出
        // 焦点策略（不接受焦点或无法全屏覆盖），导致窗口内 Esc 监听失效。
        gtk_window.set_type_hint(gtk::gdk::WindowTypeHint::Normal);

        // 设置窗口为全屏
        gtk_window.fullscreen();

        // 确保窗口总是在顶层
        gtk_window.set_keep_above(true);

        // 禁用窗口装饰
        gtk_window.set_decorated(false);

        // 设置窗口为全局显示
        gtk_window.stick();

        // 允许提醒窗口获得焦点：Linux 用窗口内 keydown 处理 Esc，
        // 不再注册系统级 XGrabKey，避免漏注销时吞掉其他应用的 ESC。
        gtk_window.set_accept_focus(true);
        gtk_window.set_can_focus(true);

        // 设置为跳过窗口管理器
        gtk_window.set_skip_taskbar_hint(true);
        gtk_window.set_skip_pager_hint(true);

        // 增强半透明效果 - 仅在支持合成的情况下
        if LinuxWindowExt::has_compositing_support() {
            // 设置窗口透明度
            gtk_window.set_opacity(0.95); // 95% 不透明度，类似 macOS 效果

            // 启用 RGBA 视觉效果
            let widget = gtk_window.upcast_ref::<gtk::Widget>();
            if let Some(screen) = widget.screen() {
                if let Some(rgba_visual) = screen.rgba_visual() {
                    gtk_window.set_visual(Some(&rgba_visual));
                }
            }

            // 设置 app_paintable 允许自定义绘制
            gtk_window.set_app_paintable(true);
        }

        println!("窗口属性设置完成");
    }

    set_window_always_on_top(&window);
    set_visible_on_all_workspaces(&window);

    // 尝试在所有工作区显示
    if let Ok(id) = window.title() {
        let _ = LinuxWindowExt::make_visible_on_all_workspaces(&id);
    }
}

/// 单次聚焦动作（可能在主线程执行），不含兜底调度。
fn focus_window_once(window: &tauri::WebviewWindow) {
    let _ = window.set_focus();
    if let Ok(gtk_window) = window.gtk_window() {
        gtk_window.present();
        gtk_window.grab_focus();
    }
}

/// 让提醒窗口真正拿到键盘焦点，使页面内的 Escape 监听生效。
/// 只在上屏后调用，隐藏后窗口自然收不到按键，不会干扰其他应用；
/// 同时启动短时失焦重聚兜底，缓解部分 WM 忽略首次聚焦请求。
fn focus_reminder_window(window: &tauri::WebviewWindow) {
    focus_window_once(window);
    start_focus_guard(window, focus_window_once);
}

fn set_window_always_on_top(window: &tauri::WebviewWindow) {
    if let Ok(gtk_window) = window.gtk_window() {
        // 确保窗口总是在顶层
        gtk_window.set_keep_above(true);
    }
}

fn set_visible_on_all_workspaces(window: &tauri::WebviewWindow) {
    if let Ok(gtk_window) = window.gtk_window() {
        // 使窗口在所有工作区可见
        gtk_window.stick();

        // 与创建时保持一致，避免覆盖成 Utility 后 WM 拒绝给焦点
        gtk_window.set_type_hint(gtk::gdk::WindowTypeHint::Normal);

        // 设置为非模态，允许其他窗口获得焦点
        gtk_window.set_modal(false);

        // 确保透明效果在所有工作区都有效
        if LinuxWindowExt::has_compositing_support() {
            gtk_window.set_opacity(0.95);

            let widget = gtk_window.upcast_ref::<gtk::Widget>();
            if let Some(screen) = widget.screen() {
                if let Some(rgba_visual) = screen.rgba_visual() {
                    gtk_window.set_visual(Some(&rgba_visual));
                }
            }

            gtk_window.set_app_paintable(true);
        }
    }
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
        if let Some(index) = focus_index_for_cursor(app_handle, &visible_targets) {
            if let Some(next) = app_handle.get_webview_window(&format!("reminder_{}", index)) {
                focus_reminder_window(&next);
            }
        }
    }
}
