# Shui repository instructions

This repository is the **public free edition** of Shui (GitHub `rock-zhang/Shui`, Apache-2.0). The paid edition lives in the private Gitee repository. Read `AGENTS.md` and `docs/open-core.md` before changing code.

Hard rules:

- Never add paid/proprietary code to this repository. Allowed pro seam: only `src/pro/index.ts` (stub).
- Forbidden paths/files: `src/pro/**` except `index.ts`, `src-tauri/crates/pro/**`, `src-tauri/pro/**`, `*.pro.ts(x|js|jsx|rs)`, `*.jks`, `*.keystore`, `key.properties`, `.env.local`, `.env.production`, `src-tauri/ga4.local.json`, `docs/play-store/**`.
- Paid UI must be mounted through `proModule` from `@/pro`; `NEXT_PUBLIC_EDITION` only controls display, never entitlement checks.
- Code flows public → private only. Never push private commits to the public repo.
- Run `node scripts/check-public-boundary.mjs` before finishing. Keep all 8 i18n dictionaries aligned.
