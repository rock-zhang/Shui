# 发布流程（维护者内部文档）

面向仓库维护者。普通用户安装请直接看 [README](../README.md) 的「下载安装」。

推送 `v*` 标签会触发 [GitHub Actions](../.github/workflows/publish.yaml)，自动完成免费版桌面端的多平台构建、创建 Release 并更新自动更新清单；[android-release.yml](../.github/workflows/android-release.yml) 同时产出免费版侧载 APK。

> 本文档只覆盖**免费版**发布，两仓内容一致。Google Play AAB 与 Pro 桌面端的打包流程只在私有仓维护，不在本仓。

## 0. 构建与分发分工

| 产物 | 构建位置 | 分发渠道 |
| --- | --- | --- |
| 免费版桌面端安装包 | GitHub Actions（`v*` tag） | GitHub Release + 自动更新 |
| 免费版 Android 侧载 APK（`com.shui.app.foss`） | GitHub Actions | GitHub Release（官网不展示） |

GitHub CI **只构建免费版**：不构建 Play AAB，也不构建带 Pro 能力的产物。公开发布的二进制里没有任何 Pro 实现，仅有 Pro 介绍与跳转商店入口。

## 1. 发布新版本

**不要手工 `git tag`。** 版本号分散在 4 个文件里，统一由 `yarn release` 维护，它会把「改版本号 → 提交 → 打 tag」合成一步：

```shell
# 在 main 分支、index 干净时执行
git switch main && git pull --ff-only
yarn release 0.3.0          # 同步 4 处版本号 + 生成 commit + 打本地 tag v0.3.0
git push origin HEAD        # 先推版本提交
git push origin v0.3.0      # 再推 tag，推送即触发发布流水线
```

> 上面的 `origin` 指**公开仓**。如果在本仓（私有仓）的目录里执行，`origin` 指向私有仓，免费版 tag 必须推 `upstream`；而且 tag 要打在公开仓 `main` 的提交上（公开仓 main 是 squash 合并，SHA 与私有仓不同），否则会推出一个游离于公开仓主干之外的 tag。Pro 版走另一条流水线，顺序见私有仓库内部发布文档。

`package.json` 的 `version` 是唯一真源，`yarn release <version>` 同步 `src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`Cargo.lock`，生成 `chore(release): vX` 提交并打 `vX` 标签。**脚本不会自动 push**；默认只允许在 `main` 上、index 干净时执行（4 个版本文件本身也不能有未提交改动），确需从其他分支发版可加 `--allow-branch`。只想检查一致性可以跑 `yarn version:check`。

> `Cargo.lock` 不能漏：日常 CI 用 `cargo build --locked`，manifest 与 lock 里的 `shui` 版本不一致会直接失败。

## 2. 发布前检查

- **版本号与 tag 一致**：`0.3.0` 对应 `v0.3.0`，已由脚本绑定；若手工打 tag 时写错，CI 会在编译前的 `Verify version matches tag` 步骤 10 秒内失败，不会白跑 7 个构建 job
- **`updater` Release 已存在且已发布**：自动更新端点固定为 `https://github.com/rock-zhang/Shui/releases/download/updater/latest.json`
- **Secrets 已配置**：见下方清单
- **共享区已同步**：私有仓跑过 `yarn sync:open-core --dry-run`，输出 0 个不一致

### 2.1 CI Secrets 清单

两个发布 workflow 都声明了 `environment: production`。推荐在仓库 **Settings → Environments → production → Environment secrets** 添加，这样可以为发布环境单独设置审批与分支限制。

| Secret | 用途 | 未配置时 |
| --- | --- | --- |
| `SHUI_GA4_MEASUREMENT_ID` | 桌面端 GA4 Measurement ID（`G-XXXX`） | 桌面统计跳过 |
| `SHUI_GA4_API_SECRET` | 桌面端 GA4 Measurement Protocol API secret | 桌面统计跳过 |
| `SHUI_GOOGLE_OAUTH_CLIENT_ID` | 桌面 Google 登录的 OAuth client（与 Pro 仓同值） | 桌面构建失败（登录入口不可用） |
| `SHUI_GOOGLE_OAUTH_CLIENT_SECRET` | 同上，OAuth client secret | 同上 |
| `SHUI_APPLE_WEB_CLIENT_ID` | 桌面 Apple 登录的 Services ID（Apple Developer → Identifiers → Services IDs） | 桌面构建失败（Apple 登录入口不可用） |
| `SHUI_APPLE_WEB_ENDPOINT` | Apple Web 授权的中转地址，即 Worker 根地址（`https://shui-purchase-verify.<子域>.workers.dev`） | 同上 |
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
| `WINGET_TOKEN` | winget 发布用 classic PAT（`public_repo` + `workflow`） | winget 自动更新 PR 失败 |

添加方式：仓库 → Settings → Secrets and variables → Actions → New repository secret；或用 CLI：`gh secret set SHUI_GA4_API_SECRET --env production`。keystore 值可用 `base64 -i release.jks | pbcopy`（macOS）生成。Secrets 只能写入、不能读回；轮换时直接覆盖。

## 3. 流水线说明

| Job / 文件 | 作用 |
| --- | --- |
| `create-release` | 先校验 tag 与 4 处版本号一致，再由 changelogithub 生成草稿 Release |
| `release` | 矩阵构建 macOS（aarch64 / x86_64）、Windows（x64 / x86 / arm64）、Linux（x64 / arm64），上传安装包与 `.sig`；设 `includeUpdaterJson: false`，**不生成** `latest.json`，避免 7 个 job 并发写同名资产互相覆盖 |
| `upload-assets` | 从当前 tag Release 的 `.sig` + 安装包资产**重建**完整 `latest.json`，校验签名、版本一致性与 7 个主平台齐全后，覆盖到 `updater` Release（仅正式标签执行，含 `test` / `beta` 的标签会跳过） |
| `android-release.yml` | 产出侧载 APK `com.shui.app.foss`，校验安装权限，生成 `android-latest.json` 并挂到同一个 Release |

版本检查共三道：`ci.yaml` 在日常 PR 校验 4 处版本号是否一致，`publish.yaml` 在编译前校验 tag，`upload-assets` 在上传更新清单前再兜底一次。

## 4. 发布后操作

CI 创建的 Release 是**草稿**状态，草稿 Release 的资产外部无法下载，自动更新不会生效。需要在 GitHub 上手动 **Publish release** 后，客户端才能检测到新版本。

## 5. 流水线失败后重跑

同一个 tag 不能直接重推（脚本会拒绝，旧草稿里的资产也会与新构建混在一起）。先清掉草稿 Release 和 tag：

```shell
gh release delete v0.3.0 --repo rock-zhang/Shui --yes
git push origin :refs/tags/v0.3.0
git tag -d v0.3.0
```

再按当前代码里的版本号分两种情况：

- **已经是 `0.3.0`**（之前跑过 `yarn release`）：提交并推送修复代码后重新打 tag：`git push origin HEAD && git tag v0.3.0 && git push origin v0.3.0`。不要再跑 `yarn release 0.3.0`，它会以「版本号没变」拒绝。
- **还是旧版本号**（当初手工打 tag、忘了升版本）：重新跑 `yarn release 0.3.0`，再按第 1 步依次 push commit 和 tag。

## 6. Android 侧载包（`com.shui.app.foss`）

公开仓 CI 只产出**侧载 APK**，包名 `com.shui.app.foss`，与商店包可共存（不同包名），同一套正式签名证书。

| 项 | 侧载包 |
| --- | --- |
| 产物 | `.apk` |
| 构建开关 | `SHUI_VARIANT=sideload` + `-f sideload` |
| `REQUEST_INSTALL_PACKAGES` | 含 |
| 自更新代码（Kotlin / Rust） | 编译 |
| 客户端更新方式 | 应用内自更新（读 `android-latest.json`） |

CI 内置两道门禁，任一不满足直接 fail：

- 侧载包构建后 grep merged manifest，**缺失** `REQUEST_INSTALL_PACKAGES` → 失败；
- 缺少 release keystore secrets → 失败。

侧载包会额外生成 `android-latest.json`（版本 / `apkUrl` / `sha256`）并随 APK 上传到同一个 Release。客户端固定从
`https://github.com/rock-zhang/Shui/releases/latest/download/android-latest.json` 拉清单，下载后强制校验 SHA-256。

**本地验证侧载变体**（改隔离逻辑后务必跑一次）：

```shell
SHUI_VARIANT=sideload yarn tauri android build --apk -t aarch64 --ci \
  -c '{"build":{"beforeBuildCommand":""}}' -f sideload
```

检查合并后的 manifest：`src-tauri/gen/android/app/build/intermediates/merged_manifest*/**/AndroidManifest.xml`。

> 侧载包与 Play 包签名体系不同，**不能互相覆盖安装**。跨渠道迁移只能走数据导出/导入，不要指望直接覆盖。

## 7. winget 分发

以后发版不需要额外操作：把 release 从草稿点「发布」即可，[winget.yaml](../.github/workflows/winget.yaml) 会自动更新 `microsoft/winget-pkgs` 并发 PR。发布后不要在同一 tag 上重传安装包，否则清单里的 `InstallerSha256` 会失效。

**一次性配置**：仓库 Secret `WINGET_TOKEN`（classic PAT，勾 `public_repo` + `workflow`）。首次上架还要在 Actions → `winget` → Run workflow 跑一次 `bootstrap`，因为 `winget-releaser` 只能更新已存在的包；仓库里的[首版 manifest](../.github/winget/manifests/r/rock-zhang/Shui/0.5.2) 就是给它用的。首次合并后跑一次 `winget install rock-zhang.Shui` 确认版本能被 `winget list` 识别。

两点别动：`/CHANNEL=winget` 开关（渠道统计依赖它）；必须真正 publish 草稿（草稿资产匿名 404，会让 SHA256 校验失败）。
