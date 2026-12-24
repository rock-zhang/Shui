"use client";

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CupSoda,
  Droplet,
  Plus,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useDrinkData } from "@/hooks/use-drink-data";
import { useEntitlement } from "@/hooks/use-entitlement";
import { usePlatform } from "@/hooks/use-platform";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { track, trackDrinkRecorded } from "@/lib/analytics";
import { haptic } from "@/lib/haptics";
import { getLocalDateKey } from "@/lib/drink-history";
import { PRO_UNREACHABLE_AFTER_MS } from "@/lib/pro-contract";
import { useRemoteDeviceLabel } from "@/cross-device/use-peer-device";
import { proModule } from "@/pro";
import { ackStreak, getStreak } from "@/lib/streak";
import { GoalCelebration } from "@/components/goal-celebration";
import type { DrinkEntry, DrinkReceipt } from "@/lib/drink-day";
import {
  emitNextReminder,
  emitOpenSync,
  emitRefresh,
  formatTimeLabel,
  GAP_OPTIONS,
  MAX_QUICK_AMOUNT,
  MIN_QUICK_AMOUNT,
  STEP_QUICK_AMOUNT,
  notifyGoalReached,
  onNextReminder,
  onRefresh,
  type MobileTabId,
} from "@/lib/mobile";
import {
  dayPace,
  describeNextAt,
  findNextReminder,
  quietResumeAt,
  type NextReminderText,
} from "@/lib/reminder-schedule";
import { isPauseActive } from "@/lib/pause";
import { isProUnlocked } from "@/lib/entitlement";
import { useMobileConfig } from "./config-context";
import { LiveActivityNudge } from "./live-activity-nudge";
import { NotificationNudge } from "./notification-nudge";
import { ProIntroSheet } from "./pro-intro-sheet";
import { StreakProtectCard } from "./streak-protect-card";
import { WaterPourOverlay } from "./water-pour";
import { WidgetGuideNudge } from "./widget-guide-nudge";
import { MobileEmpty, ProgressRing } from "./ui";
import { useI18n, WEEKDAY_LONG_KEYS, type MessageKey } from "@/lib/i18n";
import { DrinkTypePicker, drinkTypeIcon } from "@/components/drink-type-picker";
import {
  TodayBadgesRow,
  useGrowthCelebrations,
  useGrowthProfile,
} from "./growth";
import {
  DEFAULT_DRINK_TYPE,
  DRINK_TYPE_LABEL_KEYS,
  type DrinkType,
} from "@/lib/drink-types";

type Translate = ReturnType<typeof useI18n>["t"];

/** 长按卡片进入自定义杯量的按压时长；手指位移超过该像素视为滑动而非长按。 */
const CUP_HOLD_MS = 1000;
const CUP_MOVE_TOLERANCE_PX = 8;
/** 刻度尺上每一档（10ml）占的宽度，指针固定在正中。 */
const CUP_TICK_GAP = 14;
/** 刻度尺覆盖的完整档位序列，索引 i 对应的杯量是 MIN + i × STEP。 */
const CUP_SCALE_VALUES = Array.from(
  { length: (MAX_QUICK_AMOUNT - MIN_QUICK_AMOUNT) / STEP_QUICK_AMOUNT + 1 },
  (_, i) => MIN_QUICK_AMOUNT + i * STEP_QUICK_AMOUNT
);

/** 杯量换算成刻度索引，用于把指针定位到对应档位。 */
function amountToTick(amount: number): number {
  return (clampAmount(amount) - MIN_QUICK_AMOUNT) / STEP_QUICK_AMOUNT;
}
/** 杯量自定义引导的本地记忆：气泡是否已关、是否已自定义过、记录后 toast 是否已提示。 */
const CUP_HINT_BUBBLE_KEY = "shui.cupHint.bubbleDismissed";
const CUP_HINT_CUSTOMIZED_KEY = "shui.cupHint.customized";
const CUP_HINT_TOAST_KEY = "shui.cupHint.toastShown";

/** 杯名按档位自动映射，与 LiquidCup 的液面分档保持一致。 */
function cupHintKey(amount: number): MessageKey {
  if (amount <= 50) return "mobile.today.hint.50";
  if (amount <= 100) return "mobile.today.hint.100";
  if (amount <= 200) return "mobile.today.hint.200";
  return "mobile.today.hint.300";
}

function clampAmount(amount: number): number {
  return Math.min(MAX_QUICK_AMOUNT, Math.max(MIN_QUICK_AMOUNT, amount));
}

/** 同一金额在该窗口内的重复点击复用同一 requestId，交给 Rust 幂等去重。 */
const QUICK_DEDUPE_MS = 1200;
/** 按钮「水位上涨 + ✓」就地反馈的持续时间。 */
const CELEBRATE_MS = 1400;
/** 主页面内联展示的明细条数，更早的记录收进底部抽屉。 */
const DETAIL_INLINE_COUNT = 3;

type Celebration = { amount: number; token: number };

/** 达标整屏庆祝要展示的三层信息：总量、连续天数、明天是第几天。 */
type GoalCelebrationState = {
  total: number;
  streakDays: number;
  nextDay: number;
};

function nextReminderText(description: NextReminderText, t: Translate): string {
  switch (description.kind) {
    case "paused":
      return t("mobile.today.next.paused");
    case "goalReached":
      return t("mobile.today.next.goalReached");
    case "none":
      return t("mobile.today.next.none");
    case "imminent":
      return t("mobile.today.next.imminent");
    case "today":
      return description.minutes === null
        ? t("mobile.today.next.today", { time: description.time })
        : t("mobile.today.next.todayMinutes", {
            time: description.time,
            minutes: description.minutes,
          });
    case "later":
      return description.weekday === null
        ? t("mobile.today.next.tomorrow", { time: description.time })
        : t("mobile.today.next.weekday", {
            weekday: t(WEEKDAY_LONG_KEYS[description.weekday]),
            time: description.time,
          });
  }
}

/**
 * 勿扰生效时的状态行：暂停有「已暂停 · xx:xx 恢复」，勿扰作为系统级
 * 自动暂停给同款解释——否则用户在晚上看到「下次提醒明天 08:00」只会
 * 以为排期出了 bug。{time} 用真实的下一次提醒时刻，而不是勿扰结束点
 * （勿扰 07:00 结束但时段 08:00 才开始时，「07:00 恢复」会是空头支票）。
 */
function quietReminderText(
  description: NextReminderText | null,
  t: Translate
): string {
  switch (description?.kind) {
    case "today":
      return t("mobile.today.next.quietToday", { time: description.time });
    case "later":
      return description.weekday === null
        ? t("mobile.today.next.quietTomorrow", { time: description.time })
        : t("mobile.today.next.quietWeekday", {
            weekday: t(WEEKDAY_LONG_KEYS[description.weekday]),
            time: description.time,
          });
    default:
      return t("mobile.today.next.quiet");
  }
}

/**
 * 下一次提醒的状态与文案。
 *
 * 绝对时间只来自原生已排定的闹钟，不再按「当前时间 + gap」现算——因此
 * 切换外观、切 tab 这类重渲染不会让文案跳动。水量真正变化（记水/撤销）
 * 时由 Rust 把账本锚点重置到「现在」并立即重排，这里收到 refresh 后重读，
 * 时间就会跟着更新。15s 节拍只更新「还有 N 分钟」和跨天文案。
 *
 * 返回的 `clock` 给主卡的「下一杯」浮标与遥测格用（HH:mm），`line` 给提醒
 * 配置卡底部那行状态文案用（暂停时带「恢复」行内按钮、电脑提醒时带升级链接）。
 */
function useNextReminder({
  goalReached,
  goal,
  todayTotal,
  onOpenPro,
}: {
  goalReached: boolean;
  goal: number;
  todayTotal: number;
  /** 只在未解锁时传入：电脑负责提醒时顺带解释接力规则。 */
  onOpenPro?: () => void;
}): { clock: string | null; line: ReactNode } {
  const { t, locale } = useI18n();
  const { alert, general, hydrated, patchGeneral, scheduleRevision } =
    useMobileConfig();
  const { isTauri } = usePlatform();
  const [nextAt, setNextAt] = useState<number | null | undefined>(undefined);
  // idle = 首次读取中；unavailable = 没有原生命令（桌面预览），退回纯函数推算。
  const [nativeState, setNativeState] = useState<
    "idle" | "ready" | "unavailable"
  >("idle");
  const [now, setNow] = useState(() => Date.now());
  /** 同步开启且主设备在电脑上时，本机被抑制，只负责把对端承诺的时间显示出来。 */
  const [peerReminderAt, setPeerReminderAt] = useState<number | null>(null);
  /** 对端（电脑）已经失联：它承诺的时间冻结了，展示那个时间只会误导。 */
  const [peerOffline, setPeerOffline] = useState(false);

  // 只订阅同步状态，不在这里初始化：没开同步的用户不该为首屏付 Firebase 的体积。
  useEffect(() => {
    const unsubscribe = proModule.subscribe((state) => {
      const peer = state.devices.find((device) => !device.isSelf);
      const peerOwns = Boolean(state.paired && !state.isPrimary);
      // 归属按「不可达」判定（18 分钟），不是按「失联」（45 分钟）：
      // 电脑 App 一旦被杀，它的存在会冻结在最后一次心跳上，用失联阈值
      // 会让手机一直显示那个永远不会到来的时间。归属会在下一次重算时
      // 交回本机，这里先把冻结的时间收起来。
      const reachable =
        Boolean(peer && peer.lastSeen > 0) &&
        proModule.nowMs() - (peer?.lastSeen ?? 0) <= PRO_UNREACHABLE_AFTER_MS;
      setPeerOffline(peerOwns && !reachable);
      setPeerReminderAt(peerOwns && reachable ? state.nextReminderAt ?? 0 : null);
    });
    return unsubscribe;
  }, []);

  const load = useCallback(() => {
    if (!isTauri) {
      setNativeState("unavailable");
      return;
    }
    invoke<{ nextAt: number }>("get_next_reminder")
      .then((state) => {
        setNextAt(state.nextAt > 0 ? state.nextAt : null);
        // 同步刷新时间基准：重排后 nextAt 变了，若 now 还停在上一拍，
        // 「还有 N 分钟」会按旧基准算出偏大的值（1 分钟档尤其明显）。
        setNow(Date.now());
        setNativeState("ready");
      })
      .catch(() => {
        setNextAt(null);
        setNativeState("unavailable");
      });
  }, [isTauri]);

  // 配置变更后要等原生重排完成（scheduleRevision 递增）再读，避免读到旧值。
  // 音效、系统通知、全屏、外观等不改变节奏的开关不会递增它。
  useEffect(() => {
    load();
  }, [load, scheduleRevision]);

  // 记录/撤销、通知记水、全屏提醒结束都会广播 refresh。
  useEffect(() => onRefresh(load), [load]);

  // 记水的 Receipt 直接带回重锚后的排期：先落地它，再等 refresh 的读取结果，
  // 两者一致时不闪；读取慢一拍时也不会显示成「上次提醒 + gap」的旧值。
  useEffect(
    () =>
      onNextReminder((nextAt) => {
        setNextAt(nextAt);
        setNativeState("ready");
        setNow(Date.now());
      }),
    []
  );

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 15_000);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      setNow(Date.now());
      load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [load]);

  const clockOf = (ms: number) =>
    formatTimeLabel(new Date(ms).toISOString(), "--", locale);

  if (!hydrated) {
    return { clock: null, line: t("mobile.today.next.loadingSettings") };
  }
  if (isPauseActive(general)) {
    // 限时暂停要把「什么时候回来提醒」写出来，否则用户只看到「已暂停」，
    // 分不清是两小时后自动恢复还是自己关掉了忘了开。恢复入口就放在同一行，
    // 这是首页唯一能看到暂停状态的地方，让用户不必再找设置。
    const until = general.pausedUntil ?? 0;
    const resumeAt = until > now ? clockOf(until) : "";
    return {
      clock: null,
      line: (
        <>
          {resumeAt
            ? t("mobile.today.next.pausedUntil", { time: resumeAt })
            : t("mobile.today.next.paused")}
          <button
            type="button"
            onClick={() => patchGeneral({ isPaused: false, pausedUntil: 0 })}
            className="ml-1 font-medium text-foreground underline underline-offset-2"
          >
            {t("mobile.today.next.resume")}
          </button>
        </>
      ),
    };
  }
  if (goalReached) {
    return { clock: null, line: t("mobile.today.next.goalReached") };
  }
  // 电脑负责时本机不排期，直接说明归属；否则用户只看到「预计下一杯」却收不到提醒。
  if (peerReminderAt !== null) {
    const time = peerReminderAt > now ? clockOf(peerReminderAt) : "";
    return {
      clock: time || null,
      line: (
        <>
          {time
            ? t("mobile.today.next.byDesktop", { time })
            : t("mobile.today.next.byDesktopNoTime")}
          {onOpenPro && (
            <button
              type="button"
              onClick={onOpenPro}
              className="ml-1.5 font-medium text-primary underline underline-offset-2"
            >
              {t("pro.relay.open")}
            </button>
          )}
        </>
      ),
    };
  }

  // 电脑已经失联：它承诺的时间不会再兑现，提醒归属即将交回本机。
  // 显示那个冻结的旧时间只会让用户盯着一个永远不来的提醒。
  if (peerOffline) {
    return { clock: null, line: t("mobile.today.next.peerOffline") };
  }

  let text: string;
  let clock: string | null = null;
  let description: NextReminderText | null = null;
  if (isTauri && nativeState === "ready") {
    if (nextAt === null || nextAt === undefined) {
      text = t("mobile.today.next.none");
    } else {
      clock = clockOf(nextAt);
      description = describeNextAt(nextAt, now);
      text = nextReminderText(description, t);
    }
  } else if (isTauri && nativeState === "idle") {
    text = t("mobile.today.next.loadingTime");
  } else {
    // 桌面浏览器预览 / 原生命令不可用：退回同一套纯函数推算。
    const result = findNextReminder(
      {
        gap: alert.gap,
        weekdays: alert.weekdays,
        timeStart: alert.timeStart,
        timeEnd: alert.timeEnd,
        quietEnabled: general.quietEnabled,
        quietStart: general.quietStart,
        quietEnd: general.quietEnd,
        isPaused: isPauseActive(general),
        goal,
        todayTotal,
      },
      new Date(now)
    );
    if (result.kind === "time") {
      clock = clockOf(result.date.getTime());
      description = describeNextAt(result.date.getTime(), now);
      text = nextReminderText(description, t);
    } else {
      text = t("mobile.today.next.none");
    }
  }

  // 勿扰生效时段内给状态解释；暂停 / 达标 / 对端负责各有更优先的文案，
  // 都已在上面提前返回，这里只会覆盖「下一次正常排期」的分支。
  const quietResume = quietResumeAt(general, new Date(now));
  if (quietResume) {
    text = quietReminderText(description, t);
  }

  return { clock, line: text };
}

export function TodayTab({
  pour,
  onPourDone,
  onOpenTab,
  parallaxStyle,
  subpageOpen,
}: {
  /** 灵动岛 / 锁屏卡片刚记的这一杯：非空时播一段水流注入圆环的动画。 */
  pour?: number | null;
  onPourDone?: () => void;
  /** 提醒配置卡的 EDIT 用它跳到「提醒」tab。 */
  onOpenTab?: (tab: MobileTabId) => void;
  /** 由 mobile-app 传入：徽章墙 / 同步等全屏子页推入时，今日页内容同步左移压暗。 */
  parallaxStyle: CSSProperties;
  /** 子页开合状态，供包裹层对底层内容加 aria-hidden。 */
  subpageOpen: boolean;
}) {
  const { t, locale } = useI18n();
  // iOS 的明细行是左滑露出撤销键、点击直接生效（无二次确认），
  // 文案要和 Android / 桌面的行内按钮 + 二次确认区分开。
  const { isIOS } = usePlatform();
  const detailsDescriptionKey = isIOS
    ? "mobile.today.details.descriptionIOS"
    : "mobile.today.details.description";
  const remoteDeviceLabel = useRemoteDeviceLabel();
  const { today, goal, error, streak, remoteAmount } = useDrinkData(7);
  const lastStreak = useRef<number | null>(null);
  const [proOpen, setProOpen] = useState(false);
  const { entitlement, loading: entitlementLoading, uncertain } =
    useEntitlement();
  // 只有未解锁时才在「下一杯由电脑提醒」后挂轻链接；已购用户不该看到推销。
  const showRelayLink =
    !entitlementLoading && !uncertain && !isProUnlocked(entitlement);
  const { alert, hydrated, patchAlert } = useMobileConfig();
  const { profile } = useGrowthProfile();
  useGrowthCelebrations(profile);
  const quickAmounts = alert.quickAmounts;
  const [confirmUndo, setConfirmUndo] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const [goalCelebration, setGoalCelebration] =
    useState<GoalCelebrationState | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // 「其他饮品」抽屉：类型 + 杯量一次选完，快捷卡本身仍是一键记水。
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherType, setOtherType] = useState<DrinkType>(DEFAULT_DRINK_TYPE);
  const [otherSaving, setOtherSaving] = useState(false);
  // 自定义杯量：editIdx 是被编辑的卡片槽位，draft 是抽屉里的草稿值。
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [draftAmount, setDraftAmount] = useState(0);
  // 长按进行中的卡片：展示缩放 + 进度条，超时或位移过大即取消。
  const [holdingIdx, setHoldingIdx] = useState<number | null>(null);
  // 引导：卡片角上的气泡 + 首次记录后的 toast，各提示一次。
  const [cupHint, setCupHint] = useState({ bubble: false, toastPending: false });
  const editOpen = editIdx !== null;
  // Android 返回键先关今日明细弹层，而不是退到桌面。
  useBackToClose(detailsOpen, () => setDetailsOpen(false));
  useBackToClose(editOpen, () => setEditIdx(null));
  useBackToClose(otherOpen, () => setOtherOpen(false));
  const busy = useRef(false);
  const celebrationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const celebrationToken = useRef(0);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStart = useRef({ x: 0, y: 0 });
  // 长按触发后抬起手指会再派发一次 click，用它抑制那一次「误记录」。
  const longPressFired = useRef(false);

  useEffect(() => {
    try {
      const customized =
        localStorage.getItem(CUP_HINT_CUSTOMIZED_KEY) === "1";
      const dismissed =
        localStorage.getItem(CUP_HINT_BUBBLE_KEY) === "1";
      const toastShown =
        localStorage.getItem(CUP_HINT_TOAST_KEY) === "1";
      setCupHint({
        bubble: !customized && !dismissed,
        toastPending: !customized && !toastShown,
      });
    } catch {
      // localStorage 不可用（隐私模式等）时静默放弃引导。
    }
  }, []);

  useEffect(
    () => () => {
      if (celebrationTimer.current) clearTimeout(celebrationTimer.current);
      if (holdTimer.current) clearTimeout(holdTimer.current);
    },
    []
  );

  // 连续达标里程碑只庆祝一次：Rust 返回未 ack 的 milestone 时弹提示并写回。
  // 断连（current 归 0）时重置记录，重新连到 7 天可以再次庆祝。
  useEffect(() => {
    if (!streak) return;
    if (streak.current === 0) {
      if (lastStreak.current !== 0) void ackStreak(0);
    } else if (streak.milestone > 0) {
      toast.success(t("streak.milestone", { days: streak.milestone }));
      void ackStreak(streak.milestone);
    }
    lastStreak.current = streak.current;
  }, [streak, t]);

  /** 让被点的那张卡片就地播放水位上涨 + ✓，连续记录时靠 token 重播动画。 */
  function celebrate(amount: number) {
    celebrationToken.current += 1;
    setCelebration({ amount, token: celebrationToken.current });
    if (celebrationTimer.current) clearTimeout(celebrationTimer.current);
    celebrationTimer.current = setTimeout(() => {
      setCelebration(null);
      celebrationTimer.current = null;
    }, CELEBRATE_MS);
  }

  /**
   * 刚好喝到目标时整屏庆祝。
   *
   * 只在「这一笔让今天首次达标」时弹：幂等重复点击（added=false）和达标后的
   * 续杯（wasReached）都不再重复打扰。连续天数以原生为准（含补签），
   * 等它回来再显示，避免读到上一笔的旧值。
   */
  function celebrateGoal(total: number, wasReached: boolean, added: boolean) {
    if (!added || wasReached) return;
    haptic("success", [12, 40, 12]);
    void getStreak().then((info) => {
      setGoalCelebration({
        total,
        streakDays: info?.current ?? 0,
        nextDay: info ? info.current + 1 : 0,
      });
    });
  }

  const closeGoalCelebration = useCallback(() => setGoalCelebration(null), []);

  /** 首次成功记录后提示一次「长按可自定义」，之后不再打扰。 */
  function maybeHintAfterRecord() {
    if (!cupHint.toastPending) return;
    setCupHint((state) => ({ ...state, toastPending: false }));
    try {
      localStorage.setItem(CUP_HINT_TOAST_KEY, "1");
    } catch {
      // 忽略：下次启动会再提示一次，可接受。
    }
    toast.message(t("mobile.today.cup.hintBubble"));
  }

  function dismissCupHint() {
    track("cup_hint_dismiss");
    setCupHint((state) => ({ ...state, bubble: false }));
    try {
      localStorage.setItem(CUP_HINT_BUBBLE_KEY, "1");
    } catch {
      // 忽略。
    }
  }

  /** 长按进入编辑：按住 CUP_HOLD_MS 且位移不超限才触发，触发时轻震一下。 */
  function startCupHold(idx: number, event: ReactPointerEvent<HTMLButtonElement>) {
    if (editOpen || busy.current) return;
    holdStart.current = { x: event.clientX, y: event.clientY };
    longPressFired.current = false;
    setHoldingIdx(idx);
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      longPressFired.current = true;
      setHoldingIdx(null);
      haptic("medium", 10);
      setDraftAmount(quickAmounts[idx]);
      setEditIdx(idx);
      track("drink_dialog_open");
    }, CUP_HOLD_MS);
  }

  /** 取消长按；手指移远、提前抬起、移出卡片都走这里，不影响正常点击。 */
  function cancelCupHold() {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
    setHoldingIdx(null);
  }

  function onCardPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!holdTimer.current) return;
    const { x, y } = holdStart.current;
    if (
      Math.abs(event.clientX - x) > CUP_MOVE_TOLERANCE_PX ||
      Math.abs(event.clientY - y) > CUP_MOVE_TOLERANCE_PX
    ) {
      cancelCupHold();
    }
  }

  function onCardClick(amount: number) {
    // 长按结束后的那次 click 不记录，避免「改个杯量却多记了一笔」。
    if (longPressFired.current) {
      longPressFired.current = false;
      return;
    }
    void submit(amount);
  }

  function saveCupAmount(amount: number) {
    if (editIdx === null) return;
    const next = [...quickAmounts];
    next[editIdx] = amount;
    setCupHint((state) => ({ ...state, bubble: false, toastPending: false }));
    try {
      localStorage.setItem(CUP_HINT_CUSTOMIZED_KEY, "1");
    } catch {
      // 忽略。
    }
    // 杯量属非节奏配置：写盘 + 同步原生快照（saveConfig），不重排闹钟。
    patchAlert({ quickAmounts: next });
    toast.success(t("mobile.today.cup.updated", { amount }));
    setEditIdx(null);
  }
  const pending = useRef<{ amount: number; requestId: string } | null>(null);
  const lastQuick = useRef<{ amount: number; requestId: string; expiresAt: number } | null>(
    null
  );

  const goalValue = goal || today.goal;
  const goalReached = goalValue > 0 && today.total >= goalValue;
  const nextReminder = useNextReminder({
    goalReached,
    goal: goalValue,
    todayTotal: today.total,
    onOpenPro: showRelayLink ? () => setProOpen(true) : undefined,
  });
  // 展示全部合法间隔选项（与「提醒」页的间隔一致），不再按当前值临时截成三枚：
  // 否则选中 30 之后 10 / 20 会从列表里消失，用户没法再切回去。
  const loadoutGaps = GAP_OPTIONS;
  const pace = hydrated
    ? dayPace({
        now: new Date(),
        timeStart: alert.timeStart,
        timeEnd: alert.timeEnd,
        weekdays: alert.weekdays,
        total: today.total,
        goal: goalValue,
      })
    : null;
  const paceLabel =
    pace === "done"
      ? t("mobile.today.pace.done")
      : pace === "onTrack"
        ? t("mobile.today.pace.onTrack")
        : pace === "behind"
          ? t("mobile.today.pace.behind")
          : "—";
  const percent =
    goalValue > 0 ? Math.round(Math.min(today.total / goalValue, 1) * 100) : 0;
  const moodLabel = `${percent}%${pace ? ` · ${paceLabel}` : ""}`;
  // 新→旧的展示顺序；原始 entries 顺序保持不动，避免影响其它消费方。
  const latestEntries = [...today.entries].reverse();

  async function submit(amount: number) {
    // `busy` is a ref: repeated taps are dropped without disabling (and hence
    // dimming) all four cards, which was the visible "flash" on every record.
    if (busy.current) return;
    busy.current = true;
    try {
      // 失败重试沿用 pending 的 id；正常连点则在同一金额的冷却窗内复用 id，
      // 让 Rust 侧 requestId 幂等去重，避免本地 store 写入太快而记成两笔。
      let draft = pending.current;
      if (!draft) {
        const now = Date.now();
        const last = lastQuick.current;
        if (last && last.amount === amount && now < last.expiresAt) {
          draft = { amount, requestId: last.requestId };
        } else {
          draft = { amount, requestId: crypto.randomUUID() };
          lastQuick.current = {
            amount,
            requestId: draft.requestId,
            expiresAt: now + QUICK_DEDUPE_MS,
          };
        }
      }
      pending.current = draft;
      // 这一笔之前的达标状态：只有「刚好喝到目标」才庆祝，续杯不重复弹。
      const wasReached = goalReached;
      const receipt = await invoke<DrinkReceipt>("record_drink", {
        amount: draft.amount,
        requestId: draft.requestId,
        drinkType: "water",
      });
      pending.current = null;
      // 成功不弹提示：卡片动画、进度环和「今日明细」已经反馈了结果。
      // 失败才需要 toast（见 catch），避免整页唯一的反馈渠道被噪声占用。
      // 仅真正新增时播放就地庆祝；幂等命中的重复点击不重复播放动画。
      if (receipt.added) {
        celebrate(draft.amount);
        maybeHintAfterRecord();
        // 原生重锚后把新排期随 Receipt 带回，立刻刷新「预计下一杯」，
        // 不等 emitRefresh 触发的那次往返读取。
        if (receipt.nextAt) emitNextReminder(receipt.nextAt);
      }
      trackDrinkRecorded(receipt, draft.amount, "manual_today");
      if (receipt.goalReached) {
        // 整屏庆祝取代 toast：同一件事只留一种反馈。
        celebrateGoal(receipt.total, wasReached, receipt.added);
        // 只在真正达标的那一笔发系统通知；幂等重复点击 receipt.added 为 false，
        // 原生侧另有「今天已播报」去重，两处都拦一遍才不会被连点骗出两条。
        if (receipt.added) void notifyGoalReached(receipt.total, receipt.goal);
      }
      // Broadcast, not local reload: the Data tab stays mounted now and must
      // refresh its statistics too.
      emitRefresh();
    } catch (failure) {
      console.error("记录饮水失败", failure);
      toast.error(t("mobile.today.saveUnconfirmed"));
    } finally {
      busy.current = false;
    }
  }

  /** 「其他饮品」抽屉里的一次性记录：按所选类型与杯量直接落库。 */
  async function recordOther(amount: number) {
    if (busy.current || otherSaving) return;
    busy.current = true;
    setOtherSaving(true);
    try {
      const wasReached = goalReached;
      const receipt = await invoke<DrinkReceipt>("record_drink", {
        amount,
        requestId: crypto.randomUUID(),
        drinkType: otherType,
      });
      trackDrinkRecorded(receipt, amount, "manual_today");
      if (receipt.added && receipt.nextAt) emitNextReminder(receipt.nextAt);
      if (receipt.goalReached) {
        celebrateGoal(receipt.total, wasReached, receipt.added);
        if (receipt.added) void notifyGoalReached(receipt.total, receipt.goal);
      } else {
        toast.success(
          t("mobile.today.otherDrink.recorded", {
            amount,
            type: t(DRINK_TYPE_LABEL_KEYS[otherType]),
          })
        );
      }
      setOtherOpen(false);
      emitRefresh();
    } catch (failure) {
      console.error("记录饮品失败", failure);
      toast.error(t("mobile.today.saveUnconfirmed"));
    } finally {
      busy.current = false;
      setOtherSaving(false);
    }
  }

  async function undo(requestId: string) {
    if (busy.current) return;
    busy.current = true;
    try {
      await invoke("undo_drink", {
        date: getLocalDateKey(new Date()),
        requestId,
      });
      track("drink_undo", { result: "success", surface: "today" });
      setConfirmUndo(null);
      setCelebration(null);
      toast.success(t("mobile.today.undoSuccess"));
      emitRefresh();
    } catch (failure) {
      track("drink_undo", { result: "failed", surface: "today" });
      console.error("撤销失败", failure);
      toast.error(t("mobile.today.undoFailed"));
    } finally {
      busy.current = false;
    }
  }

  return (
    <>
      {/* 与「我的」「数据」页的二级页共用同一条视差：子页推入时底层内容
          一起左移压暗。弹层（Sheet / 庆祝 / Pro 介绍）必须留在包裹层外，
          祖先有 transform 时 fixed 定位会变成相对包裹层、不再贴视口。 */}
      <div style={parallaxStyle} aria-hidden={subpageOpen}>
      <NotificationNudge />
      <WidgetGuideNudge />
      <LiveActivityNudge hasDrinkToday={today.total > 0} />
      {/* 灵动岛 / 锁屏卡片杯量的注水动画：portal 到 body，不遮页面。 */}
      {pour != null && (
        <WaterPourOverlay
          amount={pour}
          onDone={() => onPourDone?.()}
        />
      )}
      {/* 补签入口：本月还有卡、且最近 3 天确有缺口时才出现（组件内部自判）。 */}
      <StreakProtectCard />

      <div className="c-glass c-hero mb-3 mt-1">
        <div className="c-ring-wrap">
          <ProgressRing
            total={today.total}
            goal={goalValue}
            pourDelayMs={pour != null ? 1050 : 0}
            mood={moodLabel}
          />
          {today.entries.length > 0 && (
            <span className="c-float left">
              <Droplet className="text-sky-500" aria-hidden="true" />
              {t("mobile.today.ring.cups", { count: today.entries.length })}
            </span>
          )}
        </div>
        <div className="c-chips">
          <div className="c-chip">
            <span>{t("mobile.today.chip.remaining")}</span>
            <b
              className={goalReached ? "g" : undefined}
            >
              {goalReached ? "0 ml" : `${Math.max(goalValue - today.total, 0)} ml`}
            </b>
          </div>
          <div className="c-chip">
            <span>{t("mobile.today.chip.next")}</span>
            <b className={nextReminder.clock ? "p" : undefined}>
              {nextReminder.clock ?? "—"}
            </b>
          </div>
          <div className="c-chip">
            <span>{t("mobile.today.chip.pace")}</span>
            <b className={pace === "onTrack" || pace === "done" ? "g" : undefined}>
              {paceLabel}
            </b>
          </div>
        </div>
      </div>

      {remoteAmount > 0 && (
        // 对端水量标签兼作同步入口：点一下去「我的 · 多端同步」，
        // 设备名与同步卡列表同一套口径，不再显示笼统的「另一台设备」。
        <div className="mb-2 text-center">
          <button
            type="button"
            onClick={emitOpenSync}
            aria-label={t("mobile.today.remoteAmount", {
              amount: remoteAmount,
              device: remoteDeviceLabel,
            })}
            className="inline-flex max-w-full items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground active:scale-[0.98]"
          >
            <span className="truncate">
              {t("mobile.today.remoteAmount", {
                amount: remoteAmount,
                device: remoteDeviceLabel,
              })}
            </span>
            <ChevronRight className="h-3 w-3 shrink-0 opacity-60" aria-hidden />
          </button>
        </div>
      )}

      <div className="c-sec">
        <h4>{t("mobile.today.quick.title")}</h4>
        <span>{t("mobile.today.quick.hint")}</span>
      </div>
      <div className="relative mb-3">
        {cupHint.bubble && (
          <div className="absolute -top-3 right-2 z-10 flex items-center gap-1.5 rounded-full border border-white/80 bg-white/90 py-1.5 pl-3 pr-2 shadow-md backdrop-blur dark:border-white/10 dark:bg-slate-900/90">
            <span className="text-[11px] leading-none text-muted-foreground">
              {t("mobile.today.cup.hintBubble")}
            </span>
            <button
              type="button"
              onClick={dismissCupHint}
              aria-label={t("mobile.today.cup.hintBubbleDismiss")}
              className="flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground/60 transition-colors hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
        <div className="c-quick">
          {quickAmounts.map((amount, idx) => {
            const hintKey = cupHintKey(amount);
            const celebrating = celebration?.amount === amount ? celebration : null;
            const holding = holdingIdx === idx;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onCardClick(amount)}
                onPointerDown={(event) => startCupHold(idx, event)}
                onPointerMove={onCardPointerMove}
                onPointerUp={cancelCupHold}
                onPointerLeave={cancelCupHold}
                onContextMenu={(event) => event.preventDefault()}
                aria-label={t("mobile.today.record.aria", { amount })}
                className={cn(
                  "c-card",
                  `k${(idx % 4) + 1}`,
                  celebrating && "is-active",
                  holding && "is-holding"
                )}
              >
                {/* 长按进度条：按住期间匀速充满，充满即进入编辑（时长跟随 CUP_HOLD_MS）。 */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute inset-x-0 bottom-0 h-0.5 origin-left bg-sky-400 ease-linear",
                    holding ? "scale-x-100" : "scale-x-0"
                  )}
                  style={{
                    transitionDuration: holding ? `${CUP_HOLD_MS}ms` : "0ms",
                  }}
                />
                {celebrating && (
                  <span
                    key={`wave-${celebrating.token}`}
                    aria-hidden="true"
                    className="drink-wave pointer-events-none absolute inset-0 bg-gradient-to-t from-sky-500/30 via-sky-400/15 to-transparent"
                  />
                )}
                {celebrating ? (
                  <span
                    key={`done-${celebrating.token}`}
                    className="drink-done absolute inset-0 flex flex-col items-center justify-center"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <Check className="h-5 w-5" strokeWidth={2.6} />
                    </span>
                    <span className="mt-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      {t("mobile.today.record.done", { amount })}
                    </span>
                  </span>
                ) : (
                  <>
                    <LiquidCup amount={amount} />
                    <span className="c-cinfo">
                      <b>
                        +{amount}
                        <small>ml</small>
                      </b>
                      <span>{t(hintKey)}</span>
                    </span>
                    <Plus className="relative h-4 w-4 shrink-0 text-muted-foreground/40" />
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        className="c-ghost-btn mb-3"
        onClick={() => {
          setOtherType(DEFAULT_DRINK_TYPE);
          setOtherOpen(true);
          track("drink_dialog_open");
        }}
      >
        <CupSoda className="h-4 w-4" aria-hidden />
        {t("mobile.today.otherDrink.open")}
      </button>

      {hydrated ? (
        <div className="c-glass c-loadout mb-3">
          <div className="c-lo-head">
            <span>{t("mobile.today.loadout.title")}</span>
            {onOpenTab && (
              <button type="button" onClick={() => onOpenTab("reminder")}>
                {t("mobile.today.loadout.edit")}
              </button>
            )}
          </div>
          <div className="c-pills">
            {loadoutGaps.map((gap) => (
              <button
                key={gap}
                type="button"
                aria-pressed={alert.gap === gap}
                onClick={() => {
                  if (alert.gap !== gap) {
                    haptic("selection");
                    patchAlert({ gap });
                    toast.success(
                      t("mobile.today.loadout.gapChanged", { minutes: gap })
                    );
                  }
                }}
                className={cn("c-pill", alert.gap === gap && "on")}
              >
                {gap} {t("mobile.reminder.gap.unit")}
              </button>
            ))}
          </div>
          <div className="c-track" aria-hidden="true">
            <div className="c-track-line" />
            <span className="c-track-dot d1" />
            <span className="c-track-dot d2" />
            <span className="c-track-dot d3" />
          </div>
          <div className="c-track-labels">
            <span>{alert.timeStart}</span>
            <span>{t("mobile.today.loadout.window")}</span>
            <span>{alert.timeEnd}</span>
          </div>
          <p className="c-loadout-note">{nextReminder.line}</p>
        </div>
      ) : (
        <Skeleton className="mb-3 h-[150px] rounded-3xl" />
      )}

      {profile && (
        <div className="mb-3">
          <TodayBadgesRow profile={profile} />
        </div>
      )}

      <section className="c-glass c-details mb-4">
        <h4>{t("mobile.today.details.title")}</h4>
        <p>{t(detailsDescriptionKey)}</p>
        <div className="mt-2">
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {t("mobile.data.error")}
            </p>
          ) : today.entries.length === 0 ? (
            <MobileEmpty
              title={t("mobile.today.details.emptyTitle")}
              description={t("mobile.today.details.emptyDescription")}
            />
          ) : (
            <>
              <TodayDetailList
                entries={latestEntries.slice(0, DETAIL_INLINE_COUNT)}
                confirmUndo={confirmUndo}
                onRequestUndo={setConfirmUndo}
                onCancelUndo={() => setConfirmUndo(null)}
                onUndo={undo}
                t={t}
                locale={locale}
              />
              {latestEntries.length > DETAIL_INLINE_COUNT && (
                <Button
                  variant="ghost"
                  className="mt-1 w-full min-h-10"
                  onClick={() => setDetailsOpen(true)}
                >
                  <ChevronDown className="mr-1 h-3.5 w-3.5" />
                  {t("mobile.today.details.viewAll", { count: latestEntries.length })}
                </Button>
              )}
            </>
          )}
        </div>
      </section>
      </div>

      <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
        <SheetContent side="bottom" className="mx-auto max-h-[80dvh] rounded-t-2xl">
          <div data-sheet-drag aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/40" />
          <SheetHeader className="pr-10">
            <SheetTitle>{t("mobile.today.details.title")}</SheetTitle>
            <SheetDescription>{t(detailsDescriptionKey)}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
            <TodayDetailList
              entries={latestEntries}
              confirmUndo={confirmUndo}
              onRequestUndo={setConfirmUndo}
              onCancelUndo={() => setConfirmUndo(null)}
              onUndo={undo}
              t={t}
              locale={locale}
            />
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={otherOpen} onOpenChange={setOtherOpen}>
        <SheetContent side="bottom" className="mx-auto max-h-[85dvh] rounded-t-2xl">
          <div data-sheet-drag aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/40" />
          <SheetHeader className="pr-10">
            <SheetTitle>{t("mobile.today.otherDrink.title")}</SheetTitle>
            <SheetDescription>{t("mobile.today.otherDrink.description")}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
            <DrinkTypePicker
              value={otherType}
              onChange={setOtherType}
              disabled={otherSaving}
            />
            <p className="mb-2 mt-4 text-xs font-medium">
              {t("mobile.today.otherDrink.amountLabel")}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {quickAmounts.map((amount, index) => (
                <Button
                  key={index}
                  variant="outline"
                  className="min-h-11"
                  disabled={otherSaving}
                  onClick={() => void recordOther(amount)}
                >
                  +{amount}ml
                </Button>
              ))}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet
        open={editOpen}
        onOpenChange={(open) => {
          if (!open) setEditIdx(null);
        }}
      >
        <SheetContent side="bottom" className="mx-auto rounded-t-2xl">
          <div data-sheet-drag aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/40" />
          <SheetHeader className="pr-10">
            <SheetTitle>{t("mobile.today.cup.editTitle")}</SheetTitle>
            <SheetDescription>{t("mobile.today.cup.range")}</SheetDescription>
          </SheetHeader>
          {editIdx !== null && (
            <CupAmountEditor
              key={editIdx}
              initialAmount={draftAmount}
              onSave={saveCupAmount}
              onCancel={() => setEditIdx(null)}
              t={t}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* 达标整屏庆祝：盖住整页，点任意位置或 2.6 秒后自动收起。 */}
      {goalCelebration && (
        <GoalCelebration
          total={goalCelebration.total}
          streakDays={goalCelebration.streakDays}
          nextDay={goalCelebration.nextDay}
          onClose={closeGoalCelebration}
        />
      )}
      <ProIntroSheet
        open={proOpen}
        onClose={() => setProOpen(false)}
        entry="today_relay"
      />
    </>
  );
}

/**
 * 刻度层：拖动时只改 transform，不重建刻度节点。
 * 每 100ml 一根长刻度，其余为短刻度。
 */
const CupScale = memo(function CupScale({
  offset,
  animate,
}: {
  offset: number;
  animate: boolean;
}) {
  return (
    <div
      aria-hidden
      className="absolute inset-y-0 left-0 flex items-end will-change-transform"
      style={{
        transform: `translateX(${offset}px)`,
        transition: animate
          ? "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)"
          : "none",
      }}
    >
      {CUP_SCALE_VALUES.map((value) => (
        <div
          key={value}
          className="flex shrink-0 items-end justify-center"
          style={{ width: CUP_TICK_GAP }}
        >
          <span
            className={cn(
              "w-px rounded-full",
              value % 100 === 0 ? "h-5 bg-muted-foreground/40" : "h-3 bg-border"
            )}
          />
        </div>
      ))}
    </div>
  );
});

/**
 * 自定义杯量的编辑面板：中间固定指针，左右拖动刻度尺改数值，松手吸附到 10ml。
 * 拖动状态完全封装在这里，避免每次 pointermove 都重渲染整个今日页。
 */
function CupAmountEditor({
  initialAmount,
  onSave,
  onCancel,
  t,
}: {
  initialAmount: number;
  onSave: (amount: number) => void;
  onCancel: () => void;
  t: Translate;
}) {
  const [pos, setPos] = useState(() => amountToTick(initialAmount));
  const [width, setWidth] = useState(0);
  // 松手/点档位时开启过渡，让刻度回弹到整数格；拖动过程中必须关闭，否则跟手会滞后。
  const [snapping, setSnapping] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startX: number; startPos: number } | null>(null);
  const snapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const maxPos = CUP_SCALE_VALUES.length - 1;
  const amount = clampAmount(
    MIN_QUICK_AMOUNT + Math.round(pos) * STEP_QUICK_AMOUNT
  );

  useEffect(() => {
    const node = trackRef.current;
    if (!node) return;
    const sync = () => setWidth(node.clientWidth);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(
    () => () => {
      if (snapTimer.current) clearTimeout(snapTimer.current);
    },
    []
  );

  function animateTo(next: number | ((current: number) => number)) {
    setSnapping(true);
    setPos(next);
    if (snapTimer.current) clearTimeout(snapTimer.current);
    snapTimer.current = setTimeout(() => {
      setSnapping(false);
      snapTimer.current = null;
    }, 180);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    drag.current = { startX: event.clientX, startPos: pos };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSnapping(false);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state) return;
    // 手指右移露出左边更小的刻度，因此索引反向变化。
    const delta = (event.clientX - state.startX) / CUP_TICK_GAP;
    setPos(Math.min(maxPos, Math.max(0, state.startPos - delta)));
  }

  function onPointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    animateTo((current) => Math.round(current));
    haptic("light", 8);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step =
      event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (step === 0) return;
    event.preventDefault();
    animateTo((current) =>
      Math.min(maxPos, Math.max(0, Math.round(current) + step))
    );
  }

  const offset = width / 2 - (pos * CUP_TICK_GAP + CUP_TICK_GAP / 2);
  // 指针两侧各 50ml 的刻度标签，跟着当前值走；越界的一侧留空。
  const labels = [-5, 0, 5].map((step) => {
    const value = amount + step * STEP_QUICK_AMOUNT;
    return value < MIN_QUICK_AMOUNT || value > MAX_QUICK_AMOUNT ? null : value;
  });

  return (
    <div className="px-4 pb-6">
      <div className="flex flex-col items-center">
        <p className="text-4xl leading-none font-semibold tracking-tight tabular-nums">
          {amount}
          <span className="ml-1 text-xs font-medium text-muted-foreground">
            ml
          </span>
        </p>
        <p className="mt-1.5 text-xs text-muted-foreground">
          {t(cupHintKey(amount))}
        </p>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={t("mobile.today.cup.editTitle")}
        aria-valuemin={MIN_QUICK_AMOUNT}
        aria-valuemax={MAX_QUICK_AMOUNT}
        aria-valuenow={amount}
        aria-valuetext={`${amount} ml`}
        className="relative mt-5 h-12 touch-none overflow-hidden select-none focus-visible:outline-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
      >
        {width > 0 && <CupScale offset={offset} animate={snapping} />}
        <span
          aria-hidden
          className="pointer-events-none absolute top-0 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-primary"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute top-0 left-1/2 h-8 w-0.5 -translate-x-1/2 rounded-full bg-primary"
        />
      </div>

      <div className="mt-1 grid grid-cols-3 px-1 text-[11px] tabular-nums text-muted-foreground">
        <span className="text-left">{labels[0]}</span>
        <span className="text-center font-medium text-foreground">
          {labels[1]}
        </span>
        <span className="text-right">{labels[2]}</span>
      </div>

      <div className="mt-5 flex gap-2">
        <Button variant="ghost" className="min-h-11 flex-1" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button className="min-h-11 flex-1" onClick={() => onSave(amount)}>
          {t("mobile.today.cup.save")}
        </Button>
      </div>
    </div>
  );
}

function LiquidCup({ amount }: { amount: number }) {
  // clipPath 的 id 要全局唯一，一张页面里可能有四只杯子同时挂载。
  const clipId = `cup-${useId().replace(/:/g, "")}`;
  const fillRatio = Math.max(0.22, Math.min(amount / 600, 0.84));
  // 杯内底约 y=37，满杯液面约 y=10.5。
  const top = 36.5 - fillRatio * 26.5;
  const cupBody = "M5 8h24l-3 26a4 4 0 0 1-4 3.5H12a4 4 0 0 1-4-3.5L5 8z";
  return (
    <svg viewBox="0 0 34 42" className="c-cup" aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <path d={cupBody} />
        </clipPath>
      </defs>
      <path className="cup-body" d={cupBody} />
      <g clipPath={`url(#${clipId})`}>
        <rect className="cup-liquid" x="0" y={top} width="34" height={44 - top} />
      </g>
      <path className="cup-rim" d="M3 8h28" />
    </svg>
  );
}

/** 左滑露出的操作区宽度。 */
const SWIPE_ACTION_WIDTH = 88;

/**
 * iOS 明细行的左滑撤销。
 *
 * 系统列表的左滑是「整行跟手左移、右侧露出一个破坏性操作」。撤销一条记录在
 * Android 上走二次确认，这里不改 Android 的流程，只在 iOS 上换成左滑直接撤销：
 * 撤销失败会 toast，记录本身也能重新补记。
 */
function SwipeUndoRow({
  children,
  label,
  actionLabel,
  onUndo,
}: {
  children: ReactNode;
  /** 读屏器用的完整描述。 */
  label: string;
  /** 露出的按钮文案。 */
  actionLabel: string;
  onUndo: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  /** 本次手势是否发生过拖动：拖动结束会补发一次 click，必须吞掉。 */
  const moved = useRef(false);
  const gesture = useRef<{
    startX: number;
    startY: number;
    base: number;
    /** 最近一次跟手位移，松手判定用它而不是渲染时的 state。 */
    latest: number;
  } | null>(null);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    moved.current = false;
    gesture.current = {
      startX: event.clientX,
      startY: event.clientY,
      base: offset,
      latest: offset,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = gesture.current;
    if (!state) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!dragging) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      // 竖向意图更强：交还给页面滚动。
      if (Math.abs(dy) > Math.abs(dx)) {
        gesture.current = null;
        return;
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      moved.current = true;
      setDragging(true);
    }
    // 只允许向左拉开，范围限死在操作区宽度内。
    const next = Math.max(-SWIPE_ACTION_WIDTH, Math.min(0, state.base + dx));
    state.latest = next;
    setOffset(next);
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = gesture.current;
    if (!state) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    gesture.current = null;
    setDragging(false);
    // 越过一半就停在展开位，否则回弹。
    const open = state.latest < -SWIPE_ACTION_WIDTH / 2;
    setOffset(open ? -SWIPE_ACTION_WIDTH : 0);
    if (open && state.base !== -SWIPE_ACTION_WIDTH) haptic("light");
    // 拖动后的 click 会在本次任务里补发，等它过去再解除标记，
    // 否则用户下次点行内想收起时会被误吞一次。
    window.setTimeout(() => {
      moved.current = false;
    }, 0);
  };

  /** 展开状态下点行内任何位置先收起来，避免误触行内控件。 */
  const onClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    // 拖动收尾时浏览器会补发一次 click：它不是点击，直接吞掉。
    if (moved.current) {
      moved.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (offset === 0) return;
    event.preventDefault();
    event.stopPropagation();
    setOffset(0);
  };

  const revealed = offset < 0;
  return (
    <div className="c-swipe-row relative overflow-hidden rounded-xl" data-open={revealed}>
      {/* 撤销键只在拉开时露出：C 皮肤的行是半透明玻璃底，常驻的红色按钮
          会透出来和右侧 ml 数字叠在一起。 */}
      <button
        type="button"
        aria-label={label}
        aria-hidden={!revealed}
        tabIndex={revealed ? 0 : -1}
        onClick={() => {
          setOffset(0);
          onUndo();
        }}
        style={{ visibility: revealed ? "visible" : "hidden" }}
        className="absolute inset-y-0 right-0 flex w-[88px] items-center justify-center bg-destructive text-xs font-medium text-destructive-foreground"
      >
        {actionLabel}
      </button>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={() => {
          if (!gesture.current) return;
          gesture.current = null;
          setDragging(false);
          setOffset(0);
          window.setTimeout(() => {
            moved.current = false;
          }, 0);
        }}
        onClickCapture={onClickCapture}
        style={{
          transform: offset ? `translateX(${offset}px)` : undefined,
          transition: dragging
            ? "none"
            : "transform 240ms cubic-bezier(0.32, 0.72, 0, 1)",
          // 只接管横向手势，纵向仍交给列表滚动。
          touchAction: "pan-y",
        }}
        className="relative flex flex-wrap items-center gap-x-2 gap-y-1 c-detail-row rounded-xl border border-border/60 bg-card px-3 py-2.5 shadow-sm"
      >
        {children}
      </div>
    </div>
  );
}

/** 明细条目列表（新→旧顺序），主页内联与抽屉共用。 */
function TodayDetailList({
  entries,
  confirmUndo,
  onRequestUndo,
  onCancelUndo,
  onUndo,
  t,
  locale,
}: {
  entries: DrinkEntry[];
  confirmUndo: string | null;
  onRequestUndo: (requestId: string) => void;
  onCancelUndo: () => void;
  onUndo: (requestId: string) => void;
  t: Translate;
  locale: ReturnType<typeof useI18n>["locale"];
}) {
  const { isIOS } = usePlatform();
  // 明细里标注对端来源：与同步卡设备列表同一套设备名，
  // 对端还没上报 presence 时共享 hook 会退回「另一台设备」。
  const remoteLabel = useRemoteDeviceLabel();
  return (
    <ul className="space-y-2">
      {entries.map((entry, index) => {
        const Icon = drinkTypeIcon(entry.type);
        // 对端记录只能看：撤销要回到记下它的那台设备。
        const undoable = !entry.remote && Boolean(entry.requestId);
        const body = (
          <>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <Icon className="h-4 w-4 text-primary" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm tabular-nums">
                {formatTimeLabel(entry.timestamp, t("common.details.unknownTime"), locale)}
              </span>
              <span className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground">
                <span className="truncate">
                  {t(DRINK_TYPE_LABEL_KEYS[entry.type])}
                </span>
                {entry.remote && (
                  <>
                    <span aria-hidden className="shrink-0 opacity-60">·</span>
                    <span className="truncate">{remoteLabel}</span>
                  </>
                )}
              </span>
            </span>
            <span className="text-sm font-semibold tabular-nums text-primary">
              {entry.amount} ml
            </span>
            {/* iOS 用左滑撤销替代行内按钮：按钮会占掉一行宽度，也和系统列表
                的操作方式不一致。Android / 桌面保持原来的二次确认按钮。 */}
            {!isIOS &&
              undoable &&
              (confirmUndo === entry.requestId ? (
                <span className="flex w-full items-center justify-end gap-1 pt-1">
                  <span className="mr-auto text-xs text-muted-foreground">
                    {t("common.details.confirmUndo")}
                  </span>
                  <Button
                    size="sm"
                    variant="destructive"
                    className="min-h-9"
                    onClick={() => onUndo(entry.requestId!)}
                  >
                    {t("common.details.confirm")}
                  </Button>
                  <Button size="sm" variant="ghost" className="min-h-9" onClick={onCancelUndo}>
                    {t("common.cancel")}
                  </Button>
                </span>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t("mobile.today.details.undoAria")}
                  className="h-9 w-9 p-0"
                  onClick={() => onRequestUndo(entry.requestId!)}
                >
                  <Undo2 className="h-4 w-4" />
                </Button>
              ))}
          </>
        );
        return (
          <li key={entry.requestId ?? `${entry.timestamp}-${index}`}>
            {isIOS && undoable ? (
              <SwipeUndoRow
                label={t("mobile.today.details.undoAria")}
                actionLabel={t("common.details.undo")}
                onUndo={() => onUndo(entry.requestId!)}
              >
                {body}
              </SwipeUndoRow>
            ) : (
              <div className="c-detail-row flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-border/60 bg-card px-3 py-2.5 shadow-sm">
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
