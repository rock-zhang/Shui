#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_os = "windows")]
mod windows;

#[cfg(target_os = "linux")]
mod linux;

#[cfg(target_os = "macos")]
pub use macos::*;

#[cfg(target_os = "windows")]
pub use windows::*;

#[cfg(target_os = "linux")]
pub use linux::*;

#[cfg(not(target_os = "android"))]
use tauri::Manager;

// Android 只有一个 Activity / 一个 WebView，没有多显示器全屏提醒窗口。
// 提醒改为「原生通知 + App 内全屏 overlay」，这三个入口保留空实现，
// 让共享的 reminder_session / commands 代码无需平台分支。
#[cfg(target_os = "android")]
pub fn show_reminder(_app_handle: &tauri::AppHandle) {}

#[cfg(target_os = "android")]
pub fn hide_reminder(_app_handle: &tauri::AppHandle) {}

#[cfg(target_os = "android")]
pub fn hide_reminder_single(_app_handle: &tauri::AppHandle, _label: &str) {}

/// 本次提醒该铺哪些显示器，返回值对应 `reminder_{index}` 窗口标签里的下标。
///
/// 历史行为是「所有屏都铺」，设置项只让用户把范围收窄到主屏，因此默认值
/// 必须继续返回全部下标。主屏用 `primary_monitor()` 判定，再按位置在
/// `available_monitors()` 里找回下标——两者不是同一个列表。
#[cfg(not(target_os = "android"))]
pub(crate) fn reminder_target_indexes(
    app_handle: &tauri::AppHandle,
    monitors: &[tauri::Monitor],
) -> Vec<usize> {
    use crate::core::store::settings::AppSettings;

    let scope = AppSettings::load_from_store::<tauri::Wry>(app_handle).full_screen_scope;
    let positions: Vec<(i32, i32)> = monitors
        .iter()
        .map(|monitor| (monitor.position().x, monitor.position().y))
        .collect();
    let primary_position = app_handle
        .primary_monitor()
        .ok()
        .flatten()
        .map(|monitor| (monitor.position().x, monitor.position().y));

    resolve_target_indexes(scope, &positions, primary_position)
}

/// `reminder_target_indexes` 的纯逻辑部分：给定各显示器位置与主屏位置，
/// 算出本次要铺的下标。拆出来是为了能单测主屏下标、回退等分支。
#[cfg(not(target_os = "android"))]
pub(crate) fn resolve_target_indexes(
    scope: crate::core::store::settings::ReminderScope,
    monitor_positions: &[(i32, i32)],
    primary_position: Option<(i32, i32)>,
) -> Vec<usize> {
    use crate::core::store::settings::ReminderScope;

    match scope {
        ReminderScope::All => (0..monitor_positions.len()).collect(),
        ReminderScope::Primary => {
            // 取不到主屏（极少数无头环境）时退回第一个显示器，别让提醒不出现。
            let index = primary_position
                .and_then(|position| {
                    monitor_positions
                        .iter()
                        .position(|monitor| *monitor == position)
                })
                .unwrap_or(0);
            vec![index]
        }
    }
}

/// 窗口标签是否属于本次要铺的目标集合。
#[cfg(not(target_os = "android"))]
pub(crate) fn is_reminder_target(label: &str, targets: &[usize]) -> bool {
    targets
        .iter()
        .any(|index| label == format!("reminder_{}", index))
}

/// 当前所有 `reminder_*` 窗口的标签。
///
/// 关闭提醒时不按 `available_monitors()` 的下标遍历：提醒显示期间拔掉一块屏
/// 后，显示器数量会变短，而窗口标签还停在旧下标上，按数量遍历会漏关，
/// 残留窗口会一直盖在屏幕上。
#[cfg(not(target_os = "android"))]
pub(crate) fn reminder_window_labels(app_handle: &tauri::AppHandle) -> Vec<String> {
    app_handle
        .webview_windows()
        .into_keys()
        .filter(|label| label.starts_with("reminder_"))
        .collect()
}

pub fn show_reminder_windows(app_handle: &tauri::AppHandle) {
    show_reminder(app_handle);
}

/// 启动阶段预创建全屏提醒窗口并保持隐藏，到点时只 `show()`。
///
/// 若等到「到点」才创建，窗口会先于页面首帧出现在屏幕上：用户看到的是一块透明
/// 但拦截点击的全屏遮挡（dev 下页面还要现场编译，空白会持续数秒）。
#[cfg(target_os = "macos")]
pub fn prewarm_reminder_windows(app_handle: &tauri::AppHandle) {
    prewarm_reminder(app_handle);
}

/// Windows / Linux / Android 仍按需创建提醒窗口，这里保持空实现。
#[cfg(not(target_os = "macos"))]
pub fn prewarm_reminder_windows(_app_handle: &tauri::AppHandle) {}

pub fn hide_reminder_windows(app_handle: &tauri::AppHandle) {
    hide_reminder(app_handle);
}

pub fn hide_reminder_window(app_handle: &tauri::AppHandle, label: &str) {
    hide_reminder_single(app_handle, label);
}

#[cfg(all(test, not(target_os = "android")))]
mod tests {
    use super::resolve_target_indexes;
    use crate::core::store::settings::ReminderScope;

    #[test]
    fn all_scope_targets_every_monitor() {
        let positions = [(0, 0), (1920, 0), (3840, 0)];
        assert_eq!(
            resolve_target_indexes(ReminderScope::All, &positions, Some((0, 0))),
            vec![0, 1, 2]
        );
    }

    #[test]
    fn primary_scope_uses_the_primary_index_not_zero() {
        // 主屏是第二块屏时，不能想当然地认为主屏就是下标 0。
        let positions = [(0, 0), (1920, 0)];
        assert_eq!(
            resolve_target_indexes(ReminderScope::Primary, &positions, Some((1920, 0))),
            vec![1]
        );
    }

    #[test]
    fn primary_scope_falls_back_to_first_monitor() {
        let positions = [(0, 0), (1920, 0)];
        // 取不到主屏位置（无头/镜像）或位置对不上时退回第一块，别让提醒不出现。
        assert_eq!(
            resolve_target_indexes(ReminderScope::Primary, &positions, None),
            vec![0]
        );
        assert_eq!(
            resolve_target_indexes(ReminderScope::Primary, &positions, Some((999, 999))),
            vec![0]
        );
    }
}
