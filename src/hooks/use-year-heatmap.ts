"use client";

/**
 * 移动端热力图的数据源。
 *
 * 只给「年度热力图」用，因此单独成 hook 而不是把 `useDrinkData` 的周期
 * 扩到 365：DataTab 的趋势图只需要 7 / 30 天，为了热力图让主视图白读
 * 一年数据不划算。这里在无权限时直接不读盘（`enabled=false`），
 * 免费包不会因为渲染了一张灰格占位就多出 365 次 store 读取。
 *
 * 口径与桌面 `setting/statistics` 保持一致：同一天三种来源都走
 * `summarizeDrinkDays`，否则手机和电脑会对「达标天数」给出不同答案。
 */
import { useEffect, useState } from "react";
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";
import {
  getLocalDateKey,
  getRecentDates,
  summarizeDrinkDays,
  type DrinkDaySummary,
} from "@/lib/drink-history";
import type { DrinkHistoryValue } from "@/lib/drink-day";
import { isDemoPreview, onRefresh } from "@/lib/mobile";
import { useDayChange } from "@/hooks/use-day-change";

export function useYearHeatmap(enabled: boolean) {
  const [days, setDays] = useState<DrinkDaySummary[]>([]);
  const [goal, setGoal] = useState(0);
  const [loading, setLoading] = useState(enabled);
  const [revision, setRevision] = useState(0);

  // 通知栏记的水、导入的备份都要让热力图跟着刷新，否则它是全 app 里
  // 唯一不会更新的数字。
  useEffect(() => onRefresh(() => setRevision((value) => value + 1)), []);
  useDayChange(() => setRevision((value) => value + 1));

  useEffect(() => {
    if (!enabled) {
      setDays([]);
      setGoal(0);
      setLoading(false);
      return;
    }

    if (isDemoPreview()) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    (async () => {
      const [configStore, historyStore] = await Promise.all([
        load(STORE_NAME.config, { autoSave: false }),
        load(STORE_NAME.drink_history, { autoSave: false }),
      ]);
      const alert = await configStore.get<{ gold?: string | number }>("alert");
      const currentGoal = Number(alert?.gold) || 0;
      const dates = getRecentDates(365);
      const keys = dates.map((date) => getLocalDateKey(date));
      const values = await Promise.all(
        keys.map((key) => historyStore.get<DrinkHistoryValue>(key))
      );

      if (cancelled) return;
      setGoal(currentGoal);
      setDays(summarizeDrinkDays(dates, values, currentGoal));
    })()
      .catch(() => {
        // 读失败就保持空热力图，不影响下面已有的统计卡片。
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, revision]);

  return { days, goal, loading };
}
