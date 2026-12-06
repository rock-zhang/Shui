# Shui 本地构建（macOS / Android）

公开仓只产免费版。

## 前置：`.env.local`

`NEXT_PUBLIC_*` 在 `next build` 时内联进产物，改完必须重新打包。根目录 `.env.local`（`*.local` 已忽略）从 `.env.example` 复制后填写：

```dotenv
NEXT_PUBLIC_EDITION=free
NEXT_PUBLIC_FIREBASE_API_KEY=<Web API Key>
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=<projectId>.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=<projectId>
NEXT_PUBLIC_FIREBASE_APP_ID=<Web App ID，形如 1:...:web:...>
NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID=<Web OAuth Client ID>
```

值是 Firebase 项目的客户端配置，不是密钥（会内联进产物）。维护者可从仓库 Settings → Variables 的同名 5 项取；也可以用自己的 Firebase 项目。缺 Firebase 四项 → 同步入口提示未配置；缺 Google client id → 登录入口隐藏。

CI 不读 `.env.local`，只用仓库 Variables；缺失时构建门禁直接失败。

## macOS

| 命令 | 产物 |
| --- | --- |
| `yarn tauri dev` | 热重载，无安装包 |
| `yarn build` | 仅静态前端 `dist/` |
| `yarn tauri build` / `yarn build:dmg` | `target/release/bundle/macos/Shui.app` + dmg |
| `yarn tauri build --debug` | `target/debug/bundle/macos/Shui.app` |
| `yarn tauri build -t universal-apple-darwin` | `target/universal-apple-darwin/release/bundle/` |

## Android

公开仓只出侧载 APK，没有 Play 渠道包，也不产 AAB。包名固定 `com.shui.app.foss`，不设会退化成 `com.shui.app`，与商店版冲突。

| 命令 | 产物 |
| --- | --- |
| `yarn tauri android dev` | 调试包，直接装机 |
| `SHUI_VARIANT=sideload SHUI_APPLICATION_ID=com.shui.app.foss yarn tauri android build --apk -t aarch64 -f sideload` | 侧载 release APK（含自更新） |
| 同上加 `--debug` | debug 签名 APK，可覆盖安装 |

多 ABI 用空格：`-t aarch64 armv7`。产物在 `src-tauri/gen/android/app/build/outputs/apk/**/{release,debug}/`。

## 签名

顺序：环境变量 → `src-tauri/gen/android/key.properties` → debug 签名。

```shell
export ANDROID_KEYSTORE_FILE=/absolute/path/release.jks
export ANDROID_KEYSTORE_PASSWORD='...'
export ANDROID_KEY_ALIAS='...'
export ANDROID_KEY_PASSWORD='...'
```

`key.properties`（已忽略）同名字段：`storeFile` / `storePassword` / `keyAlias` / `keyPassword`。回退 debug 签名时包能装但不能发布。

## 两条注意

- Google 登录：`com.shui.app.foss` 只登记了一个 SHA-1，换 keystore 签的包会报 `DEVELOPER_ERROR`，需在 Firebase 补登本地指纹。
- 自更新：`android-latest.json` 只由 CI 生成，本地测试包版本号别高于线上。

## 发版

```shell
yarn release 0.6.7
git push upstream main --follow-tags
```

`v*` tag 触发 `android-release.yml`（release 签名 + 校验安装权限 + 生成 `android-latest.json`）与 `publish.yaml`。
