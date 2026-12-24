"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";
import {
  analyzeDrinkPatterns,
  getLocalDateKey,
  getRecentDates,
  normalizeDrinkDay,
  summarizeDrinkDays,
  type DrinkDaySummary,
} from "@/lib/drink-history";
import { summarizeReminders, type ReminderSummary } from "@/lib/reminder-history";
import {
  readRevokedRequestIds,
  type DrinkDayRecord,
  type DrinkHistoryValue,
} from "@/lib/drink-day";
import { mergeRemoteEntries } from "@/cross-device/aggregate";
import { useRemoteToday } from "@/cross-device/use-today";
import { getStreak, type StreakInfo } from "@/lib/streak";
import { isDemoPreview, isMobilePreview, onRefresh } from "@/lib/mobile";
import { useDayChange } from "@/hooks/use-day-change";

interface Snapshot {
  goal: number;
  today: DrinkDayRecord;
  /** 今日合计里来自另一台设备的水量，用于界面标注。 */
  remoteAmount: number;
  days: DrinkDaySummary[];
  entries: Array<[string, DrinkHistoryValue]>;
  reminders: ReminderSummary;
  reminderError: boolean;
  streak: StreakInfo | null;
}

const EMPTY: Snapshot = {
  goal: 0,
  today: normalizeDrinkDay(null, 0),
  remoteAmount: 0,
  days: [],
  entries: [],
  reminders: summarizeReminders([]),
  reminderError: false,
  streak: null,
};

/** Fake but internally consistent data for the `?demo=1` desktop preview. */
function buildDemoSnapshot(period: number): Snapshot {
  const goal = 1500;
  const dates = getRecentDates(period);
  const totals = [1200, 1650, 900, 1800, 1400, 1550, 1200, 1350, 1700, 1100];
  const values: DrinkHistoryValue[] = dates.map((date, index) => {
    const total = totals[index % totals.length];
    const at = (hour: number, minute: number) =>
      new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate(),
        hour,
        minute
      ).toISOString();
    const amounts = [0.2, 0.15, 0.35].map((share) =>
      Math.round((total * share) / 10) * 10
    );
    amounts.push(total - amounts.reduce((sum, value) => sum + value, 0));
    return {
      schemaVersion: 1,
      total,
      goal,
      entries: [
        { requestId: `demo-${index}-a`, amount: amounts[0], timestamp: at(8, 40), type: "water" },
        { requestId: `demo-${index}-b`, amount: amounts[1], timestamp: at(11, 15), type: "coffee" },
        { requestId: `demo-${index}-c`, amount: amounts[2], timestamp: at(15, 30), type: "tea" },
        { requestId: `demo-${index}-d`, amount: amounts[3], timestamp: at(19, 5), type: "water" },
      ],
    };
  });

  return {
    goal,
    today: normalizeDrinkDay(values.at(-1), goal),
    remoteAmount: 0,
    days: summarizeDrinkDays(dates, values, goal),
    entries: dates.map(
      (date, index) =>
        [getLocalDateKey(date), values[index]] as [string, DrinkHistoryValue]
    ),
    reminders: {
      completed: 23,
      confirmed: 18,
      skipped: 4,
      timedOut: 1,
      displaySeconds: 412,
    },
    reminderError: false,
    streak: {
      current: 6,
      best: 9,
      todayCompleted: false,
      milestone: 0,
      cardsLeft: 1,
      makeups: [],
      candidates: [],
    },
  };
}

/**
 * One read path shared by the Today and Data tabs. All aggregation still comes
 * from src/lib, so desktop and mobile can never disagree about the numbers.
 */
export function useDrinkData(period: number = 7) {
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // 只有首次加载才进入 loading；后续刷新保留旧数据静默替换，
  // 避免切回常驻的 tab 时骨架屏闪一下、页面高度来回跳。
  const loadedOnce = useRef(false);

  const reload = useCallback(() => setRevision((value) => value + 1), []);

  // 跨端配对后，今日数字与明细都要含对端；未配对时这个 hook 恒为 null。
  const todayKey = getLocalDateKey(new Date());
  const remoteToday = useRemoteToday(todayKey);

  // Notification actions record water on the native side while the WebView is
  // frozen; a refresh bus keeps every tab in sync when it comes back.
  useEffect(() => onRefresh(reload), [reload]);

  // 跨天重读：「今日」按日期 key 取值，但 tab 常驻、桌面窗口常开，组件不会
  // 在零点重新挂载，不主动检测就会一直显示昨天的进度和明细。
  useDayChange(reload);

  useEffect(() => {
    if (isDemoPreview()) {
      loadedOnce.current = true;
      setSnapshot(buildDemoSnapshot(period));
      setLoading(false);
      setError(false);
      return;
    }

    let cancelled = false;
    if (!loadedOnce.current) setLoading(true);
    setError(false);

    (async () => {
      const [configStore, historyStore] = await Promise.all([
        load(STORE_NAME.config, { autoSave: false }),
        load(STORE_NAME.drink_history, { autoSave: false }),
      ]);
      const alert = await configStore.get<{ gold?: string | number }>("alert");
      const goal = Number(alert?.gold) || 0;
      const dates = getRecentDates(period);
      const keys = dates.map((date) => getLocalDateKey(date));
      const values = await Promise.all(
        keys.map((key) => historyStore.get<DrinkHistoryValue>(key))
      );
      const todayValue = await historyStore.get<DrinkHistoryValue>(
        getLocalDateKey(new Date())
      );
      // 对端记录只在这里合进展示用的今日值：本地账本不变，历史和导出保持本机口径。
      let todaySource: DrinkHistoryValue = todayValue;
      let remoteAmount = 0;
      if (remoteToday?.length) {
        const todayRecord = normalizeDrinkDay(todayValue, goal, {
          preferFallbackGoal: true,
        });
        const merged = mergeRemoteEntries(
          todayRecord,
          remoteToday,
          readRevokedRequestIds(todayValue)
        );
        remoteAmount = merged.remoteAmount;
        todaySource = {
          schemaVersion: 1,
          total: merged.total,
          goal: todayRecord.goal,
          entries: merged.entries,
        };
        const todayIndex = keys.lastIndexOf(todayKey);
        if (todayIndex >= 0) values[todayIndex] = todaySource;
      }

      let reminders = summarizeReminders([]);
      let reminderError = false;
      try {
        const reminderStore = await load(STORE_NAME.reminder_history, {
          autoSave: false,
        });
        const records = await Promise.all(
          keys.map((key) => reminderStore.get(key))
        );
        reminders = summarizeReminders(records);
      } catch {
        reminderError = true;
      }

      // 连续达标由 Rust 统一计算，避免各端口径漂移；浏览器预览没有该命令。
      const streak = await getStreak();

      if (!cancelled) {
        loadedOnce.current = true;
        setSnapshot({
          goal,
          today: normalizeDrinkDay(todaySource, goal, { preferFallbackGoal: true }),
          remoteAmount,
          days: summarizeDrinkDays(dates, values, goal),
          entries: dates.map(
            (date, index) =>
              [keys[index], values[index]] as [string, DrinkHistoryValue]
          ),
          reminders,
          reminderError,
          streak,
        });
      }
    })()
      .catch((failure) => {
        console.error("读取饮水数据失败", failure);
        // 已有旧数据时静默失败：一次后台刷新不该把用户当前看到的内容打成错误页。
        if (!cancelled && !loadedOnce.current) {
          if (isMobilePreview()) setSnapshot(EMPTY);
          else setError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [period, revision, remoteToday, todayKey]);

  const analysis = useMemo(
    () => analyzeDrinkPatterns(snapshot.entries, snapshot.goal),
    [snapshot.entries, snapshot.goal]
  );

  const summary = useMemo(() => {
    const total = snapshot.days.reduce((sum, day) => sum + day.total, 0);
    return {
      average: snapshot.days.length ? Math.round(total / snapshot.days.length) : 0,
      completedDays: snapshot.days.filter((day) => day.completed).length,
      today: snapshot.today.total,
    };
  }, [snapshot.days, snapshot.today]);

  return {
    ...snapshot,
    analysis,
    summary,
    loading,
    error,
    reload,
  };
}
