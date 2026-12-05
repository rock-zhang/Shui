"use client";

/**
 * 移动端热力图的数据源。
 *
 * 只给「年度热力图」用，因此单独成 hook 而不是把 `useDrinkData` 的周期
 * 扩到 365：DataTab 的趋势图只需要 7 / 30 天，为了热力图让主视图白读
 * 一年数据不划算。免费版只读最近 30 天做真实预览，Pro 才读满一年；
 * 但两者的网格骨架都按全年铺，免费版只是没读到的日子留空。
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

/** 网格骨架固定按一年铺，免费版也只少数据、不少格子。 */
const SKELETON_DAYS = 365;

export function useYearHeatmap(enabled: boolean, rangeDays = 365) {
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
      // 骨架始终按一整年铺：免费版只读最近 30 天，但不能因此把热力图缩成
      // 左边一条，它要和 Pro 的全年网格保持同样的列数与密度，只是没数据
      // 的日子留空灰格。
      const dates = getRecentDates(SKELETON_DAYS);
      const keys = dates.map((date) => getLocalDateKey(date));
      const firstLoaded = Math.max(0, keys.length - rangeDays);
      const values = await Promise.all(
        keys.map((key, index) =>
          index >= firstLoaded
            ? historyStore.get<DrinkHistoryValue>(key)
            : Promise.resolve(undefined)
        )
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
  }, [enabled, rangeDays, revision]);

  return { days, goal, loading };
}
