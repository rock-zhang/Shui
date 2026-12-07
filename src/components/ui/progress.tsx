"use client";

import * as React from "react";
import * as ProgressPrimitive from "@radix-ui/react-progress";

import { cn } from "@/lib/utils";

/** 饮水进度条的两类来源：本机记录与另一台设备记录。 */
type WaterTone = "local" | "remote";

export interface WaterSegment {
  /** 占目标的比例（0–100）。 */
  value: number;
  tone: WaterTone;
}

const WATER_GRADIENTS: Record<WaterTone, string> = {
  local:
    "linear-gradient(90deg, var(--water-local-from), var(--water-local-to))",
  remote:
    "linear-gradient(90deg, var(--water-remote-from), var(--water-remote-to))",
};

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/**
 * 饮水进度条：单来源走品牌蓝紫渐变，双来源按「本机 / 另一台」分段着色。
 * 与通用 Progress 分开，避免改到计时器等其它场景的进度条。
 */
function WaterProgress({
  className,
  value,
  segments,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  value: number;
  segments?: WaterSegment[];
}) {
  const percent = clampPercent(value);
  const visible = (segments ?? []).filter((segment) => segment.value > 0);
  return (
    <div
      data-slot="water-progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className={cn(
        "bg-muted relative h-2.5 w-full overflow-hidden rounded-full",
        className
      )}
      {...props}
    >
      {visible.length > 0 ? (
        <div className="flex h-full gap-0.5">
          {visible.map((segment, index) => (
            <div
              key={`${segment.tone}-${index}`}
              className="h-full flex-none rounded-full transition-[width] duration-500 ease-out"
              style={{
                width: `${clampPercent(segment.value)}%`,
                background: WATER_GRADIENTS[segment.tone],
              }}
            />
          ))}
        </div>
      ) : (
        <div
          className="h-full rounded-full transition-[width] duration-500 ease-out"
          style={{
            width: `${percent}%`,
            background: WATER_GRADIENTS.local,
          }}
        />
      )}
    </div>
  );
}

function Progress({
  className,
  value,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={cn(
        "bg-primary/20 relative h-2 w-full overflow-hidden rounded-full",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="bg-primary h-full w-full flex-1 transition-all"
        style={{ transform: `translateX(-${100 - (value || 0)}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress, WaterProgress };
