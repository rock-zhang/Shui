# Shui 项目规则

完整规则见根目录 `AGENTS.md` 与 `docs/open-core.md`，以下为硬性边界。

## 仓库

- 本仓 = 公开免费版（GitHub `rock-zhang/Shui`，Apache-2.0）。
- `main` 是保护分支：只允许 PR + CI 合并，禁止直接 push。
- 付费能力不在本仓实现，也不接收相关提交。

## 禁止进入本仓

- `src/pro/` 下除 `src/pro/index.ts` 以外的文件
- `src-tauri/crates/pro/`、`src-tauri/pro/`、`*.pro.ts(x)`、`*.pro.rs`
- `*.jks`、`*.keystore`、`key.properties`
- `.env.local`、`.env.production`、`.env`、`src-tauri/ga4.local.json`
- `google-services.json`、`.firebaserc`、`firestore.rules`、`firestore.indexes.json`
- `docs/play-store/`、商店素材与上架资料

## Pro 入口接缝

- 前端入口只从 `@/pro` 的 `proModule` 挂载，本仓为 `null`。
- `NEXT_PUBLIC_EDITION` 只控制 UI 展示，不能作为权益校验。
- Rust 只保留 `pro` feature 挂载点，本仓不包含 `src-tauri/crates/pro/`。

## 提交前

```bash
node scripts/check-public-boundary.mjs
npx tsc --noEmit -p tsconfig.json
node --test tests/*.test.cjs
```

首次克隆执行 `yarn hooks:install` 安装 pre-push 守卫。
