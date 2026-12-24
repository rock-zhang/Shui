"use client";

import { useEffect, useState } from "react";
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";
import {
  getLocalDateKey,
  getRecentDates,
  normalizeDrinkDay,
} from "@/lib/drink-history";
import type { DrinkHistoryValue } from "@/lib/drink-day";
import { isDemoPreview, onRefresh } from "@/lib/mobile";
import { useDayChange } from "@/hooks/use-day-change";
import {
  buildWeeklyInsight,
  type WeeklyInsight,
  type WeeklyInsightDay,
  type WeeklyReminderDay,
} from "@/lib/weekly-insights";

export interface WeeklyInsightState {
  insight: WeeklyInsight;
  gap: number;
  goal: number;
  loading: boolean;
}

const EMPTY: WeeklyInsightState = {
  insight: buildWeeklyInsight({ days: [], currentGap: 0, currentGoal: 0 }),
  gap: 0,
  goal: 0,
  loading: true,
};

/**
 * 移动端数据页读取「近 7 天小结」的输入：最近 14 个完整天（截止昨天）的
 * 饮水与提醒记录，交给与桌面统计页同一套 `buildWeeklyInsight` 计算。
 */
export function useWeeklyInsight(): WeeklyInsightState {
  const [state, setState] = useState<WeeklyInsightState>(EMPTY);
  const [revision, setRevision] = useState(0);

  useEffect(() => onRefresh(() => setRevision((value) => value + 1)), []);
  useDayChange(() => setRevision((value) => value + 1));

  useEffect(() => {
    if (isDemoPreview()) {
      setState({ ...EMPTY, loading: false });
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const [configStore, historyStore] = await Promise.all([
          load(STORE_NAME.config, { autoSave: false }),
          load(STORE_NAME.drink_history, { autoSave: false }),
        ]);
        const alert = await configStore.get<{
          gold?: string | number;
          gap?: string | number;
        }>("alert");
        const goal = Number(alert?.gold) || 0;
        const parsedGap = Number(alert?.gap);
        const gap = Number.isFinite(parsedGap) && parsedGap > 0 ? parsedGap : 0;

        // 今天还没过完，不进小结窗口。
        const dates = getRecentDates(15).slice(0, -1);
        const keys = dates.map((date) => getLocalDateKey(date));
        const values = await Promise.all(
          keys.map((key) => historyStore.get<DrinkHistoryValue>(key))
        );

        let reminders: unknown[] = keys.map(() => null);
        try {
          const reminderStore = await load(STORE_NAME.reminder_history, {
            autoSave: false,
          });
          reminders = await Promise.all(keys.map((key) => reminderStore.get(key)));
        } catch {
          // 提醒历史读不到时仍可出达标环比，小时级洞察自动降级。
        }

        const days: WeeklyInsightDay[] = dates.map((date, index) => {
          const normalized = normalizeDrinkDay(values[index], goal);
          return {
            key: keys[index],
            total: normalized.total,
            goal: normalized.goal || goal,
            entries: normalized.entries.map((entry) => ({
              timestamp: entry.timestamp,
              amount: entry.amount,
            })),
            reminders:
              (reminders[index] as WeeklyReminderDay | null | undefined) ?? null,
          };
        });

        const insight = buildWeeklyInsight({
          days,
          currentGap: gap,
          currentGoal: goal,
        });
        if (!cancelled) setState({ insight, gap, goal, loading: false });
      } catch (error) {
        console.error("读取近 7 天小结失败", error);
        if (!cancelled) setState({ ...EMPTY, loading: false });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [revision]);

  return state;
}
