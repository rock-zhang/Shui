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

#[cfg(desktop)]
use std::sync::atomic::{AtomicU64, Ordering};
#[cfg(desktop)]
use std::sync::Arc;
#[cfg(desktop)]
use tauri::Manager;

/// 聚焦兜底：提醒弹出后的短窗口内若窗口没抢到焦点或随后失焦，定时重试聚焦。
/// 缓解 Windows `SetForegroundWindow` 前台锁与 Linux WM 聚焦策略差异导致的
/// 「提醒已弹出但按 Esc 没反应」。超过观察窗后不再抢焦，避免与用户操作拉锯。
#[cfg(desktop)]
const REFOCUS_GUARD_INTERVAL_MS: u64 = 300;
#[cfg(desktop)]
const REFOCUS_GUARD_TICKS: usize = 10;

/// 每次「主提醒窗口聚焦」递增，新的聚焦请求会让旧窗口的兜底任务自动失效
/// （避免多屏切换焦点时两块窗口互相抢焦）。
#[cfg(desktop)]
static FOCUS_GENERATION: AtomicU64 = AtomicU64::new(0);

#[cfg(desktop)]
fn should_refocus(
    generation: u64,
    current_generation: u64,
    active: bool,
    visible: bool,
    any_reminder_focused: bool,
) -> bool {
    generation == current_generation && active && visible && !any_reminder_focused
}

/// 当前是否有任意一块提醒窗口持有键盘焦点。
///
/// 每块提醒窗口的页面都挂了本地 Esc 监听，任意一块聚焦都能关闭会话；
/// 多屏下用户主动点到副屏提醒窗口时应视为聚焦成功，不必把焦点抢回主目标屏。
#[cfg(desktop)]
fn any_reminder_window_focused(app_handle: &tauri::AppHandle) -> bool {
    reminder_window_labels(app_handle)
        .into_iter()
        .filter_map(|label| app_handle.get_webview_window(&label))
        .any(|window| window.is_focused().unwrap_or(false))
}

/// 只对主目标提醒窗口调用；`focus_once` 会在主线程执行，可安全调用 GTK/Tauri API。
#[cfg(desktop)]
pub(crate) fn start_focus_guard<F>(window: &tauri::WebviewWindow, focus_once: F)
where
    F: Fn(&tauri::WebviewWindow) + Send + Sync + 'static,
{
    let generation = FOCUS_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let window = window.clone();
    let app = window.app_handle().clone();
    let focus_once = Arc::new(focus_once);
    std::thread::spawn(move || {
        for _ in 0..REFOCUS_GUARD_TICKS {
            std::thread::sleep(std::time::Duration::from_millis(REFOCUS_GUARD_INTERVAL_MS));
            let current_generation = FOCUS_GENERATION.load(Ordering::SeqCst);
            let active = crate::reminder_session::is_active();
            let visible = window.is_visible().unwrap_or(false);
            if generation != current_generation || !active || !visible {
                return;
            }
            if any_reminder_window_focused(&app) {
                continue;
            }
            let guard_window = window.clone();
            let guard_app = app.clone();
            let focus = focus_once.clone();
            let _ = window.run_on_main_thread(move || {
                if should_refocus(
                    generation,
                    FOCUS_GENERATION.load(Ordering::SeqCst),
                    crate::reminder_session::is_active(),
                    guard_window.is_visible().unwrap_or(false),
                    any_reminder_window_focused(&guard_app),
                ) {
                    focus(&guard_window);
                }
            });
        }
    });
}

// 移动端只有一个 Activity / 一个 WebView，没有多显示器全屏提醒窗口。
// 提醒改为「原生通知 + App 内全屏 overlay」，这三个入口保留空实现，
// 让共享的 reminder_session / commands 代码无需平台分支。
#[cfg(mobile)]
pub fn show_reminder(_app_handle: &tauri::AppHandle) {}

#[cfg(mobile)]
pub fn hide_reminder(_app_handle: &tauri::AppHandle) {}

#[cfg(mobile)]
pub fn hide_reminder_single(_app_handle: &tauri::AppHandle, _label: &str) {}

/// 本次提醒该铺哪些显示器，返回值对应 `reminder_{index}` 窗口标签里的下标。
///
/// 历史行为是「所有屏都铺」，设置项只让用户把范围收窄到主屏，因此默认值
/// 必须继续返回全部下标。主屏用 `primary_monitor()` 判定，再按位置在
/// `available_monitors()` 里找回下标——两者不是同一个列表。
#[cfg(desktop)]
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
#[cfg(desktop)]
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

/// 多屏下由鼠标所在屏决定哪块提醒窗口拿键盘焦点：若光标落在本次提醒的目标屏
/// 上就聚焦那块屏，否则（光标在副屏但只铺主屏、取不到光标等）回退到第一个目标屏。
///
/// 矩形用 `(x, y, width, height)` 物理像素表示，支持负坐标（副屏在主屏左侧）。
#[cfg(desktop)]
pub(crate) fn resolve_focus_index(
    targets: &[usize],
    monitor_rects: &[(i32, i32, u32, u32)],
    cursor: Option<(f64, f64)>,
) -> Option<usize> {
    let cursor_monitor = cursor.and_then(|(x, y)| {
        monitor_rects.iter().position(|&(mx, my, w, h)| {
            x >= mx as f64
                && x < mx as f64 + w as f64
                && y >= my as f64
                && y < my as f64 + h as f64
        })
    });
    cursor_monitor
        .filter(|index| targets.contains(index))
        .or_else(|| targets.first().copied())
}

/// 从 AppHandle 侧读取当前显示器布局与光标位置，算出应聚焦的目标下标。
/// 单窗口隐藏后需要把焦点转给剩余窗口时复用。
#[cfg(desktop)]
pub(crate) fn focus_index_for_cursor(
    app_handle: &tauri::AppHandle,
    targets: &[usize],
) -> Option<usize> {
    let Ok(monitors) = app_handle.available_monitors() else {
        return targets.first().copied();
    };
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
    resolve_focus_index(targets, &rects, cursor)
}

/// 窗口标签是否属于本次要铺的目标集合。
#[cfg(desktop)]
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
#[cfg(desktop)]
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

/// Windows / Linux 仍按需创建提醒窗口，但创建后先隐藏，页面加载完成再上屏；
/// Android 使用应用内 overlay，这里同样保持空实现。
#[cfg(not(target_os = "macos"))]
pub fn prewarm_reminder_windows(_app_handle: &tauri::AppHandle) {}

pub fn hide_reminder_windows(app_handle: &tauri::AppHandle) {
    hide_reminder(app_handle);
}

pub fn hide_reminder_window(app_handle: &tauri::AppHandle, label: &str) {
    hide_reminder_single(app_handle, label);
}

#[cfg(all(test, desktop))]
mod tests {
    use super::{resolve_focus_index, resolve_target_indexes};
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

    #[test]
    fn focus_follows_the_monitor_under_the_cursor() {
        let rects = [(0, 0, 1920, 1080), (1920, 0, 2560, 1440), (-1280, 0, 1280, 800)];
        assert_eq!(resolve_focus_index(&[0, 1, 2], &rects, Some((2500.0, 500.0))), Some(1));
        // 副屏在主屏左侧、坐标为负时同样命中
        assert_eq!(resolve_focus_index(&[0, 1, 2], &rects, Some((-100.0, 100.0))), Some(2));
        assert_eq!(resolve_focus_index(&[0, 1, 2], &rects, Some((10.0, 10.0))), Some(0));
    }

    #[test]
    fn focus_matches_every_sample_point_across_misaligned_triple_monitors() {
        // 三屏错位布局：左副屏负 x、右副屏负 y（模拟桌面高低不齐）
        let rects = [(-1280, 0, 1280, 800), (0, 0, 1920, 1080), (1920, -500, 2560, 1440)];
        let targets = [0, 1, 2];
        for (index, &(x, y, w, h)) in rects.iter().enumerate() {
            for fx in [0.01, 0.5, 0.99] {
                for fy in [0.01, 0.5, 0.99] {
                    let point = (x as f64 + w as f64 * fx, y as f64 + h as f64 * fy);
                    assert_eq!(
                        resolve_focus_index(&targets, &rects, Some(point)),
                        Some(index),
                        "cursor {point:?} should focus monitor {index}"
                    );
                }
            }
        }
    }

    #[test]
    fn focus_falls_back_when_cursor_is_outside_targets() {
        let rects = [(0, 0, 1920, 1080), (1920, 0, 2560, 1440)];
        // 只铺主屏但鼠标在副屏：应聚焦唯一目标屏
        assert_eq!(resolve_focus_index(&[0], &rects, Some((2500.0, 500.0))), Some(0));
        // 取不到光标或坐标落在屏幕间隙
        assert_eq!(resolve_focus_index(&[1, 0], &rects, None), Some(1));
        assert_eq!(resolve_focus_index(&[0, 1], &rects, Some((1919.9, 2000.0))), Some(0));
    }

    #[test]
    fn focus_guard_only_refocuses_current_active_visible_unfocused_windows() {
        assert!(super::should_refocus(3, 3, true, true, false));
        assert!(!super::should_refocus(2, 3, true, true, false)); // 焦点已交给别的窗口
        assert!(!super::should_refocus(3, 3, false, true, false)); // 会话已结束
        assert!(!super::should_refocus(3, 3, true, false, false)); // 窗口已隐藏
        assert!(!super::should_refocus(3, 3, true, true, true)); // 已有提醒窗口聚焦（含副屏）
    }
}
