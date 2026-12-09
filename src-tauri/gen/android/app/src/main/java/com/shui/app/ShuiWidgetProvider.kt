package com.shui.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.text.format.DateFormat
import android.util.SizeF
import android.util.Log
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.io.File
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.reflect.KClass

/**
 * 桌面小组件共享渲染与刷新逻辑。
 *
 * 三个变体共用同一份数据与状态机，只是布局不同（docs/android-widget-todo.md）：
 * - 4x2 [ShuiWidgetProvider]（主推）：左侧 今日 + 总量大字 + 还差 + 目标 + 下一杯，
 *   右侧贴边进度环（百分比）+ 三档快捷按钮；
 * - 2x2 [ShuiWidgetSmallProvider]：大进度环（百分比 + 已喝/目标）+ 下一杯；
 * - 4x1 [ShuiWidgetBarProvider]：水滴 + 今日总量 + 细进度条 + 两档快捷按钮。
 *
 * 三种状态（与设计稿一致）：
 * - 进行中：水蓝弧线（亮 #0EA5E9 / 暗 #38BDF8）；
 * - 已达标：绿色 #10B981 封顶满环 + 「已达成」徽章（不显示 120%）；
 * - 已暂停：灰色空轨道 + 「已暂停」徽章（只看「暂停提醒」，通知开关关闭不算暂停）。
 *
 * 设计约束与通知栏记水完全同源：
 * - 数据只读 [ReminderScheduler]（store 落盘文件 + pending 队列 + 排期），
 *   与通知进度、App 内今日页共用同一套口径，不引入第二份缓存；
 * - 跨端配对后，展示总量额外加上 Web 层写入的 `cross_device_today_store.json`
 *   （另一台设备今天的水量）；通知进度与达标通知不受影响；
 * - 「下一杯」直接展示 [ReminderScheduler.nextReminderAt] 的绝对时间，
 *   小组件不自己算提醒时间；也不显示「还差 N 分钟」这种会随静态刷新过期的文案；
 * - 按钮记水走 [ReminderScheduler.appendPendingDrink]，由 Rust drain 线程回灌
 *   进 store —— WebView 没启动也能记账，进程被杀也不丢。
 *
 * 刷新时机（谁改了水量谁负责刷新）：
 * - App 内记水 / 撤销 / 回灌 → Rust `reanchor_after_drink` → updateWidget 命令；
 * - 通知 Action 记水 → ReminderReceiver → updateAll；
 * - Widget 自己记水 → Provider.onReceive → updateAll；
 * - 跨端同步收到对端水量 → Web 层写缓存后调 `refresh_widget` → updateWidget；
 * - 配置变更（目标 / 杯量）→ ReminderPlugin.saveConfig / schedule → updateAll；
 * - 闹钟触发、App 冷启动 → 顺带 updateAll（跨天纠正 + 兜底）；
 * - updatePeriodMillis 30 分钟由系统兜底唤醒（跨天最坏 30 分钟内归零）。
 */
internal object WidgetViews {

    /** 三个变体的 Provider 类：updateAll 必须逐个刷新，不能只刷一个。 */
    private val providers: List<KClass<out AppWidgetProvider>> = listOf(
        ShuiWidgetProvider::class,
        ShuiWidgetSmallProvider::class,
        ShuiWidgetBarProvider::class,
    )

    /** Widget 快捷记水按钮的 action 前缀。带完整杯量，与通知 Action 同构。 */
    const val ACTION_WIDGET_DRINK_PREFIX = "com.shui.app.WIDGET_DRINK_"

    /** 按钮 PendingIntent 的 requestCode 起点，避开通知 Action 占用的 2..4。 */
    private const val DRINK_REQUEST_CODE_BASE = 30

    /** 「点整体打开 App」的 requestCode，三个变体共用。 */
    private const val OPEN_REQUEST_CODE = 40

    /** 当前是否已在桌面添加任意一个变体的小组件。 */
    fun anyInstalled(context: Context): Boolean =
        providers.any { installedIds(context, it).isNotEmpty() }

    private fun installedIds(context: Context, provider: KClass<out AppWidgetProvider>): IntArray =
        try {
            AppWidgetManager.getInstance(context)
                ?.getAppWidgetIds(ComponentName(context, provider.java))
                ?: IntArray(0)
        } catch (_: Exception) {
            IntArray(0)
        }

    /**
     * 刷新桌面上所有已添加的 Shui 小组件（三个变体都刷）。
     *
     * 每个实例单独出一套 RemoteViews：进度环 Bitmap 要按该实例在桌面上的实际
     * 尺寸来画（见 [ringBitmapDp]），同一个变体在不同格子 / 不同缩放下尺寸不同。
     *
     * 读不到 AppWidgetManager（个别 ROM 在 app_process 环境里会异常）或当前
     * 没有任何实例时直接返回，绝不抛错——小组件只是展示层，不能影响记水。
     */
    fun updateAll(context: Context) {
        try {
            val manager = AppWidgetManager.getInstance(context) ?: return
            for (provider in providers) {
                val ids = manager.getAppWidgetIds(ComponentName(context, provider.java))
                if (ids.isEmpty()) continue
                val variant = when (provider) {
                    ShuiWidgetSmallProvider::class -> Variant.SMALL
                    ShuiWidgetBarProvider::class -> Variant.BAR
                    else -> Variant.FULL
                }
                for (id in ids) {
                    val views = buildViews(context, variant, ringBitmapDp(manager, id, variant))
                    manager.updateAppWidget(id, views)
                }
            }
        } catch (error: Exception) {
            Log.w(ReminderScheduler.TAG, "小组件刷新失败：${error.message}")
        }
    }

    private enum class Variant { FULL, SMALL, BAR }

    /**
     * 进度环 Bitmap 的边长（dp）。
     *
     * 布局里环是自适应的：高度撑满可用区域，宽度跟着高度走（adjustViewBounds +
     * fitCenter），所以 Bitmap 不必和容器严格同尺寸——只要不小于实际显示尺寸，
     * 就只会被等比缩小，不会放大发糊。这里按启动器上报的实例尺寸估算环的实际直径：
     * - API 31+ 用 [AppWidgetManager.OPTION_APPWIDGET_SIZES]（当前包围盒，精确）；
     * - 更早用 MAX_WIDTH / MAX_HEIGHT（区间上界，部分启动器不上报则为 0）；
     * - 都拿不到时退回经验值（4x2 约为 2 行格高减按钮行，2x2 约为 1.5 行格高）。
     */
    private fun ringBitmapDp(
        manager: AppWidgetManager,
        appWidgetId: Int,
        variant: Variant,
    ): Float {
        val fallback = if (variant == Variant.SMALL) 104f else 112f
        val (widthDp, heightDp) = widgetSizeDp(manager, appWidgetId)
        if (widthDp <= 0 || heightDp <= 0) return fallback
        // 环以外占掉的高度：2x2 = 头行 + 尾行 + 上下内边距；4x2 = 按钮行 + 间距 + 上下内边距。
        // 2x2 还要受宽度约束（左右各 8dp 内边距）；4x2 的宽度永远够，只受高度约束。
        val chrome = if (variant == Variant.SMALL) 44f else 58f
        val byHeight = heightDp - chrome
        val byWidth = if (variant == Variant.SMALL) widthDp - 16f else byHeight
        return minOf(byHeight, byWidth).coerceIn(56f, 128f)
    }

    /** 启动器上报的实例尺寸（dp）；拿不到返回 (0, 0)。 */
    private fun widgetSizeDp(
        manager: AppWidgetManager,
        appWidgetId: Int,
    ): Pair<Int, Int> = try {
        val options = manager.getAppWidgetOptions(appWidgetId)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            @Suppress("DEPRECATION")
            val sizes =
                options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
            // 首项是当前朝向的包围盒；折叠屏 / 横屏的备选尺寸排在后面，这里用不上。
            sizes?.firstOrNull()?.let { return it.width.toInt() to it.height.toInt() }
        }
        options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0) to
            options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0)
    } catch (_: Exception) {
        0 to 0
    }

    /** 一次渲染的完整数据快照，三个变体共享同一份，保证口径一致。 */
    private data class Snapshot(
        val total: Long,
        val goal: Long,
        val state: WidgetRingRenderer.State,
        val nextAt: Long,
        /** 连续达标天数，含补签日期；0 表示不展示。 */
        val streak: Int,
    ) {
        /** 进度比例，封顶 1.0（达标不显示 120%）。 */
        val ratio: Float
            get() = if (goal <= 0) 0f else (total.toFloat() / goal).coerceIn(0f, 1f)

        val percent: Int
            get() = (ratio * 100).toInt()
    }

    private fun snapshot(context: Context): Snapshot {
        // 跨端配对后按两端合计展示；通知进度与达标通知仍用本机账本。
        val total = ReminderScheduler.todayAmountWithRemote(context)
        val goal = ReminderScheduler.goalAmount(context)
        // 只有「暂停提醒」才是暂停态：系统通知开关关闭不影响今日进度展示。
        val state = when {
            ReminderScheduler.isPaused(context) -> WidgetRingRenderer.State.PAUSED
            goal > 0 && total >= goal -> WidgetRingRenderer.State.GOAL_REACHED
            else -> WidgetRingRenderer.State.IN_PROGRESS
        }
        return Snapshot(
            total = total,
            goal = goal,
            state = state,
            nextAt = ReminderScheduler.nextReminderAt(context),
            // 连续天数只走原生唯一实现（含补签），小组件不自己算。
            streak = ReminderScheduler.currentStreak(context),
        )
    }

    /** 下一杯时间的展示文案；暂停/达标/无排期时返回 null（隐藏该行）。 */
    private fun nextLabel(context: Context, snapshot: Snapshot): String? {
        if (snapshot.state != WidgetRingRenderer.State.IN_PROGRESS) return null
        if (snapshot.nextAt <= 0) return null
        val pattern = if (DateFormat.is24HourFormat(context)) "HH:mm" else "h:mm a"
        val time = SimpleDateFormat(pattern, Locale.getDefault()).format(Date(snapshot.nextAt))
        return AppStrings.widgetNext(context, time)
    }

    private fun buildViews(context: Context, variant: Variant, ringSizeDp: Float): RemoteViews {
        val layout = when (variant) {
            Variant.SMALL -> R.layout.shui_widget_small
            Variant.BAR -> R.layout.shui_widget_bar
            Variant.FULL -> R.layout.shui_widget
        }
        val views = RemoteViews(context.packageName, layout)
        val snapshot = snapshot(context)
        val goalReached = snapshot.state == WidgetRingRenderer.State.GOAL_REACHED
        val paused = snapshot.state == WidgetRingRenderer.State.PAUSED

        // ── 进度环（4x2 / 2x2）：未设目标时整块隐藏，不显示 0/0 ──
        if (variant != Variant.BAR) {
            if (snapshot.goal > 0) {
                // Bitmap 边长按该实例在桌面上的实际尺寸算（见 ringBitmapDp）；
                // 布局里 ImageView 用 fitCenter 自适应，这里只需保证 Bitmap 不小于显示尺寸。
                views.setImageViewBitmap(
                    R.id.widget_ring,
                    WidgetRingRenderer.render(context, ringSizeDp, snapshot.ratio, snapshot.state)
                )
                views.setViewVisibility(R.id.widget_ring_area, View.VISIBLE)
                views.setTextViewText(R.id.widget_ring_pct, "${snapshot.percent}%")
                // 环心第二行只有 2x2 有：「已喝/目标」——它没有别处放总量；
                // 4x2 的总量已经是左侧大字，环心只留百分比，不再重复一行小字。
                if (variant == Variant.SMALL) {
                    views.setTextViewText(
                        R.id.widget_ring_amount,
                        "${number(snapshot.total)}/${number(snapshot.goal)}"
                    )
                }
            } else {
                views.setViewVisibility(R.id.widget_ring_area, View.GONE)
            }
        }

        when (variant) {
            Variant.FULL -> bindFull(context, views, snapshot, goalReached, paused)
            Variant.SMALL -> bindSmall(context, views, snapshot, goalReached, paused)
            Variant.BAR -> bindBar(context, views, snapshot)
        }

        // 点整体空白处打开 App（不带 EXTRA_OPEN_REMINDER，不弹全屏提醒）。
        val open = Intent(context, MainActivity::class.java).apply {
            putExtra(AnalyticsTracker.EXTRA_OPEN_SOURCE, "widget")
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        views.setOnClickPendingIntent(
            R.id.widget_root,
            PendingIntent.getActivity(context, OPEN_REQUEST_CODE, open, flags)
        )
        return views
    }

    /** 4x2：徽章 / 总量大字 / 还差 / 目标 / 下一杯 / 三档按钮。 */
    private fun bindFull(
        context: Context,
        views: RemoteViews,
        snapshot: Snapshot,
        goalReached: Boolean,
        paused: Boolean,
    ) {
        views.setTextViewText(R.id.widget_today_label, AppStrings.widgetToday(context))
        views.setTextViewText(R.id.widget_total, number(snapshot.total))

        // 目标行（信息列左端）：未设目标时给引导；否则只留目标值。
        val goalText = when {
            snapshot.goal <= 0 -> AppStrings.widgetSetGoal(context)
            else -> AppStrings.widgetGoal(context, snapshot.goal)
        }
        views.setTextViewText(R.id.widget_goal, goalText)

        // 「还差」放在总量大字同一行的右端，把这一行铺满；
        // 未设目标 / 已达标时隐藏。
        val showRemaining = snapshot.goal > 0 && !goalReached
        if (showRemaining) {
            val left = (snapshot.goal - snapshot.total).coerceAtLeast(0)
            views.setTextViewText(R.id.widget_remaining, AppStrings.widgetRemaining(context, left))
        }
        views.setViewVisibility(
            R.id.widget_remaining,
            if (showRemaining) View.VISIBLE else View.GONE
        )

        val next = nextLabel(context, snapshot)
        views.setTextViewText(R.id.widget_next, next ?: "")
        views.setViewVisibility(R.id.widget_next, if (next == null) View.GONE else View.VISIBLE)

        views.setViewVisibility(R.id.widget_badge_done, if (goalReached) View.VISIBLE else View.GONE)
        views.setViewVisibility(R.id.widget_badge_paused, if (paused) View.VISIBLE else View.GONE)
        if (goalReached) views.setTextViewText(R.id.widget_badge_done, AppStrings.widgetDone(context))
        if (paused) views.setTextViewText(R.id.widget_badge_paused, AppStrings.widgetPaused(context))

        bindStreak(context, views, snapshot)

        bindDrinkButtons(
            context,
            views,
            intArrayOf(R.id.widget_drink_0, R.id.widget_drink_1, R.id.widget_drink_2),
            ReminderScheduler.drinkActions(context).take(3)
        )
    }

    /** 2x2：水滴与徽章互斥；大环；底部下一杯（未设目标时为引导）。 */
    private fun bindSmall(
        context: Context,
        views: RemoteViews,
        snapshot: Snapshot,
        goalReached: Boolean,
        paused: Boolean,
    ) {
        views.setTextViewText(R.id.widget_today_label, AppStrings.widgetToday(context))
        views.setViewVisibility(R.id.widget_drop, if (goalReached || paused) View.GONE else View.VISIBLE)
        views.setViewVisibility(R.id.widget_badge_done, if (goalReached) View.VISIBLE else View.GONE)
        views.setViewVisibility(R.id.widget_badge_paused, if (paused) View.VISIBLE else View.GONE)
        if (goalReached) views.setTextViewText(R.id.widget_badge_done, AppStrings.widgetDone(context))
        if (paused) views.setTextViewText(R.id.widget_badge_paused, AppStrings.widgetPaused(context))

        bindStreak(context, views, snapshot)

        val footer = when {
            snapshot.goal <= 0 -> AppStrings.widgetSetGoal(context)
            else -> nextLabel(context, snapshot)
        }
        views.setTextViewText(R.id.widget_next, footer ?: "")
        views.setViewVisibility(R.id.widget_next, if (footer == null) View.GONE else View.VISIBLE)
    }

    /** 4x1：总量 + 细进度条 + 两档按钮。 */
    private fun bindBar(context: Context, views: RemoteViews, snapshot: Snapshot) {
        views.setTextViewText(R.id.widget_amount, "${number(snapshot.total)}ml")
        if (snapshot.goal > 0) {
            views.setViewVisibility(R.id.widget_progress, View.VISIBLE)
            views.setProgressBar(R.id.widget_progress, 100, snapshot.percent, false)
        } else {
            views.setViewVisibility(R.id.widget_progress, View.GONE)
        }
        // 极简横条只放最大两档，保证 250dp 最小宽度下不换行。
        bindDrinkButtons(
            context,
            views,
            intArrayOf(R.id.widget_bar_drink_0, R.id.widget_bar_drink_1),
            ReminderScheduler.drinkActions(context).takeLast(2)
        )
    }

    /** 连续天数胶囊：未设目标或连续为 0 时隐藏，避免出现「连续 0 天」。 */
    private fun bindStreak(
        context: Context,
        views: RemoteViews,
        snapshot: Snapshot,
    ) {
        val show = snapshot.goal > 0 && snapshot.streak > 0
        views.setViewVisibility(R.id.widget_streak, if (show) View.VISIBLE else View.GONE)
        if (show) {
            views.setTextViewText(
                R.id.widget_streak,
                AppStrings.widgetStreak(context, snapshot.streak)
            )
        }
    }

    /** 按钮文案用纯数字（设计稿 +50 / +100），避免窄屏换行。 */
    private fun bindDrinkButtons(
        context: Context,
        views: RemoteViews,
        ids: IntArray,
        amounts: List<Int>,
    ) {
        for ((index, id) in ids.withIndex()) {
            val amount = amounts.getOrNull(index)
            if (amount == null) {
                views.setViewVisibility(id, View.GONE)
                continue
            }
            views.setViewVisibility(id, View.VISIBLE)
            views.setTextViewText(id, "+$amount")
            views.setOnClickPendingIntent(context, id, amount)
        }
    }

    /** 千分位数字：1500 → 1,500（跟随系统语言的分组符）。 */
    private fun number(value: Long): String =
        NumberFormat.getIntegerInstance(Locale.getDefault()).format(value)

    /** 每个杯量一个独立 requestCode，避免 PendingIntent 互相覆盖。 */
    private fun RemoteViews.setOnClickPendingIntent(
        context: Context,
        viewId: Int,
        amount: Int,
    ) {
        val intent = Intent(context, ShuiWidgetProvider::class.java)
            .setAction("$ACTION_WIDGET_DRINK_PREFIX$amount")
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        setOnClickPendingIntent(
            viewId,
            PendingIntent.getBroadcast(
                context,
                DRINK_REQUEST_CODE_BASE + amount,
                intent,
                flags
            )
        )
    }

    /**
     * 服务端静默推送的对端今日水量：写进与 Web 层相同的缓存文件，再重绘小组件。
     *
     * 手机 App 没打开时 WebView 的 Firestore 监听是断的，桌面记的水只能等用户
     * 下次打开 App 才出现；服务端推送把「对端水量」直接带过来，这里落盘后
     * 小组件立即显示合并总量。只改 `today` 字段，不动文件里的其它键。
     */
    @Synchronized
    fun applyRemoteToday(context: Context, dateKey: String, delta: Long): Boolean {
        if (!Regex("""\d{8}""").matches(dateKey)) return false
        return try {
            val file = File(context.dataDir, "cross_device_today_store.json")
            val root = if (file.exists()) {
                try {
                    JSONObject(file.readText())
                } catch (_: Exception) {
                    JSONObject()
                }
            } else {
                JSONObject()
            }
            // 只累加「尚未被本机同步纳入的增量」：免费房间的 remoteAmount 由 Web
            // 层按云端真值维护，Pro 房间的本机账本已经合并过对端记录；两种模式
            // 都靠 pendingAmount 记录这一段，App 下次写缓存时整个 today 会被替换，
            // 增量自然清零。
            val today = if (root.optJSONObject("today")?.optString("dateKey") == dateKey) {
                root.optJSONObject("today")!!
            } else {
                JSONObject().put("dateKey", dateKey).put("remoteAmount", 0)
            }
            val pending = (today.optLong("pendingAmount", 0) + delta).coerceAtLeast(0)
            today.put("pendingAmount", pending)
            root.put("today", today)
            file.writeText(root.toString())
            updateAll(context)
            true
        } catch (error: Exception) {
            Log.w(ReminderScheduler.TAG, "跨端水量写缓存失败：${error.message}")
            false
        }
    }

    /** 记水 Action 由三个变体的按钮共用：落队列 → 音效 → 达标 → 重排 → 刷新。 */
    fun handleDrinkAction(
        context: Context,
        action: String,
        receiver: BroadcastReceiver? = null
    ) {
        if (!action.startsWith(ACTION_WIDGET_DRINK_PREFIX)) return
        val amount = action.removePrefix(ACTION_WIDGET_DRINK_PREFIX).toIntOrNull()
        if (amount == null || amount <= 0) return

        val timestamp = System.currentTimeMillis()
        val requestId = "notification:${java.util.UUID.randomUUID()}"
        // 与通知 Action 同一条落盘路径：只写 pending 队列，等 Rust 回灌 store。
        AnalyticsTracker.logNativeDrink(context, amount.toLong(), source = "widget")
        ReminderScheduler.appendPendingDrink(context, amount, requestId, timestamp)
        ReminderScheduler.playConfirmTone(context)
        // 这杯正好达标时立即补达标通知（一天最多一条，与前台/后台路径共享去重）。
        if (ReminderScheduler.maybeNotifyGoal(context, "widget_action")) {
            Log.i(ReminderScheduler.TAG, "小组件记水达标：已发送达标通知")
        }
        // 账本锚点由 Rust drain 回灌后重锚（reanchor_after_drink），这里只把闹钟
        // 按旧账本 + gap 重排兜住「进程被杀」场景；App 活着时 Rust 回灌会再排一次，
        // 幂等。
        ReminderScheduler.scheduleNext(context)
        updateAll(context)
        // 与通知 Action 相同的后台直传：对端无需等本机打开 App 就能看到这一杯。
        val relay = DrinkRelay.load(context)
        if (relay != null) {
            val pendingResult = receiver?.goAsync()
            DrinkRelay.post(relay, amount, timestamp, requestId) {
                pendingResult?.finish()
            }
        }
    }
}

/** 4x2 完整版小组件（主推档）。 */
class ShuiWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetViews.updateAll(context)
    }

    /** 拖拽缩放后格子的实际尺寸变了，环要按新直径重画 Bitmap。 */
    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle,
    ) {
        WidgetViews.updateAll(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        WidgetViews.handleDrinkAction(context, intent.action ?: return, this)
    }
}

/** 2x2 迷你版小组件：大环 + 下一杯，无按钮。 */
class ShuiWidgetSmallProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetViews.updateAll(context)
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle,
    ) {
        WidgetViews.updateAll(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        WidgetViews.handleDrinkAction(context, intent.action ?: return, this)
    }
}

/** 4x1 极简横条：总量 + 进度条 + 两档按钮。 */
class ShuiWidgetBarProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetViews.updateAll(context)
    }

    /** 横条本身不随尺寸变，但与另外两档保持同一条缩放刷新链路。 */
    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle,
    ) {
        WidgetViews.updateAll(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        WidgetViews.handleDrinkAction(context, intent.action ?: return, this)
    }
}
