mod ext;
mod window_impl;

pub use ext::LinuxWindowExt;
pub use window_impl::*;

/// Wayland 协议没有「窗口置顶」这个概念，GTK 的 `set_keep_above` 在 Wayland
/// 后端是空实现，tao 也只能调到它。结果就是桌面小组件「窗口置顶」开关、
/// 全屏提醒覆盖其他窗口在 Wayland 会话下全部失效。
///
/// 会话是 Wayland 且存在 XWayland（`DISPLAY` 可用）时改走 X11 后端：
/// X11 的 `_NET_WM_STATE_ABOVE` 由 Mutter / KWin 正常响应，置顶与全屏覆盖恢复。
/// 必须在 GTK 初始化（`Builder::run`）之前调用；用户自己设了 `GDK_BACKEND`
/// 或纯 Wayland 无 XWayland 时保持原样。
pub fn prefer_x11_backend_for_stacking() {
    if std::env::var_os("GDK_BACKEND").is_some() {
        return;
    }
    let on_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some()
        || std::env::var("XDG_SESSION_TYPE")
            .map(|session| session.eq_ignore_ascii_case("wayland"))
            .unwrap_or(false);
    if !on_wayland || std::env::var_os("DISPLAY").is_none() {
        return;
    }
    std::env::set_var("GDK_BACKEND", "x11");
}
