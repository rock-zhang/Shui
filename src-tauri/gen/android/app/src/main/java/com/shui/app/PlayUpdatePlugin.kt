package com.shui.app

import android.app.Activity
import android.util.Log
import android.webkit.WebView
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability

/**
 * Google Play 渠道应用内更新（Play In-App Updates）。
 *
 * 只在「从 Google Play 安装」的包上成立：侧载 APK / 本地 debug 安装会直接
 * 返回 API_UNAVAILABLE，此时 check 走 reject，前端静默降级并保留「前往商店」
 * 入口，绝不把它当成自更新的替代（侧载包走 SideloadUpdaterPlugin）。
 *
 * 更新流程统一用 FLEXIBLE：不打断用户当前操作，Play 在后台下载；下载完成
 * 由 InstallStateUpdatedListener 派发 DOM 事件通知前端，前端把按钮切到
 * 「重启完成更新」，点击后调 completeUpdate 让 Play 重启并切换版本。
 *
 * 命令：
 *  - check         : 查询是否有可用更新 / 下载进度状态
 *  - startUpdate   : 拉起 Play 的 FLEXIBLE 更新确认弹窗（用户取消不算失败）
 *  - completeUpdate: 安装已下载的更新并重启 App
 */
@TauriPlugin
class PlayUpdatePlugin(private val activity: Activity) : Plugin(activity) {
    companion object {
        private const val TAG = "ShuiPlayUpdate"
    }

    private var webView: WebView? = null
    private var listening = false

    private val manager: AppUpdateManager by lazy {
        AppUpdateManagerFactory.create(activity)
    }

    // 下载进度回调：只在有 WebView 时往页面派发状态变化，不依赖 Tauri 的
    // Channel（`Plugin.trigger` 不进全局事件总线，前端 listen 收不到）。
    private val listener = InstallStateUpdatedListener { state ->
        emitState(state.installStatus())
    }

    override fun load(webView: WebView) {
        super.load(webView)
        this.webView = webView
        if (listening) return
        try {
            manager.registerListener(listener)
            listening = true
        } catch (e: Throwable) {
            Log.w(TAG, "registerListener failed: ${e.message}")
        }
    }

    private fun emitState(status: Int) {
        val state = when (status) {
            InstallStatus.PENDING -> "pending"
            InstallStatus.DOWNLOADING -> "downloading"
            InstallStatus.INSTALLING -> "installing"
            InstallStatus.INSTALLED -> "installed"
            InstallStatus.FAILED -> "failed"
            InstallStatus.CANCELED -> "canceled"
            InstallStatus.DOWNLOADED -> "downloaded"
            else -> "unknown"
        }
        activity.runOnUiThread {
            webView?.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('shui:play-update-status',{detail:{state:'$state',status:$status}}));",
                null
            )
        }
    }

    /**
     * 从 availableVersionCode 反推版本名。
     *
     * versionCode 规则与 build.gradle.kts 一致：major * 10000 + minor * 100 + patch，
     * 所以 10103 → 1.1.3。Play 只给 versionCode，不提供 versionName，前端展示
     * 版本号时用这里推导出的值；拿不到（0）时返回空串。
     */
    private fun versionFromCode(code: Int): String {
        if (code <= 0) return ""
        val major = code / 10000
        val minor = (code / 100) % 100
        val patch = code % 100
        return "$major.$minor.$patch"
    }

    private fun buildResult(info: AppUpdateInfo): JSObject {
        val availability = info.updateAvailability()
        val installStatus = info.installStatus()
        val downloaded = installStatus == InstallStatus.DOWNLOADED
        val available = availability == UpdateAvailability.UPDATE_AVAILABLE ||
            availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS ||
            downloaded
        val versionCode = info.availableVersionCode()
        val payload = JSObject()
        payload.put("available", available)
        payload.put("availableVersionCode", versionCode)
        payload.put("latestVersion", versionFromCode(versionCode))
        payload.put("updatePriority", info.updatePriority())
        payload.put("installStatus", installStatus)
        payload.put("downloaded", downloaded)
        payload.put(
            "downloading",
            !downloaded && (
                availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS ||
                    installStatus == InstallStatus.PENDING ||
                    installStatus == InstallStatus.DOWNLOADING ||
                    installStatus == InstallStatus.INSTALLING
                )
        )
        return payload
    }

    private fun failureResult(reason: String): JSObject {
        val payload = JSObject()
        payload.put("started", false)
        payload.put("canceled", false)
        payload.put("failed", true)
        payload.put("reason", reason)
        return payload
    }

    @Command
    fun check(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                manager.appUpdateInfo
                    .addOnSuccessListener { info ->
                        invoke.resolve(buildResult(info))
                    }
                    .addOnFailureListener { error ->
                        Log.w(TAG, "check failed: ${error.message}")
                        invoke.reject("update_unavailable: ${error.message}")
                    }
            } catch (error: Throwable) {
                Log.w(TAG, "check threw: ${error.message}")
                invoke.reject("update_unavailable: ${error.message}")
            }
        }
    }

    @Command
    fun startUpdate(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                manager.appUpdateInfo
                    .addOnSuccessListener { info ->
                        val availability = info.updateAvailability()
                        if (availability != UpdateAvailability.UPDATE_AVAILABLE &&
                            availability != UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
                        ) {
                            invoke.resolve(failureResult("update_not_available"))
                            return@addOnSuccessListener
                        }
                        if (!info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) {
                            invoke.resolve(failureResult("update_not_allowed"))
                            return@addOnSuccessListener
                        }
                        val options = AppUpdateOptions
                            .newBuilder(AppUpdateType.FLEXIBLE)
                            .build()
                        manager.startUpdateFlow(info, activity, options)
                            .addOnSuccessListener { resultCode ->
                                val payload = JSObject()
                                when (resultCode) {
                                    Activity.RESULT_OK -> {
                                        payload.put("started", true)
                                        payload.put("canceled", false)
                                        payload.put("failed", false)
                                    }
                                    Activity.RESULT_CANCELED -> {
                                        // 用户拒绝更新：静默回到原界面，不当作错误。
                                        payload.put("started", false)
                                        payload.put("canceled", true)
                                        payload.put("failed", false)
                                    }
                                    else -> {
                                        payload.put("started", false)
                                        payload.put("canceled", false)
                                        payload.put("failed", true)
                                        payload.put("reason", "update_failed_$resultCode")
                                    }
                                }
                                invoke.resolve(payload)
                            }
                            .addOnFailureListener { error ->
                                Log.w(TAG, "startUpdateFlow failed: ${error.message}")
                                invoke.resolve(failureResult("update_failed: ${error.message}"))
                            }
                    }
                    .addOnFailureListener { error ->
                        Log.w(TAG, "startUpdate lookup failed: ${error.message}")
                        invoke.resolve(failureResult("update_unavailable: ${error.message}"))
                    }
            } catch (error: Throwable) {
                Log.w(TAG, "startUpdate threw: ${error.message}")
                invoke.resolve(failureResult("update_unavailable: ${error.message}"))
            }
        }
    }

    @Command
    fun completeUpdate(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                manager.completeUpdate()
                    .addOnSuccessListener { invoke.resolveObject(true) }
                    .addOnFailureListener { error ->
                        Log.w(TAG, "completeUpdate failed: ${error.message}")
                        invoke.reject("update_failed: ${error.message}")
                    }
            } catch (error: Throwable) {
                Log.w(TAG, "completeUpdate threw: ${error.message}")
                invoke.reject("update_failed: ${error.message}")
            }
        }
    }
}
