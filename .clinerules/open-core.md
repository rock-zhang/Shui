# Shui 公开仓规则

完整说明见根目录 `AGENTS.md` 和 `docs/open-core.md`。

- 本仓是公开免费版；付费能力不在本仓实现，也不接收相关提交。
- `main` 是保护分支：只允许 PR + CI 合并，禁止直接 push。
- 禁止 `src/pro/` 下除 `index.ts` 外的文件、`src-tauri/crates/pro/`、`src-tauri/pro/`、`*.pro.ts(x)`、`*.pro.rs`。
- 禁止签名材料、`.env.local`、`key.properties`、`src-tauri/ga4.local.json`、`google-services.json`、`.firebaserc`、`firestore.rules`、`docs/play-store/`。
- 付费 UI 只从 `@/pro` 的 `proModule` 挂载；`NEXT_PUBLIC_EDITION` 只控制展示，权益校验走服务端。
- 提交前运行 `node scripts/check-public-boundary.mjs`。
