"use client";

import { useCallback, useEffect, useState } from "react";
import { load } from "@tauri-apps/plugin-store";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import {
  CalendarDays,
  ChevronRight,
  Clock3,
  Repeat,
  Sparkles,
  Sunrise,
  Target,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { STORE_NAME } from "@/lib/constants";
import { emitRefresh } from "@/lib/mobile";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useI18n, WEEKDAY_LONG_KEYS } from "@/lib/i18n";
import { track } from "@/lib/analytics";
import {
  NEAR_MISS_MIN_DAYS,
  NEAR_MISS_RATIO,
  type WeeklyInsight,
  type WeeklySuggestion,
} from "@/lib/weekly-insights";

const ADOPT_STORAGE_KEY = "shui.weeklyInsight.adopt.v1";
/** 采纳后 7 天内不再对同一项重复给建议，避免刚调完又被催下一档。 */
const ADOPT_SUPPRESS_MS = 7 * 24 * 60 * 60 * 1000;

interface AdoptRecord {
  at: number;
  kind: "gap" | "goal";
  from: number;
  to: number;
}

function readAdoptRecord(): AdoptRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ADOPT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AdoptRecord>;
    if (
      typeof parsed.at !== "number" ||
      (parsed.kind !== "gap" && parsed.kind !== "goal") ||
      typeof parsed.from !== "number" ||
      typeof parsed.to !== "number"
    ) {
      return null;
    }
    return { at: parsed.at, kind: parsed.kind, from: parsed.from, to: parsed.to };
  } catch {
    return null;
  }
}

function writeAdoptRecord(record: AdoptRecord | null) {
  if (typeof window === "undefined") return;
  try {
    if (record) {
      window.localStorage.setItem(ADOPT_STORAGE_KEY, JSON.stringify(record));
    } else {
      window.localStorage.removeItem(ADOPT_STORAGE_KEY);
    }
  } catch {
    // 隐私模式写入失败只影响防重复提示，不影响已落盘的设置。
  }
}

function formatHourRange(startHour: number, endHour: number) {
  const pad = (hour: number) => String(hour).padStart(2, "0");
  return `${pad(startHour)}:00–${pad(endHour)}:00`;
}

/** 采纳建议对应的洞察来源，用于埋点区分（gap 建议总是来自最弱时段）。 */
function suggestionSource(suggestion: WeeklySuggestion): string {
  if (suggestion.kind === "gap") return "weakest_slot";
  return suggestion.to > suggestion.from ? "goal_up" : "goal_down";
}

/** 本次小结命中的洞察类型列表，顺序固定，便于在 GA4 里按组合统计。 */
function insightTypesOf(insight: WeeklyInsight): string[] {
  const types: string[] = [];
  if (insight.weakestSlot) types.push("weakest_slot");
  if (insight.weakestWeekday) types.push("weakest_weekday");
  if (insight.lowConfirmStreak) types.push("low_confirm_streak");
  if (insight.goalTooHigh) types.push("goal_too_high");
  if (insight.nearMissDays >= NEAR_MISS_MIN_DAYS) types.push("near_miss");
  if (insight.morningSharePct !== null) types.push("morning_share");
  return types;
}

/**
 * 统计页底部的「近 7 天小结」入口与弹窗。
 *
 * 入口刻意做得轻（小号弱化文字按钮，不挂侧边栏、不弹红点），让用户自己发现；
 * 内容完全由本地记录确定性计算，采纳前不修改任何设置，采纳后可一键撤销。
 */
export function WeeklyInsightEntry({
  insight,
  currentGap,
  currentGoal,
}: {
  insight: WeeklyInsight;
  currentGap: number;
  currentGoal: number;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [adoptRecord, setAdoptRecord] = useState<AdoptRecord | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setAdoptRecord(readAdoptRecord());
  }, []);

  const recentAdopt =
    adoptRecord && Date.now() - adoptRecord.at < ADOPT_SUPPRESS_MS
      ? adoptRecord
      : null;
  const currentValueOf = useCallback(
    (kind: "gap" | "goal") => (kind === "gap" ? currentGap : currentGoal),
    [currentGap, currentGoal]
  );
  // 刚采纳过的那一项在新数据回来后会立刻算出「下一档」，这里按记录压掉。
  const suggestion =
    insight.suggestion &&
    recentAdopt &&
    recentAdopt.kind === insight.suggestion.kind &&
    currentValueOf(insight.suggestion.kind) === recentAdopt.to
      ? null
      : insight.suggestion;
  const insightTypes = insightTypesOf(insight);
  // 刚采纳过目标调整时，同一份旧数据可能还算出「目标偏高」，一并压掉。
  const showGoalTooHigh =
    insight.goalTooHigh &&
    !(
      recentAdopt &&
      recentAdopt.kind === "goal" &&
      currentGoal === recentAdopt.to
    );

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      track("weekly_insight_open", {
        has_enough_data: String(insight.hasEnoughData),
        has_hourly_data: String(insight.hasHourlyData),
        suggestion: suggestion?.kind ?? "none",
        insight_types: insightTypes.join(",") || "none",
      });
    }
  };

  // Android 系统返回键关闭弹窗，而不是直接退到桌面。全 App 的浮层
  // 都接了 useBackToClose，这是唯一漏掉的一个（2026-12-20 实报）。
  useBackToClose(open, () => handleOpenChange(false));

  const handleAdopt = async (
    kind: "gap" | "goal",
    from: number,
    to: number,
    source: string
  ) => {
    if (pending) return;
    setPending(true);
    try {
      const store = await load(STORE_NAME.config, { autoSave: false });
      const alert =
        (await store.get<Record<string, unknown>>("alert")) ?? {};
      const field = kind === "gap" ? "gap" : "gold";
      await store.set("alert", { ...alert, [field]: String(to) });
      await store.save();
      await invoke("reset_timer");
      const record: AdoptRecord = { at: Date.now(), kind, from, to };
      writeAdoptRecord(record);
      setAdoptRecord(record);
      track("weekly_insight_adopt", {
        kind,
        from: String(from),
        to: String(to),
        insight_type: source,
      });
      toast.success(
        t(
          kind === "gap"
            ? "settings.statistics.insight.adoptedGap"
            : "settings.statistics.insight.adoptedGoal",
          { to }
        )
      );
      emitRefresh();
    } catch {
      toast.error(t("settings.statistics.insight.applyFailed"));
    } finally {
      setPending(false);
    }
  };

  const handleUndo = async () => {
    if (!recentAdopt || pending) return;
    setPending(true);
    try {
      const store = await load(STORE_NAME.config, { autoSave: false });
      const alert =
        (await store.get<Record<string, unknown>>("alert")) ?? {};
      const field = recentAdopt.kind === "gap" ? "gap" : "gold";
      await store.set("alert", {
        ...alert,
        [field]: String(recentAdopt.from),
      });
      await store.save();
      await invoke("reset_timer");
      writeAdoptRecord(null);
      setAdoptRecord(null);
      track("weekly_insight_undo", { kind: recentAdopt.kind });
      toast.success(t("settings.statistics.insight.undone"));
      emitRefresh();
    } catch {
      toast.error(t("settings.statistics.insight.applyFailed"));
    } finally {
      setPending(false);
    }
  };

  const missingDays = Math.max(0, 3 - insight.recordedDays);
  const deltaText =
    insight.delta > 0
      ? t("settings.statistics.insight.up", { delta: insight.delta })
      : insight.delta < 0
        ? t("settings.statistics.insight.down", { delta: Math.abs(insight.delta) })
        : t("settings.statistics.insight.same");

  return (
    <>
      <div className="mt-5 flex justify-end">
        <button
          type="button"
          onClick={() => handleOpenChange(true)}
          className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Sparkles className="h-3 w-3" aria-hidden />
          {t("settings.statistics.insight.entry")}
          <ChevronRight className="h-3 w-3" aria-hidden />
        </button>
      </div>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">
              {t("settings.statistics.insight.entry")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("settings.statistics.insight.privacy")}
            </DialogDescription>
          </DialogHeader>

          {!insight.hasEnoughData ? (
            <p className="py-2 text-sm text-muted-foreground">
              {t("settings.statistics.insight.empty", { days: missingDays })}
            </p>
          ) : (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="font-medium">
                  {t("settings.statistics.insight.days", {
                    days: insight.completedThisWeek,
                  })}
                </span>
                <span className="text-xs text-muted-foreground">
                  {deltaText}
                </span>
              </div>

              <div className="space-y-2.5">
                {insight.weakestSlot && (
                  <div className="flex items-start gap-2.5 rounded-lg border p-3">
                    <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {t("settings.statistics.insight.weakTitle", {
                          range: formatHourRange(
                            insight.weakestSlot.startHour,
                            insight.weakestSlot.endHour
                          ),
                        })}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {t("settings.statistics.insight.weakDetail", {
                          reminders: insight.weakestSlot.reminders,
                          confirmed: insight.weakestSlot.confirmed,
                        })}
                      </p>
                    </div>
                  </div>
                )}

                {insight.weakestWeekday && (
                  <div className="flex items-start gap-2.5 rounded-lg border p-3">
                    <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {t("settings.statistics.insight.weakWeekdayTitle", {
                          weekday: t(
                            WEEKDAY_LONG_KEYS[insight.weakestWeekday.weekday]
                          ),
                        })}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {t("settings.statistics.insight.weakWeekdayDetail", {
                          pct: Math.round(insight.weakestWeekday.avgRatio * 100),
                        })}
                      </p>
                    </div>
                  </div>
                )}

                {insight.lowConfirmStreak && (
                  <div className="flex items-start gap-2.5 rounded-lg border p-3">
                    <Repeat className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {t("settings.statistics.insight.lowConfirmStreakTitle", {
                          days: insight.lowConfirmStreak.days,
                        })}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {t("settings.statistics.insight.lowConfirmStreakDetail", {
                          days: insight.lowConfirmStreak.days,
                          reminders: insight.lowConfirmStreak.reminders,
                          confirmed: insight.lowConfirmStreak.confirmed,
                        })}
                      </p>
                    </div>
                  </div>
                )}

                {showGoalTooHigh && insight.averageCompletionPct !== null && (
                  <div className="flex items-start gap-2.5 rounded-lg border p-3">
                    <Target className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {t("settings.statistics.insight.goalTooHighTitle")}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {t("settings.statistics.insight.goalTooHighDetail", {
                          pct: insight.averageCompletionPct,
                        })}
                      </p>
                    </div>
                  </div>
                )}

                {insight.nearMissDays >= NEAR_MISS_MIN_DAYS && (
                  <div className="flex items-start gap-2.5 rounded-lg border p-3">
                    <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {t("settings.statistics.insight.nearMissTitle", {
                          days: insight.nearMissDays,
                        })}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {t("settings.statistics.insight.nearMissDetail", {
                          pct: Math.round(NEAR_MISS_RATIO * 100),
                        })}
                      </p>
                    </div>
                  </div>
                )}

                {insight.morningSharePct !== null && (
                  <div className="flex items-start gap-2.5 rounded-lg border p-3">
                    <Sunrise className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <p className="text-xs leading-5">
                      {t("settings.statistics.insight.morning", {
                        pct: insight.morningSharePct,
                      })}
                    </p>
                  </div>
                )}

                {!insight.weakestSlot && !insight.hasHourlyData && (
                  <p className="text-xs text-muted-foreground">
                    {t("settings.statistics.insight.hourlyPending")}
                  </p>
                )}
              </div>

              {suggestion && (
                <div className="flex flex-col gap-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs leading-5">
                    {suggestion.kind === "gap"
                      ? t("settings.statistics.insight.suggestGap", {
                          from: suggestion.from,
                          to: suggestion.to,
                        })
                      : suggestion.to > suggestion.from
                        ? t("settings.statistics.insight.suggestGoal", {
                            to: suggestion.to,
                          })
                        : t("settings.statistics.insight.suggestGoalDown", {
                            pct: insight.averageCompletionPct ?? 0,
                            to: suggestion.to,
                          })}
                  </p>
                  <Button
                    size="sm"
                    className="h-7 shrink-0 px-3 text-xs"
                    disabled={pending}
                    onClick={() =>
                      handleAdopt(
                        suggestion.kind,
                        suggestion.from,
                        suggestion.to,
                        suggestionSource(suggestion)
                      )
                    }
                  >
                    {t("settings.statistics.insight.adopt")}
                  </Button>
                </div>
              )}

              {recentAdopt && (
                <div className="flex items-center justify-between gap-2 rounded-lg border p-3">
                  <p className="text-xs leading-5">
                    {t(
                      recentAdopt.kind === "gap"
                        ? "settings.statistics.insight.adoptedGap"
                        : "settings.statistics.insight.adoptedGoal",
                      { to: recentAdopt.to }
                    )}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 shrink-0 px-3 text-xs"
                    disabled={pending}
                    onClick={handleUndo}
                  >
                    {t("settings.statistics.insight.undo")}
                  </Button>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => handleOpenChange(false)}
            >
              {t("settings.statistics.insight.close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
