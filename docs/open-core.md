# Shui 公开仓维护指南

本仓是 Shui 的公开免费版（Apache-2.0），托管在 GitHub `rock-zhang/Shui`。
本文只描述本仓的边界、构建与发布约定；付费能力不在本仓实现。

## 1. 仓库定位

- 只包含免费功能：本地饮水记录、提醒、统计、桌面组件等。
- 不接收付费实现、签名材料或商店上架资料。
- `main` 是保护分支：通过 PR + CI 合并，禁止直接 push。

## 2. 目录与接缝

- `src/pro/index.ts`：付费入口的空实现，本仓唯一允许的 `src/pro/` 文件。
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

## 3. 免费版的 Pro 入口

- 侧栏显示「升级 Pro」→ `/setting/pro/`，介绍 Pro 能力与获取方式。
- `/setting/sync/` 在免费版会自动回跳到 `/setting/pro/`。
- 移动端「我的」渲染 Pro 提示卡；`proModule.SyncCard` 为 `null` 时不产生任何同步请求。
- 共享页面不得直接 import `src/pro/` 下的实现。

## 4. Android 开源构建

- 默认包名仍是 `com.shui.app`；开源包通过 `SHUI_APPLICATION_ID` 注入独立包名
  `com.shui.app.foss`，与商店包可共存。
- 签名通过 CI Secrets 的 `ANDROID_KEYSTORE_*` 注入；未配置时回退 debug 签名，仅用于本地自测。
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

- 推送 `v*` tag 会并行触发：
  - `.github/workflows/publish.yaml`：桌面端各平台产物。
  - `.github/workflows/android-release.yml`：免费侧载 APK，使用
    `SHUI_VARIANT=sideload` 与 `SHUI_APPLICATION_ID=com.shui.app.foss`。
- 发布前确认签名 secrets 已配置，并跑一遍提交前自检。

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
