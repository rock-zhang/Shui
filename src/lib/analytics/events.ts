/**
 * 埋点事件字典（前端唯一事实源）。
 *
 * 以前事件名以裸字符串散落在 60+ 个调用点，改名或删事件时只能靠全局搜索，
 * 很容易漏改并静默污染数据。这里把「允许上报的事件名」集中成一份白名单：
 *
 * - `track()` 的参数类型是 `AnalyticsEventName`，写错事件名会直接编译失败；
 * - 新增事件时只需在这里加一行，顺带形成可读的事件清单；
 * - 原生（Rust / Kotlin）上报的事件也尽量在这里登记，便于对账。
 *
 * 注意：`first_open`、`session_start`、`user_engagement`、`app_remove` 等是
 * GA4/Firebase 自动事件，不经过 `track()`，不在此列。
 */
export const ANALYTICS_EVENTS = {
  // 生命周期与导航
  app_open: "app_open",
  app_ready: "app_ready",
  screen_view: "screen_view",

  // 提醒：曝光 / 结果 / 动作
  fullscreen_reminder_shown: "fullscreen_reminder_shown",
  // 会话结果只保留 reminder_outcome 一条主事件，靠 outcome 参数区分
  // confirmed / skipped / timedOut，避免与 fullscreen_skip / fullscreen_timeout 双算。
  reminder_outcome: "reminder_outcome",
  fullscreen_drink_click: "fullscreen_drink_click",
  preview_reminder_click: "preview_reminder_click",
  notification_nudge_shown: "notification_nudge_shown",
  notification_nudge_action: "notification_nudge_action",
  test_notification_click: "test_notification_click",
  exact_alarm_nudge_shown: "exact_alarm_nudge_shown",
  exact_alarm_nudge_result: "exact_alarm_nudge_result",
  missed_dialog_shown: "missed_dialog_shown",
  missed_dialog_action: "missed_dialog_action",
  missed_acknowledged: "missed_acknowledged",
  // 原生侧事件（desktop_notification / reminder_session / Android 提醒链路）
  notification_shown: "notification_shown",
  notification_shown_failed: "notification_shown_failed",
  notification_blocked: "notification_blocked",
  notification_skipped: "notification_skipped",
  notification_opened: "notification_opened",
  notification_dismissed: "notification_dismissed",
  notification_action_drink: "notification_action_drink",
  // 通知上的「暂停提醒」（接管提醒专属按钮）
  notification_action_pause: "notification_action_pause",
  reminder_delivered: "reminder_delivered",
  reminder_schedule_failed: "reminder_schedule_failed",
  goal_notification_shown: "goal_notification_shown",

  // 饮水记录
  drink_recorded: "drink_recorded",
  drink_goal_reached: "drink_goal_reached",
  drink_duplicate_ignored: "drink_duplicate_ignored",
  drink_undo: "drink_undo",
  drink_dialog_open: "drink_dialog_open",
  cup_hint_dismiss: "cup_hint_dismiss",

  // 引导 / 新手
  onboarding_shown: "onboarding_shown",
  onboarding_step_view: "onboarding_step_view",
  onboarding_step_nav: "onboarding_step_nav",
  onboarding_completed: "onboarding_completed",
  onboarding_dismissed: "onboarding_dismissed",
  guide_shown: "guide_shown",
  guide_step_view: "guide_step_view",
  guide_step_nav: "guide_step_nav",
  guide_step_action: "guide_step_action",
  guide_complete: "guide_complete",
  guide_dismiss: "guide_dismiss",
  widget_guide_shown: "widget_guide_shown",
  widget_guide_action: "widget_guide_action",
  live_activity_nudge_shown: "live_activity_nudge_shown",
  live_activity_nudge_action: "live_activity_nudge_action",

  // 设置
  settings_opened: "settings_opened",
  setting_changed: "setting_changed",
  theme_changed: "theme_changed",
  language_changed: "language_changed",
  data_period_changed: "data_period_changed",
  data_export_csv: "data_export_csv",
  backup_export: "backup_export",
  backup_import_preview: "backup_import_preview",
  backup_import_confirm: "backup_import_confirm",
  backup_import_cancel: "backup_import_cancel",

  // 权限 / 系统能力
  permission_request: "permission_request",
  permission_result: "permission_result",
  permission_snapshot: "permission_snapshot",
  tray_action: "tray_action",
  external_link_open: "external_link_open",

  // 健康面板
  health_card_view: "health_card_view",
  health_item_action: "health_item_action",
  health_diagnostics_copy: "health_diagnostics_copy",

  // 徽章墙：只回答一件事——徽章区有没有人看（今日页徽章行曝光、徽章墙打开）。
  // 判定口径见 docs/product-todo.md 3.8。
  growth_badges_view: "growth_badges_view",
  growth_badges_open: "growth_badges_open",

  // 跨设备 / 同步
  cross_device_entry_view: "cross_device_entry_view",
  // 提醒场景预设
  scene_preset_apply: "scene_preset_apply",
  cross_device_cta_click: "cross_device_cta_click",
  cross_device_pair_result: "cross_device_pair_result",
  sync_card_view: "sync_card_view",
  sync_action: "sync_action",
  // 同步结果侧：上传/拉取成败与延迟（失败必报，成功每端每天首条）
  sync_cycle_result: "sync_cycle_result",
  // 主设备（负责提醒的一端）切换：natural / offline / takeover / handback
  sync_primary_change: "sync_primary_change",
  // 接力提醒：临时接管开始 / 结束
  relay_takeover_start: "relay_takeover_start",
  relay_takeover_end: "relay_takeover_end",
  // 对端 presence 在线 / 离线翻转：在线率与掉线次数口径
  sync_presence_state: "sync_presence_state",

  // 反馈 / 评价
  feedback_entry_open: "feedback_entry_open",
  feedback_view: "feedback_view",
  feedback_submit: "feedback_submit",
  feedback_sent: "feedback_sent",
  feedback_send_failed: "feedback_send_failed",
  feedback_mail_unavailable: "feedback_mail_unavailable",
  feedback_copy_email: "feedback_copy_email",
  in_app_review_requested: "in_app_review_requested",
  in_app_review_deferred: "in_app_review_deferred",
  in_app_review_unavailable: "in_app_review_unavailable",
  in_app_review_blocked: "in_app_review_blocked",

  // 更新
  update_check: "update_check",
  update_install: "update_install",

  // 异常 / 诊断：WebView 内 JS 异常（桌面与 iOS 没有 Crashlytics 时走这条）
  js_error: "js_error",

  // Pro 转化漏斗（trackFunnel 专用）
  pro_need_signal: "pro_need_signal",
  pro_view: "pro_view",
  pro_compare_view: "pro_compare_view",
  pro_cta_click: "pro_cta_click",
  purchase_start: "purchase_start",
  purchase_success: "purchase_success",
  // GA4 推荐事件：只有叫这个名字、且同时带 value + currency 才计入「总收入」。
  in_app_purchase: "in_app_purchase",
  purchase_cancelled: "purchase_cancelled",
  purchase_pending: "purchase_pending",
  purchase_failed: "purchase_failed",
  purchase_restore: "purchase_restore",
  pro_first_use: "pro_first_use",
  pro_desktop_nudge_dismiss: "pro_desktop_nudge_dismiss",

  // 桌面端 → 手机版安装引导
  phone_handoff_impression: "phone_handoff_impression",
  phone_handoff_click: "phone_handoff_click",

  // 统计 / 分析开关
  analytics_opt_in: "analytics_opt_in",
  analytics_opt_out: "analytics_opt_out",

  // Apple 健康同步开关（仅 iOS）
  health_sync_toggle: "health_sync_toggle",

  // 统计页 · 近 7 天小结（隐藏入口，本地计算）
  weekly_insight_open: "weekly_insight_open",
  weekly_insight_adopt: "weekly_insight_adopt",
  weekly_insight_undo: "weekly_insight_undo",

  // 每日目标建议（行为自校准）
  goal_suggestion_shown: "goal_suggestion_shown",
  goal_suggestion_adopt: "goal_suggestion_adopt",
  goal_suggestion_dismiss: "goal_suggestion_dismiss",

  // 留存关键节点：连续达标里程碑 / 徽章解锁 / 加密自动备份全链路。
  // 这三类界面此前只有展示没有埋点，无法回答「成就体系有没有用」。
  streak_milestone_reached: "streak_milestone_reached",
  growth_badge_unlocked: "growth_badge_unlocked",
  auto_backup_action: "auto_backup_action",

  // 激活 / 流失归因骨架（原生侧合成，保证三端口径一致）
  user_activated: "user_activated",
  winback_app_open: "winback_app_open",
  churn_risk_snapshot: "churn_risk_snapshot",
  daily_health_snapshot: "daily_health_snapshot",

  // 调优与付费细粒度节点
  goal_changed: "goal_changed",
  reminder_gap_changed: "reminder_gap_changed",
  pro_paywall_price_view: "pro_paywall_price_view",
  purchase_sheet_dismiss: "purchase_sheet_dismiss",
  // 付费墙关闭 / 离开（带停留时长分桶与关闭原因）
  pro_paywall_dismiss: "pro_paywall_dismiss",
  // 付费墙价格不可用（商店不可用 / 商品加载失败 / 非 Play 安装）
  pro_paywall_unavailable: "pro_paywall_unavailable",
  // 已购权益失效（服务端判定 inactive / 退款）
  pro_entitlement_revoked: "pro_entitlement_revoked",

  // 原生崩溃与启动性能（iOS / 桌面无 Crashlytics 时的兜底）
  native_crash: "native_crash",
  app_startup: "app_startup",
} as const;

export type AnalyticsEventName =
  (typeof ANALYTICS_EVENTS)[keyof typeof ANALYTICS_EVENTS];

/** 运行时白名单：dev 下用于发现漏登记的事件名。 */
export const KNOWN_EVENT_NAMES: ReadonlySet<string> = new Set(
  Object.values(ANALYTICS_EVENTS)
);
