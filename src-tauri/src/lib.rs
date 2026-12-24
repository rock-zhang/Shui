mod commands;
mod core;
mod data_backup;
mod apple_auth;
mod google_auth;
#[cfg(desktop)]
mod desktop_notification;
mod localization;
mod drink_recording;
mod drink_store;
/// 付费同步模块。代码物理放在 `crates/pro/`，公开仓不创建该目录，
/// 默认不启用 `pro` feature 时整块被 cfg 编译掉。
#[cfg(feature = "pro")]
#[path = "../crates/pro/mod.rs"]
mod pro;
mod reminder_history;
mod reminder_session;
mod review;
mod growth;
mod streak;
mod timer;

#[cfg(desktop)]
mod desktop_widget;

#[cfg(desktop)]
mod desktop_relay;
/// 桌面退出前给同步层留一个写「不可用」心跳的窗口。
#[cfg(desktop)]
mod graceful_exit;

#[cfg(desktop)]
mod autostart;
#[cfg(any(desktop, target_os = "ios"))]
mod desktop_analytics;
#[cfg(desktop)]
mod startup;
#[cfg(desktop)]
mod statistics_export;
/// 移动端桥接层（Android / iOS）。平台分支收在子模块里，
/// 上层（commands / reminder_session / pro）只看 `crate::mobile`。
#[cfg(mobile)]
mod mobile;
// iOS 原生插件的 C 入口，由 `ios-plugin/` 的 Swift 包导出
// （`@_cdecl("init_plugin_shui_ios")`），build.rs 负责编译并链接。
#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_shui_ios);
/// 加密自动备份：SAF 目录 + Keystore 密钥 + AES-GCM 全在 Kotlin 侧，
/// iOS 没有对应实现，因此只在 Android 编译。
#[cfg(target_os = "android")]
mod auto_backup;
#[cfg(all(target_os = "android", feature = "sideload"))]
mod sideload_update;
/// Play 渠道应用内更新：只在 Android 编译，侧载包不调用但共享同一份 Kotlin 插件。
#[cfg(target_os = "android")]
mod play_update;
#[cfg(feature = "native-smoke")]
mod native_smoke;

/// 注入构建变体标记，供前端决定是否在「关于」页显示自更新入口。
/// Play 包恒为 false；侧载包（sideload feature）为 true。
/// 前端同一份 dist 同时供两个包使用，不能靠 NODE_ENV 区分，只能运行时注入。
fn sideload_build_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    let enabled = cfg!(feature = "sideload");
    tauri::plugin::Builder::new("shui-sideload-build")
        .js_init_script(format!(
            "if (typeof window.__SHUI_SIDELOAD__ === 'undefined') {{ window.__SHUI_SIDELOAD__ = {enabled}; }}"
        ))
        .build()
}

/// 在页面脚本执行前注入构建档位，供前端决定是否显示「1 分钟」测试档。
///
/// 前端是同一份 `next build` 静态产物（NODE_ENV 恒为 production），无法自行
/// 区分 Android debug / release APK；只有 Rust 侧的 `cfg!(debug_assertions)`
/// 随编译档位变化：`tauri android dev` / `cargo build` 为 true（debug 包），
/// `tauri android build` 的 release 包为 false。桌面端沿用同一来源，语义一致。
fn debug_build_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    let enabled = cfg!(debug_assertions);
    // 幂等赋值：部分 WebView 在导航时可能重复注入初始化脚本，直接
    // defineProperty(configurable:false) 会在第二次抛错，故先判空再赋值。
    tauri::plugin::Builder::new("shui-debug-build")
        .js_init_script(format!(
            "if (typeof window.__SHUI_DEBUG_BUILD__ === 'undefined') {{ window.__SHUI_DEBUG_BUILD__ = {enabled}; }}"
        ))
        .build()
}

#[cfg(desktop)]
use crate::core::setup;
#[cfg(desktop)]
use tauri_plugin_autostart::MacosLauncher;
use tauri::Manager;

/// `mobile_entry_point` is required by the Tauri Android/iOS runtime: the
/// native Activity loads the cdylib and calls this symbol instead of `main`.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_at = std::time::Instant::now();
    // 必须在任何 GTK 初始化之前：Wayland 下没有置顶能力，改走 XWayland，
    // 让桌面小组件「窗口置顶」与全屏提醒覆盖生效（见函数注释）。
    #[cfg(target_os = "linux")]
    crate::core::window::prefer_x11_backend_for_stacking();

    // Register first so a second launch cannot start another timer or webview.
    #[cfg(desktop)]
    let mut builder = tauri::Builder::default().plugin(
        tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !startup::is_silent_launch(args) {
                if let Err(error) = startup::show_main_window(app) {
                    eprintln!("打开设置窗口失败: {error}");
                }
                // 已有进程被再次拉起：按暖启动计入 app_open，避免漏掉入口。
                crate::desktop_analytics::log_event(
                    app,
                    "app_open",
                    serde_json::json!({ "launch_source": "icon", "cold_start": false }),
                );
            }
        }),
    );

    #[cfg(mobile)]
    let mut builder = tauri::Builder::default();

    // 桌面与移动端共用：数据存储、通知、对话框、外部打开、剪贴板、系统信息。
    builder = builder
        .plugin(debug_build_plugin())
        .plugin(sideload_build_plugin())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_process::init())
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_global_shortcut::Builder::new().build())
            .plugin(tauri_plugin_autostart::init(
                MacosLauncher::LaunchAgent,
                Some(vec![startup::SILENT_ARG]),
            ));
    }

    // Android 原生桥：AlarmManager 精确闹钟、通知 Action、SAF 导入、系统分享。
    #[cfg(target_os = "android")]
    {
        builder = builder.plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("shui-mobile")
                .setup(|app, api| {
                    let handle =
                        api.register_android_plugin("com.shui.app", "ReminderPlugin")?;
                    app.manage(mobile::MobileBridge(handle));
                    Ok(())
                })
                .build(),
        );

        // 应用内评分：Play In-App Review 只在 Google Play 渠道成立，且必须在
        // Kotlin 侧拿到前台 Activity，故单独注册成插件，不塞进 shui-mobile。
        builder = builder.plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("shui-review")
                .setup(|app, api| {
                    let handle = api.register_android_plugin("com.shui.app", "ReviewPlugin")?;
                    app.manage(review::ReviewBridge(handle));
                    Ok(())
                })
                .build(),
        );

        // Play 渠道应用内更新（In-App Updates）：与评分同一套注册方式，
        // 只有从 Play 安装的包能真正查到更新，其余情况 Kotlin 侧返回不可用。
        builder = builder.plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("shui-play-update")
                .setup(|app, api| {
                    let handle =
                        api.register_android_plugin("com.shui.app", "PlayUpdatePlugin")?;
                    app.manage(play_update::PlayUpdateBridge(handle));
                    Ok(())
                })
                .build(),
        );

        // 加密自动备份：SAF 目录、Keystore 密钥与 AES-GCM 都在 Kotlin 侧，
        // Rust 只决定备份内容并把解密后的字节交给导入校验。
        builder = builder.plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("shui-auto-backup")
                .setup(|app, api| {
                    let handle =
                        api.register_android_plugin("com.shui.app", "AutoBackupPlugin")?;
                    app.manage(auto_backup::BackupBridge(handle));
                    Ok(())
                })
                .build(),
        );

        // Google 一键登录 + 邮箱魔法链接深链：Android 侧走 Credential Manager。
        builder = builder.plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("shui-google-auth")
                .setup(|app, api| {
                    let handle =
                        api.register_android_plugin("com.shui.app", "GoogleAuthPlugin")?;
                    app.manage(google_auth::GoogleAuthBridge(handle));
                    Ok(())
                })
                .build(),
        );

        // Play 一次性买断：只在私有 Pro 构建里注册。公开仓没有
        // BillingPlugin 与 pro crate，整个块被 cfg 编译掉。
        #[cfg(feature = "pro")]
        {
            builder = builder.plugin(
                tauri::plugin::Builder::<tauri::Wry, ()>::new("shui-billing")
                    .setup(|app, api| {
                        let handle =
                            api.register_android_plugin("com.shui.app", "BillingPlugin")?;
                        app.manage(crate::pro::billing::BillingBridge(handle));
                        Ok(())
                    })
                    .build(),
            );
        }

        // 侧载自更新插件：仅 sideload feature 编译并注册。它依赖的 Kotlin 类
        // 同样只在 sideload sourceSet 里存在，两者必须同时开关。
        #[cfg(feature = "sideload")]
        {
            builder = builder.plugin(
                tauri::plugin::Builder::<tauri::Wry, ()>::new("shui-sideload-updater")
                    .setup(|app, api| {
                        let handle =
                            api.register_android_plugin("com.shui.app", "SideloadUpdaterPlugin")?;
                        app.manage(sideload_update::SideloadBridge(handle));
                        Ok(())
                    })
                    .build(),
            );
        }
    }

    #[cfg(target_os = "ios")]
    {
        // iOS 原生桥：本地通知排期、通知权限、系统设置跳转。
        // 与 Android 的 `shui-mobile` 同名，上层 `crate::mobile` 只按平台选实现。
        builder = builder.plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("shui-mobile")
                .setup(|app, api| {
                    let handle = api.register_ios_plugin(init_plugin_shui_ios)?;
                    app.manage(mobile::MobileBridge(handle));
                    Ok(())
                })
                .build(),
        );
    }

    #[cfg(target_os = "macos")]
    {
        builder = builder.plugin(tauri_nspanel::init())
    }

    #[cfg(feature = "native-smoke")]
    {
        builder = builder.plugin(native_smoke::init());
    }

    let startup_elapsed = startup_at.elapsed();

    let builder = builder
        .setup(move |app| {
            let app_handle = app.app_handle();

            // 启动性能与原生崩溃兜底：iOS / 桌面没有 Crashlytics，
            // 用 GA4 的 app_startup / native_crash 事件保住最基本的稳定性观测。
            // Android 的统计走 Kotlin/Firebase 侧，不参与这条链路。
            #[cfg(any(desktop, target_os = "ios"))]
            crate::desktop_analytics::log_app_startup(&app_handle, startup_elapsed);
            #[cfg(any(desktop, target_os = "ios"))]
            {
                let crash_handle = app_handle.clone();
                // 链上默认 hook 保留终端里的 panic 输出；上报放到独立线程，
                // 避免 panic 发生在持有 analytics 状态锁的临界区时重入死锁。
                let previous_hook = std::panic::take_hook();
                std::panic::set_hook(Box::new(move |info| {
                    previous_hook(info);
                    let handle = crash_handle.clone();
                    let message = info.to_string();
                    std::thread::spawn(move || {
                        crate::desktop_analytics::record_native_crash(
                            &handle, &message, "", "rust",
                        );
                    });
                }));
            }
            #[cfg(target_os = "ios")]
            {
                mobile::configure_analytics_queue(&app_handle);
                crate::desktop_analytics::drain_native_queue(&app_handle);
            }

            timer::bind_app_handle(app_handle.clone());
            data_backup::init(&app_handle)?;
            reminder_history::init(&app_handle);

            #[cfg(desktop)]
            {
                setup::default(&app_handle);
                // macOS 的 Cmd+Q / 托盘 Quit 走 AppKit terminate:，不会触发
                // RunEvent::ExitRequested；装上钩子才能走同一条优雅退出心跳。
                #[cfg(target_os = "macos")]
                crate::graceful_exit::install_macos_hook(&app_handle);

                // 桌面小组件小窗：读开关决定是否显示，并拉起全屏/锁屏巡检线程。
                desktop_widget::init(&app_handle);

                // 原生侧本地化：启动时读取语言偏好；前端改偏好会写 config store 的
                // `language` 键并广播 `store://change`，这里据此刷新进程内缓存。
                // 托盘 title/tooltip 由计时器循环每秒重设、通知在发送时取当前语言，
                // 因此切换语言无需重启即可生效。
                localization::init(&app_handle);
                localization::watch_store_changes(&app_handle);

                // The main webview and tray load even when the window stays hidden.
                let silent = startup::is_silent_launch(std::env::args_os());
                if !silent {
                    startup::show_main_window(&app_handle)?;
                }

                // 预创建全屏提醒窗口并保持隐藏：到点只 show()，避免透明空窗口
                // 先于页面绘制出现在屏幕上挡操作（dev 下页面现场编译时尤其明显）。
                crate::core::window::prewarm_reminder_windows(&app_handle);

                // macOS 全局 Esc 的最后一道兜底：会话结束后巡检释放残留热键，
                // 主窗口失活（切到其他 App）时若已无提醒会话也立即注销。
                #[cfg(target_os = "macos")]
                {
                    crate::commands::start_escape_shortcut_watchdog(&app_handle);
                    if let Some(main) = app_handle.get_webview_window("main") {
                        let app = app_handle.clone();
                        main.on_window_event(move |event| {
                            if matches!(event, tauri::WindowEvent::Focused(false))
                                && !crate::reminder_session::is_active()
                            {
                                crate::commands::unregister_escape_shortcut(&app);
                            }
                        });
                    }
                }

                #[cfg(debug_assertions)]
                if let Some(main) = app_handle.get_webview_window("main") {
                    eprintln!(
                        "[startup] silent={silent}, visible={:?}, focused={:?}",
                        main.is_visible(),
                        main.is_focused()
                    );
                }
            }

            #[cfg(mobile)]
            mobile::setup(&app_handle)?;

            Ok(())
        });

    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        crate::autostart::enable_silent_autostart,
        crate::drink_recording::record_drink,
        crate::drink_recording::undo_drink,
        crate::desktop_notification::send_desktop_reminder_notification,
        crate::desktop_notification::send_desktop_test_notification,
        crate::desktop_notification::get_desktop_notification_state,
        crate::desktop_notification::open_desktop_notification_settings,
        commands::call_reminder,
        commands::setting,
        commands::hide_reminder_windows,
        commands::hide_reminder_window,
        commands::hold_reminder_countdown,
        crate::reminder_session::get_reminder_session,
        crate::reminder_session::record_reminder_drink,
        crate::streak::get_streak,
        crate::streak::ack_streak,
        crate::streak::ack_makeup,
        crate::growth::get_growth_profile,
        crate::growth::ack_growth,
        crate::desktop_widget::set_desktop_widget,
        crate::desktop_widget::set_desktop_widget_always_on_top,
        crate::desktop_widget::open_desktop_widget_main,
        commands::reset_timer,
        commands::sync_set_next_at,
        commands::pause_timer,
        crate::data_backup::export_drink_backup,
        crate::data_backup::preview_drink_import,
        crate::data_backup::confirm_drink_import,
        crate::data_backup::export_cloud_snapshot,
        crate::data_backup::restore_cloud_snapshot,
        crate::google_auth::google_oauth_available,
        crate::google_auth::google_oauth_sign_in,
        crate::apple_auth::apple_oauth_available,
        crate::apple_auth::apple_oauth_sign_in,
        #[cfg(feature = "pro")]
        crate::pro::sync_merge_remote_days,
        #[cfg(feature = "pro")]
        crate::pro::sync_export_local_days,
        #[cfg(feature = "pro")]
        crate::pro::sync_set_suppressed,
        #[cfg(feature = "pro")]
        crate::pro::sync_set_remote_reminder,
        #[cfg(feature = "pro")]
        crate::pro::sync_desktop_state,
        commands::start_timer,
        commands::get_app_runtime_info,
        commands::get_desktop_timer_state,
        commands::get_installed_apps,
        crate::statistics_export::save_drink_history_csv,
        crate::statistics_export::save_stats_png,
        crate::desktop_analytics::analytics_log,
        crate::desktop_analytics::analytics_sync_properties,
        crate::desktop_analytics::analytics_is_enabled,
        crate::desktop_analytics::analytics_set_enabled,
        crate::desktop_analytics::analytics_set_user_id,
        crate::desktop_analytics::analytics_launch_source,
        crate::desktop_analytics::analytics_record_exception,
        commands::quit,
        commands::exit_ready
    ]);

    // 移动端只暴露平台真正支持的命令；导出/备份走 SAF + 系统分享，
    // 提醒调度走原生闹钟，统计仍复用同一套 Rust 业务代码。
    #[cfg(target_os = "android")]
    let builder = builder.invoke_handler(tauri::generate_handler![
        crate::drink_recording::record_drink,
        crate::drink_recording::undo_drink,
        mobile::call_reminder,
        mobile::begin_mobile_reminder,
        mobile::finalize_mobile_reminder,
        commands::hide_reminder_windows,
        commands::hide_reminder_window,
        crate::reminder_session::get_reminder_session,
        crate::reminder_session::record_reminder_drink,
        crate::streak::get_streak,
        crate::streak::ack_streak,
        crate::streak::ack_makeup,
        crate::growth::get_growth_profile,
        crate::growth::ack_growth,
        crate::review::get_review_decision,
        crate::review::request_in_app_review,
        mobile::reset_timer,
        mobile::pause_timer,
        mobile::start_timer,
        mobile::sync_reminder_schedule,
        mobile::sync_reminder_config,
        mobile::sync_set_next_at,
        mobile::get_next_reminder,
        mobile::get_reminder_slots,
        mobile::set_remote_push_only,
        mobile::push_register,
        mobile::send_mobile_notification,
        mobile::show_goal_notification,
        mobile::open_battery_settings,
        mobile::set_system_bar_theme,
        mobile::get_status_bar_inset,
        mobile::consume_pending_reminder,
        mobile::consume_cold_start,
        mobile::is_exact_alarm_granted,
        mobile::open_exact_alarm_settings,
        mobile::notification_permission_state,
        mobile::request_notification_permission,
        mobile::is_battery_optimization_ignored,
        mobile::open_notification_settings,
        mobile::get_notification_health,
        mobile::repair_notification_channels,
        mobile::open_notification_channel_settings,
        mobile::open_autostart_settings,
        mobile::get_diagnostics,
        mobile::test_goal_notification,
        mobile::clear_missed_alarm,
        mobile::open_app_settings,
        mobile::minimize_app,
        mobile::analytics_log,
        mobile::analytics_sync_properties,
        mobile::analytics_is_enabled,
        mobile::analytics_set_enabled,
        mobile::analytics_set_user_id,
        mobile::analytics_record_exception,
        mobile::get_widget_status,
        mobile::refresh_widget,
        mobile::export_drink_backup,
        crate::google_auth::google_auth_sign_in,
        crate::google_auth::consume_pending_auth_link,
        #[cfg(feature = "pro")]
        crate::pro::sync_merge_remote_days,
        #[cfg(feature = "pro")]
        crate::pro::sync_export_local_days,
        #[cfg(feature = "pro")]
        crate::pro::sync_set_suppressed,
        #[cfg(feature = "pro")]
        crate::pro::sync_set_remote_reminder,
        #[cfg(all(feature = "pro", target_os = "android"))]
        crate::pro::billing::billing_status,
        #[cfg(all(feature = "pro", target_os = "android"))]
        crate::pro::billing::billing_product,
        #[cfg(all(feature = "pro", target_os = "android"))]
        crate::pro::billing::billing_query,
        #[cfg(all(feature = "pro", target_os = "android"))]
        crate::pro::billing::billing_purchase,
        #[cfg(all(feature = "pro", target_os = "android"))]
        crate::pro::billing::billing_ack,
        #[cfg(all(feature = "pro", target_os = "android"))]
        crate::pro::billing::app_check_token,
        mobile::preview_drink_import,
        crate::data_backup::confirm_drink_import,
        crate::data_backup::export_cloud_snapshot,
        crate::data_backup::restore_cloud_snapshot,
        mobile::save_drink_history_csv,
        auto_backup::auto_backup_status,
        auto_backup::auto_backup_pick_folder,
        auto_backup::auto_backup_enable,
        auto_backup::auto_backup_run,
        auto_backup::auto_backup_disable,
        auto_backup::auto_backup_list,
        auto_backup::auto_backup_preview,
        auto_backup::auto_backup_import_encrypted,
        auto_backup::auto_backup_delete,
        commands::get_app_runtime_info,
        #[cfg(feature = "sideload")]
        sideload_update::sideload_check_update,
        #[cfg(feature = "sideload")]
        sideload_update::sideload_download_update,
        #[cfg(feature = "sideload")]
        sideload_update::sideload_can_install,
        #[cfg(feature = "sideload")]
        sideload_update::sideload_open_install_settings,
        #[cfg(feature = "sideload")]
        sideload_update::sideload_install_apk,
        crate::play_update::play_update_check,
        crate::play_update::play_update_start,
        crate::play_update::play_update_complete
    ]);

    // iOS 只暴露当前已落地的命令：前台计时、提醒会话、饮水记录与云备份复用
    // 同一套 Rust 业务代码；原生通知/分享/内购按后续步骤逐个补进来。
    #[cfg(target_os = "ios")]
    let builder = builder.invoke_handler(tauri::generate_handler![
        crate::drink_recording::record_drink,
        crate::drink_recording::undo_drink,
        mobile::call_reminder,
        mobile::begin_mobile_reminder,
        mobile::finalize_mobile_reminder,
        commands::hide_reminder_windows,
        commands::hide_reminder_window,
        crate::reminder_session::get_reminder_session,
        crate::reminder_session::record_reminder_drink,
        crate::streak::get_streak,
        crate::streak::ack_streak,
        crate::streak::ack_makeup,
        crate::growth::get_growth_profile,
        crate::growth::ack_growth,
        crate::review::get_review_decision,
        crate::review::request_in_app_review,
        mobile::reset_timer,
        mobile::pause_timer,
        mobile::start_timer,
        mobile::sync_reminder_schedule,
        mobile::sync_reminder_config,
        mobile::sync_set_next_at,
        mobile::get_next_reminder,
        mobile::get_reminder_slots,
        mobile::set_remote_push_only,
        mobile::push_register,
        mobile::get_reminder_copy,
        mobile::send_mobile_notification,
        mobile::show_goal_notification,
        mobile::notification_permission_state,
        mobile::request_notification_permission,
        mobile::open_notification_settings,
        mobile::open_app_settings,
        mobile::set_system_bar_theme,
        mobile::haptic,
        mobile::text_scale,
        mobile::get_status_bar_inset,
        mobile::consume_pending_reminder,
        mobile::peek_pending_reminder,
        mobile::consume_cold_start,
        mobile::minimize_app,
        mobile::apple_sign_in,
        mobile::apple_sign_in_available,
        mobile::health_status,
        mobile::health_request_authorization,
        mobile::health_set_enabled,
        mobile::health_sync,
        mobile::get_widget_status,
        mobile::refresh_widget,
        #[cfg(feature = "pro")]
        mobile::billing_status,
        #[cfg(feature = "pro")]
        mobile::billing_product,
        #[cfg(feature = "pro")]
        mobile::billing_query,
        #[cfg(feature = "pro")]
        mobile::billing_purchase,
        #[cfg(feature = "pro")]
        mobile::billing_ack,
        mobile::analytics_log,
        mobile::analytics_sync_properties,
        mobile::analytics_is_enabled,
        mobile::analytics_set_enabled,
        mobile::analytics_set_user_id,
        mobile::analytics_record_exception,
        mobile::ios_check_update,
        mobile::export_drink_backup,
        mobile::save_drink_history_csv,
        mobile::preview_drink_import,
        mobile::auto_backup_import_encrypted,
        crate::data_backup::confirm_drink_import,
        crate::data_backup::export_cloud_snapshot,
        crate::data_backup::restore_cloud_snapshot,
        #[cfg(feature = "pro")]
        crate::pro::sync_merge_remote_days,
        #[cfg(feature = "pro")]
        crate::pro::sync_export_local_days,
        #[cfg(feature = "pro")]
        crate::pro::sync_set_suppressed,
        #[cfg(feature = "pro")]
        crate::pro::sync_set_remote_reminder,
        commands::get_app_runtime_info
    ]);

    builder
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // 退出请求（托盘 Quit / Cmd+Q / 系统关机）先拦下来，给同步层一个
            // 把「本机不可用」写进房间的窗口；手机因此能立刻接手提醒，而不是
            // 等 18 分钟不可达阈值。更新重启不拦：那是另一个进程的事。
            #[cfg(desktop)]
            if let tauri::RunEvent::ExitRequested { api, code, .. } = _event {
                if code != Some(tauri::RESTART_EXIT_CODE)
                    && !crate::graceful_exit::is_ready()
                {
                    api.prevent_exit();
                    crate::graceful_exit::begin_exit(_app);
                }
                return;
            }

            // Finder reopens an existing app without spawning a second process.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows,
                ..
            } = _event
            {
                // 点通知的按钮同样会激活 App 并触发 Reopen。用户只是想在通知里
                // 记一杯水，不该被设置窗口打断，所以这条路径要按掉：既不走下面
                // 的 show_main_window，也要把 AppKit 已经带到前台（Accessory
                // 应用激活时会顺带把可视窗口前置）的窗口重新收起来。
                if desktop_notification::action_reopen_pending() {
                    if let Some(window) = _app.get_webview_window("main") {
                        let _ = window.hide();
                    }
                    return;
                }
                if let Err(error) = startup::show_main_window(_app) {
                    eprintln!("重新打开设置窗口失败: {error}");
                }
                // 只有窗口原本不可见才算「打开」；点通知主体也会触发 Reopen，
                // 那种情况已由 notification 路径记过，这里不重复计数。
                if !has_visible_windows {
                    crate::desktop_analytics::log_event(
                        _app,
                        "app_open",
                        serde_json::json!({ "launch_source": "dock", "cold_start": false }),
                    );
                }
            }

            // 退出前把去抖窗口里的统计状态落盘，避免最后一条事件只留在内存。
            // Android 的统计走 Kotlin/Firebase 侧，没有本地去抖队列，不参与落盘。
            #[cfg(any(desktop, target_os = "ios"))]
            if let tauri::RunEvent::Exit = _event {
                crate::desktop_analytics::flush_state(_app);
                #[cfg(target_os = "macos")]
                crate::commands::unregister_escape_shortcut(_app);
            }
        });
}
