"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Download, Trophy } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { load } from "@tauri-apps/plugin-store";
import { toast } from "sonner";
import { useDrinkData } from "@/hooks/use-drink-data";
import { useWeeklyInsight } from "@/hooks/use-weekly-insight";
import { WeeklyInsightEntry } from "@/components/weekly-insight-entry";
import { useYearHeatmap } from "@/hooks/use-year-heatmap";
import { useEntitlement } from "@/hooks/use-entitlement";
import { useBillingPrice } from "@/hooks/use-billing-price";
import { StatsPanel } from "@/components/stats-panel";
import { STORE_NAME } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { ProUncertainHint } from "@/components/pro-uncertain";
import {
  exportDrinkHistoryCsv,
  getLocalDateKey,
  type DrinkDaySummary,
} from "@/lib/drink-history";
import {
  DrinkIntervalCard,
  DrinkTimingCard,
  DrinkTypeCard,
  ReminderStatsCard,
} from "@/components/stats-insights";
import type { DrinkHistoryValue } from "@/lib/drink-day";
import { MobileEntryRow, MobileSection } from "./ui";
import { ProIntroSheet } from "./pro-intro-sheet";
import { GrowthPanel, useGrowthProfile } from "./growth";
import { MobileSettingsPage } from "./settings-page";
import { onOpenBadges } from "@/lib/mobile";
import { cn } from "@/lib/utils";
import { trackFunnel, trackOnce } from "@/lib/analytics";
import { resolveProChannel } from "@/lib/edition";
import {
  useI18n,
  WEEKDAY_SHORT_KEYS,
  type Locale,
} from "@/lib/i18n";

const RANGE = 30; // 习惯、饮品、提醒统一按近 30 天统计
const WEEK = 7;

/** 自然周的第一天（0=周日）。优先按语言的 weekInfo，取不到时按周一。 */
function firstWeekday(locale: Locale): number {
  try {
    const info = new Intl.Locale(locale) as unknown as {
      weekInfo?: { firstDay?: number };
      getWeekInfo?: () => { firstDay?: number };
    };
    const firstDay = info.weekInfo?.firstDay ?? info.getWeekInfo?.().firstDay;
    if (typeof firstDay === "number" && firstDay >= 1 && firstDay <= 7) {
      return firstDay % 7;
    }
  } catch {
    // 浏览器不支持 weekInfo 时按周一开始。
  }
  return 1;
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

export function DataTab({
  parallaxStyle,
  onSubpageChange,
}: {
  /** 由 mobile-app 传入：徽章墙推入时数据页内容同步左移压暗。 */
  parallaxStyle: CSSProperties;
  /** 子页开合上报上级，让顶栏与 tab bar 一起退回。 */
  onSubpageChange: (open: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const price = useBillingPrice();
  const unlockLabel = price
    ? t("pro.status.unlockWithPrice", { price })
    : t("pro.status.unlock");
  const [proOpen, setProOpen] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  // 成长与徽章从「我的」挪到「数据」：等级、任务和徽章都是饮水数据的回看，
  // 与本周、年度热力图放在一起语义更顺；入口行右侧沿用今日页的 LV + 称号。
  const { profile: growth } = useGrowthProfile();
  const [badgesOpen, setBadgesOpen] = useState(false);
  // 今日页的成长卡/徽章行也能直达：不切 tab，盖在当前页上，返回目标设为「今日」。
  const [badgesFromToday, setBadgesFromToday] = useState(false);
  useEffect(
    () =>
      onOpenBadges(() => {
        setBadgesFromToday(true);
        setBadgesOpen(true);
      }),
    []
  );
  const closeBadges = () => {
    setBadgesOpen(false);
    setBadgesFromToday(false);
  };

  // 徽章墙是全屏推入子页，与「我的」页的子页共用同一套视差：
  // 底层数据页左移压暗、顶栏与 tab bar 退回，子页从右侧推入。
  // 分开两个 effect，避免 subpageOpen 变化时先 false 再 true 重启视差。
  const subpageOpen = badgesOpen || proOpen;
  useEffect(() => {
    onSubpageChange(subpageOpen);
  }, [subpageOpen, onSubpageChange]);
  useEffect(() => () => onSubpageChange(false), [onSubpageChange]);

  // 权益落定前（含超时确认不了）不能当成未解锁：否则已购用户每次进「数据」页
  // 都会先看到灰格 + 解锁按钮，再翻成热力图。
  const { hasFeature, loading: entitlementLoading, uncertain, refresh } =
    useEntitlement();
  const canHeatmap =
    !entitlementLoading && !uncertain && hasFeature("stats.heatmap");
  const canExportCsv =
    !entitlementLoading && !uncertain && hasFeature("stats.export");
  // 热力图锁定卡曝光：与下方「解锁」点击配套，算入口级曝光→点击转化。
  const statsLockShown = useRef(false);
  useEffect(() => {
    if (entitlementLoading || uncertain) return;
    if (canHeatmap || statsLockShown.current) return;
    statsLockShown.current = true;
    trackOnce("pro_view:stats_lock", "pro_view", {
      surface: "stats_lock",
      reason: "heatmap_locked",
      channel: resolveProChannel(),
    });
  }, [canHeatmap, entitlementLoading, uncertain]);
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
  const weeklyInsight = useWeeklyInsight();
  const todayKey = getLocalDateKey(new Date());
  // 「本周」按语言习惯的自然周铺 7 格（周一/周日开头），不再取滚动的最近 7 天：
  // 否则周中打开时第一格会落在上周六，和「本周」的语义对不上。
  const weekStart = useMemo(() => {
    const start = new Date(
      Number(todayKey.slice(0, 4)),
      Number(todayKey.slice(4, 6)) - 1,
      Number(todayKey.slice(6, 8))
    );
    const offset = (start.getDay() - firstWeekday(locale) + 7) % 7;
    start.setDate(start.getDate() - offset);
    return start;
  }, [locale, todayKey]);
  const weekDays = useMemo(() => {
    const byKey = new Map(days.map((day) => [day.key, day]));
    return Array.from({ length: WEEK }, (_, index) => {
      const date = new Date(weekStart);
      date.setDate(weekStart.getDate() + index);
      const key = getLocalDateKey(date);
      return (
        byKey.get(key) ?? {
          key,
          date,
          total: 0,
          goal,
          completed: false,
          hasHistoricalGoal: false,
        }
      );
    });
  }, [days, weekStart, goal]);
  // 未来几天还没有数据，日均只算到今天，避免被空白的后半周稀释。
  const elapsedWeekDays = weekDays.filter((day) => day.key <= todayKey);
  const weekAverage = averageOf(elapsedWeekDays);
  // 上周取相同跨度，避免周一拿 1 天去比上周整周。
  const lastWeekAverage = averageOf(
    Array.from({ length: elapsedWeekDays.length }, (_, index) => {
      const date = new Date(weekStart);
      date.setDate(weekStart.getDate() - WEEK + index);
      const key = getLocalDateKey(date);
      return (
        days.find((day) => day.key === key) ?? {
          key,
          date,
          total: 0,
          goal,
          completed: false,
          hasHistoricalGoal: false,
        }
      );
    })
  );
  // 全新安装每天都会写入当天目标；只有从桌面导入的旧格式数字总量才缺少它。
  const hasLegacyData = days.some(
    (day) => day.total > 0 && !day.hasHistoricalGoal
  );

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
      <div style={parallaxStyle} aria-hidden={subpageOpen}>
      <section className="mb-4 rounded-xl border border-border/70 bg-card px-3">
        <MobileEntryRow
          icon={<Trophy className="h-4 w-4" />}
          title={t("mobile.growth.entry")}
          status={
            growth
              ? t("mobile.growth.badges.count", {
                  unlocked: growth.unlockedBadges,
                  total: growth.totalBadges,
                })
              : undefined
          }
          onClick={() => {
            setBadgesFromToday(false);
            setBadgesOpen(true);
          }}
        />
      </section>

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

          <MobileSection>
            <DrinkTimingCard analysis={analysis} framed={false} />
          </MobileSection>
          <MobileSection>
            <DrinkIntervalCard analysis={analysis} framed={false} />
          </MobileSection>
          <MobileSection>
            <DrinkTypeCard
              buckets={analysis.typeBuckets}
              rangeLabel={t("mobile.data.range30")}
              framed={false}
            />
          </MobileSection>
          <MobileSection>
            <ReminderStatsCard
              reminders={reminders}
              error={reminderError}
              framed={false}
            />
          </MobileSection>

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

          {hasLegacyData && (
            <p className="px-1 pb-2 text-[11px] leading-5 text-muted-foreground">
              {t("mobile.data.legacy", { goal: goal || "--" })}
            </p>
          )}

          {!weeklyInsight.loading && (
            <div className="px-1 pb-2">
              <WeeklyInsightEntry
                insight={weeklyInsight.insight}
                currentGap={weeklyInsight.gap}
                currentGoal={weeklyInsight.goal}
              />
            </div>
          )}
        </>
      )}
      </div>

      <ProIntroSheet
        open={proOpen}
        onClose={() => setProOpen(false)}
        entry="stats_lock"
      />

      <MobileSettingsPage
        open={badgesOpen}
        title={t("mobile.growth.entry")}
        backLabel={badgesFromToday ? t("mobile.tab.today") : t("mobile.tab.data")}
        onBack={closeBadges}
      >
        <GrowthPanel source={badgesFromToday ? "today" : "data"} />
      </MobileSettingsPage>
    </>
  );
}
