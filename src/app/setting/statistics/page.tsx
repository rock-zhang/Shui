"use client";

import { useEffect, useMemo, useState } from "react";
import { load } from "@tauri-apps/plugin-store";
import {
  Clock3,
  Download,
  Droplets,
  Flame,
  Lock,
  Sparkles,
  Target,
  TimerReset,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useEntitlement } from "@/hooks/use-entitlement";
import { proModule } from "@/pro";
import { STORE_NAME } from "@/lib/constants";
import { onRefresh } from "@/lib/mobile";
import { useDayChange } from "@/hooks/use-day-change";
import { summarizeReminders } from "@/lib/reminder-history";
import {
  DrinkDaySummary,
  DrinkHistoryValue,
  DrinkPatternAnalysis,
  DrinkTimeBucket,
  analyzeDrinkPatterns,
  exportDrinkHistoryCsv,
  getLocalDateKey,
  getRecentDates,
  summarizeDrinkDays,
} from "@/lib/drink-history";
import { useI18n, type Locale, type MessageKey } from "@/lib/i18n";
import { track, trackFunnel } from "@/lib/analytics";
import { getStreak, type StreakInfo } from "@/lib/streak";

const PERIODS = [7, 30, 365] as const;

const FREE_PERIODS = new Set<number>([7, 30, 365]);

type Translate = ReturnType<typeof useI18n>["t"];

const BUCKET_LABEL_KEYS: Record<DrinkTimeBucket["key"], MessageKey> = {
  overnight: "settings.statistics.bucket.overnight",
  morning: "settings.statistics.bucket.morning",
  afternoon: "settings.statistics.bucket.afternoon",
  evening: "settings.statistics.bucket.evening",
};

function formatShortDate(date: Date, locale: Locale) {
  return date.toLocaleDateString(locale, { month: "numeric", day: "numeric" });
}

function formatCount(value: number, locale: Locale) {
  return new Intl.NumberFormat(locale).format(value);
}

function WaterTrendChart({
  days,
  period,
  goal,
}: {
  days: DrinkDaySummary[];
  period: number;
  goal: number;
}) {
  const { t, locale } = useI18n();
  // 横轴按日期倒序：最近的一天在最左边，越往右越早（与移动端一致）。
  // 数据源本身是从旧到新的，这里只反转渲染顺序。
  const orderedDays = [...days].reverse();
  const highestValue = Math.max(goal, ...days.map((day) => day.total), 1);
  const chartMax = Math.ceil(highestValue / 500) * 500;
  const goalHeight = Math.min((goal / chartMax) * 100, 100);

  return (
    <div className="rounded-lg border p-4 shadow-xs">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-medium">
            {t("settings.statistics.chart.title")}
          </h4>
          <p className="text-xs text-muted-foreground">
            {t("settings.statistics.chart.description")}
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-blue-500" />
            {t("settings.statistics.chart.intake")}
          </span>
          <span className="flex items-center gap-1">
            <span className="h-px w-3 border-t border-dashed border-emerald-500" />
            {t("settings.statistics.chart.goal")}
          </span>
        </div>
      </div>

      <div className="flex gap-2">
        <div className="flex h-40 w-8 shrink-0 flex-col justify-between pb-5 text-right text-[10px] text-muted-foreground">
          <span>{formatCount(chartMax, locale)}</span>
          <span>{formatCount(Math.round(chartMax / 2), locale)}</span>
          <span>0</span>
        </div>
        <div className="relative h-40 flex-1">
          <div className="absolute inset-x-0 top-0 bottom-5 border-b">
            <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
            {goal > 0 && (
              <div
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-emerald-500/80"
                style={{ bottom: `${goalHeight}%` }}
              />
            )}
            <div className="absolute inset-0 flex items-end gap-1">
              {orderedDays.map((day, index) => {
                const barHeight = Math.min((day.total / chartMax) * 100, 100);
                const showLabel =
                  period === 7 ||
                  index % 5 === 0 ||
                  index === orderedDays.length - 1;

                return (
                  <div
                    key={day.key}
                    className="group relative flex h-full min-w-0 flex-1 items-end"
                    title={t("settings.statistics.chart.tooltip", {
                      date: formatShortDate(day.date, locale),
                      total: day.total,
                      goal: day.goal,
                    })}
                  >
                    <div
                      className="w-full min-w-[3px] rounded-t-sm bg-blue-500 transition-[height] duration-300 group-hover:bg-blue-600"
                      style={{
                        height:
                          day.total > 0 ? `${Math.max(barHeight, 2)}%` : 0,
                      }}
                    />
                    {showLabel && (
                      <span className="absolute top-full left-1/2 mt-1 -translate-x-1/2 whitespace-nowrap text-[9px] text-muted-foreground">
                        {formatShortDate(day.date, locale)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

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

function DrinkPatternCards({ analysis }: { analysis: DrinkPatternAnalysis }) {
  const { t } = useI18n();
  return (
    <div className="mt-4 grid grid-cols-1 gap-3">
      <div className="rounded-lg border p-4 shadow-xs">
        <div className="mb-3 flex items-center gap-2">
          <Clock3 className="h-4 w-4 text-cyan-500" />
          <div>
            <h4 className="text-sm font-medium">
              {t("settings.statistics.pattern.timing.title")}
            </h4>
            <p className="text-[11px] text-muted-foreground">
              {t("settings.statistics.pattern.timing.description", {
                count: analysis.totalEntries,
              })}
            </p>
          </div>
        </div>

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
      </div>

      <div className="rounded-lg border p-4 shadow-xs">
        <div className="mb-3 flex items-center gap-2">
          <TimerReset className="h-4 w-4 text-violet-500" />
          <div>
            <h4 className="text-sm font-medium">
              {t("settings.statistics.pattern.interval.title")}
            </h4>
            <p className="text-[11px] text-muted-foreground">
              {t("settings.statistics.pattern.interval.description")}
            </p>
          </div>
        </div>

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
      </div>
    </div>
  );
}

function ProStatsTeaser() {
  const { t } = useI18n();
  useEffect(() => {
    // 用户真的滚到锁定区域才上报，是最强的付费意愿信号。
    trackFunnel("pro_need_signal", {
      surface: "stats_lock",
      signal: "heatmap_locked",
    });
    trackFunnel("pro_view", { surface: "stats_lock" });
  }, []);
  return (
    <section className="mt-4 overflow-hidden rounded-lg border shadow-xs">
      <div className="flex items-center justify-between gap-2 px-4 pt-4">
        <div>
          <h4 className="flex items-center gap-1.5 text-sm font-medium">
            <Lock className="h-3.5 w-3.5 text-amber-500" />
            {t("settings.statistics.heatmap.title")}
          </h4>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("settings.statistics.heatmap.description")}
          </p>
        </div>
        <Sparkles className="h-4 w-4 shrink-0 text-amber-500" />
      </div>
      <div
        aria-hidden
        className="mt-3 grid grid-cols-[repeat(26,minmax(0,1fr))] gap-1 px-4 pb-4"
      >
        {Array.from({ length: 52 }, (_, index) => (
          <span
            key={index}
            className="aspect-square rounded-[2px] bg-muted"
            style={{
              opacity: 0.35 + ((index * 7) % 10) / 20,
            }}
          />
        ))}
      </div>
      <div className="border-t bg-muted/30 px-4 py-3">
        <p className="text-sm font-medium">{t("pro.locked.title")}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("pro.locked.description")}
        </p>
        <Button
          asChild
          size="sm"
          className="mt-3 h-8"
          onClick={() =>
            trackFunnel("pro_cta_click", {
              surface: "stats_lock",
              channel: "play",
            })
          }
        >
          <Link href="/setting/pro">{t("pro.upgrade")}</Link>
        </Button>
      </div>
    </section>
  );
}

export default function StatisticsPage() {
  const { t } = useI18n();
  const { hasFeature } = useEntitlement();
  const canExport = hasFeature("stats.export");
  const canHeatmap = hasFeature("stats.heatmap");
  const StatsPanel = proModule.StatsPanel;
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(7);
  const [revision, setRevision] = useState(0);
  const [goal, setGoal] = useState(0);
  const [reminders, setReminders] = useState(() => summarizeReminders([]));
  const [reminderError, setReminderError] = useState(false);
  const [days, setDays] = useState<DrinkDaySummary[]>([]);
  const [historyEntries, setHistoryEntries] = useState<
    Array<[string, DrinkHistoryValue]>
  >([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(false);
  const [streak, setStreak] = useState<StreakInfo | null>(null);

  // 系统通知里点「+Xml」由 Rust 落盘后广播，桥接层转成 emitRefresh；
  // 桌面端订阅后统计才会跟着更新。
  useEffect(() => onRefresh(() => setRevision(value => value + 1)), []);
  // 桌面窗口常开、跨过零点不会重新挂载，数字会停在昨天。
  useDayChange(() => setRevision(value => value + 1));

  useEffect(() => {
    let cancelled = false;

    async function loadStatistics() {
      setLoading(true);
      setError(false);

      try {
        const [configStore, historyStore] = await Promise.all([
          load(STORE_NAME.config, { autoSave: false }),
          load(STORE_NAME.drink_history, { autoSave: false }),
        ]);
        const alertConfig = await configStore.get<{ gold?: string | number }>(
          "alert"
        );
        const currentGoal = Number(alertConfig?.gold) || 0;
        // 始终读最近 365 天：年度视图与热力图需要完整数据，周期只影响展示切片。
        const dates = getRecentDates(365);
        try {
          const reminderStore = await load(STORE_NAME.reminder_history, { autoSave: false });
          const reminderDates = dates.slice(-period);
          const records = await Promise.all(reminderDates.map(date => reminderStore.get(getLocalDateKey(date))));
          if (!cancelled) {
            setReminders(summarizeReminders(records));
            setReminderError(false);
          }
        } catch {
          if (!cancelled) setReminderError(true);
        }
        const values = await Promise.all(
          dates.map((date) =>
            historyStore.get<DrinkHistoryValue>(getLocalDateKey(date))
          )
        );
        const streakInfo = await getStreak();

        if (!cancelled) {
          setStreak(streakInfo);
          const periodEntries = dates.map(
            (date, index) =>
              [getLocalDateKey(date), values[index]] as [
                string,
                DrinkHistoryValue
              ]
          );
          setGoal(currentGoal);
          setDays(summarizeDrinkDays(dates, values, currentGoal));
          setHistoryEntries(periodEntries);
        }
      } catch (loadError) {
        console.error("加载饮水统计失败:", loadError);
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadStatistics();
    return () => {
      cancelled = true;
    };
  }, [period, revision]);

  const visibleDays = useMemo(
    () => days.slice(-period),
    [days, period]
  );
  const visibleEntries = useMemo(
    () => historyEntries.slice(-period),
    [historyEntries, period]
  );

  const summary = useMemo(() => {
    const total = visibleDays.reduce((sum, day) => sum + day.total, 0);
    return {
      average: visibleDays.length
        ? Math.round(total / visibleDays.length)
        : 0,
      completedDays: visibleDays.filter((day) => day.completed).length,
      today: visibleDays.at(-1)?.total || 0,
    };
  }, [visibleDays]);

  const patternAnalysis = useMemo(
    () => analyzeDrinkPatterns(visibleEntries, goal),
    [visibleEntries, goal]
  );

  const hasLegacyData = visibleDays.some(
    (day) => day.total > 0 && !day.hasHistoricalGoal
  );

  const handleExport = async () => {
    if (!canExport) {
      toast.info(t("pro.locked.description"));
      return;
    }
    setExporting(true);
    try {
      const [configStore, historyStore] = await Promise.all([
        load(STORE_NAME.config, { autoSave: false }),
        load(STORE_NAME.drink_history, { autoSave: false }),
      ]);
      const [alertConfig, entries] = await Promise.all([
        configStore.get<{ gold?: string | number }>("alert"),
        historyStore.entries<DrinkHistoryValue>(),
      ]);
      const historyEntries = entries.filter(([key]) => /^\d{8}$/.test(key));

      if (historyEntries.length === 0) {
        track("data_export_csv", { period: String(period), result: "empty" });
        toast.info(t("settings.statistics.export.empty"));
        return;
      }

      const csv = exportDrinkHistoryCsv(
        historyEntries,
        Number(alertConfig?.gold) || 0,
        (key) => t(key)
      );
      const savedPath = await invoke<string | null>("save_drink_history_csv", {
        content: csv,
      });

      if (savedPath) {
        track("data_export_csv", { period: String(period), result: "success" });
        toast.success(t("settings.statistics.export.success"));
      }
    } catch (exportError) {
      console.error("导出饮水记录失败:", exportError);
      track("data_export_csv", { period: String(period), result: "failed" });
      toast.error(t("settings.statistics.export.failed"));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-medium">
            {t("settings.statistics.title")}
          </h3>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.statistics.description")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" disabled={loading} onClick={() => setRevision(value => value + 1)}>{t("settings.statistics.refresh")}</Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2.5 text-xs"
            disabled={exporting}
            onClick={handleExport}
          >
            {canExport ? (
              <Download className="h-3.5 w-3.5" />
            ) : (
              <Lock className="h-3.5 w-3.5" />
            )}
            {exporting
              ? t("settings.statistics.exporting")
              : t("settings.statistics.export")}
          </Button>
          <div className="flex rounded-md border p-0.5">
            {PERIODS.map((value) => {
              const locked = !FREE_PERIODS.has(value);
              return (
                <Button
                  key={value}
                  size="sm"
                  variant={period === value ? "secondary" : "ghost"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => {
                    if (locked) {
                      trackFunnel("pro_need_signal", {
                        surface: "stats_lock",
                        signal: "year_period_locked",
                        period: String(value),
                      });
                      toast.info(t("pro.locked.description"));
                      return;
                    }
                    if (value !== period) {
                      track("data_period_changed", {
                        from: String(period),
                        to: String(value),
                      });
                      if (value === 365) {
                        trackFunnel("pro_first_use", {
                          surface: "stats_lock",
                          feature: "stats.year",
                        });
                      }
                    }
                    setPeriod(value);
                  }}
                >
                  {locked && <Lock className="mr-1 h-3 w-3" />}
                  {t("settings.statistics.period", { days: value })}
                </Button>
              );
            })}
          </div>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {t("settings.statistics.error.load")}
        </div>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3">
            <div className="rounded-lg border p-3 shadow-xs">
              <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                <Droplets className="h-4 w-4 text-blue-500" />
                {t("settings.statistics.today")}
              </div>
              <p className="text-xl font-semibold">
                {loading ? "--" : summary.today}
                <span className="ml-1 text-xs font-normal text-muted-foreground">ml</span>
              </p>
            </div>
            <div className="rounded-lg border p-3 shadow-xs">
              <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                <TrendingUp className="h-4 w-4 text-indigo-500" />
                {t("settings.statistics.average")}
              </div>
              <p className="text-xl font-semibold">
                {loading ? "--" : summary.average}
                <span className="ml-1 text-xs font-normal text-muted-foreground">ml</span>
              </p>
            </div>
            <div className="rounded-lg border p-3 shadow-xs">
              <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                <Target className="h-4 w-4 text-emerald-500" />
                {t("settings.statistics.completedDays")}
              </div>
              <p className="text-xl font-semibold">
                {loading ? "--" : summary.completedDays}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  {t("settings.statistics.daysUnit")}
                </span>
              </p>
            </div>
            <div className="rounded-lg border p-3 shadow-xs">
              <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                <Flame className="h-4 w-4 text-orange-500" />
                {t("settings.statistics.streak")}
              </div>
              <p className="text-xl font-semibold">
                {loading || !streak ? "--" : streak.current}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  {t("settings.statistics.daysUnit")}
                </span>
              </p>
              {!loading && streak && streak.best > 0 && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {t("settings.statistics.streakBest", { days: streak.best })}
                </p>
              )}
            </div>
          </div>

          {loading ? (
            <div className="flex h-56 items-center justify-center rounded-lg border text-sm text-muted-foreground">
              {t("settings.statistics.loading")}
            </div>
          ) : (
            <>
              <WaterTrendChart
                days={visibleDays}
                period={period}
                goal={goal}
              />
              {StatsPanel && canHeatmap ? (
                <StatsPanel days={days} goal={goal} period={period} />
              ) : (
                <ProStatsTeaser />
              )}
              <DrinkPatternCards analysis={patternAnalysis} />
              <section
                className="mt-4 rounded-lg border p-4 shadow-xs"
                aria-label={t("settings.statistics.reminder.title")}
              >
                <h4 className="text-sm font-medium">
                  {t("settings.statistics.reminder.title")}
                </h4>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("settings.statistics.reminder.description")}
                </p>
                {reminderError ? (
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
                        <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-medium">{value}</dd></div>
                      ))}
                    </dl>
                    {reminders.completed === 0 && (
                      <p className="mt-3 text-xs text-muted-foreground">
                        {t("settings.statistics.reminder.empty")}
                      </p>
                    )}
                  </>
                )}
                <p className="mt-3 text-xs text-muted-foreground">
                  {t("settings.statistics.reminder.note")}
                </p>
              </section>
              <p className="mt-2 text-[11px] text-muted-foreground">
                {t("settings.statistics.note")}
              </p>
            </>
          )}

          {hasLegacyData && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              {t("settings.statistics.legacy", { goal })}
            </p>
          )}
        </>
      )}
    </div>
  );
}
