"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Award, Flame } from "lucide-react";
import { createPortal } from "react-dom";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useDayChange } from "@/hooks/use-day-change";
import { useI18n } from "@/lib/i18n";
import { onRefresh } from "@/lib/mobile";
import { ackStreak, getStreak, type StreakInfo } from "@/lib/streak";
import { track } from "@/lib/analytics";

/** 与 Rust 侧 MILESTONES 保持一致，仅用于展示节点。 */
const MILESTONES = [7, 30, 100];

/** 里程碑横幅停留时长：够读完两行字，又不至于长时间压住今日页顶部。 */
const BANNER_MS = 2600;

/**
 * 今日页顶栏的连续达标徽章 + 里程碑横幅。
 *
 * 主视觉圆环内部已经被水量和状态胶囊占满，连续天数放到页头做轻量入口：
 * 徽章只显示天数，点按才展开里程碑面板。数据由 Rust 统一计算，这里挂载、
 * 收到刷新广播、跨天时各读一次。
 *
 * 里程碑由这里统一处理（读取 → 横幅 → 写回 ack），桌面端另有自己的提示，
 * 两端不会同时挂载。
 */
export function StreakBadge({ fallback }: { fallback?: ReactNode } = {}) {
  const { t } = useI18n();
  const [streak, setStreak] = useState<StreakInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [banner, setBanner] = useState(0);
  // 同一次挂载里只庆祝一次，避免每次 refresh 都重新弹出。
  const celebrated = useRef(0);

  const load = useCallback(() => {
    void getStreak().then((next) => {
      setStreak(next);
      if (!next) return;
      if (next.milestone > 0 && celebrated.current !== next.milestone) {
        celebrated.current = next.milestone;
        setBanner(next.milestone);
        track("streak_milestone_reached", {
          days: next.milestone,
          source: "mobile",
        });
        void ackStreak(next.milestone);
      }
    });
  }, []);

  useEffect(() => {
    load();
    const stop = onRefresh(load);
    return stop;
  }, [load]);

  useDayChange(load);

  useEffect(() => {
    if (banner <= 0) return;
    const timer = window.setTimeout(() => setBanner(0), BANNER_MS);
    return () => window.clearTimeout(timer);
  }, [banner]);

  useBackToClose(open, () => setOpen(false));

  const badgeVisible = !!streak && streak.current > 0;

  // 里程碑横幅独立挂载：即使连续天数还没回来也要能弹。
  // 横幅固定贴视口顶部，必须 portal 到 body：今日页顶栏在徽章墙 / 同步
  // 子页打开时会挂 transform 视差，留在 header 内的 fixed 会变成相对页头定位。
  const bannerNode =
    banner > 0 ? (
      createPortal(
      <div
        role="status"
        className="streak-banner fixed inset-x-3 top-[calc(max(env(safe-area-inset-top,0px),var(--app-inset-top,0px))+8px)] z-50 flex items-center gap-2.5 rounded-2xl border border-border bg-card p-3 shadow-lg"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-600 dark:text-amber-400">
          <Award className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-5">
            {t("streak.milestone.title", { days: banner })}
          </p>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
            {t("streak.milestone.desc", { days: banner })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setBanner(0);
          }}
          className="shrink-0 text-xs font-semibold text-sky-600 dark:text-sky-400"
        >
          {t("streak.milestone.view")}
        </button>
      </div>,
      document.body
      )
    ) : null;

  // 还没有连续天数时（新用户第一天）用调用方给的占位（今日页传日期），
  // 页头右侧不留空，也不会把日期挤到暖橙胶囊旁边。
  if (!badgeVisible) {
    return (
      <>
        {bannerNode}
        {fallback}
      </>
    );
  }

  const current = streak.current;
  const nextMilestone = MILESTONES.find((days) => days > current) ?? null;
  const ratio = nextMilestone
    ? Math.min(100, Math.round((current / nextMilestone) * 100))
    : 100;
  const isBest = streak.best > 0 && current >= streak.best;

  return (
    <>
      {bannerNode}
      <button
        type="button"
        aria-label={t("streak.pill", { days: current })}
        onClick={() => setOpen(true)}
        className="c-streak shrink-0 transition-transform active:scale-95"
      >
        <Flame className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
        <span className="tabular-nums">
          {t("streak.badge", { days: current })}
        </span>
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="mx-auto rounded-t-2xl">
          <div
            data-sheet-drag
            aria-hidden
            className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/40"
          />
          <SheetHeader className="pr-10">
            <SheetTitle>{t("streak.panel.title")}</SheetTitle>
            <SheetDescription>{t("streak.panel.description")}</SheetDescription>
          </SheetHeader>

          <div className="px-4 pb-8">
            <div className="mt-4 flex items-end gap-2">
              <Flame className="mb-1.5 h-6 w-6 text-orange-500" aria-hidden="true" />
              <span className="text-4xl font-semibold leading-none tabular-nums">
                {current}
              </span>
              <span className="mb-1 text-sm text-muted-foreground">
                {t("streak.panel.unitDay")}
              </span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {isBest
                ? t("streak.panel.bestTop", { days: streak.best })
                : t("streak.panel.best", { days: streak.best })}
            </p>

            <p className="mt-6 text-xs font-medium text-muted-foreground">
              {t("streak.panel.milestones")}
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {MILESTONES.map((days) => {
                const reached = current >= days;
                return (
                  <div
                    key={days}
                    className={
                      reached
                        ? "rounded-xl border border-primary/40 bg-primary/5 p-2.5 text-center"
                        : "rounded-xl border border-border/60 bg-card p-2.5 text-center"
                    }
                  >
                    <p className="text-sm font-semibold tabular-nums">
                      {t("streak.panel.milestoneDays", { days })}
                    </p>
                    <p
                      className={
                        reached
                          ? "mt-0.5 text-[11px] text-primary"
                          : "mt-0.5 text-[11px] text-muted-foreground"
                      }
                    >
                      {reached
                        ? t("streak.panel.reached")
                        : t("streak.panel.locked")}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">
                  {nextMilestone
                    ? t("streak.panel.next", { days: nextMilestone })
                    : t("streak.panel.allDone")}
                </span>
                {nextMilestone && (
                  <span className="tabular-nums text-muted-foreground">
                    {t("streak.panel.remaining", {
                      days: nextMilestone - current,
                    })}
                  </span>
                )}
              </div>
              <Progress value={ratio} className="mt-2" />
            </div>

            <p className="mt-5 rounded-xl border border-border/60 bg-card px-3 py-2.5 text-sm">
              {streak.todayCompleted
                ? t("streak.panel.todayDone")
                : t("streak.panel.todayPending")}
            </p>

            {streak.makeups.length > 0 && (
              <p className="mt-3 text-[11px] text-muted-foreground">
                {t("streak.panel.makeupUsed", {
                  count: streak.makeups.length,
                })}
              </p>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
