package com.shui.app

import android.app.Activity
import android.util.Log
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import com.google.android.play.core.review.ReviewManagerFactory

/**
 * 应用内评分（Play In-App Review）的原生出口。
 *
 * Rust 的 `request_in_app_review` 通过 `run_mobile_plugin("requestReview")` 调到这里。
 * 判定资格、冷却、次数上限全在 `review.rs`，这里只负责把 Play 的弹窗拉起来。
 *
 * 几个必须守住的点：
 *  - Play 不返回回执：`launchReviewFlow` 完成只代表流程结束，用户是否评分、
 *    给了几星一概不可知。Rust 侧的计数记的是「请求过几次」。
 *  - `requestReviewFlow` 失败通常意味着 Play 商店缺失 / 服务不可用，此时 reject，
 *    让 Rust 不计次、前端记 `unavailable`；一旦进入 launch 阶段就算消耗了一次机会，
 *    即使 launch 失败也 resolve，避免每次启动都白试。
 *  - 侧载包没有 Play 服务，这里整体 try-catch 降级，绝不把异常抛给 WebView。
 */
@TauriPlugin
class ReviewPlugin(private val activity: Activity) : Plugin(activity) {

    private companion object {
        const val TAG = "ShuiReview"
    }

    @Command
    fun requestReview(invoke: Invoke) {
        try {
            val manager = ReviewManagerFactory.create(activity)
            manager.requestReviewFlow()
                .addOnCompleteListener { request ->
                    if (!request.isSuccessful) {
                        Log.w(TAG, "requestReviewFlow 失败：${request.exception?.message}")
                        invoke.reject("review_unavailable")
                        return@addOnCompleteListener
                    }
                    manager.launchReviewFlow(activity, request.result)
                        .addOnCompleteListener { launch ->
                            if (!launch.isSuccessful) {
                                // 已经消耗掉一次请求机会，但不能再让用户看到报错。
                                Log.w(TAG, "launchReviewFlow 失败：${launch.exception?.message}")
                            }
                            invoke.resolve()
                        }
                }
        } catch (error: Throwable) {
            // Play 服务缺失 / Activity 已销毁：静默降级，前端会记 unavailable。
            Log.w(TAG, "评分弹窗不可用：${error.message}")
            invoke.reject("review_unavailable")
        }
    }
}
