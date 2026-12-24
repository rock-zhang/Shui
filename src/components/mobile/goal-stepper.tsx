"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import {
  GOAL_MAX,
  GOAL_MIN,
  stepGoalValue,
} from "@/lib/goal-suggestion";

/** 长按连调：首次 450ms 后每 110ms 走一档。 */
const HOLD_DELAY_MS = 450;
const HOLD_INTERVAL_MS = 110;

/**
 * 每日目标步进器：屏幕只显示当前值，−/+ 每档 100ml。
 * 值始终走 patchAlert 写回 alert.gold，原生侧按整数处理。
 */
export function GoalStepper({
  value,
  onChange,
  label,
  caption,
}: {
  value: number;
  onChange: (next: number) => void;
  label?: string;
  /** 数字下方的说明文案，由调用方本地化后传入。 */
  caption?: string;
}) {
  const [pressed, setPressed] = useState<-1 | 0 | 1>(0);
  const valueRef = useRef(value);
  valueRef.current = value;
  const timers = useRef<{ delay?: ReturnType<typeof setTimeout>; interval?: ReturnType<typeof setInterval> }>({});

  const clearTimers = useCallback(() => {
    if (timers.current.delay) clearTimeout(timers.current.delay);
    if (timers.current.interval) clearInterval(timers.current.interval);
    timers.current = {};
    setPressed(0);
  }, []);

  const step = useCallback(
    (direction: -1 | 1) => {
      const next = stepGoalValue(valueRef.current, direction);
      if (next === null || next === valueRef.current) {
        // 到边界：停掉长按连发，避免按住不放时定时器空转。
        clearTimers();
        return;
      }
      // 立即推进本地游标，不等下一次渲染：长按每 110ms 走一档，若父组件
      // 的回传还没渲染完，按旧值会反复算出同一档（丢步或数字回跳）。
      valueRef.current = next;
      haptic("selection");
      onChange(next);
    },
    [onChange, clearTimers]
  );

  const startHold = useCallback(
    (direction: -1 | 1) => {
      step(direction);
      setPressed(direction);
      timers.current.delay = setTimeout(() => {
        timers.current.interval = setInterval(() => step(direction), HOLD_INTERVAL_MS);
      }, HOLD_DELAY_MS);
    },
    [step]
  );

  useEffect(() => clearTimers, [clearTimers]);

  const button = (direction: -1 | 1, disabled: boolean) => (
    <button
      type="button"
      aria-label={direction === 1 ? "增加 100 毫升" : "减少 100 毫升"}
      disabled={disabled}
      onPointerDown={(event) => {
        if (disabled) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        startHold(direction);
      }}
      onPointerUp={clearTimers}
      onPointerCancel={clearTimers}
      onPointerLeave={clearTimers}
      className={cn(
        "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors",
        "hover:border-primary/60 hover:text-primary active:bg-muted",
        "disabled:cursor-default disabled:opacity-30",
        pressed === direction && "border-primary bg-primary/10"
      )}
    >
      {direction === 1 ? <Plus className="h-5 w-5" /> : <Minus className="h-5 w-5" />}
    </button>
  );

  return (
    <div className="flex items-center justify-center gap-5 py-1" aria-label={label}>
      {button(-1, value <= GOAL_MIN)}
      <div className="min-w-[130px] text-center" aria-live="polite">
        <div className="text-[30px] font-semibold leading-tight tracking-tight tabular-nums">
          {value}
          <span className="ml-1 text-xs font-normal text-muted-foreground">ml</span>
        </div>
        {caption && (
          <div className="mt-0.5 text-[11px] text-muted-foreground">{caption}</div>
        )}
      </div>
      {button(1, value >= GOAL_MAX)}
    </div>
  );
}
