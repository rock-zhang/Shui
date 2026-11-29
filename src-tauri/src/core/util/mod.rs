#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

#[cfg(target_os = "linux")]
pub use linux::*;
#[cfg(target_os = "macos")]
pub use macos::*;
#[cfg(target_os = "windows")]
pub use windows::*;

pub fn is_frontapp_in_whitelist(whitelist_apps: &Vec<String>) -> bool {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        return check_whitelist(whitelist_apps);
    }

    // Linux 没有实现前台应用识别：提醒前置检查恒返回 false，即不因白名单抑制提醒。
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = whitelist_apps;

    false
}

pub async fn get_installed_apps(app: &tauri::AppHandle) -> Vec<String> {
    #[cfg(target_os = "macos")]
    {
        return get_local_installed_apps().await;
    }

    // Windows 的枚举是同步的注册表遍历，不需要 async 运行时。
    #[cfg(target_os = "windows")]
    {
        return get_local_installed_apps(app);
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = app;

    vec![]
}
