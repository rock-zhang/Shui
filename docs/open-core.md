# 公开 / 私有仓库管理与隔离

目标：GitHub 只放免费版，Gitee 私有库存放付费实现；两边单向流动，任何 AI IDE 和本地开发都受同一套规则约束。

## 1. 仓库拓扑

| 角色 | 位置 | 内容 | 可见性 |
| --- | --- | --- | --- |
| 公开仓 | GitHub `rock-zhang/Shui` | 免费版全部代码、stub、文档 | 公开，Apache-2.0 |
| 私有仓 | Gitee `slash_z/shui` | 付费实现（含同步）、签名、商店素材 | 私有 |

Gitee 私有仓就是付费版仓库，可以包含同步等功能；关键是它永远不反向流入 GitHub。GitHub 的 `main` 必须始终是免费版。

当前本地如果还是 `origin`=Gitee、`github`=GitHub 的旧布局，建议收敛成公开仓为 `origin`、私有仓为 `gitee`：

```bash
git remote rename origin gitee
git remote rename github origin
```

## 2. 公开仓职责

- 只保留免费功能，以及给付费层用的扩展接缝：
  - `src/pro/index.ts`（空实现，公开仓唯一允许的 `src/pro/` 文件）
  - `src/lib/edition.ts`（`NEXT_PUBLIC_EDITION` 开关）
  - `src-tauri/crates/pro/` 为私有仓预留；公开仓暂不建空的 `pro-stub` crate，等第一个付费 Rust 功能接入时再补，避免无效代码。
- 付费 UI / Rust 模块 / 密钥 / Play 上架资料一律不得出现。
- 对共享文件的修改保持最小：只留通用 hook，不写付费逻辑。

## 3. 私有仓现状

Gitee 私有仓已经是付费版仓库，**不要**用 GitHub 重新初始化，否则会丢掉已有的同步历史。它和 GitHub 的关系是：

```bash
# 在 Gitee 私有仓的本地克隆里
git remote add upstream git@github.com:rock-zhang/Shui.git
git fetch upstream
```

私有仓约定：

- 付费前端放 `src/pro/`（替换 stub 并新增文件）。
- 付费 Rust 放 `src-tauri/crates/pro/`，公开仓预留同名禁止路径。
- 同步、v0.6.x 及之后的付费功能只留在私有仓。
- 签名、`key.properties`、`.env.*.local`、`src-tauri/ga4.local.json`、`docs/play-store/` 只进私有仓或 CI Secrets。
- 构建付费版时设置 `NEXT_PUBLIC_EDITION=pro`。

## 4. 日常同步（只允许公开 → 私有）

```bash
# 在 shui-pro
git fetch upstream
git merge upstream/main      # 冲突优先保留 upstream 的通用逻辑，付费改动收敛到 pro 路径
```

反向只允许 `cherry-pick` 通用修复到公开仓，**禁止**把付费提交合入或推送到公开仓。

发布：

- 免费版：公开仓打 tag，GitHub Actions 构建。
- 付费版：私有仓打 tag，用私有 CI / 本地构建。

## 5. 防泄露门禁

三道闸，互相独立：

1. **CI**：`.github/workflows/ci.yaml` 的 `Enforce public/pro boundary` 步骤执行
   `node scripts/check-public-boundary.mjs`，命中禁止路径直接失败。
2. **本地 hook**：
   ```bash
   yarn hooks:install     # git config core.hooksPath .githooks
   ```
   `.githooks/pre-push` 只在推送目标为公开 GitHub 仓时检查本次提交，私有仓推送不受影响。
3. **分支保护**：公开仓 main 只允许 PR + CI 合并，禁止直接 push。

违规文件一旦进入公开历史即视为泄露，需要从历史移除并轮换对应密钥。

## 6. Gitee 私有仓（pro）

- Gitee 仓是私有付费版，只从 GitHub 拉取免费更新，不向 GitHub 推送。
- 同步等付费功能的提交只在 Gitee；GitHub 的 `main` 保持免费版。
- 本地建议两个克隆：公开仓目录只挂 `origin`（GitHub），私有仓目录挂 `gitee` + `upstream`（GitHub 只读）。

## 7. 付费功能接入方式

- UI 入口：从 `@/pro` 的 `proModule` 读取，免费版为 `null`。
- 构建开关：`NEXT_PUBLIC_EDITION=free|pro`，只控制展示，不是权益闸门。
- 权益校验必须由服务端（订阅/账号）完成，客户端只做展示。
- Rust 侧采用 stub / trait + 私有 crate 的方式，避免公开仓引用不存在的 crate。

## 8. AI IDE 规则文件

以下文件描述同一套规则，换 IDE 时无需重新交代：

- `AGENTS.md`：通用事实源（Codex / Trae / Cursor 等会读取）
- `CLAUDE.md`：Claude Code
- `.cursor/rules/open-core.mdc`：Cursor
- `.trae/rules/project_rules.md`：Trae
- `.github/copilot-instructions.md`：GitHub Copilot
- `.windsurfrules`：Windsurf
- `.clinerules/open-core.md`：Cline

修改规则时先改 `AGENTS.md`，其余文件保持与硬性边界一致。
