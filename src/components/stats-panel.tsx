"use client";

import { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Flame, ImageDown, Trophy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import type { StatsPanelProps } from "@/lib/pro-contract";

const DAYS_IN_WEEK = 7;

type Cell = { day: StatsPanelProps["days"][number] | null };

function buildWeeks(days: StatsPanelProps["days"]): Cell[][] {
  if (days.length === 0) return [];
  const weeks: Cell[][] = [];
  // 用第一天的星期几补空位，保证每一列都是同一星期几。
  let week: Cell[] = Array.from(
    { length: days[0].date.getDay() },
    () => ({ day: null })
  );
  for (const day of days) {
    week.push({ day });
    if (week.length === DAYS_IN_WEEK) {
      weeks.push(week);
      week = [];
    }
  }
  if (week.length > 0) {
    while (week.length < DAYS_IN_WEEK) week.push({ day: null });
    weeks.push(week);
  }
  return weeks;
}

function levelFor(total: number, goal: number): number {
  if (total <= 0) return 0;
  const ratio = goal > 0 ? total / goal : total > 0 ? 1 : 0;
  if (ratio < 0.34) return 1;
  if (ratio < 0.67) return 2;
  if (ratio < 1) return 3;
  return 4;
}

const LEVELS = [
  "",
  "rgba(16,185,129,0.22)",
  "rgba(16,185,129,0.42)",
  "rgba(16,185,129,0.66)",
  "rgba(16,185,129,0.92)",
];

function longestStreak(days: StatsPanelProps["days"]): number {
  let best = 0;
  let current = 0;
  for (const day of days) {
    if (day.completed) {
      current += 1;
      best = Math.max(best, current);
    } else {
      current = 0;
    }
  }
  return best;
}

function average(days: StatsPanelProps["days"]): number {
  if (days.length === 0) return 0;
  return Math.round(days.reduce((sum, day) => sum + day.total, 0) / days.length);
}

export function StatsPanel({
  days,
  goal,
  period,
  showExport = true,
  fill = false,
  embedded = false,
  showSummary = true,
}: StatsPanelProps & {
  showExport?: boolean;
  /**
   * 按容器宽度均分格子，让全年网格在一屏内铺满（不横向滚动）。
   * 免费版与 Pro 的格子密度一致，区别只在免费版没读到的日子留空灰格。
   */
  fill?: boolean;
  /**
   * 嵌入到外层卡片（如移动端 MobileSection）时：不再渲染自带的卡片
   * 边框与标题/描述，避免与外层容器的标题、边框重复。
   */
  embedded?: boolean;
  /** 外层已经展示周视图统计时，不再重复渲染达标/连续/环比三格。 */
  showSummary?: boolean;
}) {
  const { t, locale } = useI18n();
  const [exporting, setExporting] = useState(false);
  // 左新右旧：最近的一周在最左边，往右依次变旧。免费版只读到最近 30 天，
  // 有数据的部分自然从左侧开始，右边留空。
  const weeks = useMemo(() => buildWeeks(days).reverse(), [days]);
  const fillCells = fill && weeks.length > 0;

  const stats = useMemo(() => {
    const completed = days.filter((day) => day.completed).length;
    const best = longestStreak(days);
    const last30 = average(days.slice(-30));
    const previous30 = average(days.slice(-60, -30));
    const change =
      previous30 > 0
        ? Math.round(((last30 - previous30) / previous30) * 100)
        : null;
    return { completed, best, last30, change };
  }, [days]);

  const handleExportPng = async () => {
    if (typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent)) {
      toast.info(t("settings.statistics.exportPng.desktopOnly"));
      return;
    }
    setExporting(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 760;
      canvas.height = 420;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas_unavailable");

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#111827";
      context.font = "600 22px sans-serif";
      context.fillText(t("settings.statistics.pro.title"), 32, 48);

      context.font = "14px sans-serif";
      context.fillStyle = "#4b5563";
      context.fillText(
        t("settings.statistics.pro.summary", {
          completed: stats.completed,
          best: stats.best,
          period,
        }),
        32,
        78
      );

      const cell = 10;
      const gap = 3;
      const originX = 32;
      const originY = 104;
      weeks.forEach((week, weekIndex) => {
        week.forEach((slot, dayIndex) => {
          if (!slot.day) return;
          const level = levelFor(slot.day.total, slot.day.goal || goal);
          context.fillStyle = level === 0 ? "#e5e7eb" : LEVELS[level];
          context.fillRect(
            originX + weekIndex * (cell + gap),
            originY + dayIndex * (cell + gap),
            cell,
            cell
          );
        });
      });

      context.fillStyle = "#6b7280";
      context.font = "13px sans-serif";
      context.fillText(
        `${t("settings.statistics.heatmap.less")}  ·  ${t("settings.statistics.heatmap.more")}`,
        originX,
        originY + DAYS_IN_WEEK * (cell + gap) + 28
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png")
      );
      if (!blob) throw new Error("blob_failed");
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      const saved = await invoke<string | null>("save_stats_png", { bytes });
      if (saved) {
        toast.success(t("settings.statistics.exportPng.success"));
      }
    } catch (error) {
      console.error("导出统计图片失败:", error);
      toast.error(t("settings.statistics.exportPng.failed"));
    } finally {
      setExporting(false);
    }
  };

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h4 className="text-sm font-medium">
          {t("settings.statistics.pro.title")}
        </h4>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("settings.statistics.heatmap.description")}
        </p>
      </div>
      {showExport && (
        <Button
          size="sm"
          variant="outline"
          className="h-8 px-2.5 text-xs"
          disabled={exporting}
          onClick={() => void handleExportPng()}
        >
          <ImageDown className="h-3.5 w-3.5" />
          {exporting
            ? t("settings.statistics.exporting")
            : t("settings.statistics.exportPng")}
        </Button>
      )}
    </div>
  );

  const body = (
    <>
      {!embedded && header}
      {showSummary && (
      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="rounded-md bg-muted/40 p-2.5">
          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Trophy className="h-3 w-3 text-emerald-500" />
            {t("settings.statistics.pro.completed")}
          </div>
          <p className="mt-1 text-lg font-semibold">
            {stats.completed}
            <span className="ml-1 text-[11px] font-normal text-muted-foreground">
              {t("settings.statistics.daysUnit")}
            </span>
          </p>
        </div>
        <div className="rounded-md bg-muted/40 p-2.5">
          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Flame className="h-3 w-3 text-orange-500" />
            {t("settings.statistics.pro.bestStreak")}
          </div>
          <p className="mt-1 text-lg font-semibold">
            {stats.best}
            <span className="ml-1 text-[11px] font-normal text-muted-foreground">
              {t("settings.statistics.daysUnit")}
            </span>
          </p>
        </div>
        <div className="rounded-md bg-muted/40 p-2.5">
          <div className="text-[11px] text-muted-foreground">
            {t("settings.statistics.pro.change")}
          </div>
          <p className="mt-1 text-lg font-semibold">
            {stats.change === null
              ? "--"
              : `${stats.change > 0 ? "+" : ""}${stats.change}%`}
          </p>
        </div>
      </div>
      )}

      <div className={fillCells ? "mt-4" : "mt-4 overflow-x-auto"}>
        {/* 按行渲染（每行是同一个星期几），列数由周数决定：
            铺满时列宽均分容器，否则固定 10px 让外层横向滚动。 */}
        <div
          className={`grid pb-1 ${fillCells ? "gap-[1px]" : "gap-[3px]"}`}
          style={{
            gridTemplateColumns: `repeat(${weeks.length}, ${
              fillCells ? "minmax(0, 1fr)" : "10px"
            })`,
          }}
        >
          {Array.from({ length: DAYS_IN_WEEK }, (_, dayIndex) =>
            weeks.map((week, weekIndex) => {
              const day = week[dayIndex]?.day ?? null;
              const level = day ? levelFor(day.total, day.goal || goal) : 0;
              return (
                <span
                  key={`${weekIndex}-${dayIndex}`}
                  title={
                    day
                      ? t("settings.statistics.chart.tooltip", {
                          date: day.date.toLocaleDateString(locale, {
                            month: "numeric",
                            day: "numeric",
                          }),
                          total: day.total,
                          goal: day.goal || goal,
                        })
                      : undefined
                  }
                  className={`shrink-0 ${
                    fillCells
                      ? "aspect-square w-full rounded-[1px]"
                      : "h-[10px] w-[10px] rounded-[2px]"
                  } ${level === 0 ? "bg-muted" : ""}`}
                  style={
                    level > 0 ? { backgroundColor: LEVELS[level] } : undefined
                  }
                />
              );
            })
          )}
        </div>
        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-muted-foreground">
          <span>{t("settings.statistics.heatmap.less")}</span>
          {LEVELS.slice(1).map((color, index) => (
            <span
              key={index}
              className="h-[9px] w-[9px] rounded-[2px]"
              style={{ backgroundColor: color }}
            />
          ))}
          <span>{t("settings.statistics.heatmap.more")}</span>
        </div>
      </div>
    </>
  );

  return embedded ? (
    <div>{body}</div>
  ) : (
    <section className="mt-4 rounded-lg border p-4 shadow-xs">
      {body}
    </section>
  );
}
