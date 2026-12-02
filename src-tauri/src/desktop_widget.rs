// 桌面专属：桌面小组件小窗（Tauri 仿 Widget）。
//
// 一个 340×132 的无边框透明小窗，挂在桌面右下角，可拖动（前端 data-tauri-drag-region），
// 并常驻在其他普通窗口之上（always_on_top）。
// 独立线程每 2 秒巡检一次：其他 App 全屏 / 锁屏 / 息屏时自动隐藏，恢复后自动显示。
// Android 没有「桌面小组件窗口」的概念，整个模块不参与编译。
#![cfg(not(target_os = "android"))]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager};
use tauri_plugin_store::StoreExt;

const WIDGET_LABEL: &str = "desktop_widget";
const WIDGET_WIDTH: f64 = 340.0;
/// 高度按左侧文本四行（标题 / 水量 / 下一杯 / 快捷杯量）在英文等长文案下也放得下。
const WIDGET_HEIGHT: f64 = 132.0;
const MONITOR_INTERVAL: Duration = Duration::from_secs(2);

/// 小窗位置独立存一个文件：config store 的 `general` 整对象由前端读写，
/// 两边并发写同一 key 会互相覆盖，位置这类纯原生状态单独放。
const WIDGET_STORE: &str = "desktop_widget_store.json";
const POSITION_KEY: &str = "position";
/// 判断已保存位置是否还在屏幕内时，至少要有这么大一块可见，否则回退默认位置。
const MIN_VISIBLE_WIDTH: f64 = 80.0;
const MIN_VISIBLE_HEIGHT: f64 = 50.0;

/// 设置页开关的进程内镜像：巡检线程不回读 store（store 是持锁同步的，别堵它）。
static ENABLED: AtomicBool = AtomicBool::new(false);
/// 「窗口置顶」开关（设置页可关，默认开）：建窗与运行中切换都以它为准。
static ALWAYS_ON_TOP: AtomicBool = AtomicBool::new(true);
/// 当前可见性（启用 且 未被全屏/锁屏隐藏）。避免每 2 秒重复 show/hide。
static SHOULD_BE_VISIBLE: AtomicBool = AtomicBool::new(false);
/// 拖动后的最新位置（逻辑坐标）。拖动事件只写这里，落盘交给巡检线程节流。
static LAST_POSITION: Mutex<Option<(f64, f64)>> = Mutex::new(None);
static POSITION_DIRTY: AtomicBool = AtomicBool::new(false);

/// 设置页开关命令：`invoke("set_desktop_widget", { enabled: boolean })`。
/// 设置的持久化由前端写 config store（general.isDesktopWidget），这里只管窗口生命周期。
#[tauri::command]
pub fn set_desktop_widget(app_handle: tauri::AppHandle, enabled: bool) {
    set_enabled(app_handle, enabled);
}

/// 设置页「窗口置顶」开关：`invoke("set_desktop_widget_always_on_top", { alwaysOnTop: boolean })`。
/// 持久化同样由前端写 config store（general.isDesktopWidgetAlwaysOnTop），这里只管窗口层级。
#[tauri::command]
pub fn set_desktop_widget_always_on_top(
    app_handle: tauri::AppHandle,
    always_on_top: bool,
) {
    ALWAYS_ON_TOP.store(always_on_top, Ordering::SeqCst);
    let app = app_handle.clone();
    let _ = app_handle.run_on_main_thread(move || {
        if let Some(window) = app.get_webview_window(WIDGET_LABEL) {
            if let Err(error) = window.set_always_on_top(always_on_top) {
                eprintln!("[widget] 更新窗口置顶失败: {error}");
            }
        }
    });
}

/// 启动时调用：读 store 开关决定是否显示小窗，并拉起全屏/锁屏巡检线程。
pub fn init(app_handle: &tauri::AppHandle) {
    ALWAYS_ON_TOP.store(read_always_on_top_from_store(app_handle), Ordering::SeqCst);
    let enabled = read_enabled_from_store(app_handle);
    if enabled {
        set_enabled(app_handle.clone(), true);
    }

    let handle = app_handle.clone();
    let _ = std::thread::Builder::new()
        .name("widget-monitor".into())
        .spawn(move || monitor_loop(handle));
}

/// 点击小窗进度环时唤起主窗口（`invoke("open_desktop_widget_main")`）。
#[tauri::command]
pub fn open_desktop_widget_main(app_handle: tauri::AppHandle) {
    if let Err(error) = crate::startup::show_main_window(&app_handle) {
        eprintln!("[widget] 唤起主窗口失败: {error}");
    }
}

/// 设置页开关。开启：创建（或复活）小窗；关闭：直接销毁窗口释放 WebView。
pub fn set_enabled(app_handle: tauri::AppHandle, enabled: bool) {
    ENABLED.store(enabled, Ordering::SeqCst);
    SHOULD_BE_VISIBLE.store(enabled, Ordering::SeqCst);
    if enabled {
        create_or_show_on_main_thread(&app_handle);
    } else {
        // 关闭前先把当前位置记下来：窗口一销毁就读不到了。
        if let Some(window) = app_handle.get_webview_window(WIDGET_LABEL) {
            capture_position(&window);
        }
        flush_position(&app_handle);
        let app = app_handle.clone();
        let _ = app_handle.run_on_main_thread(move || {
            if let Some(window) = app.get_webview_window(WIDGET_LABEL) {
                let _ = window.close();
            }
        });
    }
}

fn read_enabled_from_store(app_handle: &tauri::AppHandle) -> bool {
    read_general_flag(app_handle, "isDesktopWidget").unwrap_or(false)
}

/// 「窗口置顶」开关：旧版本没有这个字段，默认开启。
fn read_always_on_top_from_store(app_handle: &tauri::AppHandle) -> bool {
    read_general_flag(app_handle, "isDesktopWidgetAlwaysOnTop").unwrap_or(true)
}

fn read_general_flag(app_handle: &tauri::AppHandle, key: &str) -> Option<bool> {
    app_handle
        .store(crate::core::store::settings::store_files::CONFIG)
        .ok()
        .and_then(|store| store.get(crate::core::store::settings::config_store_category::GENERAL))
        .and_then(|general| general.get(key).and_then(|value| value.as_bool()))
}

fn monitor_loop(app_handle: tauri::AppHandle) {
    loop {
        std::thread::sleep(MONITOR_INTERVAL);
        flush_position(&app_handle);

        if !ENABLED.load(Ordering::SeqCst) {
            continue;
        }

        // 锁屏/息屏判定只是原子读，先查：屏幕关着时没必要再遍历窗口列表；
        // 全屏检测在 macOS 要调 CGWindowListCopyWindowInfo、Windows 要查
        // SHQueryUserNotificationState，是这轮巡检里唯一的系统级开销。
        if crate::timer::is_system_inactive() {
            if SHOULD_BE_VISIBLE.swap(false, Ordering::SeqCst) {
                hide_on_main_thread(&app_handle);
            }
            continue;
        }

        let fullscreen = is_fullscreen_app_active();
        let desired = !fullscreen;

        if desired != SHOULD_BE_VISIBLE.load(Ordering::SeqCst) {
            SHOULD_BE_VISIBLE.store(desired, Ordering::SeqCst);
            if desired {
                create_or_show_on_main_thread(&app_handle);
            } else {
                hide_on_main_thread(&app_handle);
            }
        }
    }
}

fn create_or_show_on_main_thread(app_handle: &tauri::AppHandle) {
    let app = app_handle.clone();
    let _ = app_handle.run_on_main_thread(move || {
        create_or_show(&app);
    });
}

fn hide_on_main_thread(app_handle: &tauri::AppHandle) {
    let app = app_handle.clone();
    let _ = app_handle.run_on_main_thread(move || {
        if let Some(window) = app.get_webview_window(WIDGET_LABEL) {
            let _ = window.hide();
        }
    });
}

fn create_or_show(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window(WIDGET_LABEL) {
        let _ = window.show();
        return;
    }

    let builder = tauri::WebviewWindowBuilder::new(
        app,
        WIDGET_LABEL,
        tauri::WebviewUrl::App("widget/".into()),
    )
    .title("Shui Widget")
    .inner_size(WIDGET_WIDTH, WIDGET_HEIGHT)
    .decorations(false)
    .transparent(true)
    .resizable(false)
    .focused(false)
    .shadow(false)
    .skip_taskbar(true)
    .visible_on_all_workspaces(true)
    // 常驻在其他 App 窗口之上（设置页可关，默认开）：
    // 用户切到别的应用时不被遮挡。全屏 / 锁屏场景由巡检线程主动隐藏，避免压住全屏内容。
    .always_on_top(ALWAYS_ON_TOP.load(Ordering::SeqCst))
    // 先隐藏，恢复位置后再 show，避免小窗在建好后闪一下默认位置。
    .visible(false);

    match builder.build() {
        Ok(window) => {
            if let Some(position) = resolve_position(app) {
                let _ = window.set_position(position);
            }
            // 拖动后的位置交给巡检线程节流落盘，避免拖动过程中频繁写文件。
            // 闭包里只持有 AppHandle：持有窗口句柄会形成自引用，窗口销毁后也回收不掉。
            let app_handle = window.app_handle().clone();
            window.on_window_event(move |event| {
                if let tauri::WindowEvent::Moved(_) = event {
                    if let Some(widget) = app_handle.get_webview_window(WIDGET_LABEL) {
                        capture_position(&widget);
                    }
                }
            });
            let _ = window.show();
        }
        Err(error) => eprintln!("[widget] 创建桌面小组件窗口失败: {error}"),
    }
}

/// 优先恢复用户上次拖动的位置；位置已不在任何屏幕内（拔掉副屏等）时回退默认位置。
/// 全程用物理像素：多屏不同缩放比时逻辑坐标没有统一口径，用物理坐标才不会错位。
fn resolve_position(app: &tauri::AppHandle) -> Option<tauri::PhysicalPosition<i32>> {
    if let Some((x, y)) = read_saved_position(app) {
        if is_position_visible(app, x, y) {
            return Some(tauri::PhysicalPosition::new(x as i32, y as i32));
        }
    }

    let monitor = app
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| app.available_monitors().ok().and_then(|list| list.into_iter().next()))?;
    let scale = monitor.scale_factor();
    let width = (WIDGET_WIDTH * scale) as i32;
    let height = (WIDGET_HEIGHT * scale) as i32;
    let margin_x = (24.0 * scale) as i32;
    let margin_y = (48.0 * scale) as i32;
    Some(tauri::PhysicalPosition::new(
        (monitor.position().x + monitor.size().width as i32 - width - margin_x).max(0),
        (monitor.position().y + monitor.size().height as i32 - height - margin_y).max(0),
    ))
}

fn read_saved_position(app: &tauri::AppHandle) -> Option<(f64, f64)> {
    let store = app.store(WIDGET_STORE).ok()?;
    let position = store.get(POSITION_KEY)?;
    Some((
        position.get("x")?.as_f64()?,
        position.get("y")?.as_f64()?,
    ))
}

fn is_position_visible(app: &tauri::AppHandle, x: f64, y: f64) -> bool {
    let Ok(monitors) = app.available_monitors() else {
        return false;
    };
    // 首次开机自启时显示器可能还在休眠，此时拿不到屏幕信息：
    // 不因此否定已保存的位置，否则会把用户拖过的位置覆盖成右下角。
    if monitors.is_empty() {
        return true;
    }
    monitors.iter().any(|monitor| {
        let scale = monitor.scale_factor();
        let left = monitor.position().x as f64;
        let top = monitor.position().y as f64;
        let width = monitor.size().width as f64;
        let height = monitor.size().height as f64;
        // 换算成该屏物理像素下的最小可见区域，避免高缩放下判定过于宽松。
        let min_width = MIN_VISIBLE_WIDTH * scale;
        let min_height = MIN_VISIBLE_HEIGHT * scale;
        let widget_width = WIDGET_WIDTH * scale;
        let widget_height = WIDGET_HEIGHT * scale;
        x + widget_width - min_width > left
            && x + min_width < left + width
            && y + widget_height - min_height > top
            && y + min_height < top + height
    })
}

/// 把窗口当前物理坐标记到内存里，等巡检线程落盘。
fn capture_position(window: &tauri::WebviewWindow) {
    let Ok(position) = window.outer_position() else {
        return;
    };
    *LAST_POSITION.lock().unwrap() = Some((position.x as f64, position.y as f64));
    POSITION_DIRTY.store(true, Ordering::SeqCst);
}

fn flush_position(app: &tauri::AppHandle) {
    if !POSITION_DIRTY.swap(false, Ordering::SeqCst) {
        return;
    }
    let Some((x, y)) = *LAST_POSITION.lock().unwrap() else {
        return;
    };
    let Ok(store) = app.store(WIDGET_STORE) else {
        return;
    };
    store.set(POSITION_KEY, serde_json::json!({ "x": x, "y": y }));
    if let Err(error) = store.save() {
        eprintln!("[widget] 保存小组件位置失败: {error}");
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use core_foundation::array::{CFArray, CFArrayRef};
    use core_foundation::base::TCFType;
    use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
    use core_foundation::number::CFNumber;
    use core_foundation::string::{CFString, CFStringRef};
    use core_graphics::window::{
        CGWindowListCopyWindowInfo, kCGNullWindowID, kCGWindowBounds, kCGWindowLayer,
        kCGWindowListExcludeDesktopElements, kCGWindowListOptionOnScreenOnly, kCGWindowOwnerPID,
    };
    use objc::{class, msg_send, sel, sel_impl};
    use objc::runtime::Object;
    use tauri_nspanel::cocoa::foundation::NSRect;

    /// 其他 App 有窗口正好铺满某个显示器（macOS 全屏的判定特征）时返回 true。
    /// 只比对宽高，不比对坐标：CGWindowBounds 与 NSScreen.frame 的全局坐标系
    /// 原点方向相反（上左 vs 下左），多屏下比对 Y 必错。
    pub fn is_fullscreen_app_active() -> bool {
        unsafe {
            let list_ref: CFArrayRef = CGWindowListCopyWindowInfo(
                kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements,
                kCGNullWindowID,
            );
            if list_ref.is_null() {
                return false;
            }
            let list = CFArray::<CFDictionary>::wrap_under_create_rule(list_ref);
            let my_pid = std::process::id() as i32;

            let mut foreign_fullscreen_sizes: Vec<(f64, f64)> = Vec::new();
            for window in list.iter() {
                let layer = dict_number(&window, kCGWindowLayer).unwrap_or(-1.0);
                if layer != 0.0 {
                    continue;
                }
                let pid = dict_number(&window, kCGWindowOwnerPID).unwrap_or(my_pid as f64);
                if (pid as i32) == my_pid {
                    continue;
                }
                let bounds_ref = window.find(kCGWindowBounds as *const _).map(|value| unsafe {
                    CFDictionary::wrap_under_get_rule(*value as CFDictionaryRef)
                });
                if let Some(bounds) = bounds_ref {
                    let width = dict_number(&bounds, cf_string("Width")).unwrap_or(0.0);
                    let height = dict_number(&bounds, cf_string("Height")).unwrap_or(0.0);
                    if width > 200.0 && height > 200.0 {
                        foreign_fullscreen_sizes.push((width, height));
                    }
                }
            }
            if foreign_fullscreen_sizes.is_empty() {
                return false;
            }

            // NSScreen.frame 与 CGWindowBounds 同为点单位（Retina 无需换算）。
            let screens: *mut Object = msg_send![class!(NSScreen), screens];
            if screens.is_null() {
                return false;
            }
            let count: usize = msg_send![screens, count];
            for index in 0..count {
                let screen: *mut Object = msg_send![screens, objectAtIndex: index];
                let frame: NSRect = msg_send![screen, frame];
                if foreign_fullscreen_sizes.iter().any(|(width, height)| {
                    (width - frame.size.width).abs() < 2.0
                        && (height - frame.size.height).abs() < 2.0
                }) {
                    return true;
                }
            }
            false
        }
    }

    fn cf_string(value: &'static str) -> CFStringRef {
        CFString::from_static_string(value).as_concrete_TypeRef()
    }

    fn dict_number(dict: &CFDictionary, key: CFStringRef) -> Option<f64> {
        unsafe {
            dict.find(key as *const _)
                .and_then(|value| CFNumber::wrap_under_get_rule(*value as *const _).to_f64())
        }
    }
}

#[cfg(target_os = "macos")]
pub use macos::*;

#[cfg(target_os = "windows")]
mod windows {
    // SHQueryUserNotificationState 是 Windows 官方给「有没有全屏应用在跑」的判定接口：
    // QUNS_NOT_PRESENT(1)=锁屏/屏保、QUNS_BUSY(2)=全屏应用运行、QUNS_RUNNING_DOS_APPS(3)、
    // QUNS_PRESENTATION_MODE(4)、QUNS_APP(7)=独占全屏（游戏）。勿扰时段(6)不算全屏。
    pub fn is_fullscreen_app_active() -> bool {
        use winapi::um::shellapi::{SHQueryUserNotificationState, QUERY_USER_NOTIFICATION_STATE};

        unsafe {
            let mut state: QUERY_USER_NOTIFICATION_STATE = std::mem::zeroed();
            if SHQueryUserNotificationState(&mut state) != 0 {
                return false;
            }
            matches!(state as i32, 1 | 2 | 3 | 4 | 7)
        }
    }
}

#[cfg(target_os = "windows")]
pub use windows::*;

#[cfg(target_os = "linux")]
mod linux {
    // X11/Wayland 下「前台窗口铺满屏幕」各桌面环境口径不一（Wayland 协议根本
    // 不暴露窗口几何），先不实现：锁屏/息屏隐藏仍由 timer 的系统闸门兜底。
    pub fn is_fullscreen_app_active() -> bool {
        false
    }
}

#[cfg(target_os = "linux")]
pub use linux::*;

#[cfg(test)]
mod tests {
    /// 保存的旧值快照：ENABLED/SHOULD_BE_VISIBLE 是全局原子，测试只验证纯逻辑。
    #[test]
    fn monitor_flags_default_off() {
        assert!(!super::ENABLED.load(std::sync::atomic::Ordering::SeqCst));
    }
}
