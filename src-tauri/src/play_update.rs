//! Google Play 渠道应用内更新（Play In-App Updates）桥接。
//!
//! 真正的版本查询、FLEXIBLE 更新流程与完成重启都在 Kotlin
//! （PlayUpdatePlugin）完成；这里只做参数转交与错误透传。
//!
//! 与侧载自更新（`sideload_update.rs`）的区别：
//! - 侧载包从 GitHub Release 清单比对 versionName，自己下载 APK 并拉起安装器；
//! - Play 包走 Google 官方 `app-update`，版本比较由 Play 按 versionCode 完成，
//!   应用内只负责拉起系统的更新流程，不接触安装权限。
//!
//! 注意：Kotlin 侧在主线程回调 Task，这里必须用 `run_mobile_plugin_async`
//! 配合异步 command，避免主线程互相等待。

use serde::de::DeserializeOwned;
use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};

/// Play 更新插件的独立 handle。不能用 mobile::MobileBridge——Tauri 按类型
/// 区分 state，同类型 manage 会互相覆盖。
pub struct PlayUpdateBridge<R: Runtime>(pub tauri::plugin::PluginHandle<R>);

async fn native_play<T: DeserializeOwned>(
    app: &AppHandle,
    command: &str,
    payload: impl Serialize,
) -> Result<T, String> {
    let handle = {
        let bridge = app
            .try_state::<PlayUpdateBridge<tauri::Wry>>()
            .ok_or_else(|| "update_unavailable: play_plugin_not_ready".to_string())?;
        bridge.0.clone()
    };
    handle
        .run_mobile_plugin_async::<T>(command, payload)
        .await
        .map_err(|error| error.to_string())
}

/// 查询是否有可用更新。返回结构由 Kotlin 组装（available / latestVersion /
/// availableVersionCode / downloaded / downloading / installStatus），
/// 用 Value 透传，避免两边各维护一份结构体漂移。
#[tauri::command]
pub async fn play_update_check(app: AppHandle) -> Result<serde_json::Value, String> {
    native_play::<serde_json::Value>(&app, "check", serde_json::json!({})).await
}

/// 拉起 Play 的 FLEXIBLE 更新确认弹窗。
///
/// 用户取消会正常 resolve（`canceled: true`），不当作错误；Play 服务不可用或
/// 更新类型不允许时 `failed: true`，由前端决定是否提示。
#[tauri::command]
pub async fn play_update_start(app: AppHandle) -> Result<serde_json::Value, String> {
    native_play::<serde_json::Value>(&app, "startUpdate", serde_json::json!({})).await
}

/// 安装已下载完成的更新并重启 App（FLEXIBLE 流程的最后一步）。
#[tauri::command]
pub async fn play_update_complete(app: AppHandle) -> Result<(), String> {
    native_play::<bool>(&app, "completeUpdate", serde_json::json!({})).await?;
    Ok(())
}
