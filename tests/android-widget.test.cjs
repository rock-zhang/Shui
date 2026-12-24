const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const android = path.join(root, "src-tauri", "gen", "android");
const read = (relative) =>
  fs.readFileSync(path.join(root, relative), "utf8");

/** 小组件的「资源齐全 + 链路接线」静态校验。
 *
 *  小组件跨 Kotlin / 资源 / Manifest / Rust / 前端五处，任何一处漏改都不会在
 *  前端 tsc / Rust check 里报错，只会在真机上表现为「按钮点了没反应」或
 *  「进度永远不刷新」。这里把最容易漂移的接线固化成断言。
 */

test("小组件资源与声明齐全（4x2 / 2x2 / 4x1 三档变体）", () => {
  const base = path.join(android, "app", "src", "main");
  for (const relative of [
    "java/com/shui/app/ShuiWidgetProvider.kt",
    "java/com/shui/app/WidgetRingRenderer.kt",
    "res/layout/shui_widget.xml",
    "res/layout/shui_widget_small.xml",
    "res/layout/shui_widget_bar.xml",
    "res/drawable/widget_background.xml",
    "res/drawable/widget_button_mint.xml",
    "res/drawable/widget_button_sky.xml",
    "res/drawable/widget_button_peach.xml",
    "res/drawable/widget_badge_done.xml",
    "res/drawable/widget_badge_paused.xml",
    "res/drawable/widget_drop.xml",
    "res/drawable/widget_progress.xml",
    "res/xml/shui_widget_info.xml",
    "res/xml/shui_widget_info_small.xml",
    "res/xml/shui_widget_info_bar.xml",
    "res/values-night/colors.xml",
  ]) {
    assert.ok(
      fs.existsSync(path.join(base, relative)),
      `缺少小组件资源文件 ${relative}`
    );
  }

  const manifest = read("src-tauri/gen/android/app/src/main/AndroidManifest.xml");
  for (const provider of [
    ".ShuiWidgetProvider",
    ".ShuiWidgetSmallProvider",
    ".ShuiWidgetBarProvider",
  ]) {
    assert.match(
      manifest,
      new RegExp(`<receiver android:name="${provider}"[^>]*>`),
      `Manifest 未注册 ${provider} 小组件 receiver`
    );
  }
  assert.match(
    manifest,
    /android:resource="@xml\/shui_widget_info"/,
    "4x2 receiver 缺少 provider meta-data"
  );
  assert.match(
    manifest,
    /android:resource="@xml\/shui_widget_info_small"/,
    "2x2 receiver 缺少 provider meta-data"
  );
  assert.match(
    manifest,
    /android:resource="@xml\/shui_widget_info_bar"/,
    "4x1 receiver 缺少 provider meta-data"
  );

  for (const info of [
    "res/xml/shui_widget_info.xml",
    "res/xml/shui_widget_info_small.xml",
    "res/xml/shui_widget_info_bar.xml",
  ]) {
    const source = read(`src-tauri/gen/android/app/src/main/${info}`);
    assert.match(source, /android:updatePeriodMillis="1800000"/, `${info} 缺少系统兜底刷新周期`);
  }
});

test("三档布局 id / 颜色齐全，且只用 RemoteViews 允许的控件", () => {
  const main = path.join(android, "app", "src", "main");
  const layout = read("src-tauri/gen/android/app/src/main/res/layout/shui_widget.xml");
  const small = read("src-tauri/gen/android/app/src/main/res/layout/shui_widget_small.xml");
  const bar = read("src-tauri/gen/android/app/src/main/res/layout/shui_widget_bar.xml");

  // 4x2 主推档：进度环（百分比）+ 徽章 + 总量大字 + 还差 + 目标 + 下一杯 + 三档按钮。
  for (const id of [
    "widget_root",
    "widget_ring",
    "widget_ring_area",
    "widget_ring_pct",
    "widget_today_label",
    "widget_badge_done",
    "widget_badge_paused",
    "widget_total",
    "widget_goal",
    "widget_remaining",
    "widget_next",
    "widget_drink_0",
    "widget_drink_1",
    "widget_drink_2",
  ]) {
    assert.match(layout, new RegExp(`@\\+id/${id}`), `4x2 布局缺少 id ${id}`);
  }
  assert.match(layout, /@drawable\/widget_background/, "布局未引用小组件底板");

  // 2x2 迷你档：大环 + 徽章 + 下一杯，无按钮（设计稿定稿）。
  for (const id of [
    "widget_root",
    "widget_ring",
    "widget_ring_area",
    "widget_ring_pct",
    "widget_ring_amount",
    "widget_today_label",
    "widget_drop",
    "widget_badge_done",
    "widget_badge_paused",
    "widget_next",
  ]) {
    assert.match(small, new RegExp(`@\\+id/${id}`), `2x2 布局缺少 id ${id}`);
  }
  assert.doesNotMatch(
    small,
    /widget_drink_\d/,
    "2x2 按设计稿不放快捷按钮，布局里不应出现按钮 id"
  );

  // 4x1 极简横条：图标 + 总量 + 细进度条 + 两档快捷按钮。
  for (const id of [
    "widget_root",
    "widget_icon",
    "widget_amount",
    "widget_progress",
    "widget_bar_drink_0",
    "widget_bar_drink_1",
  ]) {
    assert.match(bar, new RegExp(`@\\+id/${id}`), `4x1 布局缺少 id ${id}`);
  }

  // RemoteViews 只允许 FrameLayout/LinearLayout/RelativeLayout/GridLayout
  // 与少数基础控件；<Space>（继承自 View）不在列表里，启动器 inflate 会直接
  // 报「载入窗口小部件时出现问题」。三档布局一起守住。
  for (const [name, source] of [["4x2", layout], ["2x2", small], ["4x1", bar]]) {
    assert.doesNotMatch(
      source,
      /<(Space|View)[\s/>]/,
      `${name} 布局使用了 RemoteViews 不支持的控件`
    );
  }

  const colors = read("src-tauri/gen/android/app/src/main/res/values/colors.xml");
  const night = read("src-tauri/gen/android/app/src/main/res/values-night/colors.xml");
  for (const name of [
    "widget_bg_top",
    "widget_bg_bottom",
    "widget_text_primary",
    "widget_text_secondary",
    "widget_accent",
    "widget_progress_track",
    "widget_track",
    "widget_success",
    "widget_badge_text",
    "widget_badge_paused_text",
    "widget_mint_text",
    "widget_sky_text",
    "widget_peach_text",
  ]) {
    assert.match(
      colors,
      new RegExp(`<color name="${name}">#[0-9A-Fa-f]{8}</color>`),
      `亮色缺 ${name}`
    );
    assert.match(
      night,
      new RegExp(`<color name="${name}">#[0-9A-Fa-f]{8}</color>`),
      `暗色缺 ${name}`
    );
  }
});

test("进度环渲染器：drawArc 自绘 + 三状态语义完整", () => {
  const renderer = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/WidgetRingRenderer.kt"
  );
  assert.match(renderer, /Canvas\.drawArc|canvas\.drawArc/, "进度环必须 Canvas.drawArc 自绘");
  assert.match(renderer, /Bitmap\.createBitmap/, "进度环必须落成 Bitmap 供 setImageViewBitmap");
  // 三状态：进行中蓝 / 达标绿封顶 / 暂停灰轨道。
  assert.match(renderer, /IN_PROGRESS/, "缺少进行中状态");
  assert.match(renderer, /GOAL_REACHED/, "缺少达标状态");
  assert.match(renderer, /PAUSED/, "缺少暂停状态");
  assert.match(renderer, /R\.color\.widget_success/, "达标态未引用达标绿");
  assert.match(renderer, /R\.color\.widget_accent/, "进行中未引用品牌水蓝");
  assert.match(renderer, /R\.color\.widget_track/, "缺少灰色轨道");

  const provider = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/ShuiWidgetProvider.kt"
  );
  // 快照口径：总量含 pending 与跨端对端水量、状态机、下一杯取原生排定（不自算）。
  assert.match(
    provider,
    /ReminderScheduler\.todayAmountWithRemote/,
    "小组件今日总量未接入跨端合计"
  );
  assert.match(provider, /ReminderScheduler\.nextReminderAt/, "下一杯必须读原生排定时间");
  assert.match(provider, /ReminderScheduler\.isPaused/, "暂停态未接提醒开关");
  assert.match(provider, /WidgetRingRenderer\.render/, "未调用进度环渲染器");
  // 跨端缓存由 Web 层写入，原生小组件直接读同一份文件。
  const receiverSource = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/ReminderReceiver.kt"
  );
  assert.match(
    receiverSource,
    /cross_device_today_store\.json/,
    "小组件未读取跨端对端水量缓存"
  );
  assert.match(
    receiverSource,
    /fun todayAmount\(/,
    "本机账本读取函数缺失"
  );
  // 通知进度与小组件同一口径：跨端配对后要算上对端水量。
  assert.match(
    receiverSource,
    /val total = ReminderScheduler\.todayAmountWithRemote\(context\)/,
    "通知进度未接入跨端合计"
  );
  // 达标判定也按两端合计：今日页已显示 100% 时不应继续催提醒。
  assert.match(
    receiverSource,
    /todayAmountWithRemote\(context\) < goal/,
    "提醒排期未接入跨端合计"
  );
  // 达标庆祝仍只认本机这一杯，避免两端各自播报一遍。
  assert.match(
    receiverSource,
    /val total = todayAmount\(context\)[\s\S]*?return if \(total >= goal\)/,
    "达标通知不应被对端水量触发"
  );
});

test("进度环尺寸跟随格子高度（不写死 dp），缩放后会重画", () => {
  const full = read("src-tauri/gen/android/app/src/main/res/layout/shui_widget.xml");
  const small = read(
    "src-tauri/gen/android/app/src/main/res/layout/shui_widget_small.xml"
  );

  // 真机反馈 2026-11-25：环写死 66dp / 72dp 时在 4x2 / 2x2 里都偏小。
  // 现在环容器高度撑满可用区域，宽度按正方形跟随（adjustViewBounds）。
  for (const [name, source] of [
    ["4x2", full],
    ["2x2", small],
  ]) {
    const tag =
      source.match(/<FrameLayout\s+android:id="@\+id\/widget_ring_area"[\s\S]*?>/) ||
      [];
    assert.notEqual(tag.length, 0, `${name} 找不到进度环容器`);
    // 0dp 是 weight 的写法，不算写死；只拦非 0 的固定宽高。
    assert.doesNotMatch(
      tag[0],
      /android:layout_(width|height)="[1-9]\d*dp"/,
      `${name} 进度环容器写死了 dp，格子高一点就留白、矮一点就裁切`
    );
    assert.match(
      tag[0],
      /android:layout_height="(match_parent|0dp)"/,
      `${name} 进度环容器高度没有撑满可用区域`
    );
    assert.match(
      source,
      /android:id="@\+id\/widget_ring"[\s\S]*?android:adjustViewBounds="true"/,
      `${name} 进度环 ImageView 未开 adjustViewBounds，宽度不会跟着高度走`
    );
  }

  // 4x2：环贴右，信息列每行两端对齐，右端不再有死空白。
  const ringAt = full.indexOf("@+id/widget_ring_area");
  const infoAt = full.indexOf("@+id/widget_today_label");
  assert.ok(ringAt > infoAt, "4x2 进度环应在信息列右侧（贴右边）");
  assert.match(
    full,
    /android:id="@\+id\/widget_remaining"[\s\S]*?android:gravity="end"/,
    "4x2「还差」应右对齐在总量大字同一行"
  );
  assert.doesNotMatch(full, /@\+id\/widget_ring_amount/, "4x2 环心只留百分比");

  // Bitmap 按实例尺寸画：拖拽缩放后必须重画，否则环会发糊。
  const provider = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/ShuiWidgetProvider.kt"
  );
  assert.equal(
    (provider.match(/override fun onAppWidgetOptionsChanged\(/g) || []).length,
    3,
    "三个变体都要在缩放后重画小组件"
  );
  assert.match(provider, /OPTION_APPWIDGET_SIZES/, "环尺寸未读取启动器上报的实例尺寸");
});

test("小组件刷新链路三处接线完整", () => {
  const provider = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/ShuiWidgetProvider.kt"
  );
  assert.match(provider, /object WidgetViews/, "缺少共享渲染/刷新逻辑");
  assert.match(
    provider,
    /fun updateAll\(context: Context\)/,
    "缺少统一刷新入口"
  );
  assert.match(
    provider,
    /ShuiWidgetSmallProvider::class/,
    "updateAll 必须覆盖 2x2 变体，否则迷你版进度永远不刷新"
  );
  assert.match(
    provider,
    /ShuiWidgetBarProvider::class/,
    "updateAll 必须覆盖 4x1 变体，否则横条进度永远不刷新"
  );
  assert.match(
    provider,
    /ACTION_WIDGET_DRINK_PREFIX/,
    "缺少小组件快捷记水 action"
  );
  assert.match(
    provider,
    /ReminderScheduler\.appendPendingDrink/,
    "小组件记水必须落 pending 队列（与通知 Action 同路径）"
  );
  assert.match(
    provider,
    /ReminderScheduler\.scheduleNext/,
    "小组件记水后必须重排闹钟"
  );
  assert.match(
    provider,
    /fun anyInstalled\(context: Context\)/,
    "缺少「是否已添加小组件」检测（引导卡显隐依赖它）"
  );

  const plugin = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/ReminderPlugin.kt"
  );
  assert.match(plugin, /fun updateWidget\(invoke: Invoke\)/, "插件缺少 updateWidget 命令");
  assert.match(plugin, /fun widgetStatus\(invoke: Invoke\)/, "插件缺少 widgetStatus 命令");

  const receiver = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/ReminderReceiver.kt"
  );
  assert.match(
    receiver,
    /WidgetViews\.updateAll\(context\)/,
    "通知/闹钟路径未接线小组件刷新"
  );

  const mobile = read("src-tauri/src/mobile/android.rs");
  assert.match(mobile, /"updateWidget"/, "Rust 桥未调用 updateWidget 命令");
  assert.match(
    mobile,
    /fn reanchor_after_drink[\s\S]*?update_widget\(app\)/,
    "reanchor_after_drink 未刷新小组件"
  );
  assert.match(
    mobile,
    /pub fn get_widget_status/,
    "Rust 缺少 get_widget_status 命令"
  );

  const lib = read("src-tauri/src/lib.rs");
  assert.match(lib, /mobile::get_widget_status/, "get_widget_status 未注册到 invoke_handler");
});

test("原生快捷记水埋点区分 notification 与 widget 来源", () => {
  const tracker = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/AnalyticsTracker.kt"
  );
  assert.match(
    tracker,
    /fun logNativeDrink\([\s\S]{0,220}?source: String = "notification"[\s\S]{0,120}?reminderId: String\? = null/,
    "埋点缺少 source / reminderId 参数"
  );

  const provider = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/ShuiWidgetProvider.kt"
  );
  assert.match(
    provider,
    /logNativeDrink\(context, amount\.toLong\(\), source = "widget"\)/,
    "小组件记水未标 widget 来源"
  );

  const receiver = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/ReminderReceiver.kt"
  );
  assert.match(
    receiver,
    /logNativeDrink\([\s\S]{0,120}?source = "notification"[\s\S]{0,80}?reminderId = reminderId/,
    "通知 Action 记水未标 notification 来源或缺少 reminder_id"
  );
});

test("小组件文案与提醒文案共用同一套本地化（原生 9 语言）", () => {
  const localization = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/Localization.kt"
  );
  // 词条形式（"widget.xxx" to …）必须覆盖英文兜底 + 全部支持语言，
  // 漏一种语言会出现「英文小组件」。
  const supported = [
    "zh-CN",
    "zh-TW",
    "es-ES",
    "pt-BR",
    "ja-JP",
    "de-DE",
    "fr-FR",
    "ko-KR",
  ];
  for (const key of [
    "widget.today",
    "widget.goal",
    "widget.remaining",
    "widget.next",
    "widget.done",
    "widget.paused",
    "widget.set_goal",
  ]) {
    const count = (localization.match(new RegExp(`"${key}" to`, "g")) || []).length;
    assert.equal(
      count,
      supported.length + 1,
      `${key} 应覆盖英文兜底 + ${supported.length} 种语言，实际 ${count} 处`
    );
  }
  for (const fn of [
    "fun widgetToday\\(context: Context\\)",
    "fun widgetGoal\\(context: Context, goal: Long\\)",
    "fun widgetRemaining\\(context: Context, left: Long\\)",
    "fun widgetNext\\(context: Context, time: String\\)",
    "fun widgetDone\\(context: Context\\)",
    "fun widgetPaused\\(context: Context\\)",
    "fun widgetSetGoal\\(context: Context\\)",
  ]) {
    assert.match(localization, new RegExp(fn), `缺少取词函数 ${fn}`);
  }
});

test("App 内引导卡：组件挂载 + 前端 9 语言文案齐全", () => {  const todayTab = read("src/components/mobile/today-tab.tsx");
  assert.match(todayTab, /<WidgetGuideNudge \/>/, "今日页未挂载小组件引导卡");
  assert.match(
    todayTab,
    /import \{ WidgetGuideNudge \} from "\.\/widget-guide-nudge"/,
    "引导卡未导入"
  );

  const guide = read("src/components/mobile/widget-guide-nudge.tsx");
  assert.match(guide, /get_widget_status/, "引导卡未查询小组件状态");
  assert.match(guide, /shui:foreground/, "回到前台时应复查（用户可能刚加完小组件）");
  assert.match(guide, /widget_guide_shown/, "缺少引导卡曝光埋点");
  assert.match(guide, /widget_guide_action/, "缺少引导卡操作埋点");
  // 曝光按「每天首次」去重：本地日期落 localStorage，跨天再记。
  assert.match(
    guide,
    /shui:widget-guide-shown-date/,
    "曝光埋点缺少每日去重的日期键"
  );

  // 前端 5 个 key 必须在全部 9 份词典里出现，缺键由 satisfies 约束兜住，
  // 这里再断言一次以防词典文件被手改绕过类型检查。
  const keys = [
    "mobile.widgetGuide.aria",
    "mobile.widgetGuide.title",
    "mobile.widgetGuide.body",
    "mobile.widgetGuide.steps",
    "mobile.widgetGuide.dismiss",
  ];
  const locales = [
    "zh-CN",
    "zh-TW",
    "en-US",
    "es-ES",
    "pt-BR",
    "ja-JP",
    "de-DE",
    "fr-FR",
    "ko-KR",
  ];
  for (const locale of locales) {
    const dictionary = read(`src/lib/i18n/dictionaries/${locale}.ts`);
    for (const key of keys) {
      assert.match(
        dictionary,
        new RegExp(`"${key.replace(/\./g, "\\.")}":`),
        `${locale} 词典缺少 ${key}`
      );
    }
  }
});

test("小组件与通知展示连续天数，补签日期同样计入", () => {
  const full = read("src-tauri/gen/android/app/src/main/res/layout/shui_widget.xml");
  const small = read(
    "src-tauri/gen/android/app/src/main/res/layout/shui_widget_small.xml"
  );
  for (const [name, source] of [
    ["4x2", full],
    ["2x2", small],
  ]) {
    assert.match(
      source,
      /@\+id\/widget_streak/,
      `${name} 缺少连续天数胶囊，streak 只能进 App 才看得到`
    );
    assert.match(
      source,
      /@drawable\/widget_badge_streak/,
      `${name} 的连续天数胶囊没有独立底色，会和达标/暂停徽章混在一起`
    );
  }
  assert.ok(
    fs.existsSync(
      path.join(
        android,
        "app",
        "src",
        "main",
        "res",
        "drawable",
        "widget_badge_streak.xml"
      )
    ),
    "缺少连续天数徽章 drawable"
  );

  const provider = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/ShuiWidgetProvider.kt"
  );
  // 小组件不得自己算 streak：必须走原生唯一实现，否则补签后会少一天。
  assert.match(
    provider,
    /streak = ReminderScheduler\.currentStreak\(context\)/,
    "小组件快照未读取原生连续天数"
  );
  assert.match(
    provider,
    /fun bindStreak\(/,
    "缺少连续天数绑定函数"
  );

  const receiver = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/ReminderReceiver.kt"
  );
  assert.match(
    receiver,
    /File\(appDataDir\(context\), "streak_store\.json"\)/,
    "原生连续天数未读取 streak_store.json"
  );
  assert.match(
    receiver,
    /optJSONArray\("makeups"\)/,
    "原生连续天数未识别补签日期，补签后小组件会少算一天"
  );
  // 通知文案：提醒副标题与达标正文都要带上连续天数。
  assert.match(
    receiver,
    /AppStrings\.streakLabel\(context, streakDays\)/,
    "提醒通知副标题未展示连续天数"
  );
  assert.match(
    receiver,
    /AppStrings\.goalTextWithStreak\(context, total, goal, streak\)/,
    "达标通知未展示连续天数"
  );

  const localization = read(
    "src-tauri/gen/android/app/src/main/java/com/shui/app/Localization.kt"
  );
  for (const key of ["widget.streak", "notification.streak", "goal.text.streak"]) {
    const count = (localization.match(new RegExp(`"${key}" to`, "g")) || []).length;
    assert.equal(
      count,
      9,
      `${key} 应覆盖英文兜底 + 8 种语言，实际 ${count} 处`
    );
  }
  for (const fn of [
    "fun widgetStreak\\(context: Context, days: Int\\)",
    "fun streakLabel\\(context: Context, days: Int\\)",
    "fun goalTextWithStreak\\(",
  ]) {
    assert.match(localization, new RegExp(fn), `缺少取词函数 ${fn}`);
  }
});

test("手机端反馈层：达标整屏、断连保护、里程碑横幅均已接线", () => {
  const todayTab = read("src/components/mobile/today-tab.tsx");
  assert.match(
    todayTab,
    /import \{ GoalCelebration \} from "@\/components\/goal-celebration"/,
    "今日页未挂载达标整屏庆祝"
  );
  assert.match(
    todayTab,
    /import \{ StreakProtectCard \} from "\.\/streak-protect-card"/,
    "今日页未挂载断连保护卡"
  );
  // 达标 toast 必须让位给整屏庆祝，否则同一件事两种提示同时出现。
  assert.doesNotMatch(
    todayTab,
    /toast\.success\(t\("mobile\.today\.goalToast"\)\)/,
    "达标仍在使用 toast，会和整屏庆祝重复"
  );
  assert.match(
    todayTab,
    /celebrateGoal\(receipt\.total, wasReached, receipt\.added\)/,
    "达标整屏未在记录回执处触发"
  );

  const badge = read("src/components/mobile/streak-badge.tsx");
  assert.match(badge, /streak\.milestone\.title/, "里程碑横幅缺少标题文案");
  assert.match(badge, /ackStreak\(next\.milestone\)/, "里程碑未写回 ack，会反复弹");
  assert.match(badge, /streak-banner/, "缺少里程碑横幅动画类");

  const protect = read("src/components/mobile/streak-protect-card.tsx");
  assert.match(protect, /ackMakeup\(candidate\.date\)/, "补签未调用原生命令");
  assert.match(
    protect,
    /streak\.cardsLeft <= 0\) return null/,
    "本月补签卡用完后仍展示入口"
  );
  assert.match(protect, /emitRefresh\(\)/, "补签成功后未广播刷新");

  const streakLib = read("src/lib/streak.ts");
  for (const field of ["cardsLeft", "candidates", "makeups"]) {
    assert.match(streakLib, new RegExp(`${field}:`), `streak.ts 缺少 ${field} 字段`);
  }

  const streakRs = read("src-tauri/src/streak.rs");
  assert.match(streakRs, /pub fn ack_makeup/, "Rust 缺少 ack_makeup 命令");
  assert.match(
    streakRs,
    /MAKEUP_WINDOW_DAYS: u32 = 3/,
    "补签窗口应为最近 3 天"
  );
  assert.match(
    streakRs,
    /MAKEUP_PER_MONTH: u32 = 1/,
    "补签卡应为每月 1 张"
  );
  // 补签不得写入饮水量：只往 streak_store 里记日期。
  assert.doesNotMatch(
    streakRs,
    /drink_history_store"\)[\s\S]{0,400}?set\(/,
    "补签不能改写饮水账本"
  );

  const lib = read("src-tauri/src/lib.rs");
  assert.match(lib, /crate::streak::ack_makeup/, "ack_makeup 未注册到 invoke_handler");
});

test("桌面全屏提醒达标后整屏庆祝，且不会被倒计时抢走", () => {
  const reminder = read("src/app/reminder/page.tsx");
  assert.match(
    reminder,
    /import \{ GoalCelebration \} from "@\/components\/goal-celebration"/,
    "桌面全屏提醒未挂载整屏庆祝"
  );
  assert.match(
    reminder,
    /updated\.goalReached && updated\.added && !wasReached/,
    "达标庆祝缺少「刚好喝到目标」的判断，重复记录会反复弹"
  );
  // 先停原生倒计时再庆祝，否则用户在最后几秒达标时窗口会被「时间到」关掉。
  assert.match(
    reminder,
    /hold_reminder_countdown[\s\S]{0,120}?getStreak\(\)/,
    "庆祝前未暂停原生倒计时"
  );
  assert.match(
    reminder,
    /function finishCelebration|const finishCelebration/,
    "缺少庆祝结束后的收尾动作"
  );
  assert.match(
    reminder,
    /finishCelebration[\s\S]{0,900}?hideWindowAction\("confirmed", session\)/,
    "庆祝结束后未关闭提醒窗口"
  );
  // 庆祝分支必须排在「直接发通知并关窗」之前，否则永远走不到。
  const celebrateAt = reminder.indexOf("updated.goalReached && updated.added && !wasReached");
  const notifyAt = reminder.indexOf(
    'if (updated.goalReached) {\n        sendNativeNotification'
  );
  assert.ok(celebrateAt > -1, "缺少达标庆祝分支");
  assert.ok(
    notifyAt > celebrateAt,
    "达标分支顺序不对：庆祝必须先于直接发通知关窗"
  );

  const commands = read("src-tauri/src/commands.rs");
  assert.match(
    commands,
    /pub fn hold_reminder_countdown\(\)/,
    "Rust 缺少 hold_reminder_countdown 命令"
  );
  assert.match(
    commands,
    /fn cancel_reminder_countdown\(\)[\s\S]{0,400}?REMINDER_PAGE_COUNTDOWN_SENDER[\s\S]{0,200}?try_send/,
    "暂停倒计时未取消定时任务"
  );
  assert.match(
    commands,
    /pub fn hold_reminder_countdown\(\)[\s\S]{0,120}?cancel_reminder_countdown\(\)/,
    "hold_reminder_countdown 未复用取消逻辑"
  );

  const lib = read("src-tauri/src/lib.rs");
  assert.match(
    lib,
    /commands::hold_reminder_countdown/,
    "hold_reminder_countdown 未注册到桌面端 invoke_handler"
  );
  // 移动端没有这条命令，注册进移动端 handler 会在调用时直接失败。
  assert.equal(
    (lib.match(/hold_reminder_countdown/g) || []).length,
    1,
    "hold_reminder_countdown 只应出现在桌面端 invoke_handler 中"
  );
});
