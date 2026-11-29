# 产品 TODO（按模块分类）

> 最近更新：2026-11-24。官网重写完成（中英双语 + 四平台真实下载）；winget 已提交待审核；1.2 中英双语确认完成（更多语言转为 P2 结构改造项）；1.1 首次启动引导、1.3 禁止横屏的真机验收已通过，两项关闭；2026-11-20 补充官网优化（P1）；2026-11-21 补充 1.8 Play 包应用内更新（P2）；2026-11-21 补充 1.2.2 英文版收尾（P1）与 i18n 方案重构。
> 2026-11-20 已对照代码库逐项复查；2026-11-21 已补齐自定义杯量配置打通（1.7）与 streak + 里程碑（3.2），通知「稍后」按决定暂缓（见 1.6），官网三处截图已改为 HTML/CSS 复刻并随中英切换。
> 2026-11-22 达标通知收不到的问题已修复并在真机验证（见 1.9）。
> 2026-11-23 补充 3.7 久坐提醒（P2）。
> 2026-11-24 补充 6.4 Homebrew 安装方式（macOS，待排期），含签名 + 公证前置。
> 2026-11-26 桌面端小组件小窗实现（1.4），含位置记忆与点击唤起主窗口；待真机验收后再随版本发布。
> 相关文档：[安卓桌面小组件设计](./android-widget-todo.md)、[Google Play 上架材料](./play-store/listing.md)、[发布流程](./release.md)
> 使用方式：完成一项勾一项；P0 未清空前不发版。

## 结论（先看这段）

- 上架不等于获客。Play 上 "water reminder" 是红海，WaterMinder / Water Time / Plant Nanny 占据搜索前排，新应用没有权重。
- 真实机会只有三类人：讨厌订阅制的（竞品基本都是月费）、隐私敏感 / 讨厌广告的、从 GitHub 或中文社区来的用户。
- 第一版 KPI 不是下载量，而是**次周留存**。功能和体验的排序按「是否影响留存」来定。
- 获客端只做低成本动作，不投广告（这个品类 CPI 打不过头部）。
- 跨端是竞品短期内难以复制的差异，但**只有已经具备的能力才能写进商店描述**（见第 7 节）。

### 优先级总览

| 优先级 | 模块 | 事项 |
| --- | --- | --- |
| P0 | Android | 首次启动个性化引导（真机验收已完成） |
| P0 | 通用 | 多语言适配（中英已完成；英文收尾见 1.2.2；更多语言见 1.2.1） |
| P0 | Android | 禁止横屏（真机回归已完成） |
| P1 | Android | 桌面小组件、通知「稍后提醒」、自定义杯量 |
| P1 | 跨端 | 多端联动（配置共享 / 提醒共享） |
| P1 | 留存 | 连续达标天数（streak）+ 里程碑 |
| P1 | 增长 | 官网优化（真实下载入口、英文版、隐私页） |
| P2 | 差异化 | AI 个性化建议、规则版目标推荐、周报洞察、Health Connect |
| P2 | Android | Play 包应用内更新（In-App Updates，见 1.8） |
| P2 | 通用 | 数据备份提示（优先级下调，见 3.1） |
| P2 | 通用 | 久坐提醒（见 3.7） |

**建议执行顺序**：禁止横屏 → 首次启动个性化引导 → 多语言适配 → 桌面小组件 → 留存功能 → 跨端联动。

---

## 1. Android 端

### 1.1 首次启动个性化引导（P0）

- **方案**：聚光灯导览，不弹表单。首次打开自动切到「提醒」页，压暗其余区域并高亮真实设置项，用户点任意选项（时间范围在原生选择器确认后）自动进入下一步。
- **步骤**（5 步）：每日目标 → 提醒间隔 → 重复日 → 开始时间 → 结束时间（开始与结束分两次选择）。
- **待办**：
  - [x] 新增 `src/lib/onboarding.ts`：步骤定义、seen / 跳过计数、气泡定位纯函数。
  - [x] 新增 `src/components/mobile/onboarding-tour.tsx`：四块遮罩围出可点击高亮区、高亮环、提示气泡、自动推进与埋点。
  - [x] `ui.tsx` 的 `MobileSection` / `MobileTimeInput` 支持 `tourId`，`reminder-tab.tsx` 挂上 5 个锚点。
  - [x] `mobile-app.tsx` 接入引导；完成或连按三次跳过后才挂载通知三步引导，避免两个浮层抢首屏。
  - [x] `tests/onboarding.test.cjs`：步骤顺序、最后一步不越界、气泡上下翻转与横向夹取。
  - [x] 真机验收（见下方验收项）。
- **注意**：通知三步引导已有版本号与「只自动弹一次」逻辑，本次通过条件挂载复用，未改其内部；配置保存完全复用 `patchAlert`，点击即生效并自动重排。
- **验收**：全新安装后能从高亮目标完成 5 步配置；每步点击后高亮自动移动且滚动到位；完成后才出现通知三步引导；第二次启动直接进今日页；连续 3 次跳过后不再自动弹且放行通知引导。

### 1.2 多语言适配（中英已完成；更多语言见文末「后续扩展」）

> 排期说明：先在 1.1 把首次启动流程跑通，再接 i18n，避免词典键随引导改版反复返工；它仍是上架阻塞项，不能拖到发版前。

- **待办**：
  - [x] 基础设施：`src/lib/i18n`（localStorage 镜像 + config store `language`）、`I18nProvider`、`useI18n`、中英词典、`html lang` 同步、`tests/i18n.test.cjs`。
  - [x] 语言切换入口：桌面「设置 → 通用」、移动「我的 → 语言」，支持跟随系统 / 中文 / English。
  - [x] 试点页面：桌面通用设置、移动端外观与语言区块。
  - [x] 语言检测：`localeFromLanguageTag` 统一归一化（zh* → zh-CN，其余 → en-US），偏好读取放进 layout effect，首屏绘制前完成切换；桌面主窗口默认隐藏、移动端先渲染骨架，首帧不会出现中文再跳英文。
  - [x] 桌面提醒设置页翻译。
  - [x] 桌面剩余页面：统计、导出/导入、提醒窗口；CSV 表头按语言导出。
  - [x] 移动剩余组件：今日、提醒、数据、全屏提醒、漏提醒弹窗、通知引导、通知体检、首启引导、toast。
  - [x] 共享纯函数：`reminder-schedule.ts`、`mobile.ts`、`onboarding.ts`、`drink-history.ts` 返回结构化数据或接收翻译函数，渲染层翻译；`rom.ts` 按 locale 返回中英两套设置路径，英文用各 ROM 英文界面的真实菜单名（非中文直译）。
  - [x] Rust：托盘状态、桌面通知标题与按钮、文件对话框、提醒文案池；偏好从 config store 读取，`store://change` 事件实时刷新，切换语言无需重启。
  - [x] Kotlin：通知渠道名/描述（locale 变化时幂等重建，不覆盖用户设置）、提醒标题/正文、水量按钮、达标通知、文案池；偏好直接读 config_store.json。
- **现状**：全端中英双语已打通。前端词典约 1100 键（中英对齐由 `satisfies` 保证）；原生侧通过各自 localization 模块按同一套 `zh* → 中文 / 其余 → 英文` 规则取词；桌面托盘菜单在语言切换后重建。
- **验收补充**：`npx tsc --noEmit`、`node --test tests/*.test.cjs`（52 项）、`cargo test --lib` 均通过。真机已验证：切到英文后杀进程重进，通知渠道名已变英文且横幅/声音设置未被重置。
- **注意**：首帧固定 zh-CN 再在挂载后切到偏好，避免静态导出 hydration 不一致；桌面主窗口启动时隐藏、移动端先渲染骨架，因此没有可见闪烁。

#### 1.2.1 后续扩展更多语言（P2，需先做结构改造）

- **前提**：当前是按「中英两套」硬编码的，`Locale = "zh-CN" | "en-US"`，加第三种语言前要先去掉这两值假设。
- **待办**：
  - [ ] `src/lib/i18n/locales.ts`：`Locale` 改为从语言清单常量推导，`isLocale` / `localeFromLanguageTag` 改为匹配表（含 `pt-BR`、`es-ES`、`id-ID` 这类区域化标签），并保留「无匹配落 en-US」兜底。
  - [ ] `src/lib/i18n/messages.ts`：新增词典，`satisfies` 会强制与新键对齐；缺失键的回落链（当前是 `dict[key] ?? zh-CN[key] ?? key`）需确认新语言的兜底目标是 en 还是 zh。
  - [ ] `src/lib/rom.ts`：各品牌设置路径现在只有 `zh-CN` / `en-US` 两个键，需按新语言补齐，或改为「en-US 兜底 + 逐语言覆写」，避免每加一种语言就翻倍维护。
  - [ ] 语言选择器（桌面 设置 → 通用、移动 我的 → 语言）：目前固定三档，改为按语言清单生成。
  - [ ] Rust 原生：托盘菜单、桌面通知标题/按钮、文件对话框、提醒文案池的 `zh* / 其余` 判定，改成同一份清单。
  - [ ] Kotlin 原生：通知渠道名/描述、提醒标题/正文、水量按钮、达标通知、文案池的语言分支。
  - [ ] 首帧策略：`system` 模式下若探测到新语言，仍要保持静态导出 hydration 一致（当前固定 zh-CN 再切）。
  - [ ] 测试：`tests/i18n.test.cjs` 增加新语言的键对齐与标签归一化用例。
- **顺序建议**：先按商店主要市场确认目标语言（见「待决策」），再由英文版派生翻译；不要一次性铺开，先把「清单化」改造做完，之后加语言只加词典 + 路径。

#### 1.2.2 英文版收尾：原生 / 安装器 / 内容层（P1）

> 背景：UI 层中英双语已完成并关闭了 1.2，但「英文用户从下载到日常使用全程看到英文」还不够。以下为 2026-11-21 复盘结论。

- **待办**：
  - [ ] Kotlin 原生报错收口：`ReminderPlugin.kt` 里自启动、通知权限、侧载更新等 `invoke.reject("中文…")` 仍硬编码中文（455、628、652、670、689、706、711 行等），目前只有分享标题走了 `AppLocale.isEnglish`。结果是英文界面下 Toast 标题英文、详情中文。
  - [ ] 桌面更新失败详情：`update-provider.tsx` 的 `description` 直接透传 `error.message`，需按错误类型（网络 / 404 / 验签）映射成词典文案。
  - [ ] 安装器与系统集成：NSIS 未配置 `languages`，安装向导只有英文；卸载项显示名、Windows 通知的应用名也未本地化。
  - [ ] 默认值：默认白名单是「腾讯会议 / Zoom」这类中文窗口标题，英文用户既看不懂，也可能匹配不到真实进程名，应按语言给不同默认。
  - [ ] 内容层：官网 `website/index.html` 仍是 `lang="zh-CN"` 单语；Release notes 跟随 commit 语言；README 默认中文。
- **更合理的 i18n 方案（建议加第三种语言前一并做）**：
  - [ ] 单一词典源：把 `src/lib/i18n/messages.ts` 抽成 JSON，前端、Rust、Kotlin 在构建期读同一份，消除「前端约 1100 键 + 原生另写一套」的双份真相。
  - [ ] 原生只返回错误码：Rust / Kotlin 的 `reject` 改为 `{ code, params }`，文案由前端词典渲染；通知、托盘、安装器这类系统级文案在构建期把同一份词典编译进原生资源。
  - [ ] 防回退门禁：CI 增加检查——除白名单文件外，`src-tauri/src` 与 Android 源码中不得出现中文文案字面量。
  - [ ] 验收：切英文后走「安装 → 首次引导 → 触发一次权限失败 → 检查更新失败」，全程不出现中文。

### 1.3 禁止横屏（P0，小改动）

- **待办**：
  - [x] `MainActivity` 增加 `android:screenOrientation="portrait"`；同时在 `<application>` 声明 `PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY`，避免 targetSdk 36 在 ≥600dp 大屏上忽略方向锁定。
  - [x] 回归：旋转设备不触发界面重建 / 数据丢失；全屏提醒页与通知 Action 行为不变。
- **现状**：方向锁定与真机旋转回归均已完成。
- **验收**：手机与平板旋转后界面保持竖屏，无闪烁或重新加载。

### 1.4 桌面小组件（P1，留存最高优先）

- [x] 安卓：按 [android-widget-todo.md](./android-widget-todo.md) 实现（三档尺寸 + 今日页引导），不在本文重复。
- [x] 桌面（Windows / macOS）：`src-tauri/src/desktop_widget.rs` + `src/app/widget/` 的 Tauri 小窗。340×118 无边框透明、可拖动、点击进度环打开主窗口；设置页「通用 → 桌面小组件」开关，默认关闭；其他应用全屏或锁屏息屏时自动隐藏；位置跨重启记忆，副屏拔掉后回退主屏右下角。
- [ ] 桌面端验收：多屏 / 不同缩放比下的位置恢复、全屏隐藏与恢复、点击唤起主窗口、长时间驻留耗电。
- 它同时解决「记水要打开 App」和「不打开就被遗忘」两个问题，是这类产品唯一的结构性优势。

### 1.5 AI 个性化建议（P2）

- **待办**：
  - [ ] 引导用户填写身高、体重、性别、年龄段、活动量，给出每日饮水目标与提醒节奏建议。
  - [ ] 先做**本地规则版**（如 Mifflin-St Jeor 公式估算需水量 + 活动量修正），数据只存本机、不上传；规则版的结论与解释先跑通。
  - [ ] 再评估是否接入模型生成更自然的解释文案；接入前需明确隐私边界（不传个人健康数据或改为本地推理），并同步更新隐私政策。
  - [ ] 建议值可一键采纳为每日目标，也允许用户手改。
- **注意**：不做医疗宣称，使用「建议」「参考」措辞；必须允许跳过，不能阻塞首次引导。
- **验收**：填写资料后得到合理的每日目标建议，可一键采纳；未填写资料的旧用户流程不受影响。

### 1.6 通知增加「稍后提醒」（P1）

- **待办**：
  - [ ] 通知按钮改为 2 个水量 + 1 个「稍后 10 分钟」。
  - [ ] 稍后需要重新排一个一次性闹钟，且不能打乱既有节奏锚点。
- **现状**：通知最多 3 个按钮，已被三档水量占满（`ReminderReceiver.kt` 约 1146 行有注释说明不放「稍后再说」）。
- **决定（2026-11-21）**：本轮暂缓。固定的「稍后 10 分钟」会和用户设置的 10 分钟提醒间隔撞车，等于没有延后；需要先重新设计（例如按当前节奏推算、或只允许延后到下一提醒之前），方案确定后再做。
- **注意**：安卓端通知按钮最多 3 个是硬约束，不要试图放第 4 个。

### 1.7 自定义杯量（P1）

- **现状**：安卓首页已实现自定义杯量（长按杯子 → 刻度尺，写入 `alert.quickAmounts`，固定 4 档）；全屏提醒、通知按钮、托盘菜单、手动记录已统一读该配置。桌面端编辑入口已落在「饮水记录 → 记录刚喝的水」。
- **待办**：
  - [x] 全屏提醒、通知按钮、托盘菜单、手动记录统一读 `alert.quickAmounts`，不触发提醒重排。
  - [x] 桌面端（Windows / macOS）编辑入口：「饮水记录 → 记录刚喝的水」4 个快捷杯量右侧铅笔 icon，原地进入编辑态（`− / +` 步进器、恢复默认、完成）。
  - [x] 桌面小组件小窗的水量档位同样读 `alert.quickAmounts`（受小窗宽度限制，展示前 3 档）。
- **约束**：10–1000 ml、步进 10；固定 4 档且**允许重复**（重复档位在通知 / 托盘按钮里会去重展示）；安卓现有归一化要求恰好 4 档，若要支持 2–4 档需同时改 `normalizeQuickAmounts` 与旧数据迁移。
- **验收**：改配置后首页、全屏提醒、通知、托盘、手动记录水量一致。

### 1.8 Play 包应用内更新提示（P2）

- **现状**：Play AAB 包整条自更新链路被关掉——`canSelfUpdate()` 为 false，`useUpdate()` 的 `available` 恒为 false，tab 红点、版本行「新版本 x.y.z」、立即更新按钮都不会出现；应用内只剩「关于」里一行跳 Play 商品页的静态入口，真正提醒完全依赖 Play Store 自动更新与商店角标。
- **方案**：接入 Google 官方 In-App Updates（`com.google.android.play:app-update`，即 Play Core）。这是 Google 允许的唯一应用内更新方式，不要自己抓 Play 页面，也不要复用 `android-latest.json`（Play 包既无安装权限，也不会去装侧载 APK）。
- **待办**：
  - [ ] `build.gradle.kts` 增加 `com.google.android.play:app-update` 依赖，仅 Play 变体引用（侧载包不需要）。
  - [ ] 新增 Kotlin 插件（如 `PlayUpdatePlugin`，只在 play 变体编译）：`AppUpdateManagerFactory.create(...)` 后读 `appUpdateInfo.updateAvailability == UpdateAvailability.UPDATE_AVAILABLE`，返回 `available / versionCode / updatePriority / isImmediate`。
  - [ ] Rust 桥接命令（与 sideload 命令并列，按 Play 变体门控），供前端 invoke；Kotlin 侧同样走后台线程 + 主线程 resolve，避免死锁。
  - [ ] `UpdateProvider`：Play 包改用新命令驱动 `available`，复用现有红点与 `seen` 缓存；因为拿不到 versionName，文案改为「有新版本」或直接展示 Play 返回的 versionCode，不要继续用 `versionGt` 比对版本字符串。
  - [ ] 「立即更新」走 `startUpdateFlow`：immediate 用全屏覆盖流程，flexible 在下载完成后调 `completeUpdate`；用户取消（`RESULT_CANCELED`）时静默回到原界面，不弹错误。
  - [ ] 兜底：Play 服务不可用或非 Play 安装（`UPDATE_NOT_AVAILABLE` / `API_UNAVAILABLE`）时，保留现有「前往应用商店」入口。
  - [ ] 埋点：`update_check` / `update_install` 区分 `channel: play | sideload | desktop`。
- **注意**：In-App Updates 只在从 Play 安装的包上生效，侧载或本地安装会返回 `API_UNAVAILABLE`，不能当侧载自更新的替代；两端 `available` 语义不同（Play 是 versionCode，侧载是 versionName），红点缓存结构需要按渠道区分，避免互相覆盖。
- **验收**：Play 内部测试轨道发一个更高 versionCode，旧版本冷启动后能看到红点与「立即更新」；走完 immediate 流程后版本已更新、红点归零；点取消不崩溃；非 Play 安装时按钮回落到商店入口。

### 1.9 达标通知收不到（2026-11-22 已修复并验证）

> 现象：喝完达到每日目标后，通知栏没有任何「今日目标已完成」的通知。

- **根因**：v0.5.3 的 `ReminderReceiver.onReceive` 通知栏记水分支（`ACTION_DRINK_PREFIX`）没有调用 `notifyGoalReached`，只能等下一次闹钟兜底；18:00 之后达标时当天已无闹钟，于是当天永远收不到。
- **修复（已验证）**：该分支补上 `notifyGoalReached(context, "notification_action")`，`notifyGoalReached` 增加 `trigger` 参数。
- **附带发现（未处理）**：新装应用缺 `SCHEDULE_EXACT_ALARM`，下一条提醒落在「09:00 ± 1 小时」窗口，会漂移；需要补「闹钟和提醒」权限的引导。

---

## 2. 跨端联动

### 2.1 多端配置与数据同步（P1，2026-11-27 已落地）

> 实现：Firebase 匿名登录 + Firestore 房间同步。代码在 `src/lib/sync/` 与 `src-tauri/src/sync.rs`，技术方案见 [firebase-sync-design.md](./firebase-sync-design.md)，产品方案见 [cross-device-sync-prd.md](./cross-device-sync-prd.md)。

- **目标**：同一份饮水记录、每日目标、提醒配置（间隔 / 时段 / 重复日 / 勿扰 / 音效 / 通知开关）与主题，在 Android 与桌面端之间双向同步，且不引入账号体系。
- **为什么是卖点**：竞品几乎都是纯移动端。「电脑上记一杯，手机上立刻看到」只有跨端产品做得到，同时解决留存与换机两个问题。
- **已实现**：
  - [x] 配对：8 位配对码 + 二维码，Firebase 匿名身份，房间固定 1 台电脑 + 1 台手机，配对码可刷新、可解绑。
  - [x] 记录合并：`requestId` 幂等 + 撤销优先 + 总量由条目重算；配置按 `configUpdatedAt` LWW，只同步 9 个白名单字段。
  - [x] 提醒共享：主设备选举（桌面优先），锁屏 / 暂停事件驱动让位，解锁 2 秒稳定窗切回，`primaryEpoch` 防双主。
  - [x] 断网本地优先：先写本地成功再入同步队列，恢复后自动补同步；同步不可用只降级提示，不影响记水与提醒。
  - [x] 时区统一：房间存 IANA 时区，`dateKey` 按房间时区算，时间点统一 UTC 毫秒。
- **未实现**：
  - [ ] 局域网直连（mDNS + 本地 HTTP / WebSocket）：Firebase 在国内稳定性不足，LAN 仍是兜底路径，未排期。
  - [ ] 自选云盘（WebDAV / S3）：不做，避免与房间模型冲突。
  - [ ] 端到端加密：当前云端明文存放 + 规则鉴权，未做 E2E。
- **注意**：现有导入是「只补缺失日期、不覆盖」，不能直接拿来做同步；同步合并逻辑独立实现在 `sync.rs`。
- **隐私影响**：开启同步后，饮水记录、共享配置、设备状态与房间信息上传 Google Firebase。隐私政策已于 2026-11-28 更新（新增「多端同步」章节与 Firebase Auth / Firestore 条目），关闭同步即不上传。
- **验收**：两端配对后，任一端记录饮水或改提醒配置，另一端 5 秒内生效；重复同步不产生重复记录；同一时段只有主设备弹提醒。

---

## 3. 通用功能与留存

### 3.1 数据备份提示（P2，优先级已下调）

- [ ] 首次达标后（或连续使用 7 天）提示做一次 JSON 备份，入口指向「我的 → 数据备份」，可关闭不再提示。
- [ ] 提示只出现一次；从「我的」可随时导出 / 导入。
- **现状**：数据只在本机，换机即丢。无账号是卖点，但用户丢一次数据就是 1 星。
- **为什么下调**：它影响的是长期偶发事件，不解决首日卸载；上架前的阻塞项是引导与语言。设计保留，等留存功能做完再顺手实现。

### 3.2 连续达标天数（streak）+ 里程碑（P1）

- [x] 基于每日总量与当日目标计算连续达标天数；今日页进度环右上角展示「连续 N 天」。
- [x] 7 / 30 / 100 天给一次性视觉反馈（桌面与移动端各提示一次，写入 `streak_store.json` 防重复）。
- **实现**：`src-tauri/src/streak.rs` 纯函数统一计算，`get_streak` / `ack_streak` 同时注册桌面与 Android；今日未达标不算断连，昨日未达标才归零。移动「数据」页与桌面「统计」页同步展示连续 / 最长天数。
- **注意**：小组件快照已预留 `streak` 字段，计算逻辑放在 Rust 侧统一出口，避免前后端各算一套。

### 3.3 规则版目标推荐（P2）

- [ ] 按体重 + 活动量给出推荐值，引导用户设置，并说明计算依据；不做医疗宣称。
- **现状**：只有一行固定文案「建议每天 1500~1700ml」。

### 3.4 周报 / 洞察卡片（P2）

- [ ] 「你周三最容易漏」「下午喝得最少」这类基于已有数据的轻洞察，放在数据页顶部，让用户有理由回来看。

### 3.5 Health Connect 写入（P2，可选）

- [ ] 能进健康生态，但合规成本高（数据安全表单、隐私政策都要改），不建议第一版做。

### 3.6 邮箱反馈入口（P2）

- **方案**：参考 Easy China 的 `china_travel_essentials/lib/services/feedback_service.dart`。主路径用 `mailto:` 拉起系统邮件客户端并预填主题与正文，不建后端、不自动上传；无邮件客户端时在页面兜底「复制邮箱地址」，不谎报发送成功。
- **待办**：
  - [ ] 新增统一的反馈服务封装：收件地址 `hey47_zhang@163.com`、固定英文主题 `Shui - User Feedback`、分类标签（General / Bug Report / Feature Request / Translation Issue / Other）同样固定英文，界面显示文案可本地化。
  - [ ] 正文只放用户主动填写的内容 + App 版本 + 平台与系统版本（只取首段，不带完整 build 指纹）+ 当前语言；不含设备标识、广告 ID、位置与账号。正文长度上限 4000 字符。
  - [ ] 拉起结果区分 `opened / noMailApp / failed` 三种，分别提示；`noMailApp` 与 `failed` 提供复制邮箱兜底。
  - [ ] 入口接到桌面端 [about/page.tsx](../src/app/setting/about/page.tsx) 与安卓 [me-tab.tsx](../src/components/mobile/me-tab.tsx) 的「反馈与联系」区，替换当前只能复制的静态邮箱。
- **注意**：安卓端需先验证 `mailto:` 经 Tauri opener 或原生 Intent 是否能被系统邮件 App 正常处理，不能处理时直接走复制兜底；不要用 Crashlytics 写日志冒充「提交成功」。
- **验收**：两端点击「邮箱反馈」能拉起邮件 App 且主题正文已预填；设备无邮件 App 时提示并提供一键复制邮箱。

### 3.7 久坐提醒（P2）

- **背景**：连续坐超过 45–60 分钟，颈背肌肉持续紧张，照样会痛，与水喝没喝够无关。建议每 45 分钟起身 2–3 分钟，做几个耸肩、扩胸、收下巴的动作。
- **待办**：
  - [ ] 独立计时器：与饮水提醒节奏解耦，默认 45 分钟（可选 45 / 60），从「最近一次起身确认」重新计时，不复用饮水账本的最后提醒时间。
  - [ ] 提示内容：起身 2–3 分钟 + 耸肩 / 扩胸 / 收下巴三个动作的简短说明。
  - [ ] 确认方式：桌面托盘、安卓通知各提供一个「我起来活动了」动作，点击后重置计时；忽略通知不重置，避免被当作已活动。
  - [ ] 开关与勿扰：默认关闭，设置页可开启并选间隔；遵守现有勿扰时段、会议白名单暂停、息屏锁屏暂停。
  - [ ] 入口：桌面「提醒」页、移动「提醒」页各加一块「久坐提醒」。
  - [ ] 多语言：中英词典同步；通知与托盘文案走原生 localization。
- **注意**：
  - 不要复用饮水提醒的账本与重排逻辑，久坐是独立周期，避免两套节奏互相拖延。
  - 不做医疗 / 康复宣称，只给通用活动建议；动作描述避免「治疗」「矫正」这类措辞。
  - 安卓端通知按钮最多 3 个，久坐提醒单独发一条通知，不占饮水通知的按钮位。
  - 与 1.6「稍后提醒」有同类风险：固定的久坐间隔若与饮水间隔重合会撞车，排期时错开或只保留一个动作按钮。
- **验收**：开启后每 45 分钟收到一次起身提示，点「我起来活动了」重新计时；关闭后不再出现；勿扰 / 会议 / 锁屏期间不弹。

---

## 4. 体验优化（小改动，随版本顺手做）

- [x] **桌面首次启动引导**。首启自动跳到「提醒」页，四步聚光高亮每日目标 / 间隔 / 重复日 / 时段；跳过后不再自动弹（`src/components/desktop/onboarding-tour.tsx`）。Windows 真机验收待做。
- [ ] **数据页的「提醒记录」折叠或移到「我的」**。触发 / 确认 / 跳过 / 超时 / 展示时长是开发者视角的数据，对普通用户是负价值，占了注意力（`src/components/mobile/data-tab.tsx`）。
- [ ] **30 天趋势加「本周 vs 上周」对比**。现在必须横滑，纵轴按目标取整，跨周对比很弱。
- [ ] **达标动效**。进度环已有数值 count-up、增长时的 `ring-pulse` 与「已达标」徽标（`ui.tsx` 的 `ProgressRing`），但达标瞬间仍缺一次完整的完成动画；toast + 通知不变。
- [ ] **撤销改为 toast 内撤销**。现在二次确认弹窗打断了高频操作（`today-tab.tsx` 的 undo 流程）。
- [ ] **全屏提醒加「稍后」**。现在只有记录 / 跳过（`src/components/mobile/fullscreen-reminder.tsx`）。
- [ ] **通知按钮折叠问题**。部分 ROM 会把 3 个按钮收进展开态，首次使用时在引导里说明，避免用户以为没有记录入口。

### 4.1 Windows 体验收尾（待排期）

**P0**
- [ ] 启用 Windows 白名单：`core/util/mod.rs` 的 `mod windows` 被注释，`is_frontapp_in_whitelist` 恒为 false；`get_installed_apps` 返回空列表，设置页选不到应用。
- [ ] 安装包签名 / SmartScreen：证书到位前把 winget 作为主推荐下载入口。
- [ ] NSIS 安装器语言、卸载项显示名、Windows 通知应用名本地化。
- [ ] 更新失败详情按网络 / 404 / 验签分类映射，避免中英文混杂。
- [ ] 默认白名单按界面语言生成，英文用户不再默认中文窗口标题。

**P1**
- [x] 提醒窗口隐藏时注销全局 Esc（2026-11-22，Esc 注册 / 注销全部收归 Rust，页面异常也不影响）。
- [ ] Windows 通知按钮真实点击验收：从操作中心点「喝了 xx ml」能记水。
- [ ] 多显示器 / DPI 缩放 / 热插拔后提醒窗口覆盖与隐藏行为验收。
- [ ] 桌面首启引导与 streak 在 Windows 真机验收。
- [ ] 托盘菜单、全局快捷键、静默开机自启在英文环境验收。

**P2**
- [ ] winget 自动更新链路、`install_channel` 上报、32 位 / ARM64 包保留。
- [ ] Microsoft Store 版本是否值得做，单独评估。

---

## 5. 上架与发布

### 5.1 构建技术检查（P0）

> 2026-11-24 复盘：AAB 已改由 GitHub CI 打包，release keystore secrets 已配置，CI 自动校验签名块与证书 DN；已从 CI 产物确认 `base/lib/arm64-v8a/libshui_lib.so` 存在；正式签名 release 包真机走通「冷启动 → 首次引导 → 设提醒 → 真实通知 → 通知栏记水 → 全屏提醒 → 达标通知 → 杀进程后闹钟触发」；无通知权限不白屏、深色模式状态栏图标可见均已真机验证。仅剩 versionCode 与线上最大号比对。

- [x] AAB 签名证书不是 `CN=Android Debug`（CI 校验 `META-INF` 签名块 + `keytool` 证书 DN）。
- [ ] `versionCode` 大于线上已有版本（首次上传可忽略；当前 0.5.3 = 5003，需与 Play Console 各轨道最大号比对）。
- [x] 包含 64 位 `arm64-v8a`（已确认产物体内含 `lib/arm64-v8a/libshui_lib.so`）。
- [x] release 包在真机上冷启动、提醒、通知、记录饮水均正常（全链路已走通）。
- [x] 未授予通知权限时，应用内提示正常出现（不是白屏/崩溃）。
- [x] 深色模式下状态栏图标可见。

### 5.2 上架材料

- [ ] 确认开发者账号类型（个人 / 组织），个人账号需 12 人 × 14 天封闭测试，名单提前收集。
- [ ] 确认应用名是否被占用（Play 不允许重名）。
- [ ] 按 [listing.md](./play-store/listing.md) 的截图清单拍摄 6 张手机截图。
- [x] 跨端同步已实现，官网、README、隐私政策已同步更新（2026-11-28）；商店描述可随下一个包含该功能的版本提交，未发布前不要提前写进 listing。

---

## 6. 发布与增长动作

- [x] 接入 In-App Review（2026-11-28）：判定在 `src-tauri/src/review.rs`，弹窗在 Kotlin `ReviewPlugin.kt`。门槛 = 连续达标 ≥2 天 + 累计达标 ≥2 天 + 90 天冷却 + 生命周期最多 2 次，状态落 `review_store.json`。触发点在启动/回前台后 8 秒的空闲时刻，**不在达标庆祝那一帧**（会与 `GoalCelebration` 抢屏）；侧载包与桌面直接跳过。
  - 门槛可调不发版：`config_store.json` 顶层 `reviewMinStreak`（合法范围 1–30，越界回落 2）。**App 内没有 UI 入口**，当前写入路径只有调试包 `adb shell run-as` 改 store，或等远程配置接入。
  - 自适应：系统通知被彻底关掉（`notificationHealth.notificationsEnabled === false`，唯一「100% 收不到」的硬失败）的设备，门槛自动 +2 天，避免在核心功能残缺的设备上要评分。横幅被关、精确闹钟未授予、电池优化未白名单都只影响及时性，**不算**——否则绝大多数 Android 用户都会被抬到 4 天，等于白降。
  - 埋点 4 条（`src/lib/review.ts`）：`in_app_review_requested`（带 `streak`/`ask_count`/`min_streak`）、`in_app_review_deferred`（被全屏提醒或后台挡住）、`in_app_review_unavailable`（带 `stage=decision|request` 区分判定挂了还是 Play 不可用）、`in_app_review_blocked`（**只在差最后一天时**记，每版本一次，回答「为什么一个都没弹」）。**「弹之后」没有埋点，也做不了**：Play 的 In-App Review 不返回任何回执，展示、评分、星数一概不可知。要评估影响只能拿 `ask_count` 分组看后续留存。
  - **没有「用户拒绝」这个状态，已刻意删掉**：Play 弹窗只有「评分 / 取消」，取消不回调，拿不到「他不想评」这个事实。曾试过拿 `me-tab` 的商店按钮置位，但那是「前往应用商店（更新）」入口，会永久关掉评分机会，已放弃。打扰频率只能靠次数上限 + 90 天冷却控制。真要做「不再提示」，得在设置页加真正的「给个好评」入口（要补 9 语言文案），到时再引入。
- [ ] 远程配置下发尚未接：`reviewMinStreak` 目前只能靠 adb 或改常量。要真正「线上调档」，需要一个能下发 key-value 的通道（Firestore 已有匿名登录与房间，可复用但别和用户同步配置混在一起）。
- [ ] 截图与首屏文案突出「无广告、无订阅、无账号」，这是对头部竞品的核心差异。
- [ ] 首发渠道：r/HydroHomies、r/androidapps、Product Hunt、V2EX、少数派，以及 GitHub README 引流。
- [ ] ASO 复查：标题 `Shui: Water Reminder` 中品牌词在前，关键词强度偏弱，后续可考虑 A/B 副标题。

### 6.1 官网重构（P1，2026-11-21 完成主体）

> 现状：`website/index.html` 已重写为单文件中英双语落地页：首屏价值主张、三端差异化、6 项功能、界面截图、三步上手、跨平台能力对照表、四平台下载区、6 条 FAQ。

- [x] 接入真实下载入口：四平台 10 个安装包直链指向 GitHub Releases，按 UA 自动高亮推荐平台，Windows 附带 `winget install rock-zhang.Shui` 一键复制。
- [x] 增加英文版与语言切换：`?lang=en` + 导航切换 + localStorage 记忆，同步 `<html lang>`、标题与描述；未做独立 `/en` 路径。
- [x] 隐私政策入口：页脚指向已公开的 `https://shui-6d906.web.app/privacy-policy.html`。
- [x] 可访问性：跳过导航、`focus-visible`、`prefers-reduced-motion` 关闭动画、表格语义与对比度检查。
- [x] 部署：`firebase.json` 的 public 改为 `website`，隐私页移入同目录保住原 URL；已部署至 `https://shui-6d906.web.app`，根路径为落地页。
- [x] 英文界面截图：已重拍桌面「提醒」「通用」与安卓全屏提醒三张浅色英文截图，替换 `website/assets/screenshot-{3,2,0}.png`。
- [ ] 补开源许可页，并把官网文案与商店描述、README 统一。
- [ ] 图片优化：截图转 WebP、补 `srcset`，移动端首屏不超过 200 KB。
- [x] 可见范围：匿名访问 `https://shui-6d906.web.app` 返回 200，无需登录即可访问；自定义域名仍待评估。
- [x] 多端同步文案：首页卖点、信任条、功能卡、对比表、FAQ q3/q4、页脚与隐私政策已更新（2026-11-28）。**部署顺序必须与包含同步的版本发布绑定**，不要先上官网。

### 6.2 winget 上架（已提交，待审核）

- [x] 仓库备好首版 manifest（`.github/winget/manifests/r/rock-zhang/Shui/0.5.2`）与自动更新 workflow，已手动提交到 `microsoft/winget-pkgs`。
- [ ] 审核通过后验证 `winget install rock-zhang.Shui` 可安装，并确认后续发版由 `winget-releaser` 自动提 PR。
- **注意**：README 已提前写入 winget 安装命令，在合并进官方仓库前执行会报找不到包；官网下载区同理，属预期行为。

### 6.3 SEO 长尾页（进行中）

> 现状：官网已拆为英文默认（`/`）+ 中文一级路径（`/zh/`），`/guides/` 下为中英双语静态指南页，每页独立 title/description/canonical/hreflang，带 HowTo 或 Article 结构化数据，并已加入 sitemap 与 IndexNow 推送。

- [x] 域名与 SEO 基建：`getshui.com` 绑定 Firebase，canonical/hreflang/sitemap(33 条)/robots 全部指向新域名，接入 Cloudflare Web Analytics。
- [x] 已上线 11 篇（中英各一）：`water-reminder-for-mac`、`water-reminder-for-windows`、`water-reminder-for-linux`、`water-reminder-for-android`、`android-reminder-not-working`、`sync-water-intake-across-devices`、`water-reminder-for-office-workers`、`how-much-water-at-work`、`full-screen-water-break`、`best-free-water-reminder-app`、`water-reminder-for-developers`。
- [x] 首页内链：footer「资源 → Guides」，安卓下载卡片下方挂「提醒延迟？」上下文链接。
- [ ] **water reminder for windows**：Windows 用户占比高，官网已有 Windows 下载区，可与 `winget` 安装命令结合。
- [ ] **how to drink more water at work**：信息型大词，流量潜力最大，内容偏习惯养成而非产品功能。
- [ ] **water reminder for students**：长尾、竞争小，可写考试周/宿舍场景。
- [x] **多端同步指南**（`sync-water-intake-across-devices`，2026-11-28）：配对三步、哪些字段同步 / 哪些留本机、主设备与 2 小时接管规则、断网与冲突处理、上传内容与解绑边界；中英双份，已进 sitemap（现 29 条）并可从首页 FAQ q4 下方内链进入。要覆盖的长尾词：「手机和电脑怎么同步喝水记录」「sync water intake between phone and computer」。
- [x] **首页语言区块**（2026-11-28）：应用支持 9 种界面语言（zh-CN / zh-TW / en / de / es / fr / ja / ko / pt-BR，前端词典与 `src-tauri/locales` 原生通知文案一致），但官网此前只在设置截图里提了一句「界面语言」，从没列出具体语言。已在 `#features` 末尾加语言横条（9 个语言标签，跟随系统 / 可手动固定）、FAQ 新增「支持哪些语言」、`SoftwareApplication.inLanguage` 补齐 9 个代码、README 路线图打勾。
- [x] **多语言落地页 6 套**（2026-11-28）：`website/{ja,de,es,fr,ko,pt-BR}/`，共用 `website/assets/landing.css`（依赖 `guides.css` 的变量与导航/页脚）。每页含首屏、6 张功能卡、四平台说明、同步段、隐私段、静态下载区（直接指向 `apk/` 下安装包，不依赖首页 JS）、5 条 FAQ（带 `FAQPage` 结构化数据）、8 语言互链。语气对齐应用内词典：西语 tú、法语 vous、韩语 해요체、巴葡 você。「我的 → 隐私」入口名称逐语种对过词典。
  - hreflang 共 9 条（`en / zh-CN / ja / de / es / fr / ko / pt-BR / x-default`），8 个页面与 sitemap 完全一致；`sitemap.xml` 33 条，`indexnow.mjs` 自动带上。
  - [ ] **母语截图**：六个页面用的都是英文界面截图（`screenshot-3.png`），与页面语言不一致。等对应语言的 UI 截图出来再替换引用，否则会削弱说服力（不影响索引）。
  - [ ] **本地化关键词复核**：落地页标题按当地搜索习惯写（`Trinkerinnerung` / `recordatorio de agua` / `rappel hydratation` / `물 마시기 알림` / `lembrete de água`），上线 2–3 周后看 GSC 各语言曝光，再决定是否调整标题与描述。
- [x] **Play 商店多语言 listing**（2026-11-28）：`docs/play-store/listing.md` 新增 1.6 节，补齐 ja-JP / de-DE / es-ES / fr-FR / ko-KR / pt-BR / zh-TW 七种语言的名称、简短说明与完整说明，字符数已按 Play 上限校验（名称 ≤30、简短说明 ≤80、完整说明 ≤4000）。按当地搜索习惯选词而非直译（`Trinkerinnerung` / `水分補給` / `물 마시기`），隐私入口名称与 App 内 tab 文案对齐。提交顺序建议 ja → de → es，其余观察两周再补。
- **节奏**：先观察 2–3 周 GSC 数据再继续，避免一次性堆页面被判定为低质内容站。
- **维护**：指南页目前是**手写静态 HTML**（`website/guides/<slug>/index.html` + `website/zh/guides/<slug>/index.html`），仓库里并没有 `scripts/generate-guides.js`。新增一篇要同步改四处：两个页面、`guides/index.html` 与 `zh/guides/index.html` 的卡片、`website/sitemap.xml`（两条 URL 带 hreflang 互指），最后 `node scripts/indexnow.mjs` 推送。若篇数继续增长，再考虑把生成脚本固化进仓库。

### 6.4 Homebrew 安装方式（macOS，待排期）

> 背景：macOS 目前只有 DMG 下载，Windows 已有 winget（6.2），macOS 缺少命令行安装入口。注意两个仓库分工不同：`homebrew-core` 只收可源码构建的 CLI formula，本项目是 GUI 应用（.app / .dmg），实际落点是 `homebrew-cask`，README 里能写的命令是 `brew install --cask shui`。
> 前置：cask 不是绕过 Gatekeeper 的捷径。当前 Homebrew 会对下载的 dmg 主动打 `com.apple.quarantine`（agent 记为 Homebrew Cask），装进 `/Applications` 后 .app 仍带隔离属性；`brew install` 已没有 `--no-quarantine` 开关。上游 cask 审核也要求通过 Homebrew 的 Gatekeeper 检查、不得要求用户关闭 SIP / Gatekeeper。因此签名 + 公证是硬门槛：未做之前自建 tap 能装，但用户看到的仍是「已损坏 / 无法验证开发者」，README 的 `xattr` 说明必须保留。

- [ ] 先做 macOS 签名与公证：Developer ID Application 证书签名 + `notarytool` 公证 + `stapler` 装订。现有 CI 只有更新签名 `TAURI_SIGNING_PRIVATE_KEY`，与 Gatekeeper 公证是两套东西；此项完成前不提交上游 cask。
- [ ] 确认发行形式：若一定要走 `homebrew-core`（`brew install shui`），需额外提供可构建的 CLI；否则按 cask 提交。
- [ ] 在自建 tap 验证 cask 公式 `Casks/s/shui.rb`：`url` 指向 GitHub Releases 的 dmg，按 `on_arm` / `on_intel` 区分 aarch64 与 x64，带 `sha256`、`app "Shui.app"` 与 `zap` 清理偏好目录；保留应用内自动更新的同时声明 `auto_updates true`。
- [ ] 提交 homebrew-cask 上游 PR；后续版本用 `brew bump-cask-pr` 或 CI 自动提 PR（参考现有 winget-releaser workflow）。
- [ ] README 中英双语「下载安装 → macOS」补 `brew install --cask shui`，官网 macOS 下载卡片同步加一键复制；公证通过后再删掉 README 的「已损坏」`xattr` 段落。
- [ ] 验收：全新机器 `brew install --cask shui` 安装到 `/Applications`，首次打开不被 Gatekeeper 拦截（`spctl -a -vv /Applications/Shui.app` 返回 accepted、来源为 Notarized Developer ID），`brew upgrade` 能升级；dmg 文件名与 sha256 需保持稳定。

---

## 7. 跨端差异化：能写什么、不能写什么

**已经实现、可以立即写进商店描述的真实差异**：

| 端 | 独有能力 |
| --- | --- |
| Android | 全屏提醒页、通知栏一键记水、后台可靠性引导（自启动 / 电池优化） |
| macOS / Linux | 菜单栏文字倒计时、全局快捷键、会议应用白名单自动暂停、静默开机自启、息屏锁屏自动暂停 |
| Windows | 托盘常驻与右键菜单（记录喝水 / 立即休息 / 暂停计时）、全局快捷键、会议白名单暂停、静默开机自启、息屏锁屏自动暂停（无菜单栏文字倒计时） |
| 全平台 | 同一套饮水记录与统计口径、相同的 CSV / JSON 导入导出格式 |
| 全平台 | 可选多端同步：1 台电脑 + 1 台手机，配对码连接，无需注册账号 |

**尚未实现、暂不可写进商店的**：云备份、账号体系、AI 建议、局域网同步、端到端加密。

> 桌面小组件与多端同步已实现但尚未随版本发布，商店 listing 等发布后再写；官网与 README 已按「已实现」更新，官网文案需与实际可下载的版本一致。

> Google Play 要求商店描述与实际功能一致。把未实现的功能写进 listing 会被判定为误导性元数据（Misleading metadata），轻则审核驳回，重则账号受限。因此新功能的文案先准备好、存着，等代码上线后再替换，不要提前提交。

---

## 8. 待决策

- [x] 跨端同步传输方式：已定 Firebase 匿名 Auth + Firestore（Spark 免费额度，按 roomId 分片）；局域网方案暂不做。
- [ ] 是否引入账号体系（当前定位：不做，同步不依赖账号）。
- [ ] AI 建议是否接入云端模型（当前倾向：先本地规则版，不上传个人健康数据）。
- [ ] 是否接 Health Connect（当前定位：第一版不做）。
- [ ] 变现方式（当前：完全免费无广告，验证期先不做）。
- [ ] 个人开发者账号封闭测试的 12 人名单。
- [ ] 后续支持哪些语言（建议按商店主要市场排序，再英文派生翻译）。
- [ ] Windows 分发信任方案：代码签名证书（OV / EV）或 Microsoft Store 版本，解决 SmartScreen「未知发布者」对下载转化的拦截。

---

## 9. 代码内零散 TODO

- [x] `src/app/reminder/page.tsx`：提醒窗口被其他窗口隐藏时注销快捷键。Esc 的注册与注销已全部收归 Rust（`call_reminder` 注册、`reminder_session::close` / `hide_reminder_window` 注销）；WebView 页面报错或渲染进程崩溃时，Rust 侧 30 秒倒计时兜底关闭并注销；进程整体崩溃由系统回收。Esc 回调发现会话已结束时也会补一次注销，避免快捷键被永久占用。
- [x] `src-tauri/gen/android/gradle.properties`：已迁移到 AGP 9（`build.gradle.kts` classpath 9.3.1），三行兼容配置已删除。
