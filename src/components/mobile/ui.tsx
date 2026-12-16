"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import {
  ONBOARDING_TIME_CONFIRMED_EVENT,
  type OnboardingTimeConfirmedDetail,
} from "@/lib/onboarding";
import { TimeWheelSheet } from "./time-wheel";

/** Mobile design primitives. All colours come from the existing oklch tokens. */
export function MobileSection({
  title,
  description,
  children,
  className,
  tourId,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
  /** 首次引导的高亮锚点；只有个性化引导会读它。 */
  tourId?: string;
}) {
  return (
    <section data-onboarding={tourId} className={cn("mb-4", className)}>
      {/* 分组标题放在卡片外：iOS 设置页的分组名是卡片上方的灰色小字，
          放进卡片里会变成「卡片副标题」，层级读起来是反的。 */}
      {title && (
        <h2 className="m-text-caption mb-1.5 px-1 text-[13px] font-medium leading-4 text-muted-foreground">
          {title}
        </h2>
      )}
      <div className="rounded-xl border border-border/70 bg-card px-4 py-3">
        {description && (
          <p className="m-text-caption mb-3 text-[13px] leading-[18px] text-muted-foreground">
            {description}
          </p>
        )}
        {children}
      </div>
    </section>
  );
}

export function MobileRow({
  title,
  badge,
  description,
  descriptionClassName,
  control,
  footer,
  className,
}: {
  title: string;
  /** 标题右侧的小标签，如「推荐」。 */
  badge?: ReactNode;
  /** 可以是字符串，也可以内嵌一个行内操作（如「去开启」）。 */
  description?: ReactNode;
  descriptionClassName?: string;
  control?: ReactNode;
  /** 行下方的整宽操作区。文案里的行内链接点击区太小，重要操作放这里。 */
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "border-b-[0.5px] border-border/60 py-2 last:border-0",
        className
      )}
    >
      <div className="flex min-h-14 items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="m-text-body flex flex-wrap items-center gap-1.5 text-base font-medium leading-6">
            <span>{title}</span>
            {badge}
          </p>
          {description && (
            <p
              className={cn(
                "m-text-caption mt-0.5 text-[13px] leading-[18px] text-muted-foreground",
                descriptionClassName
              )}
            >
              {description}
            </p>
          )}
        </div>
        {control && <div className="shrink-0">{control}</div>}
      </div>
      {footer && <div className="pb-1 pt-1.5">{footer}</div>}
    </div>
  );
}

/**
 * 「我的」页的二级入口行：图标 + 标题 + 右侧状态摘要 + 箭头。
 *
 * 状态摘要不能省：把内容收进子页后，用户得能在入口上看到
 * 「账号是否登录」「备份开没开」「当前版本」，否则每件事都要点进去确认一次。
 */
export function MobileEntryRow({
  icon,
  title,
  status,
  onClick,
  tourId,
}: {
  icon: ReactNode;
  title: string;
  /** 右侧灰色摘要，如「未登录」「已开启」「v0.6.1」。 */
  status?: ReactNode;
  onClick: () => void;
  tourId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-onboarding={tourId}
      className={cn(
        "flex w-full items-center gap-3 border-b-[0.5px] border-border/60 py-2 text-left last:border-0",
        "transition-colors hover:bg-muted/40 active:bg-muted/60"
      )}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        {icon}
      </span>
      <span className="m-text-body min-w-0 flex-1 truncate text-base font-normal">
        {title}
      </span>
      {status && (
        <span className="m-text-caption max-w-[45%] shrink-0 truncate text-[13px] text-muted-foreground">
          {status}
        </span>
      )}
      <ChevronRight
        className="h-4 w-4 shrink-0 text-muted-foreground/70"
        aria-hidden="true"
      />
    </button>
  );
}

/**
 * 移动端统一的时间选择器：点击后弹出系统滚轮样式的底部面板。
 *
 * iOS 的 WKWebView 里 `type="time"` 是「文本框 + 系统弹层」，Android WebView
 * 的原生弹层又和 iOS 观感不一致；两端都改用同一套滚轮面板，保证提醒时间范围、
 * 安静时段的交互与视觉完全相同。
 */
export function MobileTimeInput({
  label,
  value,
  onChange,
  tourId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** 首次引导的高亮锚点；开始与结束时间各占一步。 */
  tourId?: string;
}) {
  const [wheelOpen, setWheelOpen] = useState(false);

  return (
    <>
      <div
        data-onboarding={tourId}
        className="flex min-h-11 min-w-0 flex-1 items-stretch rounded-xl border border-input bg-background"
      >
        <button
          type="button"
          aria-label={label}
          aria-haspopup="dialog"
          onClick={() => setWheelOpen(true)}
          className="min-w-0 flex-1 rounded-xl px-3 text-left text-sm tabular-nums text-foreground active:bg-muted/60"
        >
          {value || "--:--"}
        </button>
      </div>
      <TimeWheelSheet
        open={wheelOpen}
        value={value}
        title={label}
        onClose={() => setWheelOpen(false)}
        onConfirm={(next) => {
          onChange(next);
          // 首启引导：只有点「完成」才算这一步做完，打开面板不推进。
          if (tourId) {
            window.dispatchEvent(
              new CustomEvent<OnboardingTimeConfirmedDetail>(
                ONBOARDING_TIME_CONFIRMED_EVENT,
                { detail: { step: tourId } }
              )
            );
          }
        }}
      />
    </>
  );
}

export function MobileSegmented<T extends string>({
  value,
  options,
  onChange,
  className,
  label,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  className?: string;
  label?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("flex w-full rounded-xl bg-muted p-1", className)}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          onClick={() => {
            // iOS 分段控件切换给一次选择触感；Android 保持静默。
            if (value !== option.value) haptic("selection");
            onChange(option.value);
          }}
          className={cn(
            "min-h-10 min-w-0 flex-1 rounded-lg px-1.5 text-xs font-medium leading-tight transition-colors",
            value === option.value
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** 数字从旧值滚动到新值；撤销导致的减少同样平滑回落。delay 用于注水动画：等水流入环再跳数。 */
function useCountUp(target: number, duration = 550, delay = 0) {
  const [display, setDisplay] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    const from = current.current;
    if (from === target) return;
    let frame = 0;
    const startAt = performance.now() + delay;
    const step = (now: number) => {
      if (now < startAt) {
        frame = requestAnimationFrame(step);
        return;
      }
      const progress = Math.min((now - startAt) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = Math.round(from + (target - from) * eased);
      current.current = value;
      setDisplay(value);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, delay]);
  return display;
}

export function ProgressRing({
  total,
  goal,
  size = 172,
  /** 注水动画的水流到达延时：期间弧线停住，等水到了再顺势增长。 */
  pourDelayMs = 0,
  /** 球心下方那枚状态胶囊（如「72% · On Track」）；不给就不渲染。 */
  mood,
}: {
  total: number;
  goal: number;
  size?: number;
  pourDelayMs?: number;
  mood?: string;
}) {
  const { t } = useI18n();
  // 注水期间中心数字也要等水流入环（pourDelayMs）再滚动，和液面/弧线对齐。
  const displayTotal = useCountUp(total, 550, pourDelayMs > 0 ? pourDelayMs : 0);
  const [pulseToken, setPulseToken] = useState(0);
  const previousTotal = useRef(total);

  useEffect(() => {
    if (total > previousTotal.current) setPulseToken((token) => token + 1);
    previousTotal.current = total;
  }, [total]);

  // 尺寸按 C 方案 172 viewBox 折算到 200：外圈虚线 r=86、进度弧 r=74.4、线宽 11.6。
  const radius = 74.4;
  const strokeWidth = 11.6;
  const circumference = 2 * Math.PI * radius;
  const ratio = goal > 0 ? Math.min(total / goal, 1) : 0;
  const reached = goal > 0 && total >= goal;
  // 弧线末端的小圆点跟着弧走；灌满后收起来，避免压在起点上。
  const endAngle = (-90 + ratio * 360) * (Math.PI / 180);
  const dotX = 100 + radius * Math.cos(endAngle);
  const dotY = 100 + radius * Math.sin(endAngle);
  // 注水场景：弧线、圆点、液面都等水流到达（pourDelayMs）再一起上涨。
  const delayed =
    pourDelayMs > 0
      ? { transitionDelay: `${pourDelayMs}ms`, transitionDuration: "650ms" }
      : undefined;

  return (
    <div
      className="relative mx-auto shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={t("mobile.ring.aria", { total, goal })}
      data-mobile-ring
    >
      {pulseToken > 0 && (
        <span
          key={pulseToken}
          aria-hidden="true"
          className="ring-pulse pointer-events-none absolute inset-[14%] rounded-full"
        />
      )}
      <svg viewBox="0 0 200 200" width={size} height={size} className="absolute inset-0">
        <defs>
          <linearGradient id="mobile-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--ring-from)" />
            <stop offset="100%" stopColor="var(--ring-to)" />
          </linearGradient>
        </defs>
        {/* 外圈虚线是 C 方案的刻度装饰，纯视觉，不随进度变化。 */}
        <circle
          cx="100"
          cy="100"
          r="86"
          fill="none"
          stroke="var(--c-ring-track, rgba(186, 212, 252, 0.55))"
          strokeWidth="2"
          strokeDasharray="2 6"
        />
        <circle
          cx="100"
          cy="100"
          r={radius}
          fill="none"
          stroke="var(--c-ring-rest, rgba(196, 216, 250, 0.6))"
          strokeWidth={strokeWidth}
        />
        <circle
          cx="100"
          cy="100"
          r={radius}
          fill="none"
          stroke="url(#mobile-ring)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
          transform="rotate(-90 100 100)"
          className="transition-[stroke-dashoffset] duration-500"
          style={delayed}
        />
        {ratio > 0.004 && !reached && (
          <circle
            cx={dotX}
            cy={dotY}
            r="4.7"
            fill="var(--c-orb-knob, #fff)"
            stroke="var(--ring-from)"
            strokeWidth="3"
            className="transition-all duration-500"
            style={delayed}
          />
        )}
      </svg>
      {/* 玻璃水球：球内液面高度就是达成比例；注水时和弧线同步上涨。 */}
      <div aria-hidden="true" className="c-orb-core">
        <div
          className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-sky-400/45 via-sky-400/30 to-indigo-400/45 transition-[height] duration-500 ease-out dark:from-sky-500/40 dark:via-sky-500/25 dark:to-indigo-500/40"
          style={{ height: `${Math.round(ratio * 100)}%`, ...delayed }}
        >
          <svg
            viewBox="0 0 120 10"
            preserveAspectRatio="none"
            className="absolute -top-[5px] left-0 h-2.5 w-full text-sky-400/45 dark:text-sky-400/25"
            fill="currentColor"
          >
            <path d="M0 5 Q15 0 30 5 T60 5 T90 5 T120 5 V10 H0 Z" />
          </svg>
        </div>
        <span className="c-val">
          {displayTotal}
          <small>ml</small>
        </span>
        <span className="c-of">
          {t("mobile.today.ring.of", { goal: goal || "--" })}
        </span>
        {mood && <span className="c-mood">{mood}</span>}
      </div>
    </div>
  );
}

export function MobileStat({
  label,
  value,
  unit,
  icon,
}: {
  label: string;
  value: string | number;
  unit?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border/70 bg-card p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <p className="text-xl font-semibold tabular-nums">
        {value}
        {unit && (
          <span className="ml-1 text-xs font-normal text-muted-foreground">
            {unit}
          </span>
        )}
      </p>
    </div>
  );
}

export function MobileEmpty({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="flex min-h-28 flex-col items-center justify-center rounded-xl border border-dashed border-border/70 px-4 text-center">
      <p className="text-sm font-medium">{title}</p>
      {description && (
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {description}
        </p>
      )}
    </div>
  );
}
