"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  RefreshCw,
  RotateCcw,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  isDebugBuild,
  onRefresh,
  readDiagnostics,
  readNotificationHealth,
  rescheduleReminders,
  testGoalNotification,
  type Diagnostics,
  type NotificationHealth,
} from "@/lib/mobile";
import { romFromHealth } from "@/lib/rom";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useNotificationPermission } from "./notification-permission-context";
import { OPEN_GUIDE_EVENT } from "./notification-setup-guide";
import { openBackgroundSetting } from "./background-guide-cards";
import { MobileSection } from "./ui";

/** 跳系统设置后轮询确认结果的时长上限与间隔（与权限 Provider 保持一致）。 */
const WATCH_TOTAL_MS = 30_000;
const WATCH_INTERVAL_MS = 900;

/**
 * 兜底轮询：回前台的三个事件（visibilitychange / focus / 原生 shui:foreground）
 * 在部分 ROM 上会全部丢失——ColorOS 实测从系统通知设置返回后页面一直停在旧快照，
 * 既不派发 visibilitychange，也不执行原生的 evaluateJavascript。
 *
 * 注意这里**不能**再加 `document.visibilityState === "visible"` 的前置判断：
 * 事件既然丢了，visibilityState 往往也停在 hidden，判断为 false 就等于把这个
 * 兜底自己关掉，表现为「改了铃声/振动回来，状态永远不回」。单次读取只是本地
 * 查一次渠道状态，页面进后台时 WebView 会把 timer 节流到分钟级，成本可忽略。
 */
const HEALTH_POLL_MS = 2_000;

/** 回前台后的补充采样：窗口内均匀重读，覆盖 ROM 的延迟落盘。 */
const FOLLOW_UP_WINDOW_MS = 6_000;
const FOLLOW_UP_INTERVAL_MS = 900;

/** 闹钟超过这么久没触发才判定「被系统拦了」，避开发送瞬间的正常抖动。 */
const OVERDUE_TOLERANCE_S = 90;

/** 修复步骤：可检测项自动判定，自启动与完全后台行为只能带用户去系统设置确认。 */
type Step = {
  key: string;
  title: string;
  hint?: string;
  ok: boolean;
  /** 读不到状态、只能人工确认的项，不参与「未通过」计数。 */
  manual?: boolean;
  /**
   * 可检测但非必开：照实显示状态，不计入待处理数量、不标红。
   * 用于电池白名单这类「加了更稳、不加也可能正常」的加分项——
   * 把它算成失败会让顶部横幅长期停在告警态，用户反而学会忽略告警。
   */
  optional?: boolean;
  action?: React.ReactNode;
  /** 行下方跨列展开的补充内容（如通知样式的四项状态）。 */
  content?: React.ReactNode;
};

function clock(ms: number, locale: string): string {
  if (!ms || ms <= 0) return "—";
  return new Date(ms).toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

type Translate = ReturnType<typeof useI18n>["t"];

/** 把快照转成可复制的纯文本，便于在真机上取证后贴出来分析。 */
function toReport(
  health: NotificationHealth | null,
  diag: Diagnostics,
  t: Translate,
  locale: string
): string {
  const on = t("mobile.health.on");
  const off = t("mobile.health.off");
  const yes = t("mobile.health.yes");
  const no = t("mobile.health.no");
  return [
    `${t("mobile.health.report.title")} ${diag.appVersion}`,
    `${t("mobile.health.report.time")} ${clock(diag.now, locale)} · ${t("mobile.health.report.gap")} ${diag.gapMinutes} ${t("mobile.health.minutes")}`,
    `${t("mobile.health.report.scheduled")} ${clock(diag.nextAt, locale)} · ${t("mobile.health.report.lastReminder")} ${clock(diag.lastReminderAt, locale)}`,
    `${t("mobile.health.report.exact")} ${diag.exactAlarm ? on : off} · ${t("mobile.health.report.permission")} ${diag.notificationsEnabled ? on : off}`,
    `${t("mobile.health.report.importance")} ${diag.channelImportance} · ${t("mobile.health.report.headsUp")} ${health?.headsUp ? yes : no} · ${t("mobile.health.report.sound")} ${health?.channelSound ? yes : no} · ${t("mobile.health.report.vibration")} ${health?.channelVibration ? yes : no}`,
    `${t("mobile.health.report.whitelist")} ${diag.batteryIgnored ? yes : no} · ${diag.dozing ? t("mobile.health.report.dozing") : t("mobile.health.report.active")} · ${diag.interactive ? t("mobile.health.report.screenOn") : t("mobile.health.report.screenOff")}`,
    `${t("mobile.health.report.missed")} ${diag.missedAlarmAt > 0 ? clock(diag.missedAlarmAt, locale) : t("mobile.health.report.none")}`,
    `${t("mobile.health.report.goal")} ${diag.goalTotal}/${diag.goalAmount}ml · ${diag.goalNotifiedToday ? t("mobile.health.report.goalNotified") : t("mobile.health.report.goalNotSent")} · ${t("mobile.health.report.goalResult")} ${diag.goalNotifyResult || "-"} @ ${clock(diag.goalNotifyAt, locale)} · ${t("mobile.health.report.exact")} ${diag.goalAlertsEnabled ? on : off}/${diag.goalCanPost ? on : off}`,
    `${t("mobile.health.report.device")} ${health?.manufacturer ?? "?"} / ${health?.brand ?? "?"} · SDK ${health?.sdkInt ?? "?"}`,
  ].join("\n");
}

/**
 * 通知样式的小状态标：横幅 / 铃声 / 振动读渠道状态，锁屏读不到（系统已废弃
 * 该字段），只能标成「需自检」。这样四个开关不再既有检测块又有手动行。
 */
function ChannelChip({
  label,
  state,
  title,
}: {
  label: string;
  state: "ok" | "bad" | "unknown";
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-4",
        state === "ok" &&
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
        state === "bad" &&
          "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
        state === "unknown" && "border-border bg-muted/50 text-muted-foreground"
      )}
    >
      {state === "ok" ? (
        <Check aria-hidden="true" className="h-3 w-3" />
      ) : state === "bad" ? (
        <AlertTriangle aria-hidden="true" className="h-3 w-3" />
      ) : (
        <Info aria-hidden="true" className="h-3 w-3" />
      )}
      {label}
    </span>
  );
}

/**
 * 品牌化的「手动入口」：把系统设置层级画成面包屑，跳转被 ROM 重映射时
 * 用户仍能照着点。文案（系统名 / 路径 / 开关名）全部来自 rom.ts。
 */
function RomPathHint({
  brand,
  path,
  alternate,
  fallback,
}: {
  brand: string;
  path: string[];
  alternate?: string;
  fallback: string;
}) {
  return (
    <div>
      <p className="text-[11px] leading-4 text-muted-foreground">{brand}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-1">
        {path.map((node, index) => {
          const last = index === path.length - 1;
          return (
            <span key={`${node}-${index}`} className="inline-flex items-center gap-1">
              {index > 0 && (
                <ChevronRight
                  aria-hidden="true"
                  className="h-3 w-3 shrink-0 text-muted-foreground/50"
                />
              )}
              <span
                className={cn(
                  "rounded-md px-1.5 py-0.5 text-[11px] leading-4 ring-1",
                  last
                    ? "bg-background font-medium text-foreground ring-border/80"
                    : "bg-muted/60 text-muted-foreground ring-border/50"
                )}
              >
                {node}
              </span>
            </span>
          );
        })}
      </div>
      {alternate && (
        <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{alternate}</p>
      )}
      <p className="mt-1 text-[10px] leading-4 text-muted-foreground/80">{fallback}</p>
    </div>
  );
}

/**
 * 通知体检：只回答一个问题——「为什么到点没反应」。
 *
 * 原来是「通知体检」+「后台诊断」两张卡，各说一半：权限、精确闹钟、渠道重要度
 * 在两处重复出现，一处能点、一处只是只读的勾；诊断卡的「定制系统必做」整段又和
 * 后台运行块说的是同一件事。合并成一张后分两层——
 *
 *   1. 配置层（默认可见）：按处理顺序列出 5 步——通知权限、通知样式、
 *      自启动、完全后台行为、精确闹钟。自启动与后台读不到状态，只给直达设置页的入口。
 *   2. 运行层（折叠）：排期、上次提醒、Doze、版本这些取证用的数字，平时不占版面，
 *      闹钟真的过期未触发时才在顶部报警。
 *
 * 另外刻意不放「电池优化白名单」的红色 ✗：`isIgnoringBatteryOptimizations` 读的是
 * Android 标准 Doze 白名单，而 ColorOS 的「耗电管理 → 允许后台运行」写的是厂商
 * 自己的策略，两边不通——用户在最显眼的地方点到死也不会变绿。提醒用
 * setExactAndAllowWhileIdle 排期，本就能穿透 Doze，这一项只是兜底，所以降级成
 * 中性状态 + 一个真正能弹出标准授权框的入口。
 */
export function NotificationHealthCard() {
  /** 运行详情是取证面板：只在 debug 包渲染，release 包整块隐藏。
   *  debug 判定来自 Rust 注入的 `cfg!(debug_assertions)`，见 `isDebugBuild()`。 */
  const debugBuild = isDebugBuild();
  const { t, locale } = useI18n();
  const { canRequest, request } = useNotificationPermission();
  const [health, setHealth] = useState<NotificationHealth | null>(null);
  const [diag, setDiag] = useState<Diagnostics | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  /** 最近一次成功读取的时间戳，运行层里用来确认「到底有没有重读」。 */
  const [readAt, setReadAt] = useState(0);
  /**
   * 最近一次「手动刷新」的回执。
   *
   * 不能用 readAt 当回执：自动轮询每 2 秒也写它，界面上的时间会一直跳，
   * 用户根本分不清那一跳是他点的还是轮询撞的。这里只在手动刷新时写一次，
   * 把「什么时候读的、读到的重要度是多少」固定下来——值没变时至少能证明
   * 「读了，只是系统返回的还是旧值」。
   */
  const [manualRead, setManualRead] = useState<{
    at: number;
    importance: number;
  } | null>(null);
  const alive = useRef(true);
  const watchTimer = useRef<number | null>(null);
  const followUpTimers = useRef<number[]>([]);

  const stopWatching = useCallback(() => {
    if (watchTimer.current !== null) {
      window.clearInterval(watchTimer.current);
      watchTimer.current = null;
    }
  }, []);

  const clearFollowUps = useCallback(() => {
    followUpTimers.current.forEach((id) => window.clearInterval(id));
    followUpTimers.current = [];
  }, []);

  const read = useCallback(async (): Promise<NotificationHealth | null> => {
    const [next, snapshot] = await Promise.all([
      readNotificationHealth(),
      readDiagnostics(),
    ]);
    if (alive.current) {
      setHealth(next);
      setDiag(snapshot);
      setReadAt(Date.now());
      setLoading(false);
    }
    return next;
  }, []);

  /**
   * 从系统设置页返回后短轮询：精确闹钟、电池白名单这类开关的改动不会派发
   * visibilitychange（WebView 一直是 visible），只能主动轮询确认。
   */
  const watchUntil = useCallback(
    (predicate: (value: NotificationHealth) => boolean, successKey: MessageKey) => {
      stopWatching();
      const deadline = Date.now() + WATCH_TOTAL_MS;
      const tick = async () => {
        const next = await read();
        if (next && predicate(next)) {
          stopWatching();
          toast.success(t(successKey));
          // 精确闹钟刚授予：已排的那一次仍是非精确的，必须立刻按原锚点重排。
          if (next.exactAlarm) void rescheduleReminders();
          return;
        }
        if (!alive.current || Date.now() >= deadline) stopWatching();
      };
      void tick();
      watchTimer.current = window.setInterval(() => void tick(), WATCH_INTERVAL_MS);
    },
    [read, stopWatching, t]
  );

  /**
   * 从系统设置返回时刷新。除了立刻读一次，还在短窗口内持续重读：
   * 系统渠道的震动/声音/重要度在部分 ROM 上不是同步落盘的，onResume 当场读
   * 很可能拿到旧值；此前只读一次，之后没有任何读取来纠正，模块就一直停在改之前
   * 的状态（表现为「改了震动但通知体检没反应」）。
   *
   * 用 interval 而不是几个一次性 setTimeout：WebView 被 onPause 后一次性 timer
   * 会被冻结，回前台时由系统批量补发，几次补读挤在同一帧跑完，等于只读了一次，
   * 恰好错过那段落盘延迟。interval 是均匀采样，才真能覆盖。
   */
  const refreshFromForeground = useCallback(() => {
    void read();
    clearFollowUps();
    const id = window.setInterval(() => {
      if (!alive.current) {
        window.clearInterval(id);
        return;
      }
      void read();
    }, FOLLOW_UP_INTERVAL_MS);
    followUpTimers.current.push(id);
    window.setTimeout(() => window.clearInterval(id), FOLLOW_UP_WINDOW_MS);
  }, [read, clearFollowUps]);

  useEffect(() => {
    alive.current = true;
    void read();

    const onForeground = () => {
      if (document.visibilityState === "visible") refreshFromForeground();
    };
    const onNativeForeground = () => refreshFromForeground();
    document.addEventListener("visibilitychange", onForeground);
    window.addEventListener("focus", onForeground);
    window.addEventListener("shui:foreground", onNativeForeground);
    // 引导完成、权限变更、记录饮水等会发 shui:refresh；体检卡的状态全来自
    // read()，不订阅就一直停在旧快照（表现为「打开引导」按钮和检查项不更新）。
    const offRefresh = onRefresh(() => refreshFromForeground());
    // 事件全丢时的兜底：只要卡片还挂在页面上就定期重读，避免状态永远停在旧值。
    // 刻意不看 visibilityState —— 理由见 HEALTH_POLL_MS 的注释。
    const poll = window.setInterval(() => void read(), HEALTH_POLL_MS);
    return () => {
      alive.current = false;
      document.removeEventListener("visibilitychange", onForeground);
      window.removeEventListener("focus", onForeground);
      window.removeEventListener("shui:foreground", onNativeForeground);
      offRefresh();
      window.clearInterval(poll);
      stopWatching();
      clearFollowUps();
    };
  }, [refreshFromForeground, read, stopWatching, clearFollowUps]);

  const run = useCallback(
    async (command: string, successText?: string) => {
      setBusy(command);
      try {
        await invoke(command);
        if (successText) toast.info(successText);
      } catch {
        toast.error(t("mobile.notif.openSettingsFailed"));
      } finally {
        setBusy(null);
      }
    },
    [t]
  );

  /**
   * 自启动 / 完全后台行为：和三步引导共用同一个命令与埋点。
   * 两者是独立开关、入口也常不在同一页，所以体检清单里各占一行、各自直连。
   */
  const openBackgroundItem = useCallback(
    async (command: "open_autostart_settings" | "open_app_settings") => {
      setBusy(command);
      track("health_item_action", {
        item: command === "open_autostart_settings" ? "autostart" : "background",
        action: "open_settings",
      });
      try {
        await openBackgroundSetting(command, "health_card");
      } catch {
        toast.error(t("mobile.notif.openSettingsFailed"));
      } finally {
        setBusy(null);
      }
    },
    [t]
  );

  /** 渠道被系统改坏时重建：这是渠道层面唯一能自愈的手段。 */
  const repair = useCallback(async () => {
    track("health_item_action", { item: "channel", action: "repair" });
    setBusy("repair");
    try {
      await invoke("repair_notification_channels");
      await read();
      toast.success(t("mobile.health.repaired"));
    } catch {
      toast.error(t("mobile.health.repairFailed"));
    } finally {
      setBusy(null);
    }
  }, [read, t]);

  /**
   * 加入标准电池白名单：优先弹系统的「忽略电池优化？」对话框，
   * 这是唯一能让 isIgnoringBatteryOptimizations 变 true 的 App 内路径。
   */
  const addToWhitelist = useCallback(async () => {
    track("health_item_action", { item: "battery", action: "add" });
    setBusy("battery");
    try {
      const res = await invoke<{ result: string }>("open_battery_settings");
      if (res?.result === "already") {
        toast.info(t("mobile.health.alreadyWhitelisted"));
      } else {
        watchUntil((value) => value.batteryIgnored, "mobile.health.addedWhitelist");
      }
    } catch {
      toast.error(t("mobile.health.whitelistFailed"));
    } finally {
      setBusy(null);
    }
  }, [watchUntil, t]);

  const copyReport = useCallback(async () => {
    if (!diag) return;
    try {
      await navigator.clipboard.writeText(toReport(health, diag, t, locale));
      track("health_diagnostics_copy", { result: "success" });
      toast.success(t("mobile.health.reportCopied"));
    } catch {
      track("health_diagnostics_copy", { result: "failed" });
      toast.error(t("mobile.health.copyFailed"));
    }
  }, [diag, health, t, locale]);

  /**
   * 达标通知自检：走与真实达标完全相同的原生投递通道发一条，但不写
   * 「今日已发」标记。用户报「达标后没收到」时靠它区分是通道不通还是判定没触发。
   */
  const sendTestGoal = useCallback(async () => {
    track("health_item_action", { item: "goal", action: "test" });
    setBusy("goal-test");
    try {
      const res = await testGoalNotification();
      if (res?.delivered) {
        toast.success(t("mobile.health.goalTestSent"));
      } else {
        toast.error(t("mobile.health.goalTestFailed"));
      }
      void read();
    } catch {
      toast.error(t("mobile.health.goalTestFailed"));
    } finally {
      setBusy(null);
    }
  }, [read, t]);

  // 体检卡浏览一次记一次：用失败项数量做维度，能看出「哪类问题最常见」。
  const viewLogged = useRef(false);
  useEffect(() => {
    if (viewLogged.current || !health || !diag) return;
    viewLogged.current = true;
    const channelHealthy =
      health.channelExists &&
      health.headsUp &&
      health.channelSound &&
      health.channelVibration;
    const failed =
      Number(!health.notificationsEnabled) +
      Number(!health.exactAlarm) +
      Number(!channelHealthy);
    track("health_card_view", {
      failed_items: failed,
      channel_ok: channelHealthy,
      overdue_seconds:
        diag.nextAt > 0
          ? Math.max(0, Math.round((Date.now() - diag.nextAt) / 1000))
          : 0,
      guide_needs_attention: failed > 0 || !channelHealthy,
    });
  }, [health, diag]);

  if (loading) {
    return (
      <MobileSection
        title={t("mobile.health.title")}
        description={t("mobile.health.loading")}
      >
        <div className="h-20 animate-pulse rounded-xl bg-muted" />
      </MobileSection>
    );
  }

  // 桌面预览没有这套系统概念：如实说明，不摆一堆永远红的勾。
  if (!health) {
    return (
      <MobileSection
        title={t("mobile.health.title")}
        description={t("mobile.health.androidOnly")}
      >
        <p className="text-xs leading-5 text-muted-foreground">
          {t("mobile.health.noChannel")}
        </p>
      </MobileSection>
    );
  }

  const rom = romFromHealth(health, locale);
  /** 原生 Android（Pixel / Moto / Nothing / Sony 等）：没有独立的自启动与后台开关。 */
  const nativeOs = rom.key === "native";
  // 品牌名可能有认不出来的时候，退回「本机系统」，路径本身仍然准确。
  const romBrand = t("mobile.health.rom.pathHint", {
    brand: rom.name ?? t("mobile.health.rom.genericBrand"),
  });

  /**
   * 渠道层是否自洽（不代表一定能弹横幅，见组件注释）。
   *
   * 这里刻意**不检查 lockscreenVisibility**：该字段在 API 30 起已被废弃，
   * `setLockscreenVisibility(PUBLIC)` 只是写在渠道对象上，真正决定锁屏是否
   * 显示正文的是系统「锁屏通知 → 显示所有内容」这个用户设置，App 读不到。
   * 拿它判定会常年报「非 PUBLIC」的假故障，重建渠道也修不好。
   */
  const channelOk =
    health.channelExists &&
    health.headsUp &&
    health.channelSound &&
    health.channelVibration;

  /**
   * 通知样式里能自动判定的三项：横幅 / 铃声 / 振动读渠道状态。锁屏没有读取
   * 接口（lockscreenVisibility 已废弃，多数 ROM 不再写入用户选择），不参与
   * 对勾判定，也不在卡片上展示。部分 ROM 的渠道开关落盘有延迟，自动轮询
   * 可能一直读到旧值，所以行尾留一个手动刷新入口兜底。
   */
  const styleChips: Array<{
    key: string;
    label: string;
    state: "ok" | "bad" | "unknown";
    title?: string;
  }> = [
    {
      key: "banner",
      label: t("mobile.health.style.banner"),
      state: health.channelExists && health.headsUp ? "ok" : "bad",
    },
    {
      key: "ringtone",
      label: t("mobile.health.style.ringtone"),
      state: health.channelExists && health.channelSound ? "ok" : "bad",
    },
    {
      key: "vibration",
      label: t("mobile.health.style.vibration"),
      state: health.channelExists && health.channelVibration ? "ok" : "bad",
    },
  ];

  /**
   * 按处理顺序排成 6 步：权限不过 → 什么都收不到；样式被关 → 只静静躺在通知栏；
   * 后台行为没开 → 划掉 App 后进程被清；精确闹钟只影响准点程度、不影响收不收得到，
   * 所以放在最后兜底。
   *
   * 自启动与完全后台行为是两道独立的门，入口也常常不在同一页，所以各占一行、
   * 各自直连设置页（与三步引导共用同一套命令和埋点）。这两项状态读不到，
   * 只能标成「手动」且不计入待处理数量。
   *
   * 电池白名单排在后台行为之后：它是 AOSP 标准能力，可检测，但只是加分项
   * （详见该步的注释），所以标 optional。
   */
  const steps: Step[] = [
    {
      key: "permission",
      title: t("mobile.health.check.permission"),
      ok: health.notificationsEnabled,
      hint: health.notificationsEnabled
        ? t("mobile.notif.enabled")
        : t("mobile.health.check.permissionHint"),
      action: health.notificationsEnabled ? undefined : (
        <Button
          size="sm"
          className="min-h-8 px-2.5 text-xs"
          disabled={busy !== null}
          onClick={() => {
            track("health_item_action", {
              item: "permission",
              action: canRequest ? "request" : "open_settings",
            });
            void request("health_card");
          }}
        >
          {canRequest ? t("mobile.health.allow") : t("mobile.health.goEnable")}
        </Button>
      ),
    },
    {
      key: "style",
      title: t("mobile.health.check.style"),
      ok: channelOk,
      hint: channelOk ? t("mobile.health.style.hintOk") : undefined,
      action: (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="min-h-8 px-2.5 text-xs"
            disabled={busy !== null}
            onClick={() => {
              track("health_item_action", {
                item: "channel",
                action: "open_settings",
              });
              // 应用通知页管总开关与 ColorOS 的「通知样式」；渠道页管横幅/铃声/振动
              // 这些能写回渠道的开关。两边都要看，主按钮先送用户去覆盖面更大的那页。
              void run("open_notification_settings");
            }}
          >
            {t("mobile.health.goSettings")}
          </Button>
          {/* 手动刷新兜底：部分 ROM 改完渠道开关后落盘延迟，自动轮询会一直
              读到旧值（表现为「改了振动但状态不变」）。必须带文字、和「去设置」
              并排，用户从系统设置回来才找得到；做成行尾小图标等于没做。 */}
          <Button
            size="sm"
            variant="ghost"
            className="min-h-8 px-2 text-xs text-muted-foreground"
            disabled={busy !== null}
            onClick={() => {
              track("health_item_action", { item: "style", action: "refresh" });
              setBusy("style-refresh");
              // 刷新必须给回执。此前只重读、不发任何信号，用户看到三个 chip 没变色
              // 就无法判断是「读到旧值」还是「压根没读」，只能反复点。
              void read()
                .then((next) => {
                  if (next) {
                    setManualRead({
                      at: Date.now(),
                      importance: next.channelImportance,
                    });
                  } else {
                    toast.error(t("mobile.health.style.refreshFailed"));
                  }
                })
                .finally(() => setBusy(null));
            }}
          >
            <RefreshCw
              aria-hidden="true"
              className={cn(
                "mr-1 h-3.5 w-3.5",
                busy === "style-refresh" && "animate-spin"
              )}
            />
            {t("common.refresh")}
          </Button>
        </div>
      ),
      content: (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            {styleChips.map((chip) => (
              <ChannelChip
                key={chip.key}
                label={chip.label}
                state={chip.state}
                title={chip.title}
              />
            ))}
          </div>
          {/* 手动刷新的回执：固定显示「这次读的时间 + 读到的重要度」。
              值没变时它就是证据——渠道真的还是旧值，不是按钮没生效。 */}
          {manualRead && (
            <p className="mt-1 text-[10px] leading-4 tabular-nums text-muted-foreground/80">
              {t("mobile.health.style.readout", {
                time: clock(manualRead.at, locale),
                importance: manualRead.importance,
              })}
            </p>
          )}
          {/* 只有渠道确实丢失/损坏时才给「修复」：横幅、铃声、振动被关
              多半是用户自己关的，重建等于覆盖他的选择，只保留「去设置」。 */}
          {!health.channelExists && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <Button
                size="sm"
                className="min-h-8 px-2.5 text-xs"
                disabled={busy !== null}
                onClick={() => void repair()}
              >
                <Wrench className="mr-1 h-3.5 w-3.5" />
                {t("mobile.health.repair")}
              </Button>
              <span className="text-[10px] leading-4 text-muted-foreground">
                {t("mobile.health.repairNote")}
              </span>
            </div>
          )}
        </div>
      ),
    },
    // 原生 Android（Pixel / Moto / Nothing / Sony 等）没有独立的「自启动」与
    // 「允许后台运行」开关：应用装完就能收 BOOT_COMPLETED，唯一的节能机制是
    // Doze + App Standby，也就是后面那步电池优化。这里压成一行说明，避免用户
    // 照着 MIUI 的路径去系统里找一个根本不存在的菜单。
    ...(nativeOs
      ? [
          {
            key: "nativeBackground",
            title: t("mobile.health.native.title"),
            ok: true,
            optional: true,
            hint: t("mobile.health.native.hint"),
          } satisfies Step,
        ]
      : []),
    {
      key: "autostart",
      title: rom.autostartLabel,
      ok: false,
      manual: true,
      hint: rom.autostartHint,
      action: (
        <Button
          size="sm"
          variant="outline"
          className="min-h-8 px-2.5 text-xs"
          disabled={busy !== null}
          onClick={() => void openBackgroundItem("open_autostart_settings")}
        >
          {t("mobile.health.goSettings")}
        </Button>
      ),
      // 各厂商的自启动入口位置差别很大，跳转也可能被 ROM 重映射。这里把
      // 本机品牌对应的手动路径画成面包屑，跳错了用户还能照着找。
      content: (
        <RomPathHint
          brand={romBrand}
          path={rom.autostartPath}
          alternate={rom.autostartAlt}
          fallback={t("mobile.health.rom.fallback")}
        />
      ),
    },
    {
      key: "background",
      title: rom.backgroundLabel,
      ok: false,
      manual: true,
      hint: rom.backgroundHint,
      action: (
        <Button
          size="sm"
          variant="outline"
          className="min-h-8 px-2.5 text-xs"
          disabled={busy !== null}
          onClick={() => void openBackgroundItem("open_app_settings")}
        >
          {t("mobile.health.goSettings")}
        </Button>
      ),
      // 和自启动是两个独立开关、入口常不在同一页，路径同样按品牌写出来。
      content: (
        <RomPathHint
          brand={romBrand}
          path={rom.backgroundPath}
          alternate={rom.backgroundAlt}
          fallback={t("mobile.health.rom.fallback")}
        />
      ),
    },
    {
      // 电池优化白名单（Doze 豁免）。这是 AOSP 标准能力，所有 ROM 都能用
      // requestIgnoreBatteryOptimizations 唤起授权框，但它是加分项而不是门槛：
      //   - 提醒本身走 setExactAndAllowWhileIdle，本就能穿透 Doze；
      //   - 厂商的「允许后台运行」「自启动」是另一套私有策略，根本不写这张表，
      //     所以进了白名单也不代表后台不会被杀，没进也不代表一定收不到。
      // 上面两步已经覆盖真正的拦截来源，这一步只是让系统更宽容，故标 optional：
      // 照实显示是否已加入，但不计入待处理数量、不标红。
      key: "battery",
      title: t("mobile.health.report.whitelist"),
      ok: diag?.batteryIgnored ?? false,
      optional: true,
      hint: diag?.batteryIgnored
        ? t("mobile.health.joined")
        : t("mobile.health.whitelistOptional"),
      action: diag?.batteryIgnored ? undefined : (
        <Button
          size="sm"
          variant="outline"
          className="min-h-8 px-2.5 text-xs"
          disabled={busy !== null}
          onClick={() => {
            track("health_item_action", { item: "battery", action: "whitelist" });
            void addToWhitelist();
          }}
        >
          {t("mobile.health.join")}
        </Button>
      ),
    },
    {
      key: "exact",
      title: t("mobile.health.check.exact"),
      ok: health.exactAlarm,
      hint: health.exactAlarm
        ? t("mobile.health.exactEnabled")
        : t("mobile.health.check.exactHint"),
      action: health.exactAlarm ? undefined : (
        <Button
          size="sm"
          variant="outline"
          className="min-h-8 px-2.5 text-xs"
          disabled={busy !== null}
          onClick={() => {
            track("health_item_action", {
              item: "exact_alarm",
              action: "open_settings",
            });
            void run("open_exact_alarm_settings", t("mobile.health.allowExact")).then(
              () => watchUntil((value) => value.exactAlarm, "mobile.health.exactEnabled")
            );
          }}
        >
          {t("mobile.health.goEnable")}
        </Button>
      ),
    },
  ];

  /**
   * native 档隐藏自启动与后台行为这两步（它们在本机不存在），计数、高亮与渲染
   * 统一按这份过滤后的列表走，避免索引错位。
   */
  const visibleSteps = nativeOs
    ? steps.filter((item) => item.key !== "autostart" && item.key !== "background")
    : steps;

  const failedCount = visibleSteps.filter(
    (item) => !item.ok && !item.manual && !item.optional
  ).length;
  // 高亮「当前该做的那一步」；可检测项都通过后，高亮第一个仍需人工确认的项。
  // optional 项（电池白名单）不算失败，否则它会长期占住高亮位并显得像告警。
  const firstFailed = visibleSteps.findIndex(
    (item) => !item.ok && !item.manual && !item.optional
  );
  const currentIndex =
    firstFailed >= 0 ? firstFailed : visibleSteps.findIndex((item) => item.manual);

  // 排期已过期很久仍没动静——比任何配置项都说明问题，必须顶到最前面。
  const overdueSeconds =
    diag && diag.nextAt > 0
      ? Math.round((Date.now() - diag.nextAt) / 1000)
      : 0;
  const overdue = overdueSeconds > OVERDUE_TOLERANCE_S;

  /**
   * 引导入口要不要抢眼：只要还有可检测项没过（或渠道不自洽），说明用户
   * 压根没走完那三步，此时「重新查看引导」是个灰扑扑的虚线按钮就被跳过了。
   * 全部通过后才收起成低调的复查入口——没事可做还吆喝，反而像广告。
   */
  const guideNeedsAttention = failedCount > 0;
  const openGuide = () => {
    track("health_item_action", { item: "guide", action: "open_guide" });
    window.dispatchEvent(
      new CustomEvent(OPEN_GUIDE_EVENT, {
        detail: { source: "health_card" },
      })
    );
  };

  return (
    <MobileSection
      title={t("mobile.health.title")}
      description={
        failedCount === 0
          ? t("mobile.health.allPassed")
          : t("mobile.health.todo", { count: failedCount })
      }
    >
      {/* 运行异常优先于配置项：配置全绿但闹钟根本不响，这才是用户真正遇到的场景。 */}
      {overdue && diag && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2">
          <p className="flex items-start gap-2 text-xs leading-5 text-destructive">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <span className="font-semibold">{t("mobile.health.overdue.title")}</span>
              {t("mobile.health.overdue.body", {
                time: clock(diag.nextAt, locale),
                seconds: overdueSeconds,
              })}
            </span>
          </p>
        </div>
      )}

      {/* 修复步骤：按系统实际拦截顺序排，当前该处理哪一步一眼可见。 */}
      <div className={overdue ? "mt-2" : undefined}>
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            {t("mobile.health.step.order")}
          </span>
          <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
            {failedCount > 0
              ? t("mobile.health.step.pending", { count: failedCount })
              : t("mobile.health.step.confirm")}
          </span>
        </div>
        <div className="divide-y divide-border/50">
          {visibleSteps.map((step, index) => {
            const isCurrent = index === currentIndex;
            return (
              <div
                key={step.key}
                className={cn(
                  "px-2.5 py-2.5",
                  isCurrent && "rounded-xl bg-muted/60"
                )}
              >
                <div className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold",
                      step.ok
                        ? "border-transparent bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : isCurrent
                          ? "border-amber-500/70 text-amber-600 dark:text-amber-400"
                          : "border-border text-muted-foreground"
                    )}
                  >
                    {step.ok ? <CheckCircle2 className="h-4 w-4" /> : index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-sm font-medium leading-5">
                      {step.title}
                      {step.manual && (
                        <span className="rounded bg-amber-500 px-1.5 py-px text-[9px] font-bold leading-4 text-white dark:text-amber-950">
                          {t("mobile.health.mustEnable")}
                        </span>
                      )}
                    </p>
                    {step.hint && (
                      <p
                        className={cn(
                          "mt-0.5 text-xs leading-4",
                          step.ok || step.manual
                            ? "text-muted-foreground"
                            : "text-amber-600 dark:text-amber-400"
                        )}
                      >
                        {step.hint}
                      </p>
                    )}
                  </div>
                  {step.action && <div className="shrink-0 pt-0.5">{step.action}</div>}
                </div>
                {step.content && <div className="mt-2 pl-[34px]">{step.content}</div>}
              </div>
            );
          })}
        </div>
      </div>

      {/* 运行层：权限、精确闹钟、渠道在别处已经能看能改，这里只补它们覆盖不到的
          时间戳与设备状态，所以默认折叠，只在排查时展开。
          release 包整块不渲染：这些字段是开发期取证用的，用户看不懂也改不了，
          露出来只会让页面显得像没做完的后台工具。debug 包（tauri dev / debug APK）可见。 */}
      {debugBuild && diag && (
        <details className="group mt-3 rounded-xl border border-border/70 bg-background/40">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs [&::-webkit-details-marker]:hidden">
            <Activity aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="font-medium">{t("mobile.health.details.title")}</span>
            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">
              {t("mobile.health.details.next", { time: clock(diag.nextAt, locale) })}
            </span>
            <ChevronDown
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
            />
          </summary>

          <div className="border-t border-border/60 px-3 pb-3 pt-2.5">
            <div className="space-y-1 text-[11px] leading-5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("mobile.health.report.scheduled")}</span>
                <span className="font-mono tabular-nums">{clock(diag.nextAt, locale)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("mobile.health.report.lastReminder")}</span>
                <span className="font-mono tabular-nums">{clock(diag.lastReminderAt, locale)}</span>
              </div>
              {diag.missedAlarmAt > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("mobile.health.details.recentMissed")}</span>
                  <span className="tabular-nums text-amber-600 dark:text-amber-400">
                    {t("mobile.health.details.notDelivered", { time: clock(diag.missedAlarmAt, locale) })}
                  </span>
                </div>
              )}
              {diag.alarmCleared && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("mobile.health.details.alarmHandle")}</span>
                  <span className="text-amber-600 dark:text-amber-400">{t("mobile.health.details.clearedBySystem")}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("mobile.health.report.gap")}</span>
                <span className="tabular-nums">{diag.gapMinutes} {t("mobile.health.minutes")}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("mobile.health.details.deviceState")}</span>
                <span className="tabular-nums">
                  {diag.dozing ? t("mobile.health.report.dozing") : t("mobile.health.report.active")} · {diag.interactive ? t("mobile.health.report.screenOn") : t("mobile.health.report.screenOff")}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("mobile.health.report.importance")}</span>
                <span className="tabular-nums">
                  {diag.channelImportance}
                  {diag.channelImportance > 0 && diag.channelImportance < 4 && t("mobile.health.details.belowFour")}
                </span>
              </div>
              {health && (
                <>
                  <div className="flex justify-between gap-3">
                    <span className="shrink-0 text-muted-foreground">
                      {t("mobile.health.report.sound")} / {t("mobile.health.report.vibration")}
                    </span>
                    <span className="tabular-nums">
                      {health.channelSound ? t("mobile.health.report.on") : t("mobile.health.report.off")}
                      {" / "}
                      {health.channelVibration ? t("mobile.health.report.on") : t("mobile.health.report.off")}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="shrink-0 text-muted-foreground">{t("mobile.health.report.channel")}</span>
                    <span className="truncate font-mono text-[10px] leading-5">{health.channelId}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="shrink-0 text-muted-foreground">{t("mobile.health.report.readAt")}</span>
                    <span className="font-mono tabular-nums">{readAt ? clock(readAt, locale) : "-"}</span>
                  </div>
                </>
              )}
            </div>

            {/* 达标通知自检：用户反馈「达标后没收到」时，用它区分是通道不通还是判定没触发。 */}
            <div className="mt-2 rounded-lg border border-border/60 px-2 py-1.5">
              <div className="flex items-center justify-between gap-3 text-[11px] leading-4">
                <span className="shrink-0 text-muted-foreground">{t("mobile.health.report.goal")}</span>
                <span className="truncate tabular-nums">
                  {diag.goalTotal}/{diag.goalAmount > 0 ? diag.goalAmount : "-"}ml ·{" "}
                  {diag.goalNotifiedToday
                    ? t("mobile.health.report.goalNotified")
                    : t("mobile.health.report.goalNotSent")}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 truncate text-[10px] leading-4 text-muted-foreground/80">
                  {t("mobile.health.report.goalResult")} {diag.goalNotifyResult || "-"} ·{" "}
                  {diag.goalNotifyAt > 0 ? clock(diag.goalNotifyAt, locale) : "-"}
                </span>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void sendTestGoal()}
                  className="shrink-0 rounded-md border border-border px-2 py-1 text-[10px] font-medium text-foreground/80 disabled:opacity-50"
                >
                  {t("mobile.health.goalTest")}
                </button>
              </div>
              <p className="mt-0.5 text-[10px] leading-4 text-muted-foreground/70">
                {t("mobile.health.goalTestHint")}
              </p>
            </div>

            <div className="mt-2 flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="h-7 flex-1 px-2 text-[11px]"
                disabled={busy !== null}
                onClick={() => {
                  setBusy("refresh");
                  void read().finally(() => setBusy(null));
                }}
              >
                <RefreshCw className="mr-1 h-3 w-3" />
                {t("common.refresh")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 flex-1 px-2 text-[11px]"
                onClick={() => void copyReport()}
              >
                <Activity className="mr-1 h-3 w-3" />
                {t("mobile.health.copyReport")}
              </Button>
            </div>

            <p className="mt-2 text-[10px] leading-4 text-muted-foreground/80">
              v{diag.appVersion} · {health.manufacturer || t("mobile.health.unknownDevice")} / SDK {health.sdkInt}
            </p>
          </div>
        </details>
      )}

      {/* 引导只自动弹一次，跳过了就再无入口。权限没配齐时这里是主 CTA，
          配齐后才退成低调的复查入口。
          原生 Android 整块不显示：三步引导的第 3 步在本机没有东西可设
          （见 nativeBackground），点进去只剩一句说明。 */}
      {!nativeOs &&
        (guideNeedsAttention ? (
          <button
            type="button"
            onClick={openGuide}
            className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 px-3 py-2.5 text-[13px] font-semibold text-white shadow-lg shadow-sky-500/20 transition-all duration-150 active:scale-[0.985]"
          >
            <BellRing aria-hidden="true" className="h-4 w-4" />
            {t("mobile.health.openGuide")}
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={openGuide}
            className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-border px-3 py-2 text-xs text-muted-foreground transition-colors hover:border-sky-400/60 hover:text-foreground"
          >
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            {t("mobile.health.reviewGuide")}
          </button>
        ))}
    </MobileSection>
  );
}
