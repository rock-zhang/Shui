# Shui 公开仓维护指南

本仓是 Shui 的公开免费版（Apache-2.0），托管在 GitHub `rock-zhang/Shui`。
本文只描述本仓的边界、构建与发布约定；付费能力不在本仓实现。

## 1. 仓库定位

- 只包含免费功能：本地饮水记录、提醒、统计、桌面组件、加密自动备份、今日同步等。
- 不接收付费实现、签名材料或商店上架资料。
- 共享功能代码（`src/app`、`src/components`、`src/lib`、`src-tauri/src` 等）由私有仓单向同步。
  不要在公开仓直接改这些文件，改动会在下次同步被覆盖；本仓独有的只在 `docs/`、CI 与 `.githooks/`。
- `main` 是保护分支：通过 PR + CI 合并，禁止直接 push。

## 2. 目录与接缝

- `src/pro/index.ts`：付费入口的空实现，本仓唯一允许的 `src/pro/` 文件。
- `src/cross-device/`：免费「今日同步」（配对、presence、今日合计），不读取历史、不同步配置、不接管提醒。
- `src/lib/pro-contract.ts`：公开契约（`ProModule` 与同步状态类型），共享页面只依赖它。
- `src/lib/edition.ts`：`NEXT_PUBLIC_EDITION` 开关，只控制展示，不能做权益校验。
- Rust 侧保留 `#[cfg(feature = "pro")]` 挂载点；本仓不创建 `src-tauri/crates/pro/`，
  默认不启用 `pro` feature 时整块编译不到。
- 以下路径禁止进入本仓：
  - `src/pro/` 下除 `index.ts` 以外的文件
  - `src-tauri/crates/pro/`、`src-tauri/pro/`、`*.pro.ts(x|js|rs)`
  - 签名材料：`*.jks`、`*.keystore`、`key.properties`、`keystore/`
  - Firebase 同步/部署配置：`.firebaserc`、`firestore.rules`、`firestore.indexes.json`
  - `docs/play-store/`、商店素材、上架文案

## 3. 免费同步与 Pro 的边界

- 免费版：今日进度同步。配对后两端可看到「今日合计」、设备在线状态；只上传今天的记录，不写历史。
- Pro：在免费能力之上增加历史合并、配置同步、提醒接管、设备管理。
- 侧栏「同步」→ `/setting/sync/`，同一路由按 edition 渲染免费或 Pro 卡片。
- 移动端「我的」同时展示免费同步卡片与 Pro 说明卡。
- 免费层位于 `src/cross-device/`，禁止 import `@/pro`；`scripts/check-public-boundary.mjs` 会拦截。
- 共享页面不得直接 import `src/pro/` 下的实现。

## 4. Android 构建

- 商店包 `com.shui.app`（pro edition）：免费用户在同一个包里使用本地记录、提醒、账号、云备份与今日同步，未买断时由 entitlement 锁定 Pro 能力。只出 **AAB**，在私有仓本地构建上架，公开仓不构建。
- 开源侧载包 `com.shui.app.foss`：独立包名、无 Pro 代码，**只出侧载 APK，不出 AAB**。GitHub CI（tag 触发）产出，挂在 GitHub Release 供开源用户下载；官网只引导 Google Play，不链接这个 APK。
- 两个包可共存于同一台设备（不同包名），同一套正式签名证书；免费版不因包名不同而削弱功能。
- 签名通过本地 `key.properties` 或 CI Secrets 的 `ANDROID_KEYSTORE_*` 注入；未配置时回退 debug 签名，仅用于本地自测。
- 仓库内保留 `google-services.json`，Android Analytics / Crashlytics 正常启用；
  它是 Firebase 客户端配置，不是密钥。

## 5. 统计与隐私

- Android：仓库内 `src-tauri/gen/android/app/google-services.json` 已启用 Firebase Analytics / Crashlytics。
- 桌面端 GA4 需要本地 `src-tauri/ga4.local.json`（已被 `.gitignore` 忽略）；缺失时静默跳过。
- `google-services.json` 是客户端配置而非密钥；如需自定义统计，请使用自己的 Firebase 项目配置。

## 6. 防泄露门禁

三道闸，互相独立：

1. **CI**：`.github/workflows/ci.yaml` 的 `Enforce public/pro boundary` 步骤执行
   `node scripts/check-public-boundary.mjs`，命中禁止路径直接失败。
2. **本地 hook**：
   ```bash
   yarn hooks:install     # git config core.hooksPath .githooks
   ```
   `.githooks/pre-push` 会在推送前检查本次提交。
3. **分支保护**：`main` 只允许 PR + CI 合并，禁止直接 push。

违规文件一旦进入公开历史即视为泄露，需要从历史移除并轮换对应密钥。

## 7. 发布

- 推送 `v*` tag 会并行触发两个 workflow：`.github/workflows/publish.yaml`（桌面端各平台产物 + 自动更新清单）与 `.github/workflows/android-release.yml`（免费侧载 APK `com.shui.app.foss`），两者资产挂到同一个 Release。
- 商店 AAB（`com.shui.app`）在私有仓本地构建上架，公开仓不构建 AAB。
- 发布前确认签名 secrets 已配置，并跑一遍提交前自检。
- 免费版完整发布流程见 [release.md](release.md)。

## 8. CI Secrets（GitHub Actions）

两个发布 workflow 都声明了 `environment: production`。推荐在
仓库 **Settings → Environments → production → Environment secrets** 添加，
这样可以为发布环境单独设置审批与分支限制。

| Secret | 用途 | 未配置时 |
| --- | --- | --- |
| `SHUI_GA4_MEASUREMENT_ID` | 桌面端 GA4 Measurement ID（`G-XXXX`） | 桌面统计跳过 |
| `SHUI_GA4_API_SECRET` | 桌面端 GA4 Measurement Protocol API secret | 桌面统计跳过 |
| `ANDROID_KEYSTORE_BASE64` | release keystore 的 base64 | 本地构建回退 debug；CI tag 发布直接失败 |
| `ANDROID_KEYSTORE_PASSWORD` | keystore 密码 | 同上 |
| `ANDROID_KEY_ALIAS` | key alias | 同上 |
| `ANDROID_KEY_PASSWORD` | key 密码 | 同上 |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | 免费今日同步的 Firebase Web API Key | 同步入口提示未配置，本地记录正常 |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Firebase Auth 域名（`<project>.firebaseapp.com`） | 同上 |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Firebase 项目 ID | 同上 |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase Web App ID（不是 Android App ID） | 同上 |
| `TAURI_SIGNING_PRIVATE_KEY` | 桌面更新签名私钥 | 桌面发布失败 |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 更新私钥密码 | 同上 |

添加方式：仓库 → Settings → Secrets and variables → Actions → New repository secret；
或用 CLI：`gh secret set SHUI_GA4_API_SECRET --env production`。
keystore 值可用 `base64 -i release.jks | pbcopy`（macOS）生成。
Secrets 只能写入、不能读回；轮换时直接覆盖。

## 9. AI IDE 规则文件

以下文件描述同一套规则，换 IDE 时无需重新交代：

- `AGENTS.md`：通用事实源
- `CLAUDE.md`：Claude Code
- `.cursor/rules/open-core.mdc`：Cursor
- `.trae/rules/project_rules.md`：Trae
- `.github/copilot-instructions.md`：GitHub Copilot
- `.windsurfrules`：Windsurf
- `.clinerules/open-core.md`：Cline

修改规则时先改 `AGENTS.md`，其余文件保持与硬性边界一致。
