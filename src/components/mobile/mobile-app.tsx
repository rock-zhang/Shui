"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Toaster } from "@/components/ui/sonner";
import { usePlatform } from "@/hooks/use-platform";
import { installBackToClose } from "@/hooks/use-back-to-close";
import { useSystemBars } from "@/hooks/use-system-bars";
import { useSafeAreaInset } from "@/hooks/use-safe-area";
import { useKeyboardInset } from "@/hooks/use-keyboard-inset";
import { useTextScale } from "@/hooks/use-text-scale";
import { useDayChange } from "@/hooks/use-day-change";
import {
  useParallax,
  PARALLAX_DIM_ATTR,
  PARALLAX_DIM_OPACITY,
  SLIDE_MS,
  prefersReducedMotion,
} from "@/hooks/use-slide-in";
import {
  detectPlatform,
  emitRefresh,
  onCheckReminder,
  onShowReminder,
  type MobileTabId,
} from "@/lib/mobile";
import {
  readOnboardingSeen,
  type OnboardingOutcome,
} from "@/lib/onboarding";
import {
  installErrorTracking,
  screenView,
  syncAnalyticsProperties,
  track,
} from "@/lib/analytics";
import { mountInAppReview } from "@/lib/review";
import { haptic } from "@/lib/haptics";
import { maybeRunAutoBackup } from "@/lib/auto-backup";
import { hydrateCrossDevice } from "@/cross-device/actions";
import { proModule } from "@/pro";
import { MOBILE_TABS, MobileTabBar } from "./mobile-tab-bar";
import { useI18n, type Locale, type MessageKey } from "@/lib/i18n";
import { useUpdate } from "@/components/update-provider";
import { MobileConfigProvider, useMobileConfig } from "./config-context";
import { NotificationPermissionProvider } from "./notification-permission-context";
import { TodayTab } from "./today-tab";
import { StreakBadge } from "./streak-badge";
import { ReminderTab } from "./reminder-tab";
import { DataTab } from "./data-tab";
import { MeTab } from "./me-tab";
import { FeedbackSheet } from "./feedback-sheet";
import { FullscreenReminder } from "./fullscreen-reminder";
import { NotificationSetupGuide } from "./notification-setup-guide";
import { OnboardingTour } from "./onboarding-tour";
import { MissedAlarmDialog } from "./missed-alarm-dialog";

const HEADERS: Record<
  MobileTabId,
  { titleKey: MessageKey; subtitleKey: MessageKey }
> = {
  today: {
    titleKey: "mobile.tab.today",
    subtitleKey: "mobile.header.today.subtitle",
  },
  reminder: {
    titleKey: "mobile.tab.reminder",
    subtitleKey: "mobile.header.reminder.subtitle",
  },
  data: {
    titleKey: "mobile.tab.data",
    subtitleKey: "mobile.header.data.subtitle",
  },
  me: {
    titleKey: "mobile.tab.me",
    subtitleKey: "mobile.header.me.subtitle",
  },
};

const TAB_STORAGE_KEY = "shui:mobile-tab";
const TAB_IDS = MOBILE_TABS.map(({ id }) => id);

/** 顶栏日期格式：跨天后要跟着刷新，抽成常量避免两处写法不一致。 */
const DATE_LABEL_FORMAT: Intl.DateTimeFormatOptions = {
  month: "long",
  day: "numeric",
  weekday: "long",
};

/** 顶栏日期文案。语言与日期都会变，只能由 locale 决定，不能进 state 缓存。 */
function formatDateLabel(locale: Locale, day: Date): string {
  return day.toLocaleDateString(locale, DATE_LABEL_FORMAT);
}

/** 全屏提醒的触发来源：定时到点、点通知主体、提醒页预览。 */
export type ReminderTrigger = "alarm" | "notification_click" | "preview";

/** 读取上次停留的 tab；非法值或存储不可用时回落到「今日」。 */
function readStoredTab(): MobileTabId {
  try {
    const saved = window.localStorage.getItem(TAB_STORAGE_KEY);
    if (saved && (TAB_IDS as string[]).includes(saved)) return saved as MobileTabId;
  } catch {
    // 隐私模式 / 存储被禁用时忽略。
  }
  return "today";
}

/**
 * 原生提醒事件桥接。
 *
 * 必须放在 MobileConfigProvider 内部：「全屏提醒」开关控制整屏页的两种触发源——
 * 到点自动弹出（前台计时）与点通知主体拉起。关掉后系统通知与定时器照常到达
 * （统计、账本都照常记），只是不再弹整屏页；点通知仅正常打开 App 并落到今日页。
 */
function ReminderEvents({
  openReminder,
  goToToday,
}: {
  openReminder: (trigger: ReminderTrigger) => void;
  goToToday: () => void;
}) {
  const { isTauri } = usePlatform();
  const { general, hydrated } = useMobileConfig();
  // 回调不在渲染闭包里，用 ref 取最新值，避免改配置时重绑所有原生监听。
  const fullScreen = useRef(general.isFullScreen);
  fullScreen.current = general.isFullScreen;

  useEffect(() => {
    if (!isTauri) return;
    const disposers: Array<() => void> = [];
    const bind = (event: string, handler: () => void) => {
      listen(event, handler)
        .then((unlisten) => disposers.push(unlisten))
        .catch(() => {
          // Browser preview has no native event bus.
        });
    };

    const remind = (trigger: ReminderTrigger) => {
      if (fullScreen.current) openReminder(trigger);
    };

    // `mobile-reminder` is emitted by the Android alarm bridge; `timer-complete`
    // keeps the desktop timer working when the mobile shell is previewed there.
    bind("mobile-reminder", () => {
      // 原生闹钟 / 通知唤醒 App 时开启会话，让通知这一路也计入提醒统计。
      invoke("begin_mobile_reminder").catch(() => {});
      remind("alarm");
    });
    bind("timer-complete", () => remind("alarm"));
    // A drink recorded from a notification action happens on the native side.
    bind("drink-recorded-from-notification", emitRefresh);

    return () => disposers.forEach((dispose) => dispose());
  }, [isTauri, openReminder]);

  // 通知主体点击：原生记下 pending 标志并让 WebView 派发 check 事件。
  // 冷启动时该事件可能早于 React 挂载，因此启动时与恢复前台时各查一次；
  // 标志由 Rust 侧消费，保证一次点击只弹一次。
  //
  // 必须等配置 hydrate 完再消费：默认值是「开启」，若在读到真实配置前就按默认
  // 弹了整屏，用户明明关了开关也会被弹一次。pending 标志不会被别处清掉，
  // 晚一拍消费不会丢点击。
  useEffect(() => {
    if (!isTauri || !hydrated) return;
    const consume = () => {
      invoke<boolean>("consume_pending_reminder")
        .then((pending) => {
          if (!pending) return;
          // 开关关掉：不拉起整屏页、不开启提醒会话，只把用户带到今日页承接这次点击。
          if (!fullScreen.current) {
            goToToday();
            return;
          }
          invoke("begin_mobile_reminder").catch(() => {});
          openReminder("notification_click");
        })
        .catch(() => {
          // 桌面预览没有这个命令。
        });
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") consume();
    };
    const stop = onCheckReminder(consume);
    document.addEventListener("visibilitychange", onVisible);
    consume();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isTauri, hydrated, openReminder, goToToday]);

  return null;
}

type ActiveReminder = { session: string | null; trigger: ReminderTrigger };

/**
 * iOS：子页推入时盖在底层上的黑色压暗遮罩。
 *
 * 用独立的 fixed 遮罩而不是给底层加 filter：filter: brightness 会把纯白
 * 卡片乘成扁平浅灰，看起来像「失效」而非「退到后台」，且和 transform 同层
 * 合成时在 WKWebView 里偶发整体发灰；黑色遮罩暗得像系统导航转场的阴影，
 * fixed 满铺也不会跟着内容滚动露出没盖住的边。
 *
 * 开合由本组件的 effect 直写 opacity；交互式右滑返回时 useEdgeSwipeBack 也
 * 直写同一节点（拖动期间零重渲染），所以遮罩跟手淡出、松手回弹淡入。两端
 * 写的目标值始终一致（开→PARALLAX_DIM_OPACITY，关→0），不会互相打架。
 */
function MobileParallaxDim({ active }: { active: boolean }) {
  const { isIOS } = usePlatform();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isIOS) return;
    const el = ref.current;
    if (!el) return;
    const duration = prefersReducedMotion() ? 0 : SLIDE_MS;
    el.style.transition = `opacity ${duration}ms cubic-bezier(0.32, 0.72, 0, 1)`;
    el.style.opacity = active ? String(PARALLAX_DIM_OPACITY) : "0";
  }, [active, isIOS]);

  if (!isIOS) return null;
  return (
    <div
      ref={ref}
      {...{ [PARALLAX_DIM_ATTR]: "" }}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-40 bg-black"
      style={{ opacity: 0 }}
    />
  );
}

export function MobileApp() {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<MobileTabId>("today");
  const [activeReminder, setActiveReminder] = useState<ActiveReminder | undefined>(
    undefined
  );
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // 首启引导走完后才挂载通知三步引导，避免两个浮层同帧抢首屏。
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingCleared, setOnboardingCleared] = useState(false);
  const [notificationGuideReady, setNotificationGuideReady] = useState(false);
  // 子浮层自己在管开关，这里只镜像「是否正在占用屏幕」，用于避开评分弹窗。
  const [guideVisible, setGuideVisible] = useState(false);
  const [alarmDialogVisible, setAlarmDialogVisible] = useState(false);
  const tabRef = useRef<MobileTabId>("today");
  const { markSeen, latestVersion } = useUpdate();
  // 进「我」tab 就算看过：灭掉 tab 红点，但版本行的「新版本 x.y.z」
  // 标记保留到真正装上，避免红点常驻变成噪音。
  //
  // 依赖 latestVersion 同理：结果落定前 markSeen 会因「还没数据」空转，
  // 之后检查出更新又会在用户正看着的 tab 上亮红点。
  useEffect(() => {
    if (tab === "me" && latestVersion) markSeen();
  }, [tab, markSeen, latestVersion]);
  // 冷启动就接管 Android 返回键，别等第一个浮层挂载：新人引导出现得很早，
  // 那时再注册会留出一小段按返回直接退 App 的窗口。
  const { isIOS, isAndroid } = usePlatform();
  useEffect(() => {
    if (isAndroid) installBackToClose();
  }, [isAndroid]);
  // 宿主标记挂在 <html> 上而不是 .mobile-root：sheet / dialog 走 Portal 渲染到
  // body 下，挂在 .mobile-root 上的选择器管不到它们。iOS 专属的滚动条、按压态、
  // 动效曲线、安全区补白都靠这个标记隔离，Android 审核版的观感保持不变。
  useEffect(() => {
    const root = document.documentElement;
    if (isIOS) root.dataset.os = "ios";
    else if (isAndroid) root.dataset.os = "android";
    else delete root.dataset.os;
    return () => {
      delete root.dataset.os;
    };
  }, [isIOS, isAndroid]);
  // 系统栏底色 / 图标明暗跟随 App 内主题，避免亮色系统下出现紫色状态栏。
  useSystemBars();
  // 补上 Android WebView 拿不到的状态栏高度，写进 --app-inset-top。
  useSafeAreaInset();
  // iOS：把键盘占掉的高度写进 --kb-inset，供滚动容器与底部 sheet 让位。
  useKeyboardInset();
  // iOS：系统字号倍率写进 --text-scale，关键文案跟随 Dynamic Type。
  useTextScale();
  const scrollNodes = useRef<Partial<Record<MobileTabId, HTMLDivElement | null>>>(
    {}
  );
  const scrollOffsets = useRef<Partial<Record<MobileTabId, number>>>({});

  // 从系统设置改权限返回时，Android 可能重建 Activity（部分 ROM 甚至会重启
  // 进程来应用权限变更），WebView 重新加载会让整棵 React 树重挂载，内存里的
  // tab 就退回「今日」——看起来像 App 自己重启了。落到 localStorage 后恢复，
  // 重挂载在视觉上完全无感。
  // 用 effect 而非 useState 初始值：静态导出的 HTML 里必须是「今日」，
  // 否则首帧 hydration 与服务端不一致。
  useEffect(() => {
    const initial = readStoredTab();
    tabRef.current = initial;
    setTab(initial);
    // 首帧挂载完成：记录初始 tab、安装 JS 异常捕获并同步一次用户属性。
    track("app_ready", { initial_tab: initial });
    screenView(initial);
    installErrorTracking();
    syncAnalyticsProperties();
  }, []);

  // 冷启动即恢复多端同步，不能等用户打开「我的」页才初始化：
  // 否则这段窗口里记的水只留在本机，界面上也看不出「稍后会上传」。
  // 没配对过的用户 readPersistedRoom 直接返回，不会产生任何网络请求。
  // 水合只读本地快照，必须和 restoreSync 同时发起：Pro 层恢复要先做一次
  // 权益校验（联网），等它让位给免费层再水合，用户还是要盯着 0 ml 等网络。
  useEffect(() => {
    void hydrateCrossDevice();
    void proModule.restoreSync("mobile");
  }, []);

  // 加密自动备份：冷启动与回前台各触发一次。后端按「数据是否变化 + 6 小时」
  // 节流，没开启备份的用户不会产生任何原生调用开销。
  useEffect(() => {
    void maybeRunAutoBackup();
    const onVisible = () => {
      if (document.visibilityState === "visible") void maybeRunAutoBackup();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  /**
   * iOS：回前台按当前水量与时间重排一次本地通知。
   *
   * iOS 的通知是整批预排给系统的，投递时系统不会再问我们一句「现在喝了多少」，
   * 所以队列跑空（约 16 小时）、跨天、副标题快照变旧这几个窗口，只能靠用户
   * 回到 App 的那一刻补上。冷启动已经由 Rust `setup` 排过一次，这里只处理
   * 「进程还在、人回来了」。
   *
   * 60 秒节流：下拉通知中心、进 App 切换器都会连发 visibilitychange/focus，
   * 而每次重排都要作废并重写最多 48 条本地通知，没必要跟着抖动。
   */
  const scheduleResyncAt = useRef(0);
  const resyncIosSchedule = useCallback(() => {
    if (detectPlatform() !== "ios") return;
    const now = Date.now();
    if (now - scheduleResyncAt.current < 60_000) return;
    scheduleResyncAt.current = now;
    void invoke("sync_reminder_schedule").catch(() => {});
  }, []);

  useEffect(() => {
    // 冷启动 Rust 侧已经排过，别在挂载时立刻再来一次。
    scheduleResyncAt.current = Date.now();
    const onFocus = () => {
      if (document.visibilityState === "visible") resyncIosSchedule();
    };
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
    };
  }, [resyncIosSchedule]);

  const changeTab = useCallback((next: MobileTabId) => {
    const previous = tabRef.current;
    if (previous !== next) {
      // iOS 切 tab 给一次选择触感（Android 维持原有静默切换）。
      haptic("selection");
      screenView(next, previous, true);
      tabRef.current = next;
      // 数据 tab 常驻挂载，切回来不会重新读取统计；进入时主动刷新一次。
      if (next === "data") emitRefresh();
    }
    setTab(next);
    try {
      window.localStorage.setItem(TAB_STORAGE_KEY, next);
    } catch {
      // 存储不可用时仅内存生效，不影响本次切换。
    }
  }, []);

  // Every tab stays mounted so its state (inputs, previews, scroll) survives
  // a switch. Restore the offset explicitly because WebViews may reset it
  // while a container is display:none.
  useLayoutEffect(() => {
    const node = scrollNodes.current[tab];
    if (node) node.scrollTop = scrollOffsets.current[tab] ?? 0;
  }, [tab]);

  // 全新安装：先切到「提醒」页再开始引导，高亮目标必须在当前可见 tab 里。
  useEffect(() => {
    if (readOnboardingSeen()) {
      setOnboardingCleared(true);
      return;
    }
    changeTab("reminder");
    setOnboardingOpen(true);
  }, [changeTab]);

  const finishOnboarding = useCallback((outcome: OnboardingOutcome) => {
    setOnboardingOpen(false);
    // 走完或跳过（含返回键关闭）后都放行通知引导，不再留到下次启动。
    if (outcome === "completed" || outcome === "limit") {
      setOnboardingCleared(true);
    }
  }, []);

  // 引导结束/放弃后留出关闭动画时间，再让通知引导自动弹。
  useEffect(() => {
    if (!onboardingCleared) return;
    const timer = window.setTimeout(() => setNotificationGuideReady(true), 400);
    return () => window.clearTimeout(timer);
  }, [onboardingCleared]);

  const openReminder = useCallback(
    (trigger: ReminderTrigger) => setActiveReminder({ session: null, trigger }),
    []
  );

  // 「全屏提醒」关掉时，点通知栏落到今日页承接这次提醒。
  const goToToday = useCallback(() => changeTab("today"), [changeTab]);

  // 评分弹窗要等整屏浮层落定再问：首启引导、通知三步引导、漏报弹窗、全屏提醒、
  // 反馈面板任一在屏上都算忙，交给下一次回前台再试（判定与冷却全在 Rust）。
  // 用 ref 镜像状态，避免这些值变化时反复重挂监听。
  const reviewBusy = useRef(false);
  reviewBusy.current =
    activeReminder !== undefined ||
    onboardingOpen ||
    guideVisible ||
    alarmDialogVisible ||
    feedbackOpen;

  // 侧载包、桌面与浏览器预览由 mountInAppReview 内部直接跳过，这里不用再判断平台。
  useEffect(() => mountInAppReview(() => reviewBusy.current), []);

  // "预览提醒" from the reminder tab opens the very same full-screen channel.
  // 用户主动预览不看「全屏提醒」开关，那个开关管的是被动提醒。
  useEffect(() => onShowReminder(() => openReminder("preview")), [openReminder]);

  const header = HEADERS[tab];
  /**
   * 顶栏日期只缓存「哪一天」，文案按 locale 在渲染时现算。
   *
   * 早先把格式化后的字符串存进 state：locale 一变，字符串还是上一门语言，
   * 要等下一次轮询（最多 60 秒）才纠正。缓存日期对象则天然没有这个问题。
   * 跨天由 `useDayChange` 负责（零点精确定时 + 回前台对表），不再手写轮询。
   */
  const [today, setToday] = useState(() => new Date());
  // 跨零点时顺带重排一次 iOS 的通知：达标状态、连续天数、进度副标题都按天算，
  // 零点前排出的一批如果跨到次日，内容就是昨天的快照。
  useDayChange(() => {
    setToday(new Date());
    resyncIosSchedule();
  });

  const dateLabel = formatDateLabel(locale, today);

  // 子页开合由 MeTab 上报；意见反馈也是同一类全屏推入页，一起计入。
  // 顶栏、内容、tab bar 必须共用同一份 style：三层各自跑会错帧。
  const [meSubpageOpen, setMeSubpageOpen] = useState(false);
  const parallaxStyle = useParallax(meSubpageOpen || feedbackOpen, isIOS);
  // 遮罩与视差同一份「是否有子页占用屏幕」信号：iOS 用黑色遮罩压暗底层，
  // 开合/拖动都直写它的 opacity；其它端的压暗仍在 useParallax 的 filter 里。
  const dimActive = meSubpageOpen || feedbackOpen;
  // 顶栏只在「我的」页挂位移：StreakBadge 的里程碑横幅是 fixed 定位，
  // 挂在 header 内，而 header 一旦有 transform/filter 就会成为它的包含块，
  // 横幅会跑到页头里。视差只可能在「我的」页触发（此时 StreakBadge 不渲染），
  // 所以按 tab 跳过即可，不用把它 portal 出去。
  const headerStyle = tab === "me" ? parallaxStyle : undefined;

  return (
    <MobileConfigProvider>
      <NotificationPermissionProvider>
        <ReminderEvents openReminder={openReminder} goToToday={goToToday} />
        <div className="mobile-root flex flex-col overflow-hidden bg-background text-foreground">
          <header className="shrink-0 px-5 pb-2 pt-2" style={headerStyle}>
            {/* 大标题范式：34px 粗体、无 eyebrow、副标题压到 13px 灰字。
                原先那行 10px 全大写「SHUI · 品牌」是 Web/桌面味，系统 App 不这么写。 */}
            <div className="flex items-end justify-between gap-3">
              <h1 className="m-text-title min-w-0 text-[34px] font-bold leading-[41px] tracking-[-0.02em]">
                {t(header.titleKey)}
              </h1>
              <div className="flex shrink-0 items-center gap-2 pb-1">
                {tab === "today" && <StreakBadge />}
                <span className="m-text-caption text-[13px] text-muted-foreground">
                  {dateLabel}
                </span>
              </div>
            </div>
            <p className="m-text-caption mt-0.5 truncate text-[13px] leading-[18px] text-muted-foreground">
              {t(header.subtitleKey)}
            </p>
          </header>

          <main className="relative min-h-0 flex-1">
            {MOBILE_TABS.map(({ id }) => (
              <div
                key={id}
                ref={(node) => {
                  scrollNodes.current[id] = node;
                }}
                aria-label={t(HEADERS[id].titleKey)}
                aria-hidden={tab !== id}
                style={{ display: tab === id ? "block" : "none" }}
                onScroll={(event) => {
                  if (tab === id) {
                    scrollOffsets.current[id] = event.currentTarget.scrollTop;
                  }
                }}
                className="mobile-scroll absolute inset-0 overflow-y-auto px-4 pb-6"
              >
                {id === "today" && <TodayTab />}
                {id === "reminder" && <ReminderTab />}
                {id === "data" && <DataTab />}
                {id === "me" && (
                  <MeTab
                    onOpenFeedback={() => setFeedbackOpen(true)}
                    parallaxStyle={parallaxStyle}
                    onSubpageChange={setMeSubpageOpen}
                  />
                )}
              </div>
            ))}
          </main>

          {/* iOS：子页推入时压暗底层的黑色遮罩。盖在内容/tab bar 之上、
              子页（z-50）之下；pointer-events 关闭，不挡子页交互。 */}
          <MobileParallaxDim active={dimActive} />

          {notificationGuideReady && (
            <NotificationSetupGuide onVisibleChange={setGuideVisible} />
          )}
          <MissedAlarmDialog onVisibleChange={setAlarmDialogVisible} />

          {onboardingOpen && (
            <OnboardingTour open onDone={finishOnboarding} />
          )}

          <MobileTabBar
            active={tab}
            onChange={changeTab}
            // 与顶栏同一条件：视差只可能由「我的」页的子页/反馈触发，
            // 其它 tab 保持静止，避免状态残留把 tab bar 带歪。
            style={headerStyle}
          />
          <Toaster
            position="top-center"
            richColors
            // edge-to-edge 下状态栏透明盖在内容上，sonner 默认 top 偏移
            // （桌面 24px / 移动 16px）不感知安全区，toast 会顶进状态栏。
            // 只抬高 top，左右仍交给 sonner 默认值，避免移动端 center 布局被挤窄。
            offset={{
              top: "calc(24px + max(env(safe-area-inset-top, 0px), var(--app-inset-top, 0px)))",
            }}
            mobileOffset={{
              top: "calc(16px + max(env(safe-area-inset-top, 0px), var(--app-inset-top, 0px)))",
            }}
          />

          <FeedbackSheet
            open={feedbackOpen}
            onClose={() => setFeedbackOpen(false)}
          />

          {activeReminder !== undefined && (
            <FullscreenReminder
              session={activeReminder.session}
              trigger={activeReminder.trigger}
              onClose={() => {
                setActiveReminder(undefined);
                emitRefresh();
              }}
            />
          )}
        </div>
      </NotificationPermissionProvider>
    </MobileConfigProvider>
  );
}
