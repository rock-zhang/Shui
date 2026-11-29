# 安卓桌面小组件（已实现）

> 2026-11-25 按设计稿重做三档布局与渲染，替换首版实现。真机观感项见文末验收清单。

## 目标

在安卓桌面提供 Shui 的饮水小组件，围绕「今日进度 + 快捷记录 + 下一杯」三件事，复用今日页与通知栏已有的口径，不引入第二套数据来源。

## 三档尺寸

| 尺寸 | 内容 | 定位 |
|---|---|---|
| **4×2**（主推） | 左：今日 + 总量大字 + 还差 + 目标 + 下一杯；右：贴边进度环（百分比）；底部 `+50/+100/+200` | 信息完整 |
| **2×2** | 顶部「今日」+ 状态徽章 / 水滴 + 大进度环（百分比 + 已喝/目标）+ 下一杯 | 只占一格，看进度 |
| **4×1** | 水滴 + 今日总量 + 细进度条 + `+100/+200` | 极简横条，不挡桌面 |

视觉要点：

- 品牌水蓝：亮色 `#0EA5E9`，深色 `#38BDF8`；进度环轨道用中性灰。
- 达标时环变绿（`#10B981`）并显示「已达成」徽章；环封顶 100%，不显示 120%。
- 小组件跟随**系统**深浅色（`values-night`），而不是 App 内手动选择的主题。
- 快捷按钮为胶囊样式，中间档用水蓝描边强调；按钮文案只写 `+N`，窄屏不换行。

## 状态与边界

- 三种状态：进行中 / 已达标 / 提醒已暂停（灰环 + 「已暂停」）。
  暂停只认 `isPaused`，系统通知开关关闭不算暂停。
- 跨天：直接按 `yyyyMMdd` 读 store，跨天自然归零；系统 `updatePeriodMillis` 30 分钟兜底纠偏。
- 未设置目标：环区隐藏，目标行显示「先设置每日目标」，不显示 0/0。
- 暂停 / 达标时隐藏「下一杯」行，避免文案与真实排期矛盾。
- 点击区域：整卡点击进今日页；`+` 按钮只记录，不拉起 App。

## 数据与刷新

必须遵守项目已有的硬约束：**小组件不自己算下一次提醒时间**，只展示原生已排定的绝对时间。

1. 数据直读 `ReminderScheduler`，不额外落快照文件：

   - 今日总量 = store 落盘 + `pending_drinks.json` 队列（与通知进度同口径）；
   - 目标 / 暂停 = `config` 配置快照；
   - 下一杯 = `nextReminderAt` 的绝对时间戳。

2. 下一杯只显示绝对时间（如「下一杯 15:40」），**不显示「还差 N 分钟」**：
   静态小组件最长 30 分钟才刷新一次，相对时间必然过期。

3. 刷新时机（谁改数据谁刷新）：

   - App 内记水 / 撤销 / 通知回灌 → Rust `reanchor_after_drink` → `updateWidget` 命令；
   - 配置变更（目标、暂停、快捷杯量）→ `saveConfig` → `updateAll`；
   - 重排闹钟（`schedule`）、跳过提醒、开机重排 → `updateAll`；
   - 通知 Action 记水、小组件按钮记水 → `updateAll`；
   - App 冷启动 → `ReminderPlugin.load` 里 `updateAll`。

4. 快捷按钮：写入 `pending_drinks.json`（与通知 Action 同一条静默队列），
   由 Rust drain 线程回灌 store。App 进程被杀时按钮仍可排队，下次打开 App 补记；
   期间小组件显示的总量已含 pending，不会看起来「点了没反应」。

5. 实现方式：传统 `RemoteViews` + Kotlin `Canvas.drawArc` 自绘进度环 Bitmap，
   不引入 Glance / Compose。

## 真机反馈记录

- **2026-11-25 第一轮**：字偏小、留白多 → 只把 dp / sp 调大一档，未根治。
- **2026-11-25 第二轮**：4×2 文字右侧空白大、字小、环小，2×2 同类问题。根因是结构性的，不是数值问题：
  - 信息列占满剩余宽度，但文字全部 `wrap_content` 左对齐，右半截没人用；
  - 环写死 66dp / 72dp，不跟格子高度走。

  改法：

  - **4×2 环贴右、高度撑满主行**：容器 `wrap_content` × `match_parent`，ImageView 开 `adjustViewBounds` 让宽度跟着高度走。右侧宽度交给环，不再空着。
  - **4×2 信息列每行两端对齐**：`今日 · 徽章` / `总量 · 还差` / `目标 · 下一杯`。`还差` 从目标行拆出来（新增词条 `widget.remaining`），放到总量大字同行右端。
  - **环心只留百分比**（24sp）：总量已是左侧大字，不再重复一行小字。
  - **2×2 环占满头行与尾行之间的全部高度**，头行「今日」左、水滴 / 徽章右。
  - **环 Bitmap 按实例尺寸画**：`AppWidgetManager.OPTION_APPWIDGET_SIZES`（API 31+）取当前包围盒，扣掉按钮行 / 头尾行后作为直径；拿不到时退回经验值。每个实例单独出一套 RemoteViews，并实现 `onAppWidgetOptionsChanged` 在拖拽缩放后重画。

  字号：4×2 今日 14sp / 总量 32sp / 还差 14sp / 目标 14sp / 下一杯 13sp / 环心 24sp / 按钮 14sp；2×2 今日 14sp / 百分比 24sp / 已喝目标 12sp / 下一杯 13sp。

## 定稿记录

- [x] 主推尺寸 **4×2**，三档（4×2 / 2×2 / 4×1）同时提供，各注册独立 provider
- [x] 快捷水量沿用通知栏 `quickAmounts` 配置（升序前三档）；4×1 取最大两档
- [x] 连续打卡天数：2026-11-28 起恢复展示（补签日期计入），4×2 与 2×2 头行橙色胶囊，通知副标题与达标正文同步展示
- [x] 4×1 **保留** `+100/+200` 快捷按钮
- [x] 达标封顶 100% + 绿色 + 「已达成」徽章
- [x] 数据直读 `ReminderScheduler`，未引入第二份缓存文件

## 验收清单

- [x] Kotlin 编译通过（`:app:compileUniversalDebugKotlin`）
- [x] 资源编译通过（`:app:processUniversalDebugResources`）
- [x] 真机：4×2 第二轮排版在主流桌面（4×2 约 150-180dp 高）上环是否贴右撑满、右端无死空白（2026-11-26 验收通过）
- [x] 真机：4×2 在 110dp 最小高度下不被裁切（尤其德语长文案）——总量行加高后比第一轮更容易裁，需要重点看
- [x] 真机：拖拽缩放小组件后环按新尺寸重画、不发糊
- [x] 真机：2×2 环内「已喝/目标」在窄屏不溢出
- [x] 真机：深浅色切换、达标绿色、暂停灰环三种状态
- [x] 真机：杀进程后点 `+`，再打开 App 能正确补记且总量不重复
- [x] 真机：各启动器（MIUI / ColorOS / 原生）添加与缩放小组件

## 相关文件

- 渲染与状态机：`src-tauri/gen/android/app/src/main/java/com/shui/app/ShuiWidgetProvider.kt`
- 进度环绘制：`src-tauri/gen/android/app/src/main/java/com/shui/app/WidgetRingRenderer.kt`
- 布局：`res/layout/shui_widget.xml` / `shui_widget_small.xml` / `shui_widget_bar.xml`
- 小组件描述：`res/xml/shui_widget_info*.xml`（清单注册在 `AndroidManifest.xml`）
- 文案：`Localization.kt`（`widget.*` 九种语言）
- 数据源与静默记账：`ReminderReceiver.kt`（`ReminderScheduler`）、`src-tauri/src/mobile.rs`
- 今日页引导：`src/components/mobile/widget-guide-nudge.tsx`
