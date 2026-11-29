package com.shui.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF

/**
 * 小组件进度环自绘器（Canvas.drawArc → Bitmap → setImageViewBitmap）。
 *
 * 为什么不用系统 ProgressBar：设计稿（docs/android-widget-todo.md）要求环形进度 +
 * 三种状态色（进行中水蓝 / 达标绿 / 暂停灰），RemoteViews 的水平进度条表达不了。
 * 颜色一律走资源引用（R.color），values-night 按**系统**深浅色自动切换——
 * 小组件跟随系统主题而不是 App 内主题，这是设计稿的明确约束。
 *
 * 状态语义：
 * - [State.IN_PROGRESS]：水蓝弧线，比例 = 总量/目标；
 * - [State.GOAL_REACHED]：绿色封顶满环（文档建议：封顶 100%，不显示 120%）；
 * - [State.PAUSED]：只剩中性灰轨道，提醒已暂停。
 */
internal object WidgetRingRenderer {

    enum class State { IN_PROGRESS, GOAL_REACHED, PAUSED }

    /**
     * 渲染一个进度环。
     *
     * @param sizeDp 直径（dp），内部按屏幕密度换算成像素
     * @param ratio 进度比例，任意输入都会收敛到 0..1
     */
    fun render(context: Context, sizeDp: Float, ratio: Float, state: State): Bitmap {
        val density = context.resources.displayMetrics.density
        val size = (sizeDp * density).toInt().coerceAtLeast(1)
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)

        val stroke = size * 0.09f
        // 圆头线帽会超出矩形边界半个线宽，向内收一圈避免被裁。
        val inset = stroke / 2f + size * 0.02f
        val rect = RectF(inset, inset, size - inset, size - inset)

        val track = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = stroke
            strokeCap = Paint.Cap.ROUND
            color = context.getColor(R.color.widget_track)
        }
        canvas.drawArc(rect, 0f, 360f, false, track)

        // 暂停态只画灰轨道；进行中/达标画弧线，从 12 点钟方向顺时针。
        if (state != State.PAUSED) {
            val sweep = 360f * ratio.coerceIn(0f, 1f)
            if (sweep > 1f) {
                val progress = Paint(track).apply {
                    color = context.getColor(
                        if (state == State.GOAL_REACHED) R.color.widget_success
                        else R.color.widget_accent
                    )
                }
                canvas.drawArc(rect, -90f, sweep, false, progress)
            }
        }
        return bitmap
    }
}
