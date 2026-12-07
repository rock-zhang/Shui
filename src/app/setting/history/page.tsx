"use client";

import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { load } from "@tauri-apps/plugin-store";
import { Button } from "@/components/ui/button";
import { ManualDrink } from "@/components/manual-drink";
import { DrinkDetails } from "@/components/drink-details";
import { WaterProgress } from "@/components/ui/progress";
import { getLocalDateKey, getRecentDates, normalizeDrinkDay, readRevokedRequestIds, type DrinkHistoryValue } from "@/lib/drink-day";
import { STORE_NAME } from "@/lib/constants";
import { mergeRemoteEntries } from "@/cross-device/aggregate";
import { useRemoteToday } from "@/cross-device/use-today";
import { useRemoteDeviceLabel } from "@/cross-device/use-peer-device";
import { onRefresh } from "@/lib/mobile";
import { useDayChange } from "@/hooks/use-day-change";
import { useI18n } from "@/lib/i18n";
import { track } from "@/lib/analytics";

export default function DrinkHistoryPage() {
  const { t } = useI18n();
  const remoteDeviceLabel = useRemoteDeviceLabel();
  const [period, setPeriod] = useState<7 | 30>(7);
  const [revision, setRevision] = useState(0);
  const [entries, setEntries] = useState<Array<[string, DrinkHistoryValue]>>([]);
  const [goal, setGoal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    (async () => {
      const [config, history] = await Promise.all([
        load(STORE_NAME.config, { autoSave: false }),
        load(STORE_NAME.drink_history, { autoSave: false }),
      ]);
      const alert = await config.get<{ gold?: number | string }>("alert");
      const days = await Promise.all(getRecentDates(period).map(async date => {
        const key = getLocalDateKey(date);
        return [key, await history.get<DrinkHistoryValue>(key)] as [string, DrinkHistoryValue];
      }));
      if (!cancelled) {
        setGoal(Number(alert?.gold) || 0);
        setEntries(days);
      }
    })().catch(error => {
      console.error("读取饮水记录失败", error);
      if (!cancelled) setError(true);
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [period, revision]);

  const refresh = () => setRevision(value => value + 1);
  // 系统通知里点「+Xml」由 Rust 直接落盘，再广播 shui:drink-recorded，
  // 前端桥接层转成 emitRefresh。桌面端此前没有监听者，通知记账后本页仍显示
  // 旧数据，要手动点刷新或切路由才更新。
  useEffect(() => onRefresh(refresh), []);
  // 同理：跨过零点后「今天」换了一天，不重读会一直停在昨天。
  useDayChange(refresh);
  const todayKey = getLocalDateKey(new Date());
  const remoteToday = useRemoteToday(todayKey);
  // 配对后今日数字与明细都要含对端；只在展示层合并，本地账本与导出保持本机口径。
  const mergedEntries = useMemo(() => {
    if (!remoteToday?.length) return entries;
    const index = entries.findIndex(([key]) => key === todayKey);
    if (index < 0) return entries;
    const day = normalizeDrinkDay(entries[index][1], goal, {
      preferFallbackGoal: true,
    });
    const merged = mergeRemoteEntries(
      day,
      remoteToday,
      readRevokedRequestIds(entries[index][1])
    );
    const next = [...entries];
    next[index] = [
      todayKey,
      {
        schemaVersion: 1,
        total: merged.total,
        goal: day.goal,
        entries: merged.entries,
      },
    ];
    return next;
  }, [entries, goal, remoteToday, todayKey]);
  // 当天进度：entries 里最近一天就是今天，跨天后 revision 刷新会重读。
  const todayProgress = useMemo(() => {
    const value = mergedEntries.find(([key]) => key === todayKey)?.[1];
    const day = normalizeDrinkDay(value, goal, { preferFallbackGoal: true });
    const ratio = day.goal > 0 ? Math.min(day.total / day.goal, 1) : 0;
    const remoteAmount = day.entries.reduce(
      (sum, entry) => (entry.remote ? sum + entry.amount : sum),
      0
    );
    return {
      total: day.total,
      goal: day.goal,
      ratio,
      reached: day.goal > 0 && day.total >= day.goal,
      remoteAmount,
    };
  }, [mergedEntries, goal, todayKey]);
  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-lg font-medium">{t("settings.history.title")}</h3>
      <div className="flex gap-2">
        {([7, 30] as const).map(value => <Button key={value} size="sm" variant={period === value ? "secondary" : "ghost"} onClick={() => {
          if (value !== period) {
            track("data_period_changed", {
              from: String(period),
              to: String(value),
              surface: "history",
            });
          }
          setPeriod(value);
        }}>{t("settings.statistics.period", { days: value })}</Button>)}
      </div>
    </div>
    <section className="mb-4 rounded-lg border p-4" aria-label={t("settings.history.todayProgress")}>
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-sm font-medium">{t("settings.history.todayProgress")}</h4>
        <span className="text-sm text-muted-foreground">
          {t("settings.history.todayAmount", { total: todayProgress.total, goal: todayProgress.goal })}
          {todayProgress.reached && (
            <span className="ml-2 inline-flex items-center gap-1 text-primary">
              <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden />
              {t("settings.history.goalReached")}
            </span>
          )}
        </span>
      </div>
      <WaterProgress value={todayProgress.ratio * 100} className="mt-3" />
      {todayProgress.remoteAmount > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t("mobile.today.remoteAmount", { amount: todayProgress.remoteAmount, device: remoteDeviceLabel })}
        </p>
      )}
      {todayProgress.goal === 0 && (
        <p className="mt-2 text-xs text-muted-foreground">{t("settings.history.noGoal")}</p>
      )}
    </section>
    <ManualDrink onRecorded={refresh} />
    {error ? <p role="alert" className="text-sm text-destructive">{t("settings.history.error")}</p>
      : loading ? <p className="text-sm text-muted-foreground">{t("settings.history.loading")}</p>
        : <DrinkDetails entries={mergedEntries} goal={goal} onChanged={refresh} />}
  </div>;
}
