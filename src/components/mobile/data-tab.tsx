"use client";

import { useState, type ReactNode } from "react";
import { Download } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { load } from "@tauri-apps/plugin-store";
import { toast } from "sonner";
import { useDrinkData } from "@/hooks/use-drink-data";
import { useYearHeatmap } from "@/hooks/use-year-heatmap";
import { useEntitlement } from "@/hooks/use-entitlement";
import { useBillingPrice } from "@/hooks/use-billing-price";
import { StatsPanel } from "@/components/stats-panel";
import { exportDrinkBackup } from "@/lib/data-backup";
import { STORE_NAME } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { ProUncertainHint } from "@/components/pro-uncertain";
import {
  exportDrinkHistoryCsv,
  getLocalDateKey,
  getRecentDates,
  summarizeDrinkDays,
  type DrinkDaySummary,
  type DrinkPatternAnalysis,
  type DrinkTimeBucket,
  type DrinkTypeBucket,
} from "@/lib/drink-history";
import type { DrinkHistoryValue } from "@/lib/drink-day";
import type { ReminderSummary } from "@/lib/reminder-history";
import {
  MobileEmpty,
  MobileRow,
  MobileSection,
} from "./ui";
import { ProIntroSheet } from "./pro-intro-sheet";
import { cn } from "@/lib/utils";
import { track, trackFunnel, trackOnce } from "@/lib/analytics";
import { useI18n, WEEKDAY_SHORT_KEYS, type MessageKey } from "@/lib/i18n";
import { DRINK_TYPE_LABEL_KEYS } from "@/lib/drink-types";
import { drinkTypeBarClass } from "@/components/drink-type-picker";

const BUCKET_LABEL_KEYS: Record<DrinkTimeBucket["key"], MessageKey> = {
  overnight: "settings.statistics.bucket.overnight",
  morning: "settings.statistics.bucket.morning",
  afternoon: "settings.statistics.bucket.afternoon",
  evening: "settings.statistics.bucket.evening",
};

type Translate = ReturnType<typeof useI18n>["t"];

const RANGE = 30; // 习惯、饮品、提醒统一按近 30 天统计
const WEEK = 7;

function formatInterval(minutes: number | null, t: Translate) {
  if (minutes === null) return "--";
  if (minutes < 1) return t("settings.statistics.interval.lessThanMinute");
  const rounded = Math.round(minutes);
  if (rounded < 60)
    return t("settings.statistics.interval.minutes", { minutes: rounded });
  const hours = Math.floor(rounded / 60);
  const remaining = rounded % 60;
  return remaining
    ? t("settings.statistics.interval.hoursMinutes", {
        hours,
        minutes: remaining,
      })
    : t("settings.statistics.interval.hours", { hours });
}

function averageOf(days: DrinkDaySummary[]) {
  if (days.length === 0) return 0;
  return Math.round(
    days.reduce((sum, day) => sum + day.total, 0) / days.length
  );
}

/** 卡片内标题行：标题在左，统计口径用胶囊标注，不再让周期切换按钮出现。 */
function CardHead({
  title,
  chip,
  action,
}: {
  title: string;
  chip?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-[15px] font-semibold leading-5">{title}</h2>
      {action ??
        (chip && (
          <span className="shrink-0 rounded-full bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400">
            {chip}
          </span>
        ))}
    </div>
  );
}

/** 最近 7 天的圆环：达标实心、未达标浅色、今天加粗，一眼看出哪天偏弱。 */
function WeekRings({
  days,
  todayKey,
}: {
  days: DrinkDaySummary[];
  todayKey: string;
}) {
  const { t } = useI18n();
  return (
    <div className="mt-4 grid grid-cols-7 gap-1">
      {days.map((day) => {
        const isToday = getLocalDateKey(day.date) === todayKey;
        const ratio = day.goal > 0 ? Math.min(day.total / day.goal, 1) : 0;
        const percent = Math.round(ratio * 100);
        return (
          <div key={day.key} className="min-w-0 text-center">
            <span
              className={cn(
                "mb-1 block text-[11px] leading-4",
                isToday
                  ? "font-medium text-foreground"
                  : "text-muted-foreground"
              )}
            >
              {isToday
                ? t("mobile.data.today")
                : t(WEEKDAY_SHORT_KEYS[day.date.getDay()])}
            </span>
            <svg viewBox="0 0 40 40" className="mx-auto h-10 w-10" aria-hidden>
              <circle
                cx="20"
                cy="20"
                r="16"
                fill="none"
                strokeWidth="3"
                className={
                  isToday
                    ? "stroke-blue-200 dark:stroke-blue-800"
                    : "stroke-slate-200 dark:stroke-slate-700"
                }
              />
              {percent > 0 && (
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  fill="none"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray={`${percent} 100`}
                  transform="rotate(-90 20 20)"
                  className={
                    isToday
                      ? "stroke-blue-500"
                      : day.completed
                        ? "stroke-blue-600"
                        : "stroke-blue-300 dark:stroke-blue-700"
                  }
                />
              )}
            </svg>
            <span
              className={cn(
                "mt-1 block text-[11px] tabular-nums",
                day.completed || isToday
                  ? "font-medium text-foreground"
                  : "text-muted-foreground"
              )}
            >
              {day.total > 0 ? `${(day.total / 1000).toFixed(1)}L` : "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** 本周与上周的日均对比：两根细条，比一句话更直观。 */
function WeekCompare({
  thisAverage,
  lastAverage,
}: {
  thisAverage: number;
  lastAverage: number;
}) {
  const { t, locale } = useI18n();
  if (lastAverage <= 0) return null;
  const max = Math.max(thisAverage, lastAverage, 1);
  const format = (value: number) => new Intl.NumberFormat(locale).format(value);
  const change = Math.round(((thisAverage - lastAverage) / lastAverage) * 100);
  const rows = [
    { label: t("mobile.data.week.last"), value: lastAverage, current: false },
    { label: t("mobile.data.week.title"), value: thisAverage, current: true },
  ];
  return (
    <div className="mt-4 space-y-2 border-t border-border/60 pt-3">
      {rows.map((row) => (
        <div
          key={row.label}
          className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-2 text-[12px]"
        >
          <span className="text-muted-foreground">{row.label}</span>
          <span className="h-1.5 overflow-hidden rounded-full bg-muted">
            <span
              className={cn(
                "block h-full rounded-full",
                row.current
                  ? "bg-blue-500"
                  : "bg-blue-200 dark:bg-blue-900"
              )}
              style={{ width: `${(row.value / max) * 100}%` }}
            />
          </span>
          <span className="tabular-nums text-muted-foreground">
            {format(row.value)}
            {row.current && change !== 0 && (
              <em
                className={cn(
                  "ml-1 font-medium not-italic",
                  change > 0
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-muted-foreground"
                )}
              >
                {change > 0 ? "+" : ""}
                {change}%
              </em>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

function HabitCard({ analysis }: { analysis: DrinkPatternAnalysis }) {
  const { t, locale } = useI18n();
  const format = (value: number) => new Intl.NumberFormat(locale).format(value);
  const best = analysis.timeBuckets.reduce<DrinkTimeBucket | null>(
    (top, bucket) =>
      bucket.amount > 0 && (!top || bucket.amount > top.amount) ? bucket : top,
    null
  );
  return (
    <MobileSection>
      <CardHead
        title={t("mobile.data.habit.title")}
        chip={t("mobile.data.range30")}
      />
      {analysis.totalEntries === 0 ? (
        <div className="mt-3">
          <MobileEmpty
            title={t("mobile.data.habit.emptyTitle")}
            description={t("mobile.data.habit.emptyDescription")}
          />
        </div>
      ) : (
        <>
          <div className="mt-4 space-y-3">
            {analysis.timeBuckets.map((bucket) => (
              <div key={bucket.key}>
                <div className="mb-1 flex items-baseline justify-between gap-2 text-[12px]">
                  <span>{t(BUCKET_LABEL_KEYS[bucket.key])}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {format(bucket.amount)} ml
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      bucket.key === best?.key
                        ? "bg-blue-500"
                        : "bg-blue-300 dark:bg-blue-800"
                    )}
                    style={{ width: `${bucket.percentage}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-start justify-between gap-3 border-t border-border/60 pt-3">
            <div>
              <p className="text-[11px] text-muted-foreground">
                {t("mobile.data.interval.average")}
              </p>
              <p className="mt-0.5 text-[15px] font-semibold">
                {formatInterval(analysis.averageIntervalMinutes, t)}
              </p>
            </div>
            {best && (
              <div className="text-right">
                <p className="text-[11px] text-muted-foreground">
                  {t("mobile.data.habit.best")}
                </p>
                <p className="mt-0.5 text-[15px] font-semibold">
                  {t(BUCKET_LABEL_KEYS[best.key])}
                </p>
              </div>
            )}
          </div>
        </>
      )}
    </MobileSection>
  );
}

/** 饮品构成 + 提醒统计并排，两张低密度整卡合并成一张。 */
function AnalysisCard({
  buckets,
  reminders,
  error,
}: {
  buckets: DrinkTypeBucket[];
  reminders: ReminderSummary;
  error: boolean;
}) {
  const { t } = useI18n();
  // 饮品类型最多 16 种，半栏里只展示 Top 3，其余合并成一段，避免把卡撑长。
  const topBuckets = buckets.slice(0, 3);
  const restPercentage = buckets
    .slice(3)
    .reduce((sum, bucket) => sum + bucket.percentage, 0);
  const reminderRows: Array<[string, number]> = [
    [t("mobile.data.reminder.done"), reminders.completed],
    [t("mobile.data.reminder.confirmed"), reminders.confirmed],
    [t("mobile.data.reminder.skipped"), reminders.skipped],
    [t("mobile.data.reminder.timedOut"), reminders.timedOut],
  ];
  return (
    <MobileSection>
      <div className="grid grid-cols-[1.1fr_1fr] gap-4">
        <div className="min-w-0">
          <p className="text-[14px] font-medium">
            {t("mobile.data.type.title")}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {t("mobile.data.range30")}
          </p>
          {buckets.length === 0 ? (
            <p className="mt-3 text-[12px] leading-5 text-muted-foreground">
              {t("mobile.data.type.emptyDescription")}
            </p>
          ) : (
            <>
              <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-muted">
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
                    className="flex items-center justify-between gap-2 text-[12px]"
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
                  <div className="flex items-center justify-between gap-2 text-[12px]">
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
        </div>
        <div className="min-w-0 border-l border-border/60 pl-4">
          <p className="text-[14px] font-medium">
            {t("mobile.data.reminder.short")}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {t("mobile.data.range30")}
          </p>
          {error ? (
            <p role="alert" className="mt-3 text-[12px] text-destructive">
              {t("mobile.data.reminder.error")}
            </p>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-2">
              {reminderRows.map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-lg bg-muted/60 px-2 py-1.5"
                >
                  <p className="text-[10px] text-muted-foreground">{label}</p>
                  <p className="mt-0.5 text-[13px] font-medium tabular-nums">
                    {value}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </MobileSection>
  );
}

/** 权益还在读取 / 无法确认时的灰格占位，形状与真实热力图一致。 */
function HeatmapPlaceholder() {
  return (
    <div aria-hidden className="grid grid-cols-[repeat(26,minmax(0,1fr))] gap-1">
      {Array.from({ length: 52 }, (_, index) => (
        <span
          key={index}
          className="aspect-square rounded-[2px] bg-muted"
          style={{ opacity: 0.35 + ((index * 7) % 10) / 20 }}
        />
      ))}
    </div>
  );
}

export function DataTab() {
  const { t } = useI18n();
  const price = useBillingPrice();
  const unlockLabel = price
    ? t("pro.status.unlockWithPrice", { price })
    : t("pro.status.unlock");
  const [proOpen, setProOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  // 权益落定前（含超时确认不了）不能当成未解锁：否则已购用户每次进「数据」页
  // 都会先看到灰格 + 解锁按钮，再翻成热力图。
  const { hasFeature, loading: entitlementLoading, uncertain, refresh } =
    useEntitlement();
  const canHeatmap =
    !entitlementLoading && !uncertain && hasFeature("stats.heatmap");
  const canExportCsv =
    !entitlementLoading && !uncertain && hasFeature("stats.export");
  // 免费版只读最近 30 天做真实预览，Pro 才读满一年，避免白读 365 次 store。
  const { days: yearDays, goal: yearGoal } = useYearHeatmap(
    !uncertain,
    canHeatmap ? 365 : 30
  );

  // 一次读 30 天：本周圆环、习惯、饮品与提醒都从这一份数据里切片。
  const {
    days,
    analysis,
    reminders,
    reminderError,
    loading,
    error,
    goal,
    streak,
  } = useDrinkData(RANGE);
  const todayKey = getLocalDateKey(new Date());
  // 新装或预览环境还没有记录时也要铺出 7 个空圆环，避免「本周」卡塌成一条标题。
  const weekDays =
    days.length > 0
      ? days.slice(-WEEK)
      : summarizeDrinkDays(getRecentDates(WEEK), [], goal);
  const weekAverage = averageOf(weekDays);
  const lastWeekAverage = averageOf(days.slice(-WEEK * 2, -WEEK));
  // 全新安装每天都会写入当天目标；只有从桌面导入的旧格式数字总量才缺少它。
  const hasLegacyData = days.some(
    (day) => day.total > 0 && !day.hasHistoricalGoal
  );

  /** 导出备份：与「我的 › 备份」同一个实现，这里只是更顺手的入口。 */
  async function handleExport() {
    setExporting(true);
    try {
      const path = await exportDrinkBackup();
      track("backup_export", {
        result: path ? "success" : "canceled",
        surface: "data_tab",
      });
      if (path) toast.success(t("settings.data.backup.saved"));
    } catch {
      track("backup_export", { result: "failed", surface: "data_tab" });
      toast.error(t("settings.data.error"));
    } finally {
      setExporting(false);
    }
  }

  /** Pro 的 CSV 导出：与桌面端同一套字段，手机端走系统分享面板。 */
  async function handleExportCsv() {
    setExportingCsv(true);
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
        toast.info(t("settings.statistics.export.empty"));
        return;
      }

      const csv = exportDrinkHistoryCsv(
        historyEntries,
        Number(alertConfig?.gold) || 0,
        (key) => t(key)
      );
      const saved = await invoke<string | null>("save_drink_history_csv", {
        content: csv,
      });
      if (saved) toast.success(t("settings.statistics.export.success"));
    } catch {
      toast.error(t("settings.statistics.export.failed"));
    } finally {
      setExportingCsv(false);
    }
  }

  return (
    <>
      {error ? (
        <MobileSection>
          <p role="alert" className="text-sm text-destructive">
            {t("mobile.data.error")}
          </p>
        </MobileSection>
      ) : (
        <>
          <MobileSection>
            <CardHead
              title={t("mobile.data.week.title")}
              action={
                !loading && streak && streak.current > 0 ? (
                  <span className="shrink-0 rounded-full bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                    {t("mobile.data.week.streak", { days: streak.current })}
                  </span>
                ) : undefined
              }
            />
            {loading ? (
              <div className="mt-4 h-24 animate-pulse rounded-xl bg-muted/40" />
            ) : (
              <>
                <WeekRings days={weekDays} todayKey={todayKey} />
                <WeekCompare
                  thisAverage={weekAverage}
                  lastAverage={lastWeekAverage}
                />
              </>
            )}
          </MobileSection>

          <HabitCard analysis={analysis} />
          <AnalysisCard
            buckets={analysis.typeBuckets}
            reminders={reminders}
            error={reminderError}
          />

          {/*
            免费版给最近 30 天真实预览，Pro 才展开全年；未解锁时预览下方
            直接给解锁入口。权益还在读时只留灰格形状，避免已购用户冷启动
            时被自己的付费能力拒之门外。
          */}
          <MobileSection>
            <CardHead
              title={t("mobile.data.pro.title")}
              action={
                <span className="shrink-0 rounded-full bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                  Pro
                </span>
              }
            />
            <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
              {t("mobile.data.pro.desc")}
            </p>
            <div className="mt-3">
              {entitlementLoading ? (
                <HeatmapPlaceholder />
              ) : uncertain ? (
                <>
                  <HeatmapPlaceholder />
                  <ProUncertainHint onRetry={refresh} className="mt-3" />
                </>
              ) : yearDays.length === 0 ? (
                // 预览环境或读取失败时仍保留网格形状，避免卡片突然只剩标题。
                <HeatmapPlaceholder />
              ) : (
                <>
                  <StatsPanel
                    days={yearDays}
                    goal={yearGoal}
                    period={canHeatmap ? 365 : 30}
                    showExport={false}
                    // 外层「本周」卡已经给出达标与连续统计，热力图只保留网格。
                    showSummary={false}
                    // 免费版与 Pro 用同一套全年网格铺满屏宽；免费版只是最近 30 天有数据。
                    fill
                    // 外层 MobileSection 已提供卡片与「年度热力图」标题，嵌入模式去掉
                    // StatsPanel 自带的重复标题/描述与外框，避免框套框与文案重复。
                    embedded
                  />
                  {canHeatmap ? (
                    canExportCsv && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-3 h-8"
                        disabled={exportingCsv}
                        onClick={() => void handleExportCsv()}
                      >
                        <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
                        {t("settings.statistics.export")}
                      </Button>
                    )
                  ) : (
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <p className="text-[12px] leading-5 text-muted-foreground">
                        {t("mobile.data.pro.locked")}
                      </p>
                      <Button
                        size="sm"
                        className="h-8 shrink-0"
                        onClick={() => {
                          trackFunnel(
                            "pro_need_signal",
                            {
                              surface: "stats_lock",
                              reason: "heatmap_locked",
                            },
                            "pro_need_signal:stats_lock"
                          );
                          setProOpen(true);
                        }}
                      >
                        {unlockLabel}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          </MobileSection>

          <MobileSection>
            <MobileRow
              title={t("mobile.data.export.title")}
              description={t("mobile.data.export.desc")}
              control={
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-10"
                  disabled={exporting}
                  onClick={() => void handleExport()}
                >
                  <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
                  {t("mobile.data.export.title")}
                </Button>
              }
            />
          </MobileSection>

          {hasLegacyData && (
            <p className="px-1 text-[11px] leading-5 text-muted-foreground">
              {t("mobile.data.legacy", { goal: goal || "--" })}
            </p>
          )}
          <p className="px-1 pb-2 text-[11px] leading-5 text-muted-foreground">
            {t("mobile.data.note")}
          </p>
        </>
      )}

      <ProIntroSheet open={proOpen} onClose={() => setProOpen(false)} />
    </>
  );
}
