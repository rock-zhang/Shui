# Shui repository instructions

This repository is the **public free edition** of Shui (GitHub `rock-zhang/Shui`, Apache-2.0).
Read `AGENTS.md` and `docs/open-core.md` before changing code.

Hard rules:

- Paid features are not implemented in this repository. The only allowed pro seam is `src/pro/index.ts` (stub).
- `main` is protected: changes land through PR + CI only. Do not push directly.
- Forbidden paths/files: `src/pro/**` except `index.ts`, `src-tauri/crates/pro/**`, `src-tauri/pro/**`, `*.pro.ts(x|js|jsx|rs)`, `*.jks`, `*.keystore`, `key.properties`, `.env.local`, `.env.production`, `src-tauri/ga4.local.json`, `google-services.json`, `.firebaserc`, `firestore.rules`, `docs/play-store/**`.
- Paid UI must be mounted through `proModule` from `@/pro`; `NEXT_PUBLIC_EDITION` only controls display, never entitlement checks.
- Run `node scripts/check-public-boundary.mjs` before finishing. Keep all 9 i18n dictionaries aligned.
