package com.shui.app

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject
import java.io.File

/**
 * Tauri 自定义 Android 插件：桥接 Rust command 与系统能力。
 *
 *  - schedule / cancel     : AlarmManager 精确闹钟（后台保底通道）
 *  - openBatterySettings   : 引导关闭电池优化
 *  - shareFile             : CSV / JSON 备份通过系统分享出去
 *  - pickBackup            : SAF 选择备份，复制到缓存后把真实路径交回 Rust
 */
@TauriPlugin
class ReminderPlugin(private val activity: Activity) : Plugin(activity) {

    private var webView: WebView? = null

    init {
        instance = this
    }

    override fun load(webView: WebView) {
        super.load(webView)
        this.webView = webView
        // 冷启动刷新小组件：跨天后桌面上的进度由这里第一时间纠偏，
        // 不必等系统 updatePeriodMillis 的 30 分钟兜底唤醒。
        WidgetViews.updateAll(activity)
        // 冷启动时 WebView 还没执行到 JS 的监听注册，延后一拍再投事件；
        // 即使这一步丢了，前端启动/恢复时还会主动查询 reminderPending。
        pendingIntent?.let { intent ->
            Handler(Looper.getMainLooper()).postDelayed({
                if (reminderPending && pendingIntent === intent) deliverIntent(intent)
            }, 900)
        }
    }

    override fun onNewIntent(intent: Intent) {
        deliverIntent(intent)
    }

    /**
     * Plugin.trigger() 只发给 registerListener 注册的 Channel，
     * 不会进入 Tauri 全局事件总线，JS 的 listen("mobile-reminder") 收不到。
     * 改用 WebView 直接派发 DOM 事件，JS 收到后去 Rust 侧消费 pending 标志。
     */
    private fun dispatchCheckReminder() {
        Handler(Looper.getMainLooper()).post {
            webView?.evaluateJavascript(
                "window.dispatchEvent(new Event('shui:check-reminder'));",
                null
            )
        }
    }

    /**
     * Activity 回到前台时通知 Web 端。从系统设置页、系统确认弹窗（如电池优化
     * 的「允许/不允许」）返回时，Android WebView 未必派发 visibilitychange
     * ——visibilityState 很可能一直是 visible，前端靠事件刷新权限状态会漏，
     * 表现为开关点了允许仍旧停在「关」。这里由原生侧主动派发。
     */
    private fun dispatchForeground() {
        Handler(Looper.getMainLooper()).post {
            webView?.evaluateJavascript(
                "window.dispatchEvent(new Event('shui:foreground'));",
                null
            )
        }
    }

    /**
     * 把 Rust 侧的最新配置写进 SharedPreferences，返回排期锚点。
     * 原生通知/音效/目标判断都读这份快照，所以每次配置变更都必须更新它。
     */
    private fun storeConfig(args: JSONObject): Long {
        val anchor = args.optLong("anchorMs", 0L)
        // anchorMs 只参与排期，不写进配置，避免 SharedPreferences 里留下一份
        // 会被下一次调度误读的旧锚点。
        args.remove("anchorMs")
        activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_CONFIG, args.toString())
            .apply()
        return anchor
    }

    @Command
    fun schedule(invoke: Invoke) {
        // 必须在 storeConfig / scheduleNext 覆盖 KEY_NEXT_AT 之前读旧值，
        // 否则「上一轮闹钟被 ROM 清掉」的证据就没了。
        ReminderScheduler.detectMissedAlarm(activity)
        val payload = JSONObject(invoke.getArgs().toString())
        val anchor = storeConfig(payload)
        // 这条日志是「闹钟到底有没有被排上」的唯一入口判据：没有它就只能靠猜。
        Log.i(ReminderScheduler.TAG, "收到 schedule 命令，配置=${payload.toString().take(400)}")
        ReminderScheduler.scheduleNext(activity, anchor.takeIf { it > 0 })
        invoke.resolve()
    }

    /** 只同步配置（音效/通知/目标等），不重排闹钟。 */
    @Command
    fun saveConfig(invoke: Invoke) {
        storeConfig(JSONObject(invoke.getArgs().toString()))
        invoke.resolve()
    }

    /**
     * Rust 侧水量变化后（App 内记水 / 撤销 / 通知回灌）刷新桌面小组件。
     * 刷新是纯展示操作，失败不影响记账。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun updateWidget(invoke: Invoke) {
        WidgetViews.updateAll(activity)
        invoke.resolve()
    }

    /**
     * 桌面上是否已添加任意一个 Shui 小组件（4x2 或 2x2）。
     * 供今日页「添加小组件」引导卡判断显隐——用户加完回到 App，卡片自动消失。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun widgetStatus(invoke: Invoke) {
        val payload = JSObject()
        payload.put("installed", WidgetViews.anyInstalled(activity))
        invoke.resolve(payload)
    }

    /**
     * Rust 前台计时到点后由原生裁决提醒通道：
     * 只有「App 在前台 + 亮屏 + 未锁屏」才允许 WebView 弹全屏，
     * 其余情况直接走通知，避免全屏页在解锁后才迟到弹出。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun deliverReminder(invoke: Invoke) {
        val mode = ReminderScheduler.deliverForeground(activity)
        Log.i(ReminderScheduler.TAG, "Rust 到点裁决结果=$mode")
        val payload = JSObject()
        payload.put("mode", mode)
        invoke.resolve(payload)
    }

    /** 今日页「预计下一杯」：直接读原生已排定的绝对时间。 */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun nextReminder(invoke: Invoke) {
        val payload = JSObject()
        payload.put("nextAt", ReminderScheduler.nextReminderAt(activity))
        payload.put("paused", ReminderScheduler.isPaused(activity))
        invoke.resolve(payload)
    }

    @Command
    fun cancel(invoke: Invoke) {
        ReminderScheduler.cancel(activity)
        invoke.resolve()
    }

    /**
     * 前台「测试通知」与后台闹钟共用这一条自定义通道，保证图标、渠道、
     * 三档 Action 完全一致，且点 Action 时静默落盘、不拉起 App，进程被杀后也能记账。
     *
     * 注：plugin-notification 2.2.2 的 writeActionGroup 曾按 type.id 拼 key 写入
     * （读侧按 0..count），导致 Action 的 id/title 为空；该缺陷已在 2.4.0 修复。
     * 升级到 2.8.1+ 后可评估切回官方通道，但官方 Action 基于 getActivity，
     * 点击会拉起界面且依赖 WebView 启动后的 onAction 回调，行为并不等价。
     */
    @Command
    fun showNotification(invoke: Invoke) {
        try {
            ReminderReceiver().showNotification(activity, "test")
            invoke.resolve()
        } catch (error: Exception) {
            invoke.reject(AppStrings.notificationSendFailed(activity))
        }
    }

    /**
     * 达成每日目标后的系统通知。
     *
     * 只在 Android 上有意义：桌面端走 plugin-notification 的 sendNotification，
     * 手机端过去只有一条 App 内 toast，App 在后台或从通知里记的那杯水永远等不到
     * 任何反馈。这条命令补上前台路径；后台路径由闹钟回调里的 notifyGoalReached 兜。
     */
    @Command
    fun showGoalNotification(invoke: Invoke) {
        try {
            val args = JSONObject(invoke.getArgs().toString())
            val total = args.optLong("total", 0L)
            val goal = args.optLong("goal", 0L)
            if (goal <= 0) {
                invoke.reject(AppStrings.invalidGoal(activity))
                return
            }
            val delivered = ReminderReceiver().showGoalNotification(activity, total, goal, "foreground_record")
            // 发出去才记「今天已播报」，否则闹钟那一路还能再补一次。
            if (delivered) ReminderScheduler.markGoalNotified(activity)
            invoke.resolve()
        } catch (error: Exception) {
            invoke.reject(AppStrings.goalNotificationSendFailed(activity))
        }
    }

    /**
     * 旧实现把 startActivity 的异常全部吞掉后仍然 resolve：某些 ROM 上
     * ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS 静默不显示任何界面，
     * 前端便看不到任何反馈，表现成「按钮点了没反应」。
     * 现在先检查白名单状态，再按可用性依次降级，并把结果回传给前端。
     */
    @Command
    fun openBatterySettings(invoke: Invoke) {
        val power = activity.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val alreadyIgnored = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            power?.isIgnoringBatteryOptimizations(activity.packageName) == true
        val result = if (alreadyIgnored) {
            // 已加入白名单时也打开列表页：前端开关点下去要能进到设置里撤销或确认。
            val listIntent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            if (listIntent.resolveActivity(activity.packageManager) != null) {
                try {
                    listIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    activity.startActivity(listIntent)
                } catch (_: Exception) {
                    // 打不开就算了，状态仍是 already。
                }
            }
            "already"
        } else {
            val candidates = listOf(
                "requested" to Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:${activity.packageName}")
                },
                "list" to Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
                "details" to Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.parse("package:${activity.packageName}")
                }
            )
            var opened: String? = null
            for ((name, intent) in candidates) {
                if (intent.resolveActivity(activity.packageManager) == null) continue
                try {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    activity.startActivity(intent)
                    opened = name
                    break
                } catch (_: Exception) {
                    // 换下一种入口，最后一档「应用详情」在所有 ROM 上都存在。
                }
            }
            opened ?: "unavailable"
        }
        val payload = JSObject()
        payload.put("result", result)
        // resolve(JSObject) 走 PluginResult 的标准 JSON 路径；resolveObject 会
        // 用 Jackson 序列化 org.json.JSONObject，字段结构不可控。
        invoke.resolve(payload)
    }

    /** 电池优化白名单状态；已加入白名单（不受后台冻结）返回 granted=true。 */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun isBatteryOptimizationIgnored(invoke: Invoke) {
        val power = activity.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val ignored = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            power?.isIgnoringBatteryOptimizations(activity.packageName) == true
        val payload = JSObject()
        payload.put("granted", ignored)
        invoke.resolve(payload)
    }

    /**
     * 通知权限已开启时用户仍可能想调整或关闭，直接打开本应用的通知设置页；
     * 部分 ROM 没有该页时回退到应用详情。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun openNotificationSettings(invoke: Invoke) {
        openAppNotificationSettings()
        invoke.resolve()
    }

    private fun openAppNotificationSettings() {
        val candidates = mutableListOf<Intent>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            candidates += Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
            }
        }
        candidates += Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.parse("package:${activity.packageName}")
        }
        for (intent in candidates) {
            if (intent.resolveActivity(activity.packageManager) == null) continue
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.startActivity(intent)
                break
            } catch (_: Exception) {
                // 换下一个入口。
            }
        }
    }

    /**
     * 直达「喝水提醒」这个渠道本身的通知设置页。
     *
     * 横幅（「允许横幅」）和锁屏显示（「在锁屏上显示」）都是渠道级开关，
     * 系统没有 API 可以读或写，只能把用户送到这一页；渠道不存在时该页面
     * 打不开，所以先确保渠道已创建。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun openNotificationChannelSettings(invoke: Invoke) {
        val manager = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channelId = ReminderScheduler.channelId(activity)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ReminderScheduler.ensureChannel(activity, manager, channelId)
            val intent = Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
                putExtra(Settings.EXTRA_CHANNEL_ID, channelId)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                activity.startActivity(intent)
                invoke.resolve()
                return
            } catch (_: Exception) {
                // 个别 ROM 没有渠道级设置页，退回应用通知页。
            }
        }
        openAppNotificationSettings()
        invoke.resolve()
    }

    /**
     * 通知链路的可读状态汇总，供前端做「通知体检」。
     *
     * 能自动判定的：应用级通知开关、渠道重要度（决定横幅）、渠道锁屏可见性。
     * 判定不了的：系统「锁屏通知 → 显示所有内容」总开关、以及各家 ROM 的
     * 「允许横幅」「后台弹出界面」等私有开关——这些没有公开 API，只能引导用户
     * 去对应设置页确认。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun getNotificationHealth(invoke: Invoke) {
        // 统一用全新的 Context 取 NotificationManager。旧实现里只有手动刷新（resync）
        // 换新 Manager，自动轮询仍用 activity 上那个长生命周期对象：部分 ROM 会把
        // 系统设置页改过的渠道字段缓存住，于是刷新读到了新值，紧接着 2 秒后的轮询
        // 又用旧对象把旧值写回 state——用户看到的就是「点了刷新也不变」。
        // 两条路径必须走同一个入口，任一条用旧对象都会把状态打回去。
        val manager = activity.createDeviceProtectedStorageContext()
            .getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channelId = ReminderScheduler.channelId(activity)
        val osHasChannels = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
        // 走渠道列表查询而不是 getNotificationChannel(id)：ROM 对单渠道查询有额外的
        // 进程内缓存时，列表接口仍会向系统服务重新取一次。两者在 AOSP 上等价。
        // 这里只读不写，绝不 createNotificationChannel：buildChannel 带的是默认值，
        // ColorOS 实测对已存在渠道也会覆盖用户刚改的震动/声音。
        var channel = if (osHasChannels) {
            manager.notificationChannels.firstOrNull { it.id == channelId }
        } else null
        // 唯一的例外是渠道**根本不存在**（刚切换「提醒音效」、静音渠道还没建过）：
        // 这时三个 chip 会永久停在告警态，点刷新也永远读不到东西。不存在就没有
        // 可覆盖的用户设置，补建是安全的；ensureChannel 对已存在的渠道直接返回。
        if (osHasChannels && channel == null) {
            ReminderScheduler.ensureChannel(activity, manager, channelId)
            channel = manager.getNotificationChannel(channelId)
        }
        val importance = channel?.importance ?: -1
        val lockscreen = channel?.lockscreenVisibility ?: -1
        // 渠道声音/震动的**真实配置**：ColorOS 17 会在渠道建好后把 sound 置空、
        // 关掉震动、把 importance 从 HIGH 偷偷降到 DEFAULT（伪装成用户操作），
        // 结果就是「下拉有、没声音、没震动、没横幅」。这三个都是公开 API 可读，
        // 读出来才能把「系统偷偷改了」这件事暴露给用户，而不是让他猜。
        val channelSound = if (osHasChannels && channel != null) channel.sound != null else true
        val channelVibration = if (osHasChannels && channel != null) channel.shouldVibrate() else true
        // 我们请求的是 IMPORTANCE_HIGH(4)；只要落在 1..3 就是被系统或用户调低了，
        // Android 不允许应用改回，只能引导用户在系统设置里手动调回「紧急」。
        val downgraded = osHasChannels && importance in 1 until NotificationManager.IMPORTANCE_HIGH

        val payload = JSObject()
        payload.put("channelId", channelId)
        payload.put("channelExists", channel != null)
        payload.put("channelImportance", importance)
        payload.put("channelLockscreen", lockscreen)
        payload.put("channelSound", channelSound)
        payload.put("channelVibration", channelVibration)
        payload.put("channelDowngraded", downgraded)
        // 横幅硬条件：渠道重要度 >= HIGH。Android 7.x 没有渠道，由
        // priority=HIGH 与声音/震动决定，视为可用。
        payload.put("headsUp", if (osHasChannels) {
            importance >= NotificationManager.IMPORTANCE_HIGH
        } else {
            true
        })
        payload.put("lockscreenPublic", if (osHasChannels) {
            lockscreen == Notification.VISIBILITY_PUBLIC
        } else {
            true
        })
        payload.put("notificationsEnabled",
            NotificationManagerCompat.from(activity).areNotificationsEnabled())
        payload.put("soundEnabled", ReminderScheduler.isSoundEnabled(activity))
        // 兜底通道的两道系统开关：缺任何一个，锁屏/杀进程后就可能收不到。
        val power = activity.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val alarm = activity.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        payload.put("exactAlarm", if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            alarm?.canScheduleExactAlarms() == true
        } else {
            true
        })
        payload.put("batteryIgnored", Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            power?.isIgnoringBatteryOptimizations(activity.packageName) == true)
        payload.put("manufacturer", Build.MANUFACTURER ?: "")
        payload.put("brand", Build.BRAND ?: "")
        payload.put("sdkInt", Build.VERSION.SDK_INT)
        invoke.resolve(payload)
    }

    /**
     * 「一键修复」：删除并按正确配置重建两个提醒渠道。
     *
     * 渠道的 importance 创建后应用无法修改，历史版本若用低重要度建过，
     * 用户就永远没有横幅——只能删除重建。这是唯一能由代码自愈的一条，
     * 其余（系统锁屏总开关、厂商自启动）只能引导。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun repairNotificationChannels(invoke: Invoke) {
        val manager = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        ReminderScheduler.repairChannels(activity, manager)
        Log.i(ReminderScheduler.TAG, "已按 IMPORTANCE_HIGH + VISIBILITY_PUBLIC 重建提醒渠道")
        invoke.resolve()
    }

    /**
     * 「允许自启动」的入口：把用户送到离自启动开关最近的一页。
     *
     * 厂商的自启动开关应用既读不到也改不了，这里唯一的职责是「带路」。
     * 顺序是：本品牌的私有自启动 / 启动管理页 → 系统「应用」列表 → 本应用详情页。
     * 唯一例外是 ColorOS 家族：私有 safecenter 页面会被 ROM 重映射，点了经常
     * 落在错误页面，所以直接拉起系统「设置」首页，让用户在「应用 → 自启动管理」
     * 里自己找——引导卡上写的就是这条路径。
     * 私有页面在其他 ROM / 版本上也会改名或迁移，逐个尝试、打不开就换下一个，
     * 保证任何品牌最终都能落到一个可操作的页面，而不是点了没反应。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun openAutoStartSettings(invoke: Invoke) {
        for (intent in autoStartIntents()) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.startActivity(intent)
                invoke.resolve()
                return
            } catch (_: Exception) {
                // 该页面在这台机器上不存在或不可导出，继续试下一个。
            }
        }
        if (!startApplicationDetails()) {
            invoke.reject(AppStrings.openAutoStartFailed(activity))
            return
        }
        invoke.resolve()
    }

    /**
     * 按品牌给出自启动候选页：厂商私有页在前，系统应用列表在后；
     * ColorOS 家族例外，直接给系统「设置」首页。
     * 品牌识别只用作「先试哪个」，识别错也只是多试两次，不影响兜底。
     */
    private fun autoStartIntents(): List<Intent> {
        val text = "${Build.MANUFACTURER} ${Build.BRAND}".lowercase()
        val vendorPages = when {
            // ColorOS / realme UI / OxygenOS：不再硬跳手机管家的私有 Activity。
            // 这些组件名在各版本间频繁迁移，就算 startActivity 成功也会被 ROM
            // 重映射到别的页面，用户照着引导路径反而找不到。直接进系统「设置」
            // 首页，和引导卡写的「设置 → 应用 → 自启动管理」保持一致。
            Regex("oppo|realme|oneplus|oplus|coloros").containsMatchIn(text) -> listOf(
                Intent(Settings.ACTION_SETTINGS)
            )
            // MIUI / HyperOS：手机管家 → 自启动管理。
            Regex("xiaomi|redmi|poco|miui|hyperos").containsMatchIn(text) -> listOf(
                componentIntent(
                    "com.miui.securitycenter",
                    "com.miui.permcenter.autostart.AutoStartManagementActivity"
                )
            )
            // EMUI / MagicOS：应用启动管理。
            Regex("huawei|honor").containsMatchIn(text) -> listOf(
                componentIntent(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"
                ),
                componentIntent(
                    "com.hihonor.systemmanager",
                    "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"
                )
            )
            // Funtouch / OriginOS：i管家 → 后台启动管理。
            Regex("vivo|iqoo").containsMatchIn(text) -> listOf(
                componentIntent(
                    "com.vivo.permissionmanager",
                    "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"
                ),
                componentIntent(
                    "com.iqoo.secure",
                    "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"
                )
            )
            // One UI：电池 → 后台使用限制（休眠应用 / 深度休眠应用）。
            Regex("samsung").containsMatchIn(text) -> listOf(
                componentIntent(
                    "com.samsung.android.lool",
                    "com.samsung.android.sm.ui.battery.BatteryActivity"
                )
            )
            else -> emptyList()
        }
        // 私有页都不存在时（Pixel / 摩托 / 诺基亚等原生系统直接从这里开始），
        // 落到系统「应用」列表，用户点进 Shui 自己找开关。
        return vendorPages + listOf(
            Intent(Settings.ACTION_APPLICATION_SETTINGS),
            Intent(Settings.ACTION_MANAGE_APPLICATIONS_SETTINGS),
            Intent(Settings.ACTION_MANAGE_ALL_APPLICATIONS_SETTINGS)
        )
    }

    private fun componentIntent(pkg: String, cls: String): Intent =
        Intent().setComponent(ComponentName(pkg, cls))

    private fun startApplicationDetails(): Boolean {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.parse("package:${activity.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return try {
            activity.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    /**
     * 真机诊断：一次性返回所有决定「提醒能否准时到达」的原生状态。
     * App 内拿不到系统对闹钟的具体 adjustment（那是 dumpsys alarm 的内部字段），
     * 但能判断是否处于 Doze、是否在电池优化白名单、通知权限、闹钟排期——
     * 这些足以在真机上定位国产 ROM 的冻结问题。
     * 注意：国产 ROM 的「完全允许后台行为」是厂商私有设置，无公开 API 可读，
     * 只能引导用户在系统设置里手动开启。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun getDiagnostics(invoke: Invoke) {
        val power = activity.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val alarm = activity.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        val nm = activity.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager

        val payload = JSObject()
        payload.put("now", System.currentTimeMillis())
        payload.put("nextAt", ReminderScheduler.nextReminderAt(activity))
        payload.put("lastReminderAt", ReminderScheduler.lastReminderAt(activity))
        payload.put("gapMinutes", ReminderScheduler.gapMinutes(activity))
        // 精确闹钟权限
        val canExact = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            alarm?.canScheduleExactAlarms() == true
        } else {
            true
        }
        payload.put("exactAlarm", canExact)
        // 电池优化白名单
        val batteryIgnored = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            power?.isIgnoringBatteryOptimizations(activity.packageName) == true
        payload.put("batteryIgnored", batteryIgnored)
        // 设备 Doze 状态（深睡时 ROM 更容易冻结进程）
        val dozing = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            power?.isDeviceIdleMode == true
        } else {
            false
        }
        payload.put("dozing", dozing)
        payload.put("interactive", power?.isInteractive == true)
        // 通知权限 + 渠道是否被关
        payload.put("notificationsEnabled",
            androidx.core.app.NotificationManagerCompat.from(activity).areNotificationsEnabled())
        // 与 getNotificationHealth 用同一条渠道：关掉「提醒音效」后生效的是静音
        // 渠道，硬编码 CHANNEL_ID 会让运行详情里的重要度和体检卡对不上。
        val channel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm?.getNotificationChannel(ReminderScheduler.channelId(activity))
        } else null
        payload.put("channelImportance", channel?.importance ?: -1)
        // 上一次「排了却没响」的闹钟时刻，前端据此提示去开后台运行。
        payload.put("missedAlarmAt", ReminderScheduler.missedAlarmAt(activity))
        // 上次冷启动时的快照：闹钟句柄是否已被 force-stop 删除。
        // 用快照而不是实时查，因为启动时已经重排过，实时查永远是「还在」。
        payload.put("alarmCleared", ReminderScheduler.alarmHandleWasCleared(activity))
        // 达标通知取证：今日总量/目标、今日是否已播报、最近一次尝试的结论。
        payload.put("goalAmount", ReminderScheduler.goalAmount(activity))
        payload.put("goalTotal", ReminderScheduler.todayAmount(activity))
        payload.put("goalNotifiedToday", ReminderScheduler.goalNotifiedToday(activity))
        payload.put("goalAlertsEnabled", ReminderScheduler.alertsEnabled(activity))
        payload.put("goalCanPost", ReminderScheduler.canPostNotifications(activity))
        payload.put("goalNotifyAt", ReminderScheduler.lastGoalNotifyAt(activity))
        payload.put("goalNotifyResult", ReminderScheduler.lastGoalNotifyResult(activity))
        payload.put("appVersion", appVersion())
        invoke.resolve(payload)
    }

    /**
     * 「通知体检」里的达标通知自检：用与真实达标完全相同的构建逻辑发一条，
     * 但不写入「今日已发」标记，避免自检把当天真正该发的那条顶掉。
     */
    @Command
    fun testGoalNotification(invoke: Invoke) {
        val goal = ReminderScheduler.goalAmount(activity).takeIf { it > 0 } ?: 1500L
        val total = maxOf(ReminderScheduler.todayAmount(activity), goal)
        val delivered = ReminderReceiver().showGoalNotification(activity, total, goal, "self_test")
        ReminderScheduler.recordGoalAttempt(
            activity,
            if (delivered) "self_test_posted" else "self_test_failed",
            total,
            goal
        )
        val payload = JSObject()
        payload.put("delivered", delivered)
        payload.put("goal", goal)
        payload.put("total", total)
        payload.put("alertsEnabled", ReminderScheduler.alertsEnabled(activity))
        payload.put("canPost", ReminderScheduler.canPostNotifications(activity))
        invoke.resolve(payload)
    }

    /** 用户看过漏提醒提示后调它，避免同一条记录反复顶在今日页。 */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun clearMissedAlarm(invoke: Invoke) {
        ReminderScheduler.clearMissedAlarm(activity)
        invoke.resolve()
    }

    private fun appVersion(): String = try {
        activity.packageManager.getPackageInfo(activity.packageName, 0).versionName ?: "?"
    } catch (_: Exception) {
        "?"
    }

    /** 直达本应用详情页：国产 ROM 的自启动 / 后台运行 / 省电策略都在这里设。 */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun openAppSettings(invoke: Invoke) {
        if (!startApplicationDetails()) {
            invoke.reject(AppStrings.openAppSettingsFailed(activity))
            return
        }
        invoke.resolve()
    }

    /**
     * tab 页按系统返回时把 App 退到后台，而不是 finish Activity。
     *
     * 用 finish() 时若用户立刻点桌面图标：launchMode=singleTask 会把这次启动
     * 路由给正在结束的旧实例，随后 onDestroy 把刚拉起的界面一起关掉，表现为
     * 「启动一半被杀、再点一次才开」。moveTaskToBack 不结束 Activity，task
     * 留在栈里，图标点击走 onNewIntent 恢复，竞态消失；闹钟走 AlarmManager，
     * 退后台不影响提醒。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun minimizeApp(invoke: Invoke) {
        val moved = activity.moveTaskToBack(true)
        val payload = JSObject()
        payload.put("moved", moved)
        invoke.resolve(payload)
    }

    /** 供 Rust 侧消费「通知点击待弹提醒」标志，保证冷/热启动只弹一次。 */
    @Command
    fun consumePendingReminder(invoke: Invoke) {
        val pending = reminderPending
        reminderPending = false
        if (pending) pendingIntent = null
        val payload = JSObject()
        payload.put("pending", pending)
        invoke.resolve(payload)
    }

    @Command
    fun shareFile(invoke: Invoke) {
        val args = invoke.getArgs()
        val path = args.optString("path", "")
        val mime = args.optString("mime", "application/octet-stream")
        val file = File(path)
        if (path.isEmpty() || !file.exists()) {
            invoke.reject(AppStrings.shareFileMissing(activity))
            return
        }
        try {
            val uri = FileProvider.getUriForFile(
                activity,
                "${activity.packageName}.fileprovider",
                file
            )
            val share = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooserTitle = AppStrings.shareChooserTitle(activity)
            activity.startActivity(Intent.createChooser(share, chooserTitle))
            invoke.resolve()
        } catch (error: Exception) {
            invoke.reject(AppStrings.shareFailed(activity))
        }
    }

    @Command
    fun pickBackup(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(
                Intent.EXTRA_MIME_TYPES,
                arrayOf("application/json", "text/plain", "application/octet-stream")
            )
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        }
        try {
            startActivityForResult(invoke, intent, "pickBackupResult")
        } catch (error: Exception) {
            invoke.reject(AppStrings.pickerOpenFailed(activity))
        }
    }

    @ActivityCallback
    fun pickBackupResult(invoke: Invoke, result: ActivityResult) {
        val uri: Uri? = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            invoke.resolveObject("")
            return
        }
        try {
            val dir = File(activity.cacheDir, "imports").apply { mkdirs() }
            val out = File(dir, "shui-import-${System.currentTimeMillis()}.json")
            activity.contentResolver.openInputStream(uri)?.use { input ->
                out.outputStream().use { target -> input.copyTo(target) }
            } ?: run {
                invoke.reject(AppStrings.readFileFailed(activity))
                return
            }
            invoke.resolveObject(out.absolutePath)
        } catch (error: Exception) {
            invoke.reject(AppStrings.importFailed(activity))
        }
    }

    /**
     * 系统栏颜色与图标明暗跟随 App 内主题（next-themes 的 resolvedTheme），
     * 而不是只跟随系统深浅色：用户在 App 里手动选「深色」但系统是亮色时，
     * 仅靠 values-night 资源是错的一档。
     */
    @Command
    fun setSystemBarTheme(invoke: Invoke) {
        val dark = invoke.getArgs().optBoolean("dark", false)
        systemBarThemeFromWeb = true
        systemBarDark = dark
        activity.runOnUiThread { applySystemBarTheme(activity) }
        invoke.resolve()
    }

    /**
     * 状态栏高度（CSS px，WebView 里 1 CSS px = 1 dp）。
     *
     * edge-to-edge 下 WebView 铺到状态栏底下，前端靠
     * `env(safe-area-inset-top)` 让位，但 Android WebView 的这个 env 只反映
     * 屏幕挖孔深度：没有刘海/挖孔的设备（典型是模拟器）恒为 0，页面顶栏就会
     * 和状态栏文字叠在一起。这里把 WindowInsets 里的真实高度交给前端，
     * CSS 取两者最大值即可同时兼容刘海机与普通屏。
     */
    @Command
    fun statusBarInset(invoke: Invoke) {
        val root = activity.window.decorView
        val density = activity.resources.displayMetrics.density.coerceAtLeast(1f)
        val fromInsets =
            ViewCompat.getRootWindowInsets(root)
                ?.getInsets(WindowInsetsCompat.Type.statusBars())
                ?.top ?: 0
        // 首帧 WebView 还没完成布局时 rootWindowInsets 可能为空，回落到
        // 系统资源里的标准状态栏高度，避免这一次调用返回 0。
        val px = if (fromInsets > 0) {
            fromInsets
        } else {
            val id = activity.resources.getIdentifier("status_bar_height", "dimen", "android")
            if (id > 0) activity.resources.getDimensionPixelSize(id) else 0
        }
        val payload = JSObject()
        payload.put("top", px / density.toDouble())
        invoke.resolve(payload)
    }

    /**
     * 通知权限的真实状态，附带「系统是否还会弹授权框」。
     *
     * Android 13+ 里用户拒绝两次后系统永久静默拒绝：requestPermissions 不再
     * 显示任何对话框，直接回调 denied。此时只能引导用户去系统设置手动开。
     * 区分「首次请求」和「永久拒绝」靠 shouldShowRequestPermissionRationale
     * 不够——两者都返回 false——所以额外用 SharedPreferences 记请求次数。
     */
    @Command
    fun notificationPermissionState(invoke: Invoke) {
        val granted: Boolean
        val canRequest: Boolean
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            // 13 以下没有运行时通知权限，但用户仍能在系统设置里整体关闭通知，
            // areNotificationsEnabled 才是真实状态。
            granted = NotificationManagerCompat.from(activity).areNotificationsEnabled()
            canRequest = false
        } else {
            granted = NotificationManagerCompat.from(activity).areNotificationsEnabled()
            val asked = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getInt(KEY_NOTIFICATION_ASKED, 0)
            val rationale = ActivityCompat.shouldShowRequestPermissionRationale(
                activity,
                Manifest.permission.POST_NOTIFICATIONS
            )
            // 从未请求过 → 系统还会弹；请求过但 rationale 为 true → 只是拒过一次，仍会弹。
            canRequest = !granted && (asked == 0 || rationale)
        }
        val payload = JSObject()
        payload.put("granted", granted)
        payload.put("canRequest", canRequest)
        invoke.resolve(payload)
    }

    @Suppress("UNUSED_PARAMETER")
    @Command
    fun requestNotificationPermission(invoke: Invoke) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            // 记录来源，供 onRequestPermissionsResult 关联（引导/提示卡/体检卡）。
            permissionRequestSource = invoke.getArgs().optString("source", "unknown")
            val prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            prefs.edit()
                .putInt(KEY_NOTIFICATION_ASKED, prefs.getInt(KEY_NOTIFICATION_ASKED, 0) + 1)
                .apply()
            ActivityCompat.requestPermissions(
                activity,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                1001
            )
        }
        invoke.resolve()
    }

    /**
     * Android 12+ (API 31) 起，setExact 需要 ACTION_REQUEST_SCHEDULE_EXACT_ALARM
     * 特殊权限。未授权时调度器只能降级到非精确闹钟，Doze / 国产 ROM 下会被
     * 大幅延迟甚至不触发——这正是「后台收不到通知」的主因之一。低版本恒为 true。
     */
    @Suppress("UNUSED_PARAMETER")
    @Command
    fun isExactAlarmGranted(invoke: Invoke) {
        val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val manager = activity.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
            manager?.canScheduleExactAlarms() == true
        } else {
            true
        }
        val payload = JSObject()
        payload.put("granted", granted)
        invoke.resolve(payload)
    }

    @Suppress("UNUSED_PARAMETER")
    @Command
    fun openExactAlarmSettings(invoke: Invoke) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                    data = Uri.parse("package:${activity.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (intent.resolveActivity(activity.packageManager) != null) {
                    activity.startActivity(intent)
                }
            } catch (_: Exception) {
                // 部分 ROM 无此设置页，前端提示用户手动开启。
            }
        }
        invoke.resolve()
    }

    // ───────────────────────── 服务端推送（FCM） ─────────────────────────

    /**
     * 本机的 FCM 注册 token，交给服务端登记「这台设备要收服务端提醒」。
     *
     * 三种情况统一 reject `push_unavailable`：没有 Google Play 服务、没有
     * google-services.json（FirebaseApp 未初始化，getInstance 直接抛异常）、
     * 以及取 token 的请求本身失败。前端据此隐藏「服务端推送」开关，而不是
     * 让界面一直转圈。
     *
     * token 是长期有效的，取不到新值时回落到 [PushMessagingService.onNewToken]
     * 落盘的那一份：断网时把上一次的 token 报上去，比什么都不报更有用。
     * FirebaseMessaging 的 Task 回调不保证在主线程，resolve 统一 post 回主线程。
     */
    @Command
    fun pushToken(invoke: Invoke) {
        val main = Handler(Looper.getMainLooper())
        val cached = PushMessagingService.storedToken(activity)

        fun respond(token: String?) {
            main.post {
                if (token.isNullOrEmpty()) {
                    invoke.reject("push_unavailable")
                } else {
                    val payload = JSObject()
                    payload.put("token", token)
                    payload.put("platform", "android")
                    invoke.resolve(payload)
                }
            }
        }

        val messaging = try {
            FirebaseMessaging.getInstance()
        } catch (error: Exception) {
            // 无 google-services.json / 无 Play 服务：FirebaseApp 未初始化。
            Log.w(ReminderScheduler.TAG, "FCM 不可用，回落到缓存 token", error)
            null
        }
        if (messaging == null) {
            respond(cached)
            return
        }
        messaging.token.addOnCompleteListener { task ->
            val token = if (task.isSuccessful) task.result else null
            if (token.isNullOrEmpty()) {
                val error = task.exception
                if (error != null) {
                    Log.w(ReminderScheduler.TAG, "取 FCM token 失败", error)
                } else {
                    Log.w(ReminderScheduler.TAG, "取 FCM token 失败：返回空值")
                }
            } else {
                // 首次取到的 token 也落盘，下次没网时兜底用。
                PushMessagingService.storeToken(activity, token)
            }
            respond(if (token.isNullOrEmpty()) cached else token)
        }
    }

    // ───────────────────────── Firebase 埋点桥 ─────────────────────────

    @Command
    fun logAnalyticsEvent(invoke: Invoke) {
        val args = invoke.getArgs()
        AnalyticsTracker.logEvent(
            activity,
            args.optString("name", ""),
            args.optJSONObject("params")
        )
        invoke.resolve()
    }

    @Suppress("UNUSED_PARAMETER")
    @Command
    fun syncAnalyticsProperties(invoke: Invoke) {
        AnalyticsTracker.syncProperties(activity)
        invoke.resolve()
    }

    @Suppress("UNUSED_PARAMETER")
    @Command
    fun analyticsIsEnabled(invoke: Invoke) {
        val payload = JSObject()
        payload.put("enabled", AnalyticsTracker.isEnabled(activity))
        invoke.resolve(payload)
    }

    @Command
    fun setAnalyticsEnabled(invoke: Invoke) {
        AnalyticsTracker.setEnabled(activity, invoke.getArgs().optBoolean("enabled", true))
        invoke.resolve()
    }

    @Command
    fun setAnalyticsUserId(invoke: Invoke) {
        val args = invoke.getArgs()
        // Rust 的 Option<String>::None 会以 JSON null 过来，org.json 的
        // optString 会把它读成字面量 "null"，必须先判 isNull。
        val value = if (args.isNull("userId")) null
        else args.optString("userId", "").ifEmpty { null }
        AnalyticsTracker.setUserId(activity, value)
        invoke.resolve()
    }

    @Command
    fun recordAnalyticsException(invoke: Invoke) {
        val args = invoke.getArgs()
        AnalyticsTracker.recordException(
            args.optString("message", ""),
            args.optString("stack", ""),
            args.optString("screen", "")
        )
        invoke.resolve()
    }

    companion object {
        const val PREFS = "shui_reminder"
        const val KEY_CONFIG = "config"

        /** 已发起过几次通知权限请求；用于区分「首次」与「永久拒绝」。 */
        const val KEY_NOTIFICATION_ASKED = "notification_asked_count"
        const val EXTRA_OPEN_REMINDER = "openReminder"

        /** 最近一次通知权限请求的来源，供授权回调上报结果时使用。 */
        @Volatile
        var permissionRequestSource: String = "unknown"

        @Volatile
        var instance: ReminderPlugin? = null

        @Volatile
        var pendingIntent: Intent? = null

        /** 只有真正由通知主体点进来的 Intent 才置位。 */
        @Volatile
        var reminderPending = false

        /** Web 端是否已锁定主题；false 时按系统 uiMode 走。 */
        @Volatile
        var systemBarThemeFromWeb = false

        @Volatile
        var systemBarDark = false

        fun isNightMode(configuration: Configuration): Boolean =
            (configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES

        /** 供 MainActivity.onResume 调用；WebView 未就绪时静默跳过。 */
        fun notifyForeground() {
            instance?.dispatchForeground()
        }

        /** 供通道裁决读取窗口焦点状态；插件未加载时返回 null（视为后台）。 */
        fun currentActivity(): Activity? = instance?.activity

        /**
         * 必须在主线程调用。manifest 的 configChanges 含 uiMode，系统切深浅色
         * 不会重建 Activity，AppCompat 可能按旧主题重绘系统栏；从系统设置页 /
         * 分享页返回时部分 ROM 也会重置。因此 onCreate / onResume /
         * onConfigurationChanged 各重应用一次，成本只是设一次背景与图标明暗。
         */
        fun applySystemBarTheme(activity: Activity) {
            val color = ContextCompat.getColor(
                activity,
                if (systemBarDark) R.color.shui_surface_dark else R.color.shui_surface_light
            )
            val window = activity.window
            // targetSdk 36 + Android 15+：系统栏强制透明，statusBarColor /
            // navigationBarColor 的赋值会被忽略。透过半透明系统栏看到的是
            // 窗口背景，所以这里改窗口背景色，保证栏底和 Web 页面同色。
            window.setBackgroundDrawable(ColorDrawable(color))
            // 图标明暗仍然由 insets controller 决定，与系统深浅色无关。
            WindowInsetsControllerCompat(window, window.decorView).apply {
                isAppearanceLightStatusBars = !systemBarDark
                isAppearanceLightNavigationBars = !systemBarDark
            }
            // API 29+ 会给浅色系统栏压一层半透明遮罩，会把纯白染成灰白。
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.isStatusBarContrastEnforced = false
                window.isNavigationBarContrastEnforced = false
            }
        }

        fun holdReminderIntent(intent: Intent?) {
            if (intent?.getBooleanExtra(EXTRA_OPEN_REMINDER, false) == true) {
                reminderPending = true
                pendingIntent = intent
            }
        }

        fun deliverIntent(intent: Intent?) {
            holdReminderIntent(intent)
            if (reminderPending) instance?.dispatchCheckReminder()
        }
    }
}
