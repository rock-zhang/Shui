"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Toaster } from "@/components/ui/sonner";
import { usePlatform } from "@/hooks/use-platform";
import { installBackToClose } from "@/hooks/use-back-to-close";
import { useSystemBars } from "@/hooks/use-system-bars";
import { useSafeAreaInset } from "@/hooks/use-safe-area";
import { useDayChange } from "@/hooks/use-day-change";
import { useParallax } from "@/hooks/use-slide-in";
import {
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
 * 必须放在 MobileConfigProvider 内部：「全屏提醒」关掉后，系统通知与定时器照常
 * 到达（统计、账本都照常记），但不再弹出全屏页。此前这个开关只写进配置、没有
 * 任何地方消费，关掉后前台照样弹全屏——界面在骗人。
 */
function ReminderEvents({
  openReminder,
}: {
  openReminder: (trigger: ReminderTrigger) => void;
}) {
  const { isTauri } = usePlatform();
  const { general } = useMobileConfig();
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

  // 通知主体点击：Kotlin 记下 pending 标志并让 WebView 派发 check 事件。
  // 冷启动时该事件可能早于 React 挂载，因此启动时与恢复前台时各查一次；
  // 标志由 Rust 侧消费，保证一次点击只弹一次。
  useEffect(() => {
    if (!isTauri) return;
    const consume = () => {
      invoke<boolean>("consume_pending_reminder")
        .then((pending) => {
          if (!pending) return;
          invoke("begin_mobile_reminder").catch(() => {});
          if (fullScreen.current) openReminder("notification_click");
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
  }, [isTauri, openReminder]);

  return null;
}

type ActiveReminder = { session: string | null; trigger: ReminderTrigger };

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
  const { isAndroid } = usePlatform();
  useEffect(() => {
    if (isAndroid) installBackToClose();
  }, [isAndroid]);
  // 系统栏底色 / 图标明暗跟随 App 内主题，避免亮色系统下出现紫色状态栏。
  useSystemBars();
  // 补上 Android WebView 拿不到的状态栏高度，写进 --app-inset-top。
  useSafeAreaInset();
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

  const changeTab = useCallback((next: MobileTabId) => {
    const previous = tabRef.current;
    if (previous !== next) {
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
  useDayChange(() => setToday(new Date()));

  const dateLabel = formatDateLabel(locale, today);

  // 子页开合由 MeTab 上报；意见反馈也是同一类全屏推入页，一起计入。
  // 顶栏、内容、tab bar 必须共用同一份 style：三层各自跑会错帧。
  const [meSubpageOpen, setMeSubpageOpen] = useState(false);
  const parallaxStyle = useParallax(meSubpageOpen || feedbackOpen);
  // 顶栏只在「我的」页挂位移：StreakBadge 的里程碑横幅是 fixed 定位，
  // 挂在 header 内，而 header 一旦有 transform/filter 就会成为它的包含块，
  // 横幅会跑到页头里。视差只可能在「我的」页触发（此时 StreakBadge 不渲染），
  // 所以按 tab 跳过即可，不用把它 portal 出去。
  const headerStyle = tab === "me" ? parallaxStyle : undefined;

  return (
    <MobileConfigProvider>
      <NotificationPermissionProvider>
        <ReminderEvents openReminder={openReminder} />
        <div className="mobile-root flex flex-col overflow-hidden bg-background text-foreground">
          <header className="shrink-0 px-5 pb-3 pt-1.5" style={headerStyle}>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              Shui · {t("mobile.brand")}
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <h1 className="text-[26px] font-semibold leading-tight tracking-tight">
                {t(header.titleKey)}
              </h1>
              <div className="flex shrink-0 items-center gap-2">
                {tab === "today" && <StreakBadge />}
                <span className="text-xs text-muted-foreground">{dateLabel}</span>
              </div>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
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
