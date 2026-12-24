import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

// 只有下载了 google-services.json 才启用 Firebase 插件：
// 缺少配置时（本地开发 / CI 未注入）项目仍可正常编译，AnalyticsTracker
// 会在运行时检测不到 FirebaseApp 并整体降级为 no-op。
val hasFirebaseConfig = file("google-services.json").exists()
if (hasFirebaseConfig) {
    apply(plugin = "com.google.gms.google-services")
    apply(plugin = "com.google.firebase.crashlytics")
}

// 侧载 / Play 双构建隔离（总开关）。
// 默认 play：不声明 REQUEST_INSTALL_PACKAGES、不编译侧载专用 Kotlin 源码，
// 保证提交到 Play 的包连自更新的影子都没有。只有 CI 显式注入
// SHUI_VARIANT=sideload 才会带上完整自更新链路。
// 注意：这里不能用 productFlavor——Tauri CLI 固定调 assembleRelease /
// bundleRelease，加 flavor 后 task 名会变，CLI 找不到任务直接失败。
val isSideload = System.getenv("SHUI_VARIANT")?.equals("sideload", ignoreCase = true) == true

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// Release 签名：优先读环境变量（CI 从 secrets 注入 keystore），其次读
// gen/android/key.properties（Android Studio 本地发布）。两者都没有时回退
// debug 签名，保证本机能打出可安装的测试包；上架必须由 CI 强制校验签名。
val signingProperties = Properties().apply {
    val propFile = rootProject.file("key.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

fun signingValue(key: String, env: String): String? =
    System.getenv(env)?.takeIf { it.isNotBlank() }
        ?: signingProperties.getProperty(key)?.takeIf { it.isNotBlank() }

val releaseStoreFile = signingValue("storeFile", "ANDROID_KEYSTORE_FILE")
val releaseStorePassword = signingValue("storePassword", "ANDROID_KEYSTORE_PASSWORD")
val releaseKeyAlias = signingValue("keyAlias", "ANDROID_KEY_ALIAS")
val releaseKeyPassword = signingValue("keyPassword", "ANDROID_KEY_PASSWORD")
val hasReleaseSigning = releaseStoreFile != null && releaseStorePassword != null &&
    releaseKeyAlias != null && releaseKeyPassword != null

// 免费版使用独立包名：公开仓的构建由 CI 注入 SHUI_APPLICATION_ID，
// 与商店 Pro 包共存；未设置时回退到默认包名。
val applicationIdOverride = System.getenv("SHUI_APPLICATION_ID")?.takeIf { it.isNotBlank() }

android {
    // AGP 9.3 要求 compileSdk >= 36；这里跟模板取 37。
    compileSdk = 37
    namespace = "com.shui.app"
    defaultConfig {
        // Play 包把权限名占成一个无需授权的普通权限（VIBRATE），merged manifest
        // 里不会出现 REQUEST_INSTALL_PACKAGES；侧载包才换成真正的安装权限。
        // 用 placeholder 而不是两套 AndroidManifest，避免长期维护两份清单漂移。
        manifestPlaceholders["installPermission"] =
            if (isSideload) "android.permission.REQUEST_INSTALL_PACKAGES"
            else "android.permission.VIBRATE"
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = applicationIdOverride ?: "com.shui.app"
        minSdk = 24
        // 已按 Android 15+ 的强制 edge-to-edge 改造完成（见 MainActivity 的
        // enableEdgeToEdge 与 ReminderPlugin.applySystemBarTheme 的窗口背景）。
        targetSdk = 36
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(releaseStoreFile!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            // Tauri 的 Kotlin 插件通过反射实例化；首个 Android 测试包先关闭 R8，
            // 避免混淆把 ReminderPlugin / BroadcastReceiver 裁掉。
            isMinifyEnabled = false
            signingConfig = if (hasReleaseSigning) {
                signingConfigs.getByName("release")
            } else {
                // debug 签名只用于本地自测，Play 会拒绝；CI 打包流程会拦截。
                signingConfigs.getByName("debug")
            }
        }
    }
    buildFeatures {
        buildConfig = true
    }
    // 侧载专用 Kotlin 源码（SideloadUpdaterPlugin）只在 sideload 变体编译。
    // Play 变体连类都不存在，从产物层面杜绝自更新代码被扫出来。
    sourceSets {
        getByName("main") {
            if (isSideload) {
                java.srcDir("src/sideload/java")
            }
        }
    }
    // AGP 9 把 Java 默认 target 抬到 11，Kotlin 必须跟着对齐，否则
    // compileUniversalDebugKotlin 会因 JVM-target 不一致直接失败。
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    // AGP 9 的 lintVital 与 Kotlin 2.2 的 FIR 分析器不兼容，release 构建会
    // 在 lintVitalAnalyzeUniversalRelease 崩溃（findFirCompiledSymbol 报
    // "declaration is not compiled"，lint 自报是自身 bug）。lint 只做静态
    // 检查、不参与产物生成，关闭 release 阶段的 vital 检查不影响 APK/AAB；
    // 需要体检时可单独跑 ./gradlew lintDebug。
    lint {
        checkReleaseBuilds = false
    }
}

// Kotlin 2.2 移除了 `android.kotlinOptions`，jvmTarget 改由 Kotlin DSL 配置。
kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_11
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    // 版本跟随 Tauri 2.12 CLI 生成的模板；tauri-android 2.12 依赖
    // activity-ktx 1.10 / lifecycle 2.10，旧版本会因 API 缺失编译失败。
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    // 加密自动备份：通过 SAF 目录（DocumentFile）读写用户选择的备份文件夹。
    implementation("androidx.documentfile:documentfile:1.1.0")
    // Play In-App Review：只在 Google Play 渠道有意义，侧载包调用会失败，
    // 由 ReviewPlugin 统一 try-catch 降级，不影响其它功能。
    // 该库只依赖 play-services-tasks，不引入广告 ID 相关权限。
    implementation("com.google.android.play:review:2.0.1")
    // Play In-App Updates：共享的 PlayUpdatePlugin 依赖该库（公开仓侧载包
    // 运行时不会调用，保留依赖只为共享 Kotlin 源码能编译通过）。
    implementation("com.google.android.play:app-update:2.1.0")
    // Google 一键登录：Credential Manager + Google ID token。
    // 没有 Play 服务时 GoogleAuthPlugin 会 reject，前端隐藏入口。
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    // Firebase：版本由 BOM 统一管理；没有 google-services.json 时
    // FirebaseApp 不会初始化，AnalyticsTracker 会自动跳过上报。
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-analytics")
    implementation("com.google.firebase:firebase-crashlytics")
    implementation("com.google.firebase:firebase-appcheck")
    implementation("com.google.firebase:firebase-appcheck-playintegrity")
    // 服务端推送（FCM）：共享的 Kotlin 源码含 PushMessagingService 与
    // ReminderPlugin.pushToken，缺该依赖会编译失败；本仓没有服务端推送配置，
    // 运行时不会收到消息，本地提醒链路不受影响。
    implementation("com.google.firebase:firebase-messaging")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = "tauri.build.gradle.kts")
