"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useDayChange } from "@/hooks/use-day-change";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { emitRefresh, onRefresh } from "@/lib/mobile";
import { haptic } from "@/lib/haptics";
import { ackMakeup, getStreak, makeupDate, type StreakInfo } from "@/lib/streak";

/** 原生错误码 → 具体文案；invalid_date 等不可达错误回落到通用提示。 */
const MAKEUP_ERROR_KEYS: Record<string, MessageKey> = {
  out_of_window: "streak.makeup.failedWindow",
  no_cards_left: "streak.makeup.failedNoCards",
  already_completed: "streak.makeup.failedCompleted",
};

/**
 * 断连保护卡（补签）。
 *
 * 出现条件由 Rust 侧 `makeup_candidates` 决定，前端只管「有候选且本月还有卡」：
 * 候选日必须是账本起算之后、最近 3 天内没达标、且补上确实能接出一段 ≥2 天的
 * 连续。全新安装（账本为空）因此不会冒出「补签昨天 → 连续 1 天」这种卡。
 * 补签只把日期记为「算达标」，不写入饮水量，因此不会影响统计与周报；
 * 补完立即广播刷新，卡片会随最新 streak 自己消失。
 */
export function StreakProtectCard() {
  const { t, locale } = useI18n();
  const [streak, setStreak] = useState<StreakInfo | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    void getStreak().then(setStreak);
  }, []);

  useEffect(() => {
    load();
    return onRefresh(load);
  }, [load]);

  // Android onResume 未必派发 visibilitychange；回前台时通知栏记水等原生
  // 路径可能改过账本，重读一次让卡片随最新 streak 收敛（与跨天检测互补）。
  useEffect(() => {
    window.addEventListener("shui:foreground", load);
    return () => window.removeEventListener("shui:foreground", load);
  }, [load]);

  useDayChange(load);

  const candidate = streak?.candidates[0];
  // 没有可补的日子、或本月卡已用完时整块隐藏：卡用完了还挂着入口只是徒增挫败。
  if (!streak || !candidate || streak.cardsLeft <= 0) return null;

  const date = makeupDate(candidate.date);
  const dateLabel = date
    ? date.toLocaleDateString(locale, { month: "long", day: "numeric" })
    : candidate.date;

  async function submit() {
    if (saving || !candidate) return;
    setSaving(true);
    try {
      const next = await ackMakeup(candidate.date);
      setStreak(next);
      haptic("success", 12);
      toast.success(t("streak.makeup.toast", { days: next?.current ?? 0 }));
      // 今天页与「数据」页的连续天数都读 Rust，统一靠广播刷新。
      emitRefresh();
    } catch (failure) {
      const code = typeof failure === "string" ? failure : "";
      toast.error(t(MAKEUP_ERROR_KEYS[code] ?? "streak.makeup.failed"));
      // 失败多半意味着本地状态已过时（当天已达标 / 卡用完 / 超出窗口），
      // 重读让卡片自行隐藏或换候选，而不是留着一个点不成功的按钮。
      load();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mb-3 rounded-2xl border border-orange-400/40 bg-gradient-to-br from-orange-400/12 to-transparent p-3.5">
      {/* 标题与说明独占整行宽度：欧美语言文案长，早先把按钮放在文字右侧，
          左栏被挤到只剩一半宽，几乎每个词都折行。 */}
      <div className="flex items-start gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-400/15 text-orange-600 dark:text-orange-400">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-5">
            {streak.current > 0
              ? t("streak.makeup.title", { days: streak.current })
              : t("streak.makeup.titleZero")}
          </p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {candidate.total > 0
              ? t("streak.makeup.desc", {
                  date: dateLabel,
                  total: candidate.total,
                  goal: candidate.total + candidate.missing,
                })
              : t("streak.makeup.descEmpty", {
                  date: dateLabel,
                  goal: candidate.missing,
                })}
          </p>
        </div>
      </div>

      {/* 结果与配额退到底部一行，给正文让出宽度；按钮靠右，视觉重心不变。 */}
      <div className="mt-2.5 flex items-center justify-between gap-3">
        <p className="min-w-0 text-[11px] leading-4 text-muted-foreground">
          {t("streak.makeup.result", {
            days: candidate.resultingCurrent,
          })}
          <span className="mx-1.5 opacity-40">·</span>
          {t("streak.makeup.quota", { count: streak.cardsLeft })}
        </p>
        <Button
          size="sm"
          className="shrink-0"
          disabled={saving}
          onClick={() => void submit()}
        >
          {t("streak.makeup.action")}
        </Button>
      </div>
    </div>
  );
}
