"use client";

import { useEffect } from "react";
import { Check, Flame } from "lucide-react";
import { useI18n } from "@/lib/i18n";

/**
 * 停留时长：入场动画约 0.5 秒，剩下 2.1 秒留给阅读。
 *
 * 屏幕上要读的有四层——标题、目标值、连续天数、明天第几天，1.8 秒只剩 1.2 秒
 * 可读，第三层的 streak 基本看不到；2.6 秒是「能看清但不觉得被卡住」的下限。
 * 一天只出现一次，这一下停顿不会影响正常记录节奏。
 */
const AUTO_CLOSE_MS = 2600;

/**
 * 达标整屏庆祝。
 *
 * 一天只有一次的「完成感」：目标值、连续天数、明天从第几天开始，全部一次讲清。
 * 2.6 秒自动消退，点任意位置立即关闭；不用按钮，避免把庆祝变成一次额外操作。
 *
 * 手机今日页与桌面全屏提醒共用：只依赖 Tailwind 与 i18n，关闭动作由调用方决定
 * （手机是收起覆盖层，桌面是关掉提醒窗口）。
 */
export function GoalCelebration({
  total,
  streakDays,
  nextDay,
  onClose,
}: {
  total: number;
  /** 当前连续天数；0 表示没有连续记录，不展示徽标。 */
  streakDays: number;
  /** 明天将是第几天；0 表示不展示。 */
  nextDay: number;
  onClose: () => void;
}) {
  const { t } = useI18n();

  useEffect(() => {
    const timer = window.setTimeout(onClose, AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("goal.celebrate.title")}
      onClick={onClose}
      className="goal-celebrate fixed inset-0 z-[60] flex flex-col items-center justify-center bg-background px-8 text-center"
      style={{
        backgroundImage:
          "radial-gradient(120% 70% at 50% 26%, rgb(56 189 248 / 22%), transparent 72%)",
      }}
    >
      <div className="goal-halo relative flex h-32 w-32 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
        <span
          aria-hidden="true"
          className="goal-ripple absolute -inset-2.5 rounded-full border border-emerald-500/40"
        />
        <span
          aria-hidden="true"
          className="goal-ripple absolute -inset-2.5 rounded-full border border-emerald-500/40"
          style={{ animationDelay: "550ms" }}
        />
        <Check className="h-14 w-14" strokeWidth={2.6} />
      </div>

      <div className="goal-lift mt-6 flex flex-col items-center">
        <h2 className="text-2xl font-semibold tracking-tight">
          {t("goal.celebrate.title")}
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {t("goal.celebrate.subtitle", { total })}
        </p>

        {streakDays > 0 && (
          <div className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-base font-semibold shadow-sm">
            <Flame className="h-4 w-4 text-orange-500" aria-hidden="true" />
            <span className="tabular-nums">
              {t("goal.celebrate.streak", { days: streakDays })}
            </span>
          </div>
        )}

        {nextDay > 0 && (
          <p className="mt-5 text-xs text-muted-foreground">
            {t("goal.celebrate.next", { days: nextDay })}
          </p>
        )}
      </div>

      <p className="absolute bottom-8 text-[11px] text-muted-foreground/80">
        {t("goal.celebrate.dismiss")}
      </p>
    </div>
  );
}
