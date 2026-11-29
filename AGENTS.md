# Shui — 仓库规则（所有 AI IDE 必读）

Shui 是一个 Tauri + Next.js 的喝水提醒 App。本文件是公开/私有仓库边界的唯一事实源，Cursor、Claude Code、Copilot、Trae、Windsurf、Cline 等工具的规则文件都引用它。

## 仓库角色

- **本仓库 = 公开免费版**，托管在 GitHub `rock-zhang/Shui`，Apache-2.0。
- **付费版 = 私有仓**，托管在 Gitee 私有仓库，不是本仓的分支。
- Gitee 私有仓基于本仓历史继续开发（含同步等付费功能）；本仓永远不收付费提交。
- 代码只允许 **公开 → 私有** 单向同步；私有 → 公开只能 cherry-pick 通用修复。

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

付费实现、签名材料、商店素材只能存在于私有仓或 CI Secrets。

## 付费功能接入

- 前端入口统一从 `@/pro` 的 `proModule` 读取；公开仓里 `SyncCard` 是 `null`，
  共享页面渲染公开的「升级 Pro」提示，不得直接 import `src/pro/` 实现。
- 私有仓替换 `src/pro/index.ts` 并在构建时设置 `NEXT_PUBLIC_EDITION=pro`；
  Pro 桌面版还需 Rust `--features pro` 才会注册同步命令。
- `src/lib/edition.ts` 的 `isProEdition` 只用于展示，**不能做权益校验**；付费判定必须由服务端返回。
- Rust 付费模块放私有仓 crate，公开仓只保留 stub/trait，避免引用不存在的依赖。

## 同步流程

```bash
# 私有仓
git fetch upstream
git merge upstream/main
```

公开仓不要添加私有仓为 remote；不要在公开克隆里执行 `git push --all`。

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
- `src/pro/sync/` 跨设备同步（Firebase / presence / 主设备裁决，仅私有仓）
- `src-tauri/src/` Rust 业务与原生能力
- `src-tauri/crates/pro/` 付费同步内核（仅私有仓，`--features pro` 编译）
- `src/lib/i18n/dictionaries/` 8 种语言词典，新增 key 必须全语言对齐

## 其他

- 不提交 `node_modules`、`.next`、`dist`、签名文件或本地环境变量。
- 修改公共代码时保持 i18n 词典键对齐（`tests/i18n.test.cjs` 会校验）。
- 详细运维流程见 `docs/open-core.md`。
