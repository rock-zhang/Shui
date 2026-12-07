"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { usePlatform } from "@/hooks/use-platform";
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
  description,
  descriptionClassName,
  control,
  footer,
  className,
}: {
  title: string;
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
          <p className="m-text-body text-base font-medium leading-6">{title}</p>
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
 * Android WebView paints the native time-picker drop arrow at the input's own
 * right edge and ignores `padding-right`, so a bordered input shows the arrow
 * flush against the frame. The wrapper owns the border/background and insets
 * the input, which guarantees a right gutter on every WebView build.
 * Keep `-webkit-appearance` untouched: resetting it also kills the native
 * picker dialog on Android.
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
  const { isIOS } = usePlatform();
  const [wheelOpen, setWheelOpen] = useState(false);

  // iOS：WKWebView 里的 type=time 是「文本框 + 系统弹层」，和设置页其它控件
  // 不一致；改成系统滚轮样式的底部面板。Android / 桌面保持原生输入不变。
  if (isIOS) {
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
          onConfirm={onChange}
        />
      </>
    );
  }

  return (
    <div
      data-onboarding={tourId}
      className="flex min-h-11 min-w-0 flex-1 items-stretch rounded-xl border border-input bg-background pl-3 pr-4"
    >
      <input
        type="time"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm text-foreground"
      />
    </div>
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

/** 数字从旧值滚动到新值；撤销导致的减少同样平滑回落。 */
function useCountUp(target: number, duration = 550) {
  const [display, setDisplay] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    const from = current.current;
    if (from === target) return;
    let frame = 0;
    const startedAt = performance.now();
    const step = (now: number) => {
      const progress = Math.min((now - startedAt) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = Math.round(from + (target - from) * eased);
      current.current = value;
      setDisplay(value);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return display;
}

export function ProgressRing({
  total,
  goal,
  size = 208,
}: {
  total: number;
  goal: number;
  size?: number;
}) {
  const { t } = useI18n();
  const displayTotal = useCountUp(total);
  const [pulseToken, setPulseToken] = useState(0);
  const previousTotal = useRef(total);

  useEffect(() => {
    if (total > previousTotal.current) setPulseToken((token) => token + 1);
    previousTotal.current = total;
  }, [total]);

  const radius = 82;
  const circumference = 2 * Math.PI * radius;
  const ratio = goal > 0 ? Math.min(total / goal, 1) : 0;
  const reached = goal > 0 && total >= goal;

  return (
    <div
      className="relative mx-auto shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={t("mobile.ring.aria", { total, goal })}
    >
      {pulseToken > 0 && (
        <span
          key={pulseToken}
          aria-hidden="true"
          className="ring-pulse pointer-events-none absolute inset-[9%] rounded-full"
        />
      )}
      <svg viewBox="0 0 200 200" width={size} height={size}>
        <defs>
          <linearGradient id="mobile-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--ring-from)" />
            <stop offset="100%" stopColor="var(--ring-to)" />
          </linearGradient>
        </defs>
        <circle
          cx="100"
          cy="100"
          r={radius}
          fill="none"
          stroke="var(--muted)"
          strokeWidth="14"
        />
        <circle
          cx="100"
          cy="100"
          r={radius}
          fill="none"
          stroke="url(#mobile-ring)"
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
          transform="rotate(-90 100 100)"
          className="transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="m-text-display text-4xl font-semibold tabular-nums tracking-tight">
          {displayTotal}
        </span>
        <span className="mt-1 text-xs text-muted-foreground">
          / {goal || "--"} ml
        </span>
        <span
          className={cn(
            "mt-3 rounded-full px-3 py-1 text-xs font-medium",
            reached
              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
              : "bg-muted text-muted-foreground"
          )}
        >
          {reached
            ? t("mobile.ring.reached")
            : t("mobile.ring.remaining", {
                amount: Math.max(goal - total, 0),
              })}
        </span>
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
