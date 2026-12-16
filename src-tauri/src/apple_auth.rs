//! 桌面端 Sign in with Apple 的原生出口。
//!
//! Apple 的 Return URL 必须是有域名验证的 HTTPS 地址，不接受 localhost、IP 或
//! 自定义 scheme，所以桌面端无法像 Google（`google_auth.rs`）那样直接回环接收
//! 回调。这里复用同一套「系统浏览器 + 127.0.0.1 回环」骨架，但中间多一跳：
//!
//!   1. 本机开临时回环端口，把端口编进 `state`（`<uuid>.<port>`）打开 Apple
//!      授权页；
//!   2. Apple 以 `form_post` 回调到 Worker 的 `/apple-web-callback`；
//!   3. Worker 302 到 `http://127.0.0.1:<port>/?code=...`，把授权码交还本机；
//!   4. 本机把 code 发给 Worker `/apple-web-token`，由服务端用 `.p8` 私钥换
//!      `id_token`——私钥不进入安装包，`id_token` 也不经过浏览器地址栏。
//!
//! 拿到 `id_token` 后仍然交给 WebView 的 Firebase Auth，与 iOS / Android
//! 落到同一个 uid，买断权益与云备份不需要按平台迁移。
//!
//! 配置在编译期注入（`SHUI_APPLE_WEB_CLIENT_ID` / `SHUI_APPLE_WEB_ENDPOINT`，
//! 本地放在 `src-tauri/apple-oauth.local.json`）；缺失时
//! `apple_oauth_available` 为 false，前端隐藏入口，不影响 Google 登录。

#[cfg(desktop)]
const APPLE_WEB_CLIENT_ID: &str = match option_env!("SHUI_APPLE_WEB_CLIENT_ID") {
    Some(value) => value,
    None => "",
};

/// Worker 地址；与前端 `src/lib/firebase/apple.ts` 的常量指向同一服务。
#[cfg(desktop)]
const APPLE_WEB_ENDPOINT: &str = match option_env!("SHUI_APPLE_WEB_ENDPOINT") {
    Some(value) => value,
    None => "https://shui-purchase-verify.zsq276987359.workers.dev",
};

#[cfg(desktop)]
const APPLE_AUTHORIZE_URL: &str = "https://appleid.apple.com/auth/authorize";
#[cfg(desktop)]
const APPLE_AUTHORIZE_SCOPE: &str = "name email";

/// 授权结果：字段名与 iOS 的 `apple_sign_in` 对齐（camelCase），
/// 前端两个平台共用同一份 `AppleCredential`。
#[cfg(desktop)]
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppleOAuthCredential {
    pub identity_token: String,
    /// 未哈希的 nonce（Firebase 校验用）。
    pub raw_nonce: String,
    pub email: Option<String>,
    pub full_name: Option<String>,
    /// Web 授权换 token 时授权码已被消耗，删号撤销走 iOS 侧，这里恒为 None。
    pub authorization_code: Option<String>,
}

#[cfg(desktop)]
#[tauri::command]
pub fn apple_oauth_available() -> bool {
    !APPLE_WEB_CLIENT_ID.is_empty()
}

/// 拉起 Apple 网页授权并换回 Firebase 可用的 `id_token`。
#[cfg(desktop)]
#[tauri::command]
pub async fn apple_oauth_sign_in(
    app: tauri::AppHandle,
) -> Result<AppleOAuthCredential, String> {
    use sha2::{Digest, Sha256};

    if APPLE_WEB_CLIENT_ID.is_empty() {
        return Err("apple_not_configured".to_string());
    }
    let endpoint = APPLE_WEB_ENDPOINT.trim_end_matches('/');
    let redirect_uri = format!("{endpoint}/apple-web-callback");

    let listener = std::net::TcpListener::bind("127.0.0.1:0")
        .map_err(|_| "apple_unavailable".to_string())?;
    listener
        .set_nonblocking(true)
        .map_err(|_| "apple_unavailable".to_string())?;
    let port = listener
        .local_addr()
        .map_err(|_| "apple_unavailable".to_string())?
        .port();

    // 给 Apple 的 nonce 必须是 SHA256(raw_nonce) 的小写 hex。
    // 实测：Firebase 用 raw_nonce 原值重算 SHA256 后与 id_token.nonce 比对，
    // token 里是 hex 且请求里的 rawNonce 是未哈希原值时才能通过校验。
    let raw_nonce = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let nonce = Sha256::digest(raw_nonce.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    // 回环端口编进 state，Worker 据此把授权码送回本机。
    let state = format!("{}.{}", uuid::Uuid::new_v4().simple(), port);

    let auth_url = format!(
        "{}?client_id={}&redirect_uri={}&response_type=code&scope={}&response_mode=form_post&state={}&nonce={}",
        APPLE_AUTHORIZE_URL,
        urlencoding::encode(APPLE_WEB_CLIENT_ID),
        urlencoding::encode(&redirect_uri),
        urlencoding::encode(APPLE_AUTHORIZE_SCOPE),
        urlencoding::encode(&state),
        urlencoding::encode(&nonce),
    );

    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_url(auth_url, None::<&str>)
            .map_err(|_| "apple_unavailable".to_string())?;
    }

    let expected_state = state.clone();
    let code = tauri::async_runtime::spawn_blocking(move || {
        wait_for_callback(listener, &expected_state)
    })
    .await
    .map_err(|_| "apple_unavailable".to_string())??;

    let payload: serde_json::Value = reqwest::Client::new()
        .post(format!("{endpoint}/apple-web-token"))
        .json(&serde_json::json!({ "code": code }))
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| "apple_unavailable".to_string())?
        .json()
        .await
        .map_err(|_| "apple_failed".to_string())?;

    let identity_token = payload
        .get("idToken")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "apple_failed".to_string())?
        .to_string();

    Ok(AppleOAuthCredential {
        identity_token,
        raw_nonce,
        email: None,
        full_name: None,
        authorization_code: None,
    })
}

/// 等 Worker 把浏览器重定向回本机回环端口。
#[cfg(desktop)]
fn wait_for_callback(
    listener: std::net::TcpListener,
    expected_state: &str,
) -> Result<String, String> {
    use std::io::{BufRead, BufReader, Write};

    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(300);
    loop {
        match listener.accept() {
            Ok((mut stream, _)) => {
                let mut reader = BufReader::new(
                    stream
                        .try_clone()
                        .map_err(|_| "apple_unavailable".to_string())?,
                );
                let mut request_line = String::new();
                reader
                    .read_line(&mut request_line)
                    .map_err(|_| "apple_unavailable".to_string())?;
                let target = request_line.split_whitespace().nth(1).unwrap_or("");
                let outcome = parse_callback(target, expected_state);
                let (status, body) = match &outcome {
                    Ok(_) => (
                        "200 OK",
                        "<!doctype html><meta charset=\"utf-8\"><title>Shui</title><p>登录完成，可以关闭此页面并回到 Shui。</p>",
                    ),
                    Err(reason) if reason == "apple_cancelled" => (
                        "200 OK",
                        "<!doctype html><meta charset=\"utf-8\"><title>Shui</title><p>已取消登录，可以关闭此页面。</p>",
                    ),
                    Err(_) => (
                        "400 Bad Request",
                        "<!doctype html><meta charset=\"utf-8\"><title>Shui</title><p>登录失败，请回到 Shui 重试。</p>",
                    ),
                };
                let response = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.as_bytes().len()
                );
                let _ = stream.write_all(response.as_bytes());
                let _ = stream.flush();
                return outcome;
            }
            Err(ref error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                if std::time::Instant::now() > deadline {
                    return Err("apple_timeout".to_string());
                }
                std::thread::sleep(std::time::Duration::from_millis(60));
            }
            Err(_) => return Err("apple_unavailable".to_string()),
        }
    }
}

#[cfg(desktop)]
fn parse_callback(target: &str, expected_state: &str) -> Result<String, String> {
    let query = target.split_once('?').map(|(_, query)| query).unwrap_or("");
    let mut code = None;
    let mut state = None;
    let mut rejected = false;

    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        let decoded = urlencoding::decode(value)
            .map(|value| value.into_owned())
            .unwrap_or_else(|_| value.to_string());
        match key {
            "code" => code = Some(decoded),
            "state" => state = Some(decoded),
            "error" => rejected = true,
            _ => {}
        }
    }

    if rejected {
        return Err("apple_cancelled".to_string());
    }
    if state.as_deref() != Some(expected_state) {
        return Err("apple_state_mismatch".to_string());
    }
    code.ok_or_else(|| "apple_no_code".to_string())
}
