"use client";

/**
 * 徽章墙：今日页页尾的徽章行 + 「数据 · 徽章墙」子页。
 *
 * 数据全部来自 `get_growth_profile`（Rust 实时派生），这里不缓存任何数值：
 * 记水、撤销、补签、改目标之后都会重算，跨端合并账本也会自动对齐。
 *
 * 交互刻意保持「零操作」：徽章自动解锁，解锁只弹一次 toast，不做整屏庆祝
 * 去打断提醒。不设等级、XP 与每日任务（2026-12-16 去掉）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CupSoda,
  Droplets,
  Flame,
  Sunrise,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { useDayChange } from "@/hooks/use-day-change";
import { emitOpenBadges, onRefresh } from "@/lib/mobile";
import { track, trackOnce } from "@/lib/analytics";
import { useI18n } from "@/lib/i18n";
import {
  ackGrowth,
  badgeProgress,
  getGrowthProfile,
  type GrowthBadge,
  type GrowthBadgeKind,
  type GrowthProfile,
} from "@/lib/growth";
import { MobileStat } from "./ui";

type Translate = ReturnType<typeof useI18n>["t"];

/** 徽章图标按计量方式分，避免 10 枚徽章全是同一个奖杯。 */
const BADGE_ICONS: Record<GrowthBadgeKind, LucideIcon> = {
  streak: Flame,
  volume: Droplets,
  cups: CupSoda,
  morning: Sunrise,
  periods: Waves,
};

/** 徽章需求文案：Rust 只给 kind + target，句子留在词典里。 */
function badgeRequirement(badge: GrowthBadge, t: Translate): string {
  switch (badge.kind) {
    case "streak":
      return t("mobile.growth.badge.days", { value: badge.target });
    case "volume":
      return t("mobile.growth.badge.liters", { value: badge.target });
    case "cups":
      return t("mobile.growth.badge.cups", { value: badge.target });
    case "morning":
      return t("mobile.growth.badge.morning");
    case "periods":
      return t("mobile.growth.badge.periods");
  }
}

/** 布尔型徽章（早间、时段）没有可比的进度条，只显示需求本身。 */
function isTieredBadge(badge: GrowthBadge): boolean {
  return badge.kind === "streak" || badge.kind === "volume" || badge.kind === "cups";
}

function unlockedIds(profile: GrowthProfile): string[] {
  return profile.badges.filter((badge) => badge.unlocked).map((badge) => badge.id);
}

/** 共享读取：挂载、refresh 广播、跨天时各读一次。 */
export function useGrowthProfile() {
  const [profile, setProfile] = useState<GrowthProfile | null>(null);
  const load = useCallback(() => {
    void getGrowthProfile().then((next) => {
      if (next) setProfile(next);
    });
  }, []);
  useEffect(() => {
    load();
    const stop = onRefresh(load);
    return stop;
  }, [load]);
  useDayChange(load);
  return { profile, load };
}

/**
 * 今日页徽章区的副作用：首读基线 ack、解锁 toast、曝光埋点。
 *
 * 今日页只在页尾渲染徽章行（`TodayBadgesRow`），所有「只做一次」的逻辑集中
 * 在这里，由 TodayTab 调一次。
 */
export function useGrowthCelebrations(profile: GrowthProfile | null) {
  const { t } = useI18n();
  // 首次在这个版本里打开时静默 ack 一次基线：历史账本能一次解锁好几枚徽章，
  // 老用户不该被一串「解锁徽章」toast 淹掉。
  const baselineDone = useRef(false);
  // 同一次挂载里同一批庆祝只弹一次（refresh 会重复读到同一批 newBadges）。
  const celebrated = useRef("");
  // 徽章行曝光：30 分钟窗口去重，避免 refresh 重读把一次曝光放大。
  const viewed = useRef(false);

  useEffect(() => {
    if (!profile || viewed.current) return;
    viewed.current = true;
    trackOnce("badges_row", "growth_badges_view", {
      badges_unlocked: profile.unlockedBadges,
    });
  }, [profile]);

  useEffect(() => {
    if (!profile) return;
    // 还没 ack 过基线：静默补一次，不弹历史徽章。
    if (!profile.baselineSeen) {
      if (baselineDone.current) return;
      baselineDone.current = true;
      void ackGrowth(unlockedIds(profile));
      return;
    }
    const key = profile.newBadges.join(",");
    if (!key || celebrated.current === key) return;
    celebrated.current = key;
    const unlocked = profile.badges.filter((badge) =>
      profile.newBadges.includes(badge.id)
    );
    const names = unlocked.map((badge) => badge.name).join(" · ");
    if (names) toast.success(t("mobile.growth.badgeUnlocked", { names }));
    // 只对真实新解锁上报：上面已排除 baselineSeen=false 的历史补签，避免
    // 老用户升级后一次性灌入几十条。unlocked_total 用来算成就体系触达深度。
    track("growth_badge_unlocked", {
      badge_ids: profile.newBadges.join(","),
      count: profile.newBadges.length,
      unlocked_total: profile.unlockedBadges,
      source: "mobile",
    });
    void ackGrowth(unlockedIds(profile));
  }, [profile, t]);
}

/** 徽章圆片上的短标签（7D / 100L / 8C / AM / 3P），和 C 方案原型里的 7D · 30D · 100D 对齐。 */
function badgeShortLabel(badge: GrowthBadge): string {
  switch (badge.kind) {
    case "streak":
      return `${badge.target}D`;
    case "volume":
      return `${badge.target}L`;
    case "cups":
      return `${badge.target}C`;
    case "morning":
      return "AM";
    case "periods":
      return "3P";
  }
}

/**
 * 今日页页尾的徽章行：三枚圆徽章（已解锁在前）+ 下一枚的进度条。
 * 整个区域是一个去徽章墙的入口，没有额外的「查看全部」按钮。
 */
export function TodayBadgesRow({ profile }: { profile: GrowthProfile | null }) {
  const { t } = useI18n();
  if (!profile) return null;
  const unlocked = profile.badges.filter((badge) => badge.unlocked);
  const locked = profile.badges
    .filter((badge) => !badge.unlocked)
    .sort((a, b) => badgeProgress(b) - badgeProgress(a));
  const tiles = [...unlocked, ...locked].slice(0, 3);
  const next = locked[0] ?? null;
  return (
    <button
      type="button"
      className="c-badges"
      onClick={emitOpenBadges}
      aria-label={t("mobile.growth.entry")}
      data-mobile-press
    >
      <span className="c-badge-list" aria-hidden="true">
        {tiles.map((badge) => (
          <span
            key={badge.id}
            className={cn("c-badge", badge.unlocked ? "gold" : "soon")}
          >
            {badgeShortLabel(badge)}
          </span>
        ))}
      </span>
      {next && (
        <span className="c-badge-next">
          <span className="c-bnx-top">
            <span>{t("mobile.today.badges.next", { name: next.name })}</span>
            <b>
              {t("mobile.today.badges.toGo", {
                count: Math.max(next.target - next.progress, 0),
              })}
            </b>
          </span>
          <span className="c-bar" aria-hidden="true">
            <i style={{ width: `${badgeProgress(next)}%` }} />
          </span>
        </span>
      )}
    </button>
  );
}

/**
 * 「数据 · 徽章墙」子页内容：累计统计 + 全部徽章。
 *
 * 未解锁的徽章不隐藏，而是显示虚线边框与进度——它是最直接的「下一步做什么」，
 * 藏起来等于把整面墙一起藏了。
 */
export function GrowthPanel({ source }: { source: "today" | "data" }) {
  const { t } = useI18n();
  const { profile } = useGrowthProfile();
  // 子页卸载即销毁（MobileSettingsPage 的 mounted），每次打开重新报一次。
  const opened = useRef(false);

  useEffect(() => {
    if (!profile || opened.current) return;
    opened.current = true;
    track("growth_badges_open", {
      source,
      badges_unlocked: profile.unlockedBadges,
    });
  }, [profile, source]);

  if (!profile) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <MobileStat label={t("mobile.growth.volume")} value={profile.totalLiters} unit="L" />
        <MobileStat
          label={t("mobile.growth.activeDays")}
          value={profile.activeDays}
          unit={t("streak.panel.unitDay")}
        />
        <MobileStat
          label={t("mobile.growth.streak")}
          value={`${profile.streakCurrent} / ${profile.streakBest}`}
          unit={t("streak.panel.unitDay")}
        />
        <MobileStat
          label={t("mobile.growth.badges")}
          value={`${profile.unlockedBadges} / ${profile.totalBadges}`}
        />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {profile.badges.map((badge) => (
          <BadgeTile key={badge.id} badge={badge} t={t} />
        ))}
      </div>
      <p className="mt-3 px-1 text-[11px] leading-4 text-muted-foreground">
        {t("mobile.growth.badges.description")}
      </p>
    </>
  );
}

function BadgeTile({ badge, t }: { badge: GrowthBadge; t: Translate }) {
  const Icon = BADGE_ICONS[badge.kind];
  const percent = badgeProgress(badge);
  return (
    <div
      className={cn(
        "rounded-xl border p-3",
        badge.unlocked
          ? "border-amber-400/40 bg-amber-400/[0.07]"
          : "border-dashed border-border/70 bg-card"
      )}
    >
      <div className="flex items-center gap-1.5">
        <span
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-lg",
            badge.unlocked
              ? "bg-amber-400/20 text-amber-600 dark:text-amber-400"
              : "bg-muted text-muted-foreground/70"
          )}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
        <span
          className={cn(
            "min-w-0 truncate text-[13px] font-semibold",
            !badge.unlocked && "text-muted-foreground"
          )}
        >
          {badge.name}
        </span>
      </div>
      <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
        {badgeRequirement(badge, t)}
      </p>
      {badge.unlocked ? (
        <p className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
          {badge.unlockedAt
            ? t("mobile.growth.badge.unlockedOn", { date: badge.unlockedAt })
            : t("mobile.growth.badge.unlocked")}
        </p>
      ) : (
        isTieredBadge(badge) && (
          <>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500/70 to-indigo-500/70"
                style={{ width: `${percent}%` }}
              />
            </div>
            <p className="mt-1 text-[11px] tabular-nums text-muted-foreground/80">
              {badge.progress} / {badge.target}
            </p>
          </>
        )
      )}
    </div>
  );
}
