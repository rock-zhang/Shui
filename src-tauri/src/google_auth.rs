//! Google 登录的原生出口。
//!
//! - Android：Credential Manager 弹系统账号选择器，Kotlin 只回 id_token；
//! - 桌面：系统浏览器 + `127.0.0.1` 回环 OAuth（PKCE），Rust 换 id_token。
//!
//! 两端最终都交给 WebView 的 Firebase Auth，用同一个 uid 关联买断权益与云备份。
//! 桌面 OAuth 配置在编译期注入；缺失时 `google_oauth_available` 为 false，
//! 前端隐藏入口，邮箱密码登录不受影响。
//!
//! iOS 暂不支持：`ASWebAuthenticationSession` 本身可用，但 Google 只接受在
//! Cloud Console 里登记过的重定向地址，而本项目没有 iOS OAuth client（也没有
//! `CFBundleURLTypes` 里的回环 scheme），用现有 Web client 发起必被 Google 拒绝。
//! 因此这里不注册命令，前端 `googleSignInAvailable()` 在 iOS 上自然返回 false，
//! 只保留邮箱密码 / 魔法链接登录。补齐需要：iOS OAuth client + URL scheme +
//! 真机验证，不是纯代码改动。

#[cfg(target_os = "android")]
use serde_json::{json, Value};
#[cfg(desktop)]
use serde_json::Value;

#[cfg(target_os = "android")]
pub struct GoogleAuthBridge<R: tauri::Runtime>(pub tauri::plugin::PluginHandle<R>);

#[cfg(target_os = "android")]
fn bridge(app: &tauri::AppHandle) -> Result<&GoogleAuthBridge<tauri::Wry>, String> {
    use tauri::Manager;
    app.try_state::<GoogleAuthBridge<tauri::Wry>>()
        .map(|state| state.inner())
        .ok_or_else(|| "google_unavailable".to_string())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn google_auth_sign_in(
    app: tauri::AppHandle,
    web_client_id: String,
) -> Result<String, String> {
    let value = bridge(&app)?
        .0
        .run_mobile_plugin_async::<Value>("signIn", json!({ "webClientId": web_client_id }))
        .await
        .map_err(|error| error.to_string())?;
    value
        .get("idToken")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| "google_failed".to_string())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn consume_pending_auth_link(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let value = bridge(&app)?
        .0
        .run_mobile_plugin_async::<Value>("consumePendingAuthLink", json!({}))
        .await
        .map_err(|error| error.to_string())?;
    Ok(value
        .get("url")
        .and_then(Value::as_str)
        .filter(|url| !url.is_empty())
        .map(str::to_string))
}

#[cfg(desktop)]
const OAUTH_CLIENT_ID: &str = match option_env!("SHUI_GOOGLE_OAUTH_CLIENT_ID") {
    Some(value) => value,
    None => "",
};

#[cfg(desktop)]
const OAUTH_CLIENT_SECRET: &str = match option_env!("SHUI_GOOGLE_OAUTH_CLIENT_SECRET") {
    Some(value) => value,
    None => "",
};

#[cfg(desktop)]
#[tauri::command]
pub fn google_oauth_available() -> bool {
    !OAUTH_CLIENT_ID.is_empty()
}

/// 桌面回环 OAuth：打开系统浏览器，等 Google 回调到 127.0.0.1 后换 id_token。
#[cfg(desktop)]
#[tauri::command]
pub async fn google_oauth_sign_in(app: tauri::AppHandle) -> Result<String, String> {
    use base64::Engine as _;
    use sha2::{Digest, Sha256};

    if OAUTH_CLIENT_ID.is_empty() {
        return Err("google_not_configured".to_string());
    }

    let listener = std::net::TcpListener::bind("127.0.0.1:0")
        .map_err(|_| "google_unavailable".to_string())?;
    listener
        .set_nonblocking(true)
        .map_err(|_| "google_unavailable".to_string())?;
    let port = listener
        .local_addr()
        .map_err(|_| "google_unavailable".to_string())?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}");

    // 两个 uuid 拼成的 verifier 是 64 个 unreserved 字符，满足 PKCE 长度要求。
    let verifier = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(Sha256::digest(verifier.as_bytes()));
    let state = uuid::Uuid::new_v4().to_string();

    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&code_challenge={}&code_challenge_method=S256&state={}&prompt=select_account",
        urlencoding::encode(OAUTH_CLIENT_ID),
        urlencoding::encode(&redirect_uri),
        urlencoding::encode("openid email profile"),
        urlencoding::encode(&challenge),
        urlencoding::encode(&state),
    );

    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_url(auth_url, None::<&str>)
            .map_err(|_| "google_unavailable".to_string())?;
    }

    let expected_state = state.clone();
    let code = tauri::async_runtime::spawn_blocking(move || {
        wait_for_callback(listener, &expected_state)
    })
    .await
    .map_err(|_| "google_unavailable".to_string())??;

    let response = reqwest::Client::new()
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("client_id", OAUTH_CLIENT_ID),
            ("client_secret", OAUTH_CLIENT_SECRET),
            ("code", code.as_str()),
            ("code_verifier", verifier.as_str()),
            ("grant_type", "authorization_code"),
            ("redirect_uri", redirect_uri.as_str()),
        ])
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| "google_unavailable".to_string())?;

    let payload: Value = response
        .json()
        .await
        .map_err(|_| "google_failed".to_string())?;
    payload
        .get("id_token")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| "google_failed".to_string())
}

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
                        .map_err(|_| "google_unavailable".to_string())?,
                );
                let mut request_line = String::new();
                reader
                    .read_line(&mut request_line)
                    .map_err(|_| "google_unavailable".to_string())?;
                let target = request_line.split_whitespace().nth(1).unwrap_or("");
                let outcome = parse_callback(target, expected_state);
                let (status, body) = match &outcome {
                    Ok(_) => (
                        "200 OK",
                        "<!doctype html><meta charset=\"utf-8\"><title>Shui</title><p>登录完成，可以关闭此页面并回到 Shui。</p>",
                    ),
                    Err(reason) if reason == "google_cancelled" => (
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
                    return Err("google_timeout".to_string());
                }
                std::thread::sleep(std::time::Duration::from_millis(60));
            }
            Err(_) => return Err("google_unavailable".to_string()),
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
        return Err("google_cancelled".to_string());
    }
    if state.as_deref() != Some(expected_state) {
        return Err("google_state_mismatch".to_string());
    }
    code.ok_or_else(|| "google_no_code".to_string())
}
