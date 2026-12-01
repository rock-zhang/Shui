# Shui — 仓库规则（所有 AI IDE 必读）

Shui 是一个 Tauri + Next.js 的喝水提醒 App。本仓是**公开免费版**（Apache-2.0），只包含免费功能。
本文件是仓库规则的事实源，Cursor、Claude Code、Copilot、Trae、Windsurf、Cline 等工具的规则文件都引用它。

## 仓库

- 本仓 = 公开免费版，托管在 GitHub `rock-zhang/Shui`。
- `main` 是保护分支：只允许 PR + CI 检查后合并，禁止直接 push。
- 付费能力不在本仓实现；不要引入任何付费实现、签名材料或商店上架资料。

## 硬性边界（违反会被 CI / pre-push 拦截）

禁止在本仓新建、提交或推送：

- `src/pro/` 下除 `src/pro/index.ts` 以外的任何文件
- `src-tauri/crates/pro/`、`src-tauri/pro/`
- `*.pro.ts`、`*.pro.tsx`、`*.pro.js`、`*.pro.rs`
- `*.jks`、`*.keystore`、`*.p12`、`key.properties`、`keystore/`
- `.env*`（`.env.example` 除外）
- `src-tauri/ga4.local.json`
- `docs/play-store/`
- `scripts/build-play-pro.sh`
- Firebase 同步/部署配置：`.firebaserc`、`firestore.rules`、`firestore.indexes.json`
- 商店素材、上架文案、签名/密钥

签名材料、商店素材和私有分析配置只能放本地或 CI Secrets，不入库。

账号登录与云备份属于**免费能力**，本仓保留完整实现（`src/lib/firebase/`、`src/lib/cloud/`、`src/components/cloud-backup-card.tsx`、Google 登录桥）。付费能力仍只有完整多端同步、统计增强、桌面托盘环与小组件。

## 付费入口接缝

- 前端从 `@/pro` 的 `proModule` 读取；本仓 `SyncCard` 挂载免费「今日同步」卡片。
- 同步分两层：**今日进度同步**（配对 / presence / 今日合计）在 `src/cross-device/`，属于免费功能；
  **历史合并、配置同步、提醒接管**属于 Pro，只在私有仓实现。
- `src/lib/pro-contract.ts` 是公开契约，共享页面只依赖它；不要直接 import `src/pro/` 下的实现。
- `src/lib/edition.ts` 的 `isProEdition` 只用于展示，**不能做权益校验**。
- Rust 只保留 `pro` feature 挂载点；本仓不包含 `src-tauri/crates/pro/`。
- 免费版侧栏「同步」→ `/setting/sync/`；同一路由按 edition 渲染免费或 Pro 卡片，不再回跳。

## Android 开源构建

- 开源包使用独立包名 `com.shui.app.foss`，通过 `SHUI_APPLICATION_ID` 注入，可与商店包共存。
- 仓库内保留 `google-services.json`，Android Analytics / Crashlytics 正常启用；它是 Firebase 客户端配置，不是密钥。
- 免费「今日同步」使用 Firebase Web 配置（`NEXT_PUBLIC_FIREBASE_*`），与 `google-services.json` 指向同一项目；
  未注入时同步入口降级提示，不影响本地记录。
- 不要替换成其他 Firebase 项目的配置，否则统计会写到别的项目。

## 提交前自检

```bash
node scripts/check-public-boundary.mjs
npx tsc --noEmit -p tsconfig.json
node --test tests/*.test.cjs
corepack yarn eslint -c src/eslint.config.mjs src
```

首次克隆后执行 `yarn hooks:install` 安装 pre-push 守卫。

## 常用命令

```bash
yarn dev            # Next.js 开发（Tauri 外壳另开 yarn tauri dev）
yarn build          # 静态前端构建
yarn build:dmg      # Tauri 打包
node scripts/version.mjs check
```

## 代码地图

- `src/app/` Next.js 路由（桌面设置页、反馈页）
- `src/components/mobile/` Android 端界面
- `src/pro/index.ts` 付费入口空实现（本仓唯一允许的 `src/pro/` 文件）
- `src/cross-device/` 免费今日同步（配对 / presence / 今日合计）
- `src/lib/pro-contract.ts` 公开契约
- `src-tauri/src/` Rust 业务与原生能力
- `src/lib/i18n/dictionaries/` 9 种语言词典，新增 key 必须全语言对齐

## 其他

- 不提交 `node_modules`、`.next`、`dist`、签名文件或本地环境变量。
- 修改公共代码时保持 i18n 词典键对齐（`tests/i18n.test.cjs` 会校验）。
- `google-services.json` 是 Firebase 客户端配置而非密钥，允许提交；桌面端 GA4 用的 `src-tauri/ga4.local.json` 属本地配置，禁止提交。
- 发布流程与 CI Secrets 清单见 [docs/release.md](docs/release.md)。
- 本仓由私有仓单向同步共享代码，**不要在公开仓直接改共享文件**（覆盖路径见 `.cursor/rules/open-core.mdc`），改动会在下次同步被覆盖。
