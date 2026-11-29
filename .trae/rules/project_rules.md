# Shui 项目规则

完整规则见根目录 `AGENTS.md` 与 `docs/open-core.md`，以下为硬性边界。

## 仓库

- 本仓 = 公开免费版（GitHub `rock-zhang/Shui`，Apache-2.0）。
- 付费版 = Gitee 私有仓；GitHub 仓是公开免费版，Gitee 私有仓是 pro 下游。
- 代码只允许公开 → 私有单向同步，禁止把付费提交推送到公开仓。

## 禁止进入本仓

- `src/pro/` 下除 `src/pro/index.ts` 以外的文件
- `src-tauri/crates/pro/`、`src-tauri/pro/`、`*.pro.ts(x)`、`*.pro.rs`
- `*.jks`、`*.keystore`、`key.properties`
- `.env.local`、`.env.production`、`.env`、`src-tauri/ga4.local.json`
- `docs/play-store/`

## 付费接入

- 前端入口只从 `@/pro` 的 `proModule` 挂载，免费版为 `null`。
- `NEXT_PUBLIC_EDITION=free|pro` 只控制 UI 展示，不能作为权益校验。
- Rust 付费模块放私有仓 crate，公开仓只保留 stub/trait。

## 提交前

```bash
node scripts/check-public-boundary.mjs
npx tsc --noEmit -p tsconfig.json
node --test tests/*.test.cjs
```

首次克隆执行 `yarn hooks:install` 安装 pre-push 守卫。
