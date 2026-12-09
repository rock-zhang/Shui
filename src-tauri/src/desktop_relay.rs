//! 桌面端记水后的跨端直传。
//!
//! 为什么需要：桌面同步层跑在主窗口 WebView 里，而主窗口默认隐藏（托盘常驻），
//! 用户关闭窗口也只是 hide。隐藏 WebView 的 JS 定时器会被系统节流甚至挂起，
//! 小组件、托盘、通知栏记下的水因此迟迟传不到云端，另一端（手机）无论实时监听
//! 还是定时补读都拿不到这一杯。
//!
//! 做法与 Android 通知栏记水完全一致：读本机 `sync_store.json` 里的
//! roomId / deviceId / relayKey，直接 POST Worker `/drink`，由服务端校验指纹后
//! 按 `manual:<requestId>` 幂等并入当日文档；随后再上报本机今日总量到 `/notify`，
//! 由服务端按基线算增量、给手机发静默推送刷新桌面小组件。
//!
//! 失败一律静默——主窗口恢复可见后的补传仍是兜底，不会因为这里失败而丢本地记录。

use serde_json::json;
use std::time::Duration;

const DRINK_ENDPOINT: &str = "https://shui-reminder-push.zsq276987359.workers.dev/drink";
const NOTIFY_ENDPOINT: &str = "https://shui-reminder-push.zsq276987359.workers.dev/notify";
const CLIENT_TIMEOUT: Duration = Duration::from_secs(6);

struct Target {
    room_id: String,
    device_id: String,
    relay_key: String,
}

/// 读取本机配对凭据；未配对、换过房间或文件损坏时返回 None。
fn load_target(app: &tauri::AppHandle) -> Option<Target> {
    let path = tauri_plugin_store::resolve_store_path(app, "sync_store.json").ok()?;
    let text = std::fs::read_to_string(path).ok()?;
    let root: serde_json::Value = serde_json::from_str(&text).ok()?;
    let room_id = root.get("room")?.get("roomId")?.as_str()?.to_owned();
    let device_id = root.get("deviceId")?.as_str()?.to_owned();
    let relay = root.get("relayKey")?;
    let key_room = relay.get("roomId")?.as_str()?.to_owned();
    let relay_key = relay.get("key")?.as_str()?.to_owned();
    if room_id.is_empty() || device_id.is_empty() || relay_key.is_empty() {
        return None;
    }
    // 换过房间时旧钥匙必须作废：服务端只认当前房间的指纹。
    if key_room != room_id {
        return None;
    }
    Some(Target {
        room_id,
        device_id,
        relay_key,
    })
}

fn client() -> Option<reqwest::Client> {
    match reqwest::Client::builder().timeout(CLIENT_TIMEOUT).build() {
        Ok(client) => Some(client),
        Err(error) => {
            eprintln!("[relay] 创建 HTTP 客户端失败: {error}");
            None
        }
    }
}

/// 后台把这一杯直接补进云端，并让对端小组件立即刷新。
/// 调用方不等待结果，失败也不影响本地记账。
pub fn relay_drink(
    app: &tauri::AppHandle,
    amount: u64,
    timestamp: i64,
    request_id: &str,
    total: u64,
) {
    let Some(target) = load_target(app) else {
        return;
    };
    let request_id = request_id.to_owned();
    tauri::async_runtime::spawn(async move {
        let Some(client) = client() else { return };
        // 1) 先把这一杯并进云端当日文档：不依赖主窗口 WebView。
        let drink = json!({
            "roomId": target.room_id,
            "deviceId": target.device_id,
            "relayKey": target.relay_key,
            "amount": amount,
            "timestamp": timestamp,
            "requestId": request_id,
        });
        let response = match client.post(DRINK_ENDPOINT).json(&drink).send().await {
            Ok(response) => response,
            Err(error) => {
                eprintln!("[relay] 跨端直传失败: {error}");
                return;
            }
        };
        if !response.status().is_success() {
            // 钥匙过期 / 已解绑只影响这次直传，本地记录与后续补传不受影响。
            eprintln!("[relay] 跨端直传被拒: {}", response.status());
            return;
        }
        let payload: serde_json::Value = response.json().await.unwrap_or_default();
        if payload.get("ok").and_then(|value| value.as_bool()) != Some(true) {
            return;
        }
        // 这一杯云端已经有了（重复上报），不能再给对端推增量。
        if payload.get("duplicate").and_then(|value| value.as_bool()) == Some(true) {
            return;
        }
        // 2) 让 Worker 用「房间 + 日期 + 设备」的基线算增量，给手机静默推送。
        let notify = json!({
            "roomId": target.room_id,
            "deviceId": target.device_id,
            "relayKey": target.relay_key,
            "timestamp": timestamp,
            "total": total,
        });
        if let Err(error) = client.post(NOTIFY_ENDPOINT).json(&notify).send().await {
            eprintln!("[relay] 小组件推送失败: {error}");
        }
    });
}
