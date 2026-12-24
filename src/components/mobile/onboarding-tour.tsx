"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Briefcase,
  CalendarDays,
  ChevronRight,
  Droplets,
  Sunrise,
  Sunset,
  Timer,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { minutesBucket, track, trackOnboardingShown } from "@/lib/analytics";
import { useBackToClose } from "@/hooks/use-back-to-close";
import {
  ONBOARDING_DISMISS_LIMIT,
  ONBOARDING_STEPS,
  ONBOARDING_TIME_CONFIRMED_EVENT,
  bumpOnboardingDismiss,
  clampBubbleLeft,
  computeBubbleLayout,
  markOnboardingSeen,
  nextOnboardingIndex,
  type OnboardingOutcome,
  type OnboardingStepKey,
  type OnboardingTimeConfirmedDetail,
} from "@/lib/onboarding";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useMobileConfig } from "./config-context";

/**
 * 首次启动个性化引导：聚光灯导览。
 *
 * 不弹表单，而是把用户带到「提醒」页的真实设置项上：压暗其余区域、高亮目标、
 * 气泡说明这一步；用户点任意选项（时间范围则在原生选择器确认后）自动进入下一步。
 * 配置保存完全复用 reminder-tab 的 patchAlert，这里不碰配置。
 */

type Layout = {
  rect: { top: number; left: number; width: number; height: number };
  bubble: { top: number; left: number; width: number };
  hint: { top: number; left: number };
};

/** 步骤文案按 key 存，渲染时再取当前语言，避免模块常量锁死中文。 */
const STEP_TEXT: Record<
  OnboardingStepKey,
  { title: MessageKey; body: MessageKey }
> = {
  scene: {
    title: "mobile.onboarding.step.scene.title",
    body: "mobile.onboarding.step.scene.body",
  },
  goal: {
    title: "mobile.onboarding.step.goal.title",
    body: "mobile.onboarding.step.goal.body",
  },
  gap: {
    title: "mobile.onboarding.step.gap.title",
    body: "mobile.onboarding.step.gap.body",
  },
  weekdays: {
    title: "mobile.onboarding.step.weekdays.title",
    body: "mobile.onboarding.step.weekdays.body",
  },
  timeStart: {
    title: "mobile.onboarding.step.timeStart.title",
    body: "mobile.onboarding.step.timeStart.body",
  },
  timeEnd: {
    title: "mobile.onboarding.step.timeEnd.title",
    body: "mobile.onboarding.step.timeEnd.body",
  },
};

/** 每步一个图形标识：不读文案也能认出这一步在设置什么。 */
const STEP_ICON: Record<OnboardingStepKey, LucideIcon> = {
  scene: Briefcase,
  goal: Droplets,
  gap: Timer,
  weekdays: CalendarDays,
  timeStart: Sunrise,
  timeEnd: Sunset,
};

/** 换步时镂空与描边一起平移；滚动/旋转时关掉过渡，避免洞追着手指走。 */
const SPOT_TRANSITION =
  "top 260ms cubic-bezier(0.22,1,0.36,1), left 260ms cubic-bezier(0.22,1,0.36,1), width 260ms cubic-bezier(0.22,1,0.36,1), height 260ms cubic-bezier(0.22,1,0.36,1)";

export function OnboardingTour({
  open,
  onDone,
  visibleTab,
  onNeedTargetTab,
}: {
  open: boolean;
  onDone: (outcome: OnboardingOutcome) => void;
  /** 当前可见 tab：切页后坐标会失效，需要重新测量。 */
  visibleTab: string;
  /** 高亮目标所在 tab 不可见时请求切回去（全部步骤都在「提醒」页）。 */
  onNeedTargetTab: () => void;
}) {
  const { t } = useI18n();
  const { hydrated, alert } = useMobileConfig();
  const [index, setIndex] = useState(0);
  const [layout, setLayout] = useState<Layout | null>(null);
  /** 换步后的 260ms 内允许镂空做位移动画，之后关掉，跟随滚动时即时贴合。 */
  const [spotAnimated, setSpotAnimated] = useState(true);

  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const indexRef = useRef(0);
  const advancing = useRef(false);
  const advanceTimer = useRef<number | null>(null);
  const shownAt = useRef(Date.now());
  const loggedSteps = useRef<Set<number>>(new Set());
  const alertRef = useRef(alert);

  indexRef.current = index;
  alertRef.current = alert;

  const step = ONBOARDING_STEPS[index];
  const stepText = STEP_TEXT[step.key];
  const last = index === ONBOARDING_STEPS.length - 1;

  const place = useCallback(() => {
    if (typeof window === "undefined") return;
    const el = document.querySelector<HTMLElement>(
      `[data-onboarding="${step.key}"]`
    );
    if (!el) {
      setLayout(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    // 目标在隐藏的 tab 里时 rect 是 0×0：照这个坐标画会把气泡贴到屏幕左上角，
    // 四块压暗面板也会拉成一整屏黑。此时先请求切回目标所在页，下一帧重量。
    if (rect.width === 0 || rect.height === 0) {
      setLayout(null);
      onNeedTargetTab();
      return;
    }
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const bubbleWidth = Math.min(360, viewportWidth - 32);
    const bubbleHeight = bubbleRef.current?.offsetHeight ?? 196;
    const { top: bubbleTop } = computeBubbleLayout({
      targetTop: rect.top,
      targetBottom: rect.bottom,
      bubbleHeight,
      viewportHeight,
    });
    setLayout({
      rect: {
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      },
      bubble: {
        top: bubbleTop,
        left: clampBubbleLeft(rect.left, bubbleWidth, viewportWidth),
        width: bubbleWidth,
      },
      hint: {
        // 目标贴近顶部时提示放到目标内部，避免被状态栏裁掉。
        top: rect.top >= 52 ? rect.top - 34 : rect.top + 8,
        left: Math.max(12, Math.min(rect.left, viewportWidth - 132)),
      },
    });
  }, [step.key, onNeedTargetTab]);

  const finish = useCallback(
    (outcome: OnboardingOutcome) => {
      if (outcome === "completed") {
        markOnboardingSeen();
        trackOnboardingShown("auto_first_launch");
        const config = alertRef.current;
        track("onboarding_completed", {
          duration_ms: Math.max(0, Date.now() - shownAt.current),
          steps_total: ONBOARDING_STEPS.length,
          goal_set: Number(config.gold) > 0,
          gap_bucket: minutesBucket(Number(config.gap)),
          weekday_count: (config.weekdays ?? []).length,
          has_time_range: Boolean(config.timeStart && config.timeEnd),
        });
        toast.success(t("mobile.onboarding.completedToast"));
      }
      onDone(outcome);
    },
    [onDone, t]
  );

  const advance = useCallback(
    (delay = 420) => {
      if (advancing.current) return;
      advancing.current = true;
      advanceTimer.current = window.setTimeout(() => {
        advanceTimer.current = null;
        advancing.current = false;
        const next = nextOnboardingIndex(indexRef.current);
        if (next === "done") {
          finish("completed");
          return;
        }
        track("onboarding_step_nav", {
          from_step: indexRef.current,
          to_step: next,
          direction: "next",
        });
        setIndex(next);
      }, delay);
    },
    [finish]
  );

  const dismiss = useCallback(() => {
    const count = bumpOnboardingDismiss();
    const limit = count >= ONBOARDING_DISMISS_LIMIT;
    if (limit) markOnboardingSeen();
    track("onboarding_dismissed", {
      step: indexRef.current,
      dismiss_count: count,
      will_auto_show_again: !limit,
    });
    onDone(limit ? "limit" : "dismissed");
  }, [onDone]);

  // Android 返回键等同点右上角 ×（跳过），走同一条 dismiss 统计路径。
  useBackToClose(open, dismiss);

  // 进入/换步：先滚动到目标，等滚动结束再量坐标。
  useEffect(() => {
    if (!open || !hydrated) return;
    let attempts = 0;
    let timer = 0;
    const tryPlace = () => {
      const el = document.querySelector<HTMLElement>(
        `[data-onboarding="${step.key}"]`
      );
      if (!el) {
        if (attempts < 10) {
          attempts += 1;
          timer = window.setTimeout(tryPlace, 120);
        }
        return;
      }
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      timer = window.setTimeout(place, 360);
    };
    tryPlace();
    return () => window.clearTimeout(timer);
    // visibleTab 变化（例如引导期间被通知点击切到今日页）也要重新定位。
  }, [open, hydrated, index, place, step.key, visibleTab]);

  // 首次定位时气泡还没渲染，用估算高度选位；渲染后按真实高度再修正一次。
  const correctedFor = useRef(-1);
  useEffect(() => {
    if (!open || !layout) return;
    if (correctedFor.current === index) return;
    correctedFor.current = index;
    const frame = window.requestAnimationFrame(place);
    return () => window.cancelAnimationFrame(frame);
  }, [open, layout, index, place]);

  // 滚动、旋转、窗口变化都会让固定坐标失效，实时重算。
  useEffect(() => {
    if (!open) return;
    let frame = 0;
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(place);
    };
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.cancelAnimationFrame(frame);
    };
  }, [open, place]);

  // 换步时镂空平滑移到新目标；动画窗口结束后关闭过渡，滚动时不再拖影。
  useEffect(() => {
    if (!open) return;
    setSpotAnimated(true);
    const timer = window.setTimeout(() => setSpotAnimated(false), 300);
    return () => window.clearTimeout(timer);
  }, [open, index]);

  // 检测用户在真实控件上的操作。
  useEffect(() => {
    if (!open) return;
    const current = step.key;
    const inCurrentStep = (node: EventTarget | null) =>
      node instanceof Element && Boolean(node.closest(`[data-onboarding="${current}"]`));

    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const control = target.closest("button, input, [role='button']");
      if (!control) return;
      // 时间控件只是打开滚轮面板，确认提交后才推进（见下方的确认事件）。
      if (control.getAttribute("aria-haspopup") === "dialog") return;
      if (!inCurrentStep(target)) return;
      // 重复日是多选：用户可能连着点好几天，单击就跳步会让后面的日期来不及选。
      // 这一步不自动前进，由下方「下一步」按钮确认。
      if (current === "weekdays") return;
      advance(420);
    };

    const onTimeConfirmed = (event: Event) => {
      const detail = (event as CustomEvent<OnboardingTimeConfirmedDetail>).detail;
      if (!detail || detail.step !== current) return;
      advance(240);
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener(ONBOARDING_TIME_CONFIRMED_EVENT, onTimeConfirmed);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener(ONBOARDING_TIME_CONFIRMED_EVENT, onTimeConfirmed);
    };
  }, [open, step.key, advance]);

  useEffect(() => {
    if (!open) return;
    shownAt.current = Date.now();
    loggedSteps.current = new Set();
    trackOnboardingShown("auto_first_launch");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // 兜底：即使 shown 因首帧初始化时序漏发，也在步骤曝光前补齐，
    // 避免 onboarding_completed > onboarding_shown 的漏斗倒挂。
    trackOnboardingShown("auto_first_launch");
    if (loggedSteps.current.has(index)) return;
    loggedSteps.current.add(index);
    track("onboarding_step_view", {
      step: index,
      step_index: index,
      steps_total: ONBOARDING_STEPS.length,
      step_name: step.key,
    });
  }, [open, index, step.key]);

  useEffect(
    () => () => {
      if (advanceTimer.current !== null) {
        window.clearTimeout(advanceTimer.current);
      }
    },
    []
  );

  if (!open || !hydrated || !layout) return null;

  const { rect, bubble, hint } = layout;
  const StepIcon = STEP_ICON[step.key];
  // 镂空比目标外扩 4px，正好把目标卡片自身的 12px 圆角包成 16px 的洞。
  const spot = {
    top: rect.top - 4,
    left: rect.left - 4,
    width: rect.width + 8,
    height: rect.height + 8,
    transition: spotAnimated ? SPOT_TRANSITION : "none",
  };
  // 气泡落在目标下半段即视为在下方，箭头朝上；否则箭头朝下。
  const bubbleBelow = bubble.top > rect.top + rect.height / 2;
  const arrowLeft = Math.min(
    Math.max(rect.left + rect.width / 2 - bubble.left - 6, 24),
    bubble.width - 34
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="pointer-events-none fixed inset-0 z-[60]"
    >
      {/* 四块只负责挡住洞外点击，视觉压暗交给下面那块圆角镂空，避免直角黑边。 */}
      <div
        className="pointer-events-auto fixed left-0 right-0 top-0"
        style={{ height: Math.max(0, rect.top) }}
      />
      <div
        className="pointer-events-auto fixed bottom-0 left-0 right-0"
        style={{ top: rect.top + rect.height }}
      />
      <div
        className="pointer-events-auto fixed left-0"
        style={{ top: rect.top, height: rect.height, width: Math.max(0, rect.left) }}
      />
      <div
        className="pointer-events-auto fixed right-0"
        style={{
          top: rect.top,
          height: rect.height,
          left: rect.left + rect.width,
        }}
      />

      {/* 单层压暗 + 圆角镂空：阴影铺满全屏，洞内完全可点。 */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed rounded-2xl"
        style={{ ...spot, boxShadow: "0 0 0 9999px rgb(2 6 23 / 0.58)" }}
      />

      {/* 高亮描边：细线 + 一层柔光，替代原来的 2px 边框 + 4px ring。 */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed rounded-2xl border-[1.5px] border-sky-400/70"
        style={{ ...spot, boxShadow: "0 0 0 4px rgb(56 189 248 / 0.13)" }}
      />

      <div
        className="pointer-events-none fixed flex h-7 items-center gap-1.5 rounded-full bg-slate-900/85 px-2.5 text-[11px] font-medium text-white shadow-lg shadow-slate-950/30 backdrop-blur-sm"
        style={hint}
      >
        <span
          aria-hidden="true"
          className="onboarding-hint-dot h-1.5 w-1.5 rounded-full bg-sky-400"
        />
        {t("mobile.onboarding.hint")}
      </div>

      <div
        key={index}
        ref={bubbleRef}
        className="onboarding-bubble pointer-events-auto fixed rounded-[20px] border border-border/70 bg-card p-4 shadow-[0_18px_40px_-16px_rgba(2,6,23,0.45)]"
        style={{
          top: bubble.top,
          left: bubble.left,
          width: bubble.width,
        }}
      >
        {/* 气泡指向高亮目标的小三角：只描外沿两条边，和卡片融为一体。 */}
        <span
          aria-hidden="true"
          className={cn(
            "absolute h-3 w-3 rotate-45 border-border/70 bg-card",
            bubbleBelow ? "-top-1.5 border-l border-t" : "-bottom-1.5 border-b border-r"
          )}
          style={{ left: arrowLeft }}
        />

        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-sky-500/12 text-sky-600 dark:text-sky-300">
            <StepIcon className="h-4 w-4" />
          </span>
          <div
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={ONBOARDING_STEPS.length}
            aria-valuenow={index + 1}
            aria-label={t("mobile.onboarding.stepProgress", {
              index: index + 1,
              total: ONBOARDING_STEPS.length,
            })}
            className="flex flex-1 items-center gap-1"
          >
            {ONBOARDING_STEPS.map((item, i) => (
              <span
                key={item.key}
                aria-hidden="true"
                className={cn(
                  "h-[3px] flex-1 rounded-full transition-colors duration-200",
                  i < index
                    ? "bg-sky-500"
                    : i === index
                      ? "bg-sky-500/45"
                      : "bg-foreground/12"
                )}
              />
            ))}
          </div>
          <button
            type="button"
            aria-label={t("mobile.onboarding.skip")}
            onClick={dismiss}
            className="-mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground/50 transition-colors hover:bg-foreground/5 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h2
          id="onboarding-title"
          className="mt-3 text-[17px] font-semibold leading-6 tracking-tight"
        >
          {t(stepText.title)}
        </h2>
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
          {t(stepText.body)}
        </p>

        <button
          type="button"
          onClick={() => (last ? finish("completed") : advance(0))}
          className="mt-3.5 flex h-11 w-full items-center justify-center gap-1 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-[15px] font-semibold text-white shadow-lg shadow-sky-500/20 transition-transform duration-150 active:scale-[0.985]"
        >
          {t(last ? "mobile.onboarding.finish" : "mobile.onboarding.next")}
          {last && <ChevronRight className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
