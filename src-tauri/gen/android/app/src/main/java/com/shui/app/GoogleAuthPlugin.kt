package com.shui.app

import android.app.Activity
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import androidx.core.content.ContextCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential

@InvokeArg
internal class GoogleSignInArgs {
    lateinit var webClientId: String
}

/**
 * Google 一键登录与邮箱魔法链接回跳的原生出口。
 *
 * 登录用 AndroidX Credential Manager 拉系统账号选择器，只把 id_token 交给
 * WebView，再由 Firebase Auth 换成 uid。没有 Google 账号 / Play 服务时
 * reject，让前端隐藏入口，邮箱密码仍可兜底。
 *
 * 魔法链接的 `shui://auth/email-link` 由 MainActivity 暂存在这里：冷启动时
 * WebView 还没就绪，前端挂载后主动 `consumePendingAuthLink`；暖启动直接
 * 派发 DOM 事件，避免 Tauri 全局事件总线的注册时序问题。
 */
@TauriPlugin
class GoogleAuthPlugin(private val activity: Activity) : Plugin(activity) {

    private var webView: WebView? = null

    override fun load(webView: WebView) {
        super.load(webView)
        this.webView = webView
    }

    companion object {
        const val TAG = "ShuiGoogleAuth"
        const val AUTH_SCHEME = "shui"
        const val AUTH_HOST = "auth"

        @Volatile
        private var pendingAuthLink: String? = null

        @Volatile
        private var instance: GoogleAuthPlugin? = null

        fun holdAuthIntent(intent: Intent?) {
            val data = intent?.data ?: return
            if (data.scheme != AUTH_SCHEME || data.host != AUTH_HOST) return
            pendingAuthLink = data.toString()
        }

        fun deliverAuthIntent(intent: Intent?) {
            holdAuthIntent(intent)
            instance?.dispatchAuthLink()
        }
    }

    init {
        instance = this
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    private fun dispatchAuthLink() {
        Handler(Looper.getMainLooper()).post {
            webView?.evaluateJavascript(
                "window.dispatchEvent(new Event('shui:auth-link'));",
                null
            )
        }
    }

    @Command
    fun signIn(invoke: Invoke) {
        val args = invoke.parseArgs(GoogleSignInArgs::class.java)
        if (args.webClientId.isBlank()) {
            invoke.reject("google_not_configured")
            return
        }
        activity.runOnUiThread {
            try {
                val option = GetGoogleIdOption.Builder()
                    // false 才能让没绑过本应用的账号也出现在选择器里；
                    // 买断用户大多不是从 Google 注册的。
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(args.webClientId)
                    .setAutoSelectEnabled(false)
                    .build()
                val request = GetCredentialRequest.Builder()
                    .addCredentialOption(option)
                    .build()
                CredentialManager.create(activity).getCredentialAsync(
                    activity,
                    request,
                    null,
                    ContextCompat.getMainExecutor(activity),
                    object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                        override fun onResult(result: GetCredentialResponse) {
                            val token = extractIdToken(result)
                            if (token == null) {
                                invoke.reject("google_failed")
                            } else {
                                invoke.resolve(JSObject().apply { put("idToken", token) })
                            }
                        }

                        override fun onError(error: GetCredentialException) {
                            val reason = when (error) {
                                is NoCredentialException -> "google_no_credential"
                                is GetCredentialCancellationException -> "google_cancelled"
                                else -> "google_failed"
                            }
                            Log.w(TAG, "Google 登录失败：${error.message}")
                            invoke.reject(reason)
                        }
                    }
                )
            } catch (error: Throwable) {
                // 模拟器 / 无 Play 服务：整体降级，不把异常抛给 WebView。
                Log.w(TAG, "Credential Manager 不可用：${error.message}")
                invoke.reject("google_unavailable")
            }
        }
    }

    private fun extractIdToken(response: GetCredentialResponse): String? {
        val credential = response.credential
        // ColorOS 等机型在系统 Credential Manager 与 Google Play 服务之间还有一层
        // 厂商选择器（com.oplus.credentialmanager.CredentialSelectorActivity）。
        // 中转后 credential 常常退化成 CustomCredential，type 是
        // TYPE_GOOGLE_ID_TOKEN_CREDENTIAL（不带 _SIWG_ 后缀），原先只认
        // _SIWG_ 后缀，于是拿到 null，最终报 google_failed。
        Log.i(TAG, "凭据类型：${credential.type} / ${credential::class.java.name}")
        return when {
            credential is GoogleIdTokenCredential -> credential.idToken
            credential is CustomCredential &&
                (
                    credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL ||
                        credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_SIWG_CREDENTIAL
                    ) ->
                runCatching { GoogleIdTokenCredential.createFrom(credential.data).idToken }
                    .onFailure { Log.w(TAG, "凭据解析失败：${it.message}") }
                    .getOrNull()
            else -> null
        }
    }

    @Command
    fun consumePendingAuthLink(invoke: Invoke) {
        val url = pendingAuthLink
        pendingAuthLink = null
        invoke.resolve(JSObject().apply { put("url", url ?: "") })
    }
}
