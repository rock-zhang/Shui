"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { load } from "@tauri-apps/plugin-store";
import { ArrowRight, Check, Droplets } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { GoalCelebration } from "@/components/goal-celebration";
import { STORE_NAME } from "@/lib/constants";
import { readTodayCache } from "@/cross-device/cache";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import {
  normalizeDrinkDay,
  type DrinkHistoryValue,
  type DrinkReceipt,
} from "@/lib/drink-day";
import { getLocalDateKey } from "@/lib/drink-history";
import {
  DEFAULT_QUICK_AMOUNTS,
  emitNextReminder,
  isDemoPreview,
  normalizeQuickAmounts,
  notifyGoalReached,
} from "@/lib/mobile";
import { amountBucket, progressBucket, track, trackDrinkRecorded } from "@/lib/analytics";
import { haptic } from "@/lib/haptics";
import { getStreak } from "@/lib/streak";
import type { ReminderTrigger } from "./mobile-app";

/** Same 15-layer rainbow backdrop as the desktop reminder, scoped to this card. */
const BACKDROP = [
  "radial-gradient(circle at 60% 90%, #ff7eb3, #0000 10%)",
  "radial-gradient(circle at 20px 20px, #7afcff, #0000 15%)",
  "radial-gradient(circle at 80% 30%, #ffd65f, #0000 12%)",
  "radial-gradient(circle at 40% 20%, #2ecc71, #0000 8%)",
  "radial-gradient(circle at 85% 60%, #ff9966, #0000 14%)",
  "radial-gradient(circle at 30% 70%, #99ccff, #0000 18%)",
  "radial-gradient(circle at 70% 50%, #ff99cc, #0000 16%)",
  "radial-gradient(circle at 15% 25%, #ffcc99, #0000 13%)",
  "radial-gradient(circle at 75% 80%, #99ffcc, #0000 11%)",
  "radial-gradient(circle at 95% 20%, #ff99ff, #0000 17%)",
  "radial-gradient(circle at 50% 40%, #ffff99, #0000 9%)",
  "radial-gradient(circle at 10% 90%, #99ff99, #0000 15%)",
  "radial-gradient(circle at 90% 10%, #ff9999, #0000 12%)",
  "radial-gradient(circle at 45% 60%, #9999ff, #0000 14%)",
  "radial-gradient(circle at 65% 15%, #ffb366, #0000 10%)",
  "rgba(255, 255, 255, 0.8)",
].join(", ");

const TEXT_KEYS: MessageKey[] = [
  "mobile.fullscreen.tip1",
  "mobile.fullscreen.tip2",
  "mobile.fullscreen.tip3",
  "mobile.fullscreen.tip4",
  "mobile.fullscreen.tip5",
  "mobile.fullscreen.tip6",
  "mobile.fullscreen.tip7",
];

const OPTIONS_FALLBACK = DEFAULT_QUICK_AMOUNTS;
/** 全屏提醒自动关闭的秒数。 */
const COUNTDOWN_SECONDS = 30;
/** 入场淡入时长；遮罩透明度与卡片位移共用。 */
const ENTER_MS = 220;
/** 退出淡出时长。卸载定时器必须不小于它，否则动画会被截断出现闪断。 */
const EXIT_MS = 260;
/** 点完杯量后先播完就地反馈，再开始淡出。 */
const FEEDBACK_MS = 350;
type Outcome = "confirmed" | "skipped" | "timedOut";

/**
 * Foreground channel of the dual-channel reminder. The background channel is a
 * native notification with drink actions, which does not need a live WebView.
 * No monitors, no global shortcuts, no multiple windows here.
 */
export function FullscreenReminder({
  session,
  trigger,
  onClose,
}: {
  session: string | null;
  trigger: ReminderTrigger;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const [water, setWater] = useState({ gold: 0, drink: 0 });
  const [options, setOptions] = useState<number[]>([...OPTIONS_FALLBACK]);
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  // 入场动画的起始态：先以透明/下移渲染一帧，再切到终态触发过渡。
  const [entered, setEntered] = useState(false);
  // 已记录的杯量：驱动被点按钮的「水位上涨 + ✓」就地反馈。
  // 存槽位索引而不是金额——快捷档位允许重复，按金额匹配会同时点亮两格。
  const [celebrating, setCelebrating] = useState<{
    index: number;
    token: number;
  } | null>(null);
  // 首次达标时铺满整屏的庆祝，关闭时才真正收尾。
  const [goalCelebration, setGoalCelebration] = useState<{
    total: number;
    streakDays: number;
    nextDay: number;
  } | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  // 存索引而非文案：语言切换后同一条贴士跟着切到对应语言。
  const [textIndex] = useState(() =>
    Math.floor(Math.random() * TEXT_KEYS.length)
  );
  const busy = useRef(false);
  const closed = useRef(false);
  // 全屏提醒是模态层：读屏与键盘焦点只在卡片内循环，不能串到背后的 tab 页。
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true);
  const celebrationToken = useRef(0);
  const openedAt = useRef(Date.now());

  const finish = useCallback(
    async (outcome: Outcome) => {
      if (closed.current) return;
      closed.current = true;
      const displaySeconds = Math.min(
        30,
        Math.max(0, Math.round((Date.now() - openedAt.current) / 1000))
      );
      // 会话结果（确认/跳过/超时）在这里统一上报，预览也带 trigger=preview，
      // 分析时可以按来源过滤掉。
      // 会话结果统一由 reminder_outcome 承载，outcome 参数区分
      // confirmed / skipped / timedOut；不再另发 fullscreen_skip / fullscreen_timeout。
      track("reminder_outcome", {
        outcome,
        display_seconds: displaySeconds,
        trigger,
      });
      // 先播关闭动画，再做原生结算。反过来的话，原生桥接慢或卡住时页面会
      // 一直完整可见，而 closed 已置位、按钮和返回键全部失效，看起来像死机。
      setClosing(true);
      window.setTimeout(onClose, EXIT_MS);
      try {
        if (session) {
          await invoke("hide_reminder_windows", {
            outcome,
            expectedSession: session,
          });
        } else {
          // Android bridge: closes the session and writes the reminder outcome
          // so notification-mode reminders also count in the statistics tab.
          await invoke("finalize_mobile_reminder", { outcome });
        }
      } catch {
        // Browser preview / native bridge not wired yet: still close the UI.
      }
    },
    [onClose, session, trigger]
  );

  // Android 返回键等同点「跳过」：走同一条 finish 流程结算会话，
  // 而不是让 wry 结束 Activity 直接回桌面。
  useBackToClose(true, () => void finish("skipped"));

  // 入场：等首帧（透明/下移）真正绘制后再切终态，否则两个状态会被合并成
  // 同一帧提交，过渡不会发生，页面依旧是「砸」出来的。
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  // 倒计时按绝对截止时间重算，而不是每秒累减。Android WebView 退到后台后
  // setInterval 会被系统节流甚至完全冻结，累减会停在原地，回到前台看起来
  // 就像倒计时被暂停了。以 deadline 为唯一时间源后，任何时刻（尤其是恢复
  // 前台时）都能立即校正到真实剩余秒数；后台待满 30s 回来则直接判超时。
  useEffect(() => {
    const deadline = Date.now() + COUNTDOWN_SECONDS * 1000;
    const sync = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setCountdown(remaining);
    };
    sync();
    // 500ms 轮询只为让秒数尽快贴合边界；真正的时间源是 deadline。
    const id = window.setInterval(sync, 500);
    const onVisible = () => {
      if (document.visibilityState === "visible") sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  // 记录中、就地反馈和达标庆祝期间不能判超时：否则倒计时会在最后一秒
  // 抢在保存成功前关页，出现「水记了、埋点记成超时」的错位。
  const paused = saving || celebrating !== null || goalCelebration !== null;

  useEffect(() => {
    if (countdown === 0 && !paused) void finish("timedOut");
  }, [countdown, paused, finish]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (isDemoPreview()) {
          // 桌面预览无 store：给一套与今日页 demo 快照一致的假数据。
          const goal = 1500;
          const total = 1200;
          if (!cancelled) {
            setWater({ gold: goal, drink: total });
            setOptions(normalizeQuickAmounts(undefined));
          }
          return;
        }
        const [configStore, historyStore] = await Promise.all([
          load(STORE_NAME.config, { autoSave: false }),
          load(STORE_NAME.drink_history, { autoSave: false }),
        ]);
        const alert = await configStore.get<{
          gold?: string | number;
          quickAmounts?: unknown;
        }>("alert");
        const goal = Number(alert?.gold) || 0;
        const todayKey = getLocalDateKey(new Date());
        const value = await historyStore.get<DrinkHistoryValue>(todayKey);
        // 跨端配对后提醒里的进度也要算上对端水量，与今日页同一口径。
        const remote = await readTodayCache(todayKey);
        if (!cancelled) {
          const total = normalizeDrinkDay(value, goal).total + remote;
          setWater({ gold: goal, drink: total });
          // 与桌面/设置页共用 alert.quickAmounts，允许重复档位。
          setOptions(normalizeQuickAmounts(alert?.quickAmounts));
          track("fullscreen_reminder_shown", {
            trigger,
            progress_bucket: progressBucket(total, goal),
          });
        }
      } catch {
        // Browser preview has no store.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [trigger]);

  async function record(amount: number, index: number) {
    if (busy.current || closed.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    track("fullscreen_drink_click", { amount_bucket: amountBucket(amount), source: "fullscreen" });
    try {
      // 这一笔之前的达标状态：只有「刚好喝到目标」才整屏庆祝，续杯不重复打扰。
      const wasReached = water.gold > 0 && water.drink >= water.gold;
      const receipt = session
        ? await invoke<DrinkReceipt>("record_reminder_drink", {
            amount,
            session,
          })
        : await invoke<DrinkReceipt>("record_drink", {
            amount,
            requestId: crypto.randomUUID(),
          });
      // receipt 只含本机水量，必须补回对端缓存，否则进度条会瞬间倒退。
      const remote = await readTodayCache(getLocalDateKey(new Date()));
      setWater({ gold: receipt.goal, drink: receipt.total + remote });
      trackDrinkRecorded(receipt, amount, "fullscreen");
      if (receipt.added && receipt.nextAt) {
        // 全屏提醒记的水同样要重锚：下一次从「刚喝完」起算，而不是从提醒响时起算。
        emitNextReminder(receipt.nextAt);
      }
      // 首次达标：盖一层整屏庆祝，由它关闭时再走 finish（与桌面提醒一致）。
      if (receipt.goalReached && receipt.added && !wasReached) {
        haptic("success", [12, 40, 12]);
        const streak = await getStreak();
        setGoalCelebration({
          total: receipt.total,
          streakDays: streak?.current ?? 0,
          nextDay: streak ? streak.current + 1 : 0,
        });
        busy.current = false;
        setSaving(false);
        return;
      }
      if (receipt.goalReached && receipt.added) {
        // 达标后的续杯：整屏页会立刻关掉，用系统通知补一层反馈。
        void notifyGoalReached(receipt.total, receipt.goal);
      }
      // 就地反馈：被点的按钮变 ✓、水位上涨，进度条同时前进；播完再淡出。
      celebrationToken.current += 1;
      setCelebrating({ index, token: celebrationToken.current });
      await new Promise((resolve) => window.setTimeout(resolve, FEEDBACK_MS));
      await finish("confirmed");
    } catch (failure) {
      console.error("保存饮水记录失败", failure);
      setError("mobile.fullscreen.saveFailed");
      busy.current = false;
      setSaving(false);
    }
  }

  const progress = water.gold > 0 ? (water.drink / water.gold) * 100 : 0;

  const content = (
    <div
      ref={dialogRef}
      tabIndex={-1}
      data-fullbleed
      // 横屏（iPhone 横握只有 ~390px 高）时卡片比视口高：这里用「可滚动 + 垂直
      // 居中」的安全写法（外层滚动、内层 min-h-full + my-auto），而不是单纯的
      // items-center——后者在内容超高时会把顶部裁掉且滚不上去。
      className="mobile-root mobile-overlay-x fixed inset-0 z-[70] overflow-y-auto pt-[max(12px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))] transition-opacity"
      style={{
        background: BACKDROP,
        opacity: closing ? 0 : entered ? 1 : 0,
        transitionDuration: `${closing ? EXIT_MS : ENTER_MS}ms`,
        transitionTimingFunction: "var(--ease-ios)",
        // 16 层径向渐变铺满整屏，提层后淡出只做合成而不逐帧重绘。
        willChange: "opacity",
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t("mobile.brand")}
    >
      <div className="flex min-h-full flex-col justify-center">
      <div
        className="mx-auto w-full max-w-sm rounded-3xl border border-white/50 bg-white/60 p-6 shadow-xl backdrop-blur-md transition-transform"
        style={{
          transform: closing
            ? "scale(0.96)"
            : entered
              ? "scale(1) translateY(0)"
              : "scale(0.97) translateY(12px)",
          transitionDuration: `${closing ? 200 : ENTER_MS}ms`,
          transitionTimingFunction: "var(--ease-ios)",
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/70 px-3 py-1.5 text-xs font-medium text-slate-700">
            <Droplets className="h-3.5 w-3.5" /> {t("mobile.fullscreen.timeToDrink")}
          </span>
          <span className="rounded-full bg-white/70 px-3 py-1.5 text-xs font-medium tabular-nums text-slate-600">
            {t("mobile.fullscreen.closeIn", { seconds: countdown })}
          </span>
        </div>

        <h2 className="text-center text-2xl font-bold text-blue-700">
          {t("mobile.fullscreen.heading")}
        </h2>
        <p className="mt-2 min-h-10 text-center text-sm leading-5 text-slate-600">
          {t(TEXT_KEYS[textIndex])}
        </p>

        <div className="mb-5 mt-4">
          <div className="mb-2 flex justify-between text-xs text-slate-600">
            <span>{t("mobile.fullscreen.drank", { amount: water.drink })}</span>
            <span>{t("mobile.fullscreen.goal", { amount: water.gold || "--" })}</span>
          </div>
          <Progress value={Math.min(progress, 100)} className="h-2" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          {options.map((amount, index) => {
            // 被点的那一格播放「水位上涨 + ✓」；其余按钮保持原样，不整体变灰。
            const done = celebrating?.index === index ? celebrating : null;
            return (
              <button
                key={index}
                type="button"
                onClick={() => record(amount, index)}
                className="relative flex min-h-16 items-center justify-center overflow-hidden rounded-2xl bg-blue-50/90 text-blue-700 shadow-sm transition-transform active:scale-95"
              >
                {done && (
                  <span
                    key={`wave-${done.token}`}
                    aria-hidden="true"
                    className="drink-wave pointer-events-none absolute inset-0 bg-gradient-to-t from-sky-500/30 via-sky-400/15 to-transparent"
                  />
                )}
                {done ? (
                  <span
                    key={`done-${done.token}`}
                    className="drink-done-quick absolute inset-0 flex flex-col items-center justify-center"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
                      <Check className="h-5 w-5" strokeWidth={2.6} />
                    </span>
                    <span className="mt-0.5 text-[11px] font-medium text-emerald-600">
                      {t("mobile.today.record.done", { amount })}
                    </span>
                  </span>
                ) : (
                  <>
                    <span className="text-2xl font-semibold tabular-nums">
                      {amount}
                    </span>
                    <span className="ml-1 text-sm">ml</span>
                  </>
                )}
              </button>
            );
          })}
        </div>

        {error && (
          <p role="alert" className="mt-3 text-center text-xs text-red-600">
            {t(error)}
          </p>
        )}

        <button
          type="button"
          onClick={() => void finish("skipped")}
          className="mx-auto mt-4 flex min-h-11 items-center gap-1 px-4 text-sm text-slate-600"
        >
          {t("mobile.fullscreen.skip")} <ArrowRight className="h-4 w-4" />
        </button>
        <p className="mt-1 text-center text-[11px] leading-4 text-slate-500">
          {t("mobile.fullscreen.notificationHint")}
        </p>
      </div>
      </div>

      {goalCelebration && (
        <GoalCelebration
          total={goalCelebration.total}
          streakDays={goalCelebration.streakDays}
          nextDay={goalCelebration.nextDay}
          onClose={() => {
            setGoalCelebration(null);
            void finish("confirmed");
          }}
        />
      )}
    </div>
  );

  // 提醒是通知拉起后的最高层：设置子页 / Pro 介绍页同样是 z-50 且 portal 到
  // body（DOM 顺序更靠后），同层时提醒会被整页盖住，用户退出子页才看得到。
  // 这里提到 z-[70] 并同样挂到 body，保证停在任意子页时点通知都能立刻看到。
  return typeof document === "undefined"
    ? null
    : createPortal(content, document.body);
}
