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
  buildGoalSuggestion,
  type GoalSuggestion,
} from "@/lib/goal-suggestion";

export interface GoalSuggestionState {
  suggestion: GoalSuggestion | null;
  /** 用户是否已忽略本次建议（组件本地记忆，重启后可再次出现）。 */
  dismissed: boolean;
  loading: boolean;
  /** 忽略当前建议，本次会话内不再展示。 */
  dismiss: () => void;
}

const EMPTY: GoalSuggestionState = {
  suggestion: null,
  dismissed: false,
  loading: true,
  dismiss: () => {},
};

/**
 * 提醒页「每日目标」下方的行为建议：读最近 7 个完整天（截止昨天）的饮水
 * 记录，交给纯函数 `buildGoalSuggestion` 计算。建议只展示，不写设置。
 */
export function useGoalSuggestion(currentGoal: number): GoalSuggestionState {
  const [state, setState] = useState<GoalSuggestionState>(EMPTY);
  const [revision, setRevision] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => onRefresh(() => setRevision((value) => value + 1)), []);
  useDayChange(() => setRevision((value) => value + 1));

  useEffect(() => {
    if (isDemoPreview()) {
      setState({ ...EMPTY, loading: false, dismiss });
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const [configStore, historyStore] = await Promise.all([
          load(STORE_NAME.config, { autoSave: false }),
          load(STORE_NAME.drink_history, { autoSave: false }),
        ]);
        const alert = await configStore.get<{ gold?: string | number }>("alert");
        const goal = Number(alert?.gold) || currentGoal;

        // 今天还没过完，不进建议窗口。
        const dates = getRecentDates(8).slice(0, -1);
        const keys = dates.map((date) => getLocalDateKey(date));
        const values = await Promise.all(
          keys.map((key) => historyStore.get<DrinkHistoryValue>(key))
        );
        const days = values.map((value) => {
          const normalized = normalizeDrinkDay(value, goal);
          return { total: normalized.total, goal: normalized.goal || goal };
        });

        const suggestion = buildGoalSuggestion(days, goal);
        if (!cancelled) {
          setState({ suggestion, dismissed, loading: false, dismiss });
        }
      } catch {
        if (!cancelled) setState({ suggestion: null, dismissed, loading: false, dismiss });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentGoal, revision, dismissed]);

  function dismiss() {
    setDismissed(true);
  }

  return state;
}
