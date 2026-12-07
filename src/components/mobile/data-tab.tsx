"use client";

import { useState } from "react";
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
  MobileSegmented,
  MobileStat,
} from "./ui";
import { ProIntroSheet } from "./pro-intro-sheet";
import { cn } from "@/lib/utils";
import { track, trackFunnel } from "@/lib/analytics";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { DRINK_TYPE_LABEL_KEYS } from "@/lib/drink-types";
import { drinkTypeBarClass, drinkTypeIcon } from "@/components/drink-type-picker";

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
  const remaining = rounded % 60;
  return remaining
    ? t("settings.statistics.interval.hoursMinutes", {
        hours,
        minutes: remaining,
      })
    : t("settings.statistics.interval.hours", { hours });
}

/** Horizontally scrollable bars: 30 days no longer compress into 6px columns. */
function TrendChart({
  days,
  goal,
}: {
  days: DrinkDaySummary[];
  goal: number;
}) {
  const { t } = useI18n();
  const chartMax = Math.max(
    Math.ceil(Math.max(goal, ...days.map((day) => day.total), 1) / 500) * 500,
    500
  );
  const goalHeight = Math.min((goal / chartMax) * 100, 100);
  const width = Math.max(days.length * 20, 320);
  // 横轴按日期倒序：最近的一天在最左边，越往右越早。数据源本身是
  // 从旧到新的，这里只反转渲染顺序，汇总/分析仍使用原始顺序。
  const orderedDays = [...days].reverse();

  return (
    <div className="mobile-scroll-x -mx-1 overflow-x-auto overflow-y-hidden px-1 pb-2">
      <div className="relative h-44" style={{ width }}>
        <div className="absolute inset-x-0 bottom-6 border-b border-border" />
        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-border/70" />
        {goal > 0 && (
          <div
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-emerald-500/80"
            style={{ bottom: `calc(1.5rem + ${goalHeight * 0.86}%)` }}
          />
        )}
        <div className="absolute inset-x-0 top-0 bottom-6 flex items-end gap-1">
          {orderedDays.map((day, index) => {
            const height = Math.min((day.total / chartMax) * 100, 100);
            const showLabel =
              orderedDays.length <= 7 ||
              index % 5 === 0 ||
              index === orderedDays.length - 1;
            return (
              <div
                key={day.key}
                className="relative flex h-full min-w-[14px] flex-1 items-end"
                title={t("mobile.data.trend.tooltip", {
                  date: `${day.date.getMonth() + 1}/${day.date.getDate()}`,
                  total: day.total,
                })}
              >
                <div
                  className={cn(
                    "w-full rounded-t-sm transition-[height] duration-300",
                    day.completed ? "bg-emerald-500" : "bg-blue-500"
                  )}
                  style={{ height: day.total > 0 ? `${Math.max(height, 2)}%` : 0 }}
                />
                {showLabel && (
                  <span className="absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap text-[10px] text-muted-foreground">
                    {day.date.getMonth() + 1}/{day.date.getDate()}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">
        {t("mobile.data.trend.note", { max: chartMax })}
      </p>
    </div>
  );
}

function PatternCards({ analysis }: { analysis: DrinkPatternAnalysis }) {
  const { t } = useI18n();
  return (
    <MobileSection title={t("mobile.data.habit.title")}>
      <p className="mb-3 text-xs text-muted-foreground">
        {t("mobile.data.habit.description", { count: analysis.totalEntries })}
      </p>
      {analysis.totalEntries === 0 ? (
        <MobileEmpty
          title={t("mobile.data.habit.emptyTitle")}
          description={t("mobile.data.habit.emptyDescription")}
        />
      ) : (
        <div className="space-y-3">
          {analysis.timeBuckets.map((bucket) => (
            <div key={bucket.key}>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium">
                  {t(BUCKET_LABEL_KEYS[bucket.key])}
                  <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                    {bucket.range}
                  </span>
                </span>
                <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                  {t("mobile.data.habit.entry", {
                    amount: bucket.amount,
                    count: bucket.count,
                  })}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-cyan-500 transition-[width] duration-300"
                  style={{ width: `${bucket.percentage}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 border-t border-border/60 pt-3">
        <p className="text-xs text-muted-foreground">
          {t("mobile.data.interval.average")}
        </p>
        <p className="mt-1 text-xl font-semibold">
          {formatInterval(analysis.averageIntervalMinutes, t)}
        </p>
        {analysis.intervalCount > 0 && (
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            {([
              ["settings.statistics.pattern.interval.shortest", analysis.shortestIntervalMinutes],
              ["settings.statistics.pattern.interval.median", analysis.medianIntervalMinutes],
              ["settings.statistics.pattern.interval.longest", analysis.longestIntervalMinutes],
            ] satisfies Array<readonly [MessageKey, number | null]>).map(([labelKey, value]) => (
              <div key={labelKey} className="rounded-lg bg-muted/60 py-2">
                <p className="text-[10px] text-muted-foreground">
                  {t(labelKey)}
                </p>
                <p className="mt-0.5 text-xs font-medium">
                  {formatInterval(value, t)}
                </p>
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-[11px] text-muted-foreground">
          {t("mobile.data.interval.note", { count: analysis.intervalCount })}
        </p>
      </div>
    </MobileSection>
  );
}

function TypeBreakdown({ buckets }: { buckets: DrinkTypeBucket[] }) {
  const { t } = useI18n();
  return (
    <MobileSection
      title={t("mobile.data.type.title")}
      description={t("mobile.data.type.description")}
    >
      {buckets.length === 0 ? (
        <MobileEmpty
          title={t("mobile.data.type.emptyTitle")}
          description={t("mobile.data.type.emptyDescription")}
        />
      ) : (
        <div className="space-y-3">
          {buckets.map((bucket) => {
            const Icon = drinkTypeIcon(bucket.type);
            return (
              <div key={bucket.type}>
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium">
                    <Icon
                      className="h-3.5 w-3.5 text-muted-foreground"
                      aria-hidden
                    />
                    {t(DRINK_TYPE_LABEL_KEYS[bucket.type])}
                  </span>
                  <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                    {t("mobile.data.type.entry", {
                      amount: bucket.amount,
                      count: bucket.count,
                      percentage: bucket.percentage,
                    })}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width] duration-300",
                      drinkTypeBarClass(bucket.type)
                    )}
                    style={{ width: `${bucket.percentage}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </MobileSection>
  );
}

function ReminderStats({
  reminders,
  error,
}: {
  reminders: ReminderSummary;
  error: boolean;
}) {
  const { t } = useI18n();
  const rows: Array<[string, string]> = [
    [
      t("settings.statistics.reminder.completed"),
      t("settings.statistics.reminder.count", { count: reminders.completed }),
    ],
    [
      t("settings.statistics.reminder.confirmed"),
      t("settings.statistics.reminder.count", { count: reminders.confirmed }),
    ],
    [
      t("mobile.data.reminder.skipped"),
      t("settings.statistics.reminder.count", { count: reminders.skipped }),
    ],
    [
      t("mobile.data.reminder.timedOut"),
      t("settings.statistics.reminder.count", { count: reminders.timedOut }),
    ],
    [
      t("settings.statistics.reminder.duration"),
      t("settings.statistics.reminder.durationValue", {
        minutes: Math.floor(reminders.displaySeconds / 60),
        seconds: reminders.displaySeconds % 60,
      }),
    ],
  ];

  return (
    <MobileSection
      title={t("mobile.data.reminder.title")}
      description={t("mobile.data.reminder.description")}
    >
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t("mobile.data.reminder.error")}
        </p>
      ) : (
        <dl className="grid grid-cols-2 gap-3">
          {rows.map(([label, value]) => (
            <div key={label} className="rounded-xl bg-muted/50 px-3 py-2">
              <dt className="text-[11px] text-muted-foreground">{label}</dt>
              <dd className="mt-1 text-sm font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {reminders.completed === 0 && !error && (
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          {t("mobile.data.reminder.empty")}
        </p>
      )}
    </MobileSection>
  );
}

/** 权益还在读取 / 无法确认时的灰格占位，形状与真实热力图一致。 */
function HeatmapPlaceholder() {
  return (
    <div
      aria-hidden
      className="grid grid-cols-[repeat(26,minmax(0,1fr))] gap-1"
    >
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
  const [periodValue, setPeriodValue] = useState<"7" | "30">("7");
  const period = periodValue === "7" ? 7 : 30;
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

  const {
    days,
    analysis,
    reminders,
    reminderError,
    summary,
    loading,
    error,
    goal,
    streak,
  } = useDrinkData(period);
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
      <MobileSection>
        <MobileSegmented
          value={periodValue}
          options={[
            { value: "7", label: t("mobile.data.period.7") },
            { value: "30", label: t("mobile.data.period.30") },
          ]}
          onChange={(next) => {
            if (next !== periodValue) {
              track("data_period_changed", { from: periodValue, to: next });
            }
            setPeriodValue(next);
          }}
          label={t("mobile.data.period.label")}
        />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <MobileStat label={t("mobile.data.today")} value={loading ? "--" : summary.today} unit="ml" />
          <MobileStat label={t("mobile.data.average")} value={loading ? "--" : summary.average} unit="ml" />
          <MobileStat
            label={t("mobile.data.completed")}
            value={loading ? "--" : summary.completedDays}
            unit={t("mobile.data.daysUnit")}
          />
          <MobileStat
            label={t("mobile.data.streak")}
            value={loading || !streak ? "--" : streak.current}
            unit={t("mobile.data.daysUnit")}
          />
        </div>
      </MobileSection>

      {error ? (
        <MobileSection>
          <p role="alert" className="text-sm text-destructive">
            {t("mobile.data.error")}
          </p>
        </MobileSection>
      ) : (
        <>
          <MobileSection
            title={t("mobile.data.trend.title")}
            description={t("mobile.data.trend.description", { goal: goal || "--" })}
          >
            <TrendChart days={days} goal={goal} />
          </MobileSection>
          <PatternCards analysis={analysis} />
          <TypeBreakdown buckets={analysis.typeBuckets} />
          <ReminderStats reminders={reminders} error={reminderError} />

          {/*
            免费版给最近 30 天真实预览，Pro 才展开全年；未解锁时预览下方
            直接给解锁入口。权益还在读时只留灰格形状，避免已购用户冷启动
            时被自己的付费能力拒之门外。
          */}
          <MobileSection
            title={t("mobile.data.pro.title")}
            description={t("mobile.data.pro.desc")}
          >
            {entitlementLoading ? (
              <HeatmapPlaceholder />
            ) : uncertain ? (
              <>
                <HeatmapPlaceholder />
                <ProUncertainHint onRetry={refresh} className="mt-3" />
              </>
            ) : (
              <>
                <StatsPanel
                  days={yearDays}
                  goal={yearGoal}
                  period={canHeatmap ? 365 : 30}
                  showExport={false}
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
                      <Download
                        className="mr-1 h-3.5 w-3.5"
                        aria-hidden
                      />
                      {t("settings.statistics.export")}
                    </Button>
                  )
                ) : (
                  <>
                    <p className="mt-3 text-xs leading-5 text-muted-foreground">
                      {t("mobile.data.pro.locked")}
                    </p>
                    <Button
                      size="sm"
                      className="mt-2 h-8"
                      onClick={() => {
                        trackFunnel("pro_need_signal", {
                          surface: "stats_lock",
                          reason: "heatmap_locked",
                        });
                        setProOpen(true);
                      }}
                    >
                      {unlockLabel}
                    </Button>
                  </>
                )}
              </>
            )}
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
