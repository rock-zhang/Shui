package com.shui.app

import android.content.Context
import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * 服务端推送（FCM）接收端。
 *
 *  - onMessageReceived : 只处理 `kind=reminder` 的数据消息，交给
 *    [ReminderReceiver.showNotification] 弹提醒，与本地闹钟共用同一套通知样式。
 *  - onNewToken        : 把 token 落盘，供 [ReminderPlugin.pushToken] 在无网络 /
 *    无 Play 服务时兜底返回。
 *
 * 这里不做任何网络请求：投递失败只打日志，绝不抛给系统变成崩溃。
 */
class PushMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        storeToken(this, token)
        // token 前半段足以定位是哪一个注册，完整值不进日志。
        Log.i(ReminderScheduler.TAG, "FCM token 已更新：${token.take(12)}…")
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        val data = remoteMessage.data
        // 对端（桌面）记水后的静默刷新：App 没打开时 Firestore 监听是断的，
        // 这里把服务端带来的对端今日水量写进小组件缓存并重绘。
        if (data["kind"] == "drink") {
            // App 还在运行（哪怕在后台）：WebView 里的 Firestore 监听会自己
            // 更新缓存，这里再叠一次会把同一杯算两次。只有进程已经不在时，
            // 推送才是唯一能把这一段补进小组件的通道。
            if (MainActivity.alive) {
                Log.i(ReminderScheduler.TAG, "App 存活，跳过跨端水量推送（Web 会同步）")
                return
            }
            val dateKey = data["dateKey"].orEmpty()
            val delta = data["delta"]?.toLongOrNull()
            if (delta == null || !WidgetViews.applyRemoteToday(this, dateKey, delta)) {
                Log.w(
                    ReminderScheduler.TAG,
                    "忽略无效的跨端水量推送：dateKey=$dateKey delta=${data["delta"]}"
                )
            }
            return
        }
        // 只有服务端明确标了 kind=reminder 的才当提醒处理，其余消息直接忽略。
        if (data["kind"] != "reminder") {
            Log.i(ReminderScheduler.TAG, "忽略非提醒推送：kind=${data["kind"]}")
            return
        }
        // 已暂停提醒（含在通知栏点的「暂停提醒」）：在途推送也不再弹通知、不推进
        // 提醒账本，与本地排期/前台计时的暂停口径一致。到点自动恢复后下次推送照常。
        if (ReminderScheduler.isPaused(this)) {
            Log.i(ReminderScheduler.TAG, "提醒已暂停，忽略服务端推送")
            return
        }
        // App 真正在前台（窗口有焦点 + 亮屏 + 未锁屏）、开着「全屏提醒」，
        // 且本机此刻就是负责提醒的主设备时，Rust 的计时线程会弹整屏提醒；
        // 这里再弹一条横幅就是同一件事说两遍。
        // 反过来，本机不是主设备时前台计时线程是停的（同步抑制），
        // 推送才是这一刻唯一的提醒来源，必须照常弹。
        if (ReminderScheduler.canUseOverlay(this) && shouldDeferToOverlay()) {
            Log.i(ReminderScheduler.TAG, "前台全屏提醒接管本次推送，不再弹通知")
            return
        }
        val slot = data["slot"]?.toLongOrNull() ?: 0L
        val noteId = data["noteId"]
        val notificationId = notificationIdFor(slot)
        try {
            // 复用本地提醒的构建逻辑：图标、渠道（含静音档）、记水 Action、
            // 文案池、进度副标题、点击进全屏提醒全部一致。
            val reminderId = data["reminderId"]
            val delivered = ReminderReceiver().showNotification(
                this,
                "push",
                notificationId,
                reminderIdOverride = reminderId,
            )
            if (delivered) {
                rememberNotificationId(this, notificationId)
                // 推送已真正投递：把本地账本推进到这一杯的 slot。
                // 否则进程被杀/后台收推送时用户稍后打开 App，Rust 计时线程
                // 仍认为这一杯没提醒过，会再补弹一次全屏，与通知栏那条重复。
                ReminderScheduler.markReminderAt(
                    this,
                    if (slot > 0) slot else System.currentTimeMillis()
                )
            }
            Log.i(
                ReminderScheduler.TAG,
                "服务端提醒已处理：slot=$slot noteId=${noteId ?: "-"} id=$notificationId delivered=$delivered"
            )
        } catch (error: Exception) {
            // 后台进程里没人接这个异常，吞掉只留日志。
            Log.w(ReminderScheduler.TAG, "服务端提醒投递失败：slot=$slot", error)
        }
    }

    /**
     * 前台时是否让位给 App 内的整屏提醒。
     *
     * 两个条件都必须满足：开了「全屏提醒」，且本机此刻负责提醒
     * （`pushForegroundOwner`，由 Rust 按同步抑制状态下发）。缺任何一条，
     * 前台这段时间就没有任何东西会提醒用户，推送必须照常弹。
     * 读不到配置时按「让位」处理，与其它原生判定的缺省口径一致。
     */
    private fun shouldDeferToOverlay(): Boolean {
        val general = generalConfig() ?: return true
        if (!general.optBoolean("isFullScreen", true)) return false
        return general.optBoolean("pushForegroundOwner", true)
    }

    private fun generalConfig(): org.json.JSONObject? {
        val raw = getSharedPreferences(ReminderPlugin.PREFS, Context.MODE_PRIVATE)
            .getString(ReminderPlugin.KEY_CONFIG, null) ?: return null
        return try {
            org.json.JSONObject(raw).optJSONObject("general")
        } catch (_: Exception) {
            null
        }
    }

    companion object {
        /** 与 Rust 侧约定的 SharedPreferences key（Profile 里也是这个名字）。 */
        const val KEY_PUSH_TOKEN = "shui.pushToken"

        /** 最近一条服务端提醒用的 notificationId，记水后由 ReminderReceiver 撤掉。 */
        const val KEY_PUSH_NOTIFICATION_ID = "shui.pushNotificationId"

        /** 本地闹钟用 2001 / 达标通知 2002，推送从 2200 起另开一段。 */
        const val PUSH_NOTIFICATION_ID_BASE = 2200

        /** 推送通知 id 的宽度：slot 按分钟模这个数落在 [BASE, BASE + SPAN)。 */
        const val PUSH_NOTIFICATION_ID_SPAN = 60

        /**
         * slot 是这一轮提醒的绝对时刻（毫秒），由服务端下发。
         * 同一 slot 被重复投递会落到同一个 id 上，只覆盖不叠加；不同 slot 落在
         * 60 分钟宽的窄带里，不会出现「一晚上攒一堆通知」的情况。
         */
        fun notificationIdFor(slot: Long): Int =
            if (slot <= 0) PUSH_NOTIFICATION_ID_BASE
            else PUSH_NOTIFICATION_ID_BASE + ((slot / 60_000L) % PUSH_NOTIFICATION_ID_SPAN).toInt()

        fun storedToken(context: Context): String? =
            context.getSharedPreferences(ReminderPlugin.PREFS, Context.MODE_PRIVATE)
                .getString(KEY_PUSH_TOKEN, null)
                ?.takeIf { it.isNotBlank() }

        fun storeToken(context: Context, token: String) {
            context.getSharedPreferences(ReminderPlugin.PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_PUSH_TOKEN, token)
                .apply()
        }

        fun lastNotificationId(context: Context): Int =
            context.getSharedPreferences(ReminderPlugin.PREFS, Context.MODE_PRIVATE)
                .getInt(KEY_PUSH_NOTIFICATION_ID, 0)

        fun rememberNotificationId(context: Context, notificationId: Int) {
            context.getSharedPreferences(ReminderPlugin.PREFS, Context.MODE_PRIVATE)
                .edit()
                .putInt(KEY_PUSH_NOTIFICATION_ID, notificationId)
                .apply()
        }

        fun clearNotificationId(context: Context) {
            context.getSharedPreferences(ReminderPlugin.PREFS, Context.MODE_PRIVATE)
                .edit()
                .remove(KEY_PUSH_NOTIFICATION_ID)
                .apply()
        }
    }
}
