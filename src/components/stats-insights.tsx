"use client";

import type { ReactNode } from "react";
import { Bell, Clock3, Droplets, TimerReset } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { DRINK_TYPE_LABEL_KEYS } from "@/lib/drink-types";
import { drinkTypeBarClass } from "@/components/drink-type-picker";
import type {
  DrinkPatternAnalysis,
  DrinkTimeBucket,
  DrinkTypeBucket,
} from "@/lib/drink-history";
import type { ReminderSummary } from "@/lib/reminder-history";

/**
 * 桌面端「饮水统计」与移动端「数据」共用的分析卡片。
 *
 * 两端必须渲染同一份实现，否则时段分布、间隔口径与饮品构成会各自漂移。
 * `framed=false` 供移动端嵌入自带边框的 MobileSection，避免框套框。
 */

const BUCKET_LABEL_KEYS: Record<DrinkTimeBucket["key"], MessageKey> = {
  overnight: "settings.statistics.bucket.overnight",
  morning: "settings.statistics.bucket.morning",
  afternoon: "settings.statistics.bucket.afternoon",
  evening: "settings.statistics.bucket.evening",
};

type Translate = ReturnType<typeof useI18n>["t"];

function formatInterval(minutes: number | null, t: Translate) {
  if (minutes === null) return "--";
  if (minutes < 1) return t("settings.statistics.interval.lessThanMinute");
  const rounded = Math.round(minutes);
  if (rounded < 60)
    return t("settings.statistics.interval.minutes", { minutes: rounded });

  const hours = Math.floor(rounded / 60);
  const remainingMinutes = rounded % 60;
  return remainingMinutes
    ? t("settings.statistics.interval.hoursMinutes", {
        hours,
        minutes: remainingMinutes,
      })
    : t("settings.statistics.interval.hours", { hours });
}

function CardFrame({
  framed,
  className,
  label,
  children,
}: {
  framed: boolean;
  className?: string;
  label?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className={cn(framed && "rounded-lg border p-4 shadow-xs", className)}
    >
      {children}
    </section>
  );
}

function CardTitle({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
}) {
  return (
    <div className={description ? "mb-3 flex items-center gap-2" : "flex items-center gap-2"}>
      {icon}
      <div>
        <h4 className="text-sm font-medium">{title}</h4>
        {description && (
          <p className="text-[11px] text-muted-foreground">{description}</p>
        )}
      </div>
    </div>
  );
}

export function DrinkTimingCard({
  analysis,
  framed = true,
  className,
}: {
  analysis: DrinkPatternAnalysis;
  framed?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <CardFrame
      framed={framed}
      className={className}
      label={t("settings.statistics.pattern.timing.title")}
    >
      <CardTitle
        icon={<Clock3 className="h-4 w-4 text-cyan-500" />}
        title={t("settings.statistics.pattern.timing.title")}
        description={t("settings.statistics.pattern.timing.description", {
          count: analysis.totalEntries,
        })}
      />

      {analysis.totalEntries === 0 ? (
        <div className="flex h-28 items-center justify-center text-center text-xs leading-5 text-muted-foreground">
          {t("settings.statistics.pattern.timing.empty")}
        </div>
      ) : (
        <div className="space-y-2.5">
          {analysis.timeBuckets.map((bucket) => (
            <div key={bucket.key}>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium">
                  {t(BUCKET_LABEL_KEYS[bucket.key])}
                  <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                    {bucket.range}
                  </span>
                </span>
                <span className="whitespace-nowrap text-[10px] text-muted-foreground">
                  {t("settings.statistics.pattern.timing.entry", {
                    amount: bucket.amount,
                    count: bucket.count,
                  })}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-cyan-500 transition-[width] duration-300"
                  style={{ width: `${bucket.percentage}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </CardFrame>
  );
}

export function DrinkIntervalCard({
  analysis,
  framed = true,
  className,
}: {
  analysis: DrinkPatternAnalysis;
  framed?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <CardFrame
      framed={framed}
      className={className}
      label={t("settings.statistics.pattern.interval.title")}
    >
      <CardTitle
        icon={<TimerReset className="h-4 w-4 text-violet-500" />}
        title={t("settings.statistics.pattern.interval.title")}
        description={t("settings.statistics.pattern.interval.description")}
      />

      {analysis.intervalCount === 0 ? (
        <div className="flex h-28 items-center justify-center text-center text-xs leading-5 text-muted-foreground">
          {t("settings.statistics.pattern.interval.empty")}
        </div>
      ) : (
        <>
          <p className="text-[11px] text-muted-foreground">
            {t("settings.statistics.pattern.interval.average")}
          </p>
          <p className="mb-3 text-xl font-semibold">
            {formatInterval(analysis.averageIntervalMinutes, t)}
          </p>
          <div className="grid grid-cols-3 gap-1.5 border-t pt-3 text-center">
            <div>
              <p className="text-[10px] text-muted-foreground">
                {t("settings.statistics.pattern.interval.shortest")}
              </p>
              <p className="mt-0.5 text-xs font-medium">
                {formatInterval(analysis.shortestIntervalMinutes, t)}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground">
                {t("settings.statistics.pattern.interval.median")}
              </p>
              <p className="mt-0.5 text-xs font-medium">
                {formatInterval(analysis.medianIntervalMinutes, t)}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground">
                {t("settings.statistics.pattern.interval.longest")}
              </p>
              <p className="mt-0.5 text-xs font-medium">
                {formatInterval(analysis.longestIntervalMinutes, t)}
              </p>
            </div>
          </div>
          <p className="mt-3 text-[10px] text-muted-foreground">
            {t("settings.statistics.pattern.interval.basis", {
              count: analysis.intervalCount,
            })}
          </p>
        </>
      )}
    </CardFrame>
  );
}

export function DrinkTypeCard({
  buckets,
  rangeLabel,
  framed = true,
  className,
}: {
  buckets: DrinkTypeBucket[];
  rangeLabel?: string;
  framed?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  // 饮品类型最多 16 种，只展示 Top 3，其余合并成「其他」，避免把卡撑长。
  const topBuckets = buckets.slice(0, 3);
  const restPercentage = buckets
    .slice(3)
    .reduce((sum, bucket) => sum + bucket.percentage, 0);

  return (
    <CardFrame
      framed={framed}
      className={className}
      label={t("mobile.data.type.title")}
    >
      <CardTitle
        icon={<Droplets className="h-4 w-4 text-blue-500" />}
        title={t("mobile.data.type.title")}
        description={rangeLabel ?? t("mobile.data.range30")}
      />

      {buckets.length === 0 ? (
        <div className="flex h-28 items-center justify-center text-center text-xs leading-5 text-muted-foreground">
          {t("mobile.data.type.emptyDescription")}
        </div>
      ) : (
        <>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
            {topBuckets.map((bucket) => (
              <span
                key={bucket.type}
                className={drinkTypeBarClass(bucket.type)}
                style={{ width: `${bucket.percentage}%` }}
              />
            ))}
            {restPercentage > 0 && (
              <span
                className="bg-muted-foreground/30"
                style={{ width: `${restPercentage}%` }}
              />
            )}
          </div>
          <div className="mt-3 space-y-2">
            {topBuckets.map((bucket) => (
              <div
                key={bucket.type}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span className="truncate text-muted-foreground">
                  {t(DRINK_TYPE_LABEL_KEYS[bucket.type])}
                </span>
                <span className="font-medium tabular-nums">
                  {bucket.percentage}%
                </span>
              </div>
            ))}
            {restPercentage > 0 && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-muted-foreground">
                  {t(DRINK_TYPE_LABEL_KEYS.other)}
                </span>
                <span className="font-medium tabular-nums">
                  {restPercentage}%
                </span>
              </div>
            )}
          </div>
        </>
      )}
    </CardFrame>
  );
}

export function ReminderStatsCard({
  reminders,
  error,
  framed = true,
  className,
}: {
  reminders: ReminderSummary;
  error: boolean;
  framed?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <CardFrame
      framed={framed}
      className={className}
      label={t("settings.statistics.reminder.title")}
    >
      <CardTitle
        icon={<Bell className="h-4 w-4 text-amber-500" />}
        title={t("settings.statistics.reminder.title")}
      />
      {error ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {t("settings.statistics.reminder.error")}
        </p>
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
            {[
              [
                t("settings.statistics.reminder.completed"),
                t("settings.statistics.reminder.count", {
                  count: reminders.completed,
                }),
              ],
              [
                t("settings.statistics.reminder.confirmed"),
                t("settings.statistics.reminder.count", {
                  count: reminders.confirmed,
                }),
              ],
              [
                t("settings.statistics.reminder.skipped"),
                t("settings.statistics.reminder.count", {
                  count: reminders.skipped,
                }),
              ],
              [
                t("settings.statistics.reminder.timedOut"),
                t("settings.statistics.reminder.count", {
                  count: reminders.timedOut,
                }),
              ],
              [
                t("settings.statistics.reminder.duration"),
                t("settings.statistics.reminder.durationValue", {
                  minutes: Math.floor(reminders.displaySeconds / 60),
                  seconds: reminders.displaySeconds % 60,
                }),
              ],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {reminders.completed === 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              {t("settings.statistics.reminder.empty")}
            </p>
          )}
        </>
      )}
    </CardFrame>
  );
}
