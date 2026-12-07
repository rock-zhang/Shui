use std::fs;

fn main() {
    // 本地 GA4 凭据放在 src-tauri/ga4.local.json（已加入 .gitignore）。
    // 文件存在时注入编译期环境变量，desktop_analytics 用 option_env! 读取；
    // 文件不存在时保持外部 SHUI_GA4_* 环境变量或 no-op。
    println!("cargo:rerun-if-changed=ga4.local.json");
    if let Ok(raw) = fs::read_to_string("ga4.local.json") {
        if let Ok(config) = serde_json::from_str::<serde_json::Value>(&raw) {
            for (key, env_key) in [
                ("measurement_id", "SHUI_GA4_MEASUREMENT_ID"),
                ("api_secret", "SHUI_GA4_API_SECRET"),
            ] {
                if let Some(value) = config.get(key).and_then(|value| value.as_str()) {
                    let value = value.trim();
                    if !value.is_empty() {
                        println!("cargo:rustc-env={env_key}={value}");
                    }
                }
            }
        }
    }
    // 本地 Google 桌面 OAuth 凭据放在 src-tauri/google-oauth.local.json（已忽略）。
    // 存在时注入编译期环境变量，google_auth 用 option_env! 读取；
    // 不存在时回退外部 SHUI_GOOGLE_OAUTH_* 环境变量，两者都没有则隐藏入口。
    println!("cargo:rerun-if-changed=google-oauth.local.json");
    if let Ok(raw) = fs::read_to_string("google-oauth.local.json") {
        if let Ok(config) = serde_json::from_str::<serde_json::Value>(&raw) {
            for (key, env_key) in [
                ("client_id", "SHUI_GOOGLE_OAUTH_CLIENT_ID"),
                ("client_secret", "SHUI_GOOGLE_OAUTH_CLIENT_SECRET"),
            ] {
                if let Some(value) = config.get(key).and_then(|value| value.as_str()) {
                    let value = value.trim();
                    if !value.is_empty() {
                        println!("cargo:rustc-env={env_key}={value}");
                    }
                }
            }
        }
    }
    link_android_16kb_pages();
    tauri_build::build();
    link_ios_plugin();
}

/// Android 15+ 的 16 KB 内存页要求。
///
/// Play 会检查原生库的 ELF LOAD 段是否按 16 KB 对齐；NDK r28 起默认就是
/// 16 KB，但 CI 与本地仍在用 r27（默认 4 KB），不显式传参打出的包会被
/// 判为「您的应用不支持 16 KB 内存页面大小」。`-z max-page-size` 是 ELF
/// 链接器参数，macOS 的 ld64 / MSVC 不认，所以只在 Android 目标注入。
fn link_android_16kb_pages() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("android") {
        return;
    }
    println!("cargo:rustc-link-arg=-Wl,-z,max-page-size=16384");
}

/// 为 iOS 目标编译并链接 `ios-plugin/` 里的 Swift 包。
///
/// 自定义原生插件（本地通知、权限、设置页跳转）与 Android 的 Kotlin 插件对等，
/// 只在编译 iOS 目标时参与：Swift 包通过 `../.tauri/tauri-api` 引用 Tauri 的
/// Swift 运行时，该目录由 tauri crate 的构建脚本给出（`DEP_TAURI_IOS_LIBRARY_PATH`），
/// 与官方插件在各自 build.rs 里的做法一致。
fn link_ios_plugin() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("ios") {
        return;
    }
    println!("cargo:rerun-if-changed=ios-plugin");

    if let Some(api) = std::env::var_os("DEP_TAURI_IOS_LIBRARY_PATH") {
        let target = std::path::Path::new(".tauri/tauri-api");
        let _ = fs::create_dir_all(".tauri");
        let _ = fs::remove_dir_all(target);
        // swift build 需要可写的包目录，直接复制一份而不是软链。
        let _ = std::process::Command::new("cp")
            .arg("-R")
            .arg(&api)
            .arg(target.as_os_str())
            .status();
    }

    // 传入的是 Swift 包的产品名（产物为 libshui-ios.a），不是 target 名。
    tauri_utils::build::link_apple_library("shui-ios", std::path::Path::new("ios-plugin"));
    link_firebase_analytics();
}

/// 链接 Firebase Analytics 的二进制框架。
///
/// Firebase Analytics 在 SwiftPM 里是**二进制**产品（xcframework），`swift build`
/// 只会把它下载到 scratch 目录并记录在 target 的 autolink 信息里，不会把它塞进
/// `libshui-ios.a`。于是有两处需要补：
///
///  1. Rust 最终链接静态库时补 framework 搜索路径，否则报 `_OBJC_CLASS_$_FIRAnalytics`
///     未定义；
///  2. Xcode 打包 App 时同样找不到这些框架（它们只存在于 `target/` 的哈希目录里）。
///     Xcode 工程的 `FRAMEWORK_SEARCH_PATHS` 已经包含工程目录 `.`，
///     所以把框架软链到 `gen/apple/` 下就能被 Swift 的 autolink 自动带上，
///     不需要手改自动生成的 pbxproj。
///
/// GoogleAppMeasurement 是 FirebaseAnalytics 的底层实现，符号（`_APM*`）同样
/// 来自二进制框架，必须一起链接，否则会从「缺 FIRAnalytics」变成「缺 APM*」。
fn link_firebase_analytics() {
    /// (xcframework 相对路径, 框架名)
    const FRAMEWORKS: [(&str, &str); 3] = [
        (
            "firebase-ios-sdk/FirebaseAnalytics/FirebaseAnalytics.xcframework",
            "FirebaseAnalytics",
        ),
        (
            "googleappmeasurement/GoogleAppMeasurement/GoogleAppMeasurement.xcframework",
            "GoogleAppMeasurement",
        ),
        (
            "googleappmeasurement/GoogleAppMeasurementIdentitySupport/GoogleAppMeasurementIdentitySupport.xcframework",
            "GoogleAppMeasurementIdentitySupport",
        ),
    ];

    let Ok(out) = std::env::var("OUT_DIR") else {
        return;
    };
    let base = std::path::PathBuf::from(out).join("swift-rs/shui-ios/artifacts");
    let target = std::env::var("TARGET").unwrap_or_default();
    let slice = if target.ends_with("-sim") {
        "ios-arm64_x86_64-simulator"
    } else {
        "ios-arm64"
    };
    for (relative, name) in FRAMEWORKS {
        let dir = base.join(relative).join(slice);
        if !dir.exists() {
            continue;
        }
        println!("cargo:rustc-link-search=framework={}", dir.display());
        println!("cargo:rustc-link-lib=framework={name}");

        let project_dir = std::path::Path::new("gen/apple");
        if !project_dir.exists() {
            continue;
        }
        let link = project_dir.join(format!("{name}.framework"));
        let _ = fs::remove_file(&link);
        let target_dir = dir.join(format!("{name}.framework"));
        let _ = std::os::unix::fs::symlink(
            target_dir.canonicalize().unwrap_or(target_dir),
            &link,
        );
    }
}
