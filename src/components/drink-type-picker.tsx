"use client";

import {
  Bean,
  Beer,
  Candy,
  CircleEllipsis,
  Citrus,
  Coffee,
  CupSoda,
  Droplet,
  Droplets,
  GlassWater,
  Leaf,
  Milk,
  Soup,
  Wine,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import {
  DRINK_TYPE_GROUPS,
  DRINK_TYPE_LABEL_KEYS,
  type DrinkType,
} from "@/lib/drink-types";

const DRINK_TYPE_ICONS: Record<DrinkType, LucideIcon> = {
  water: Droplet,
  sparkling: Droplets,
  tea: Leaf,
  coffee: Coffee,
  milk: Milk,
  yogurt: Milk,
  soy_milk: Bean,
  coconut: GlassWater,
  juice: Citrus,
  soda: CupSoda,
  bubble_tea: Candy,
  energy: Zap,
  beer: Beer,
  wine: Wine,
  soup: Soup,
  other: CircleEllipsis,
};

type Tone =
  | "sky"
  | "emerald"
  | "amber"
  | "indigo"
  | "orange"
  | "pink"
  | "violet"
  | "rose"
  | "zinc";

const TONE_BY_TYPE: Record<DrinkType, Tone> = {
  water: "sky",
  sparkling: "sky",
  tea: "emerald",
  coffee: "amber",
  milk: "indigo",
  yogurt: "indigo",
  soy_milk: "amber",
  coconut: "sky",
  juice: "orange",
  soda: "pink",
  bubble_tea: "pink",
  energy: "violet",
  beer: "amber",
  wine: "rose",
  soup: "rose",
  other: "zinc",
};

const TONE_CLASSES: Record<Tone, { active: string; icon: string; bar: string }> = {
  sky: {
    active: "border-sky-500/60 bg-sky-500/10",
    icon: "text-sky-600 dark:text-sky-400",
    bar: "bg-sky-500",
  },
  emerald: {
    active: "border-emerald-500/60 bg-emerald-500/10",
    icon: "text-emerald-600 dark:text-emerald-400",
    bar: "bg-emerald-500",
  },
  amber: {
    active: "border-amber-500/60 bg-amber-500/10",
    icon: "text-amber-600 dark:text-amber-400",
    bar: "bg-amber-500",
  },
  indigo: {
    active: "border-indigo-500/60 bg-indigo-500/10",
    icon: "text-indigo-600 dark:text-indigo-400",
    bar: "bg-indigo-500",
  },
  orange: {
    active: "border-orange-500/60 bg-orange-500/10",
    icon: "text-orange-600 dark:text-orange-400",
    bar: "bg-orange-500",
  },
  pink: {
    active: "border-pink-500/60 bg-pink-500/10",
    icon: "text-pink-600 dark:text-pink-400",
    bar: "bg-pink-500",
  },
  violet: {
    active: "border-violet-500/60 bg-violet-500/10",
    icon: "text-violet-600 dark:text-violet-400",
    bar: "bg-violet-500",
  },
  rose: {
    active: "border-rose-500/60 bg-rose-500/10",
    icon: "text-rose-600 dark:text-rose-400",
    bar: "bg-rose-500",
  },
  zinc: {
    active: "border-zinc-500/60 bg-zinc-500/10",
    icon: "text-zinc-600 dark:text-zinc-400",
    bar: "bg-zinc-500",
  },
};

export function drinkTypeIcon(type: DrinkType): LucideIcon {
  return DRINK_TYPE_ICONS[type];
}

export function drinkTypeBarClass(type: DrinkType): string {
  return TONE_CLASSES[TONE_BY_TYPE[type]].bar;
}

/**
 * 分组网格选择器。
 *
 * 类型变多后一排等宽 chips 会挤压文案，因此按组分行、每行 4 格（桌面 8 格），
 * 每格「图标 + 名称」纵向排列，保证中英文都有足够的可点面积。
 */
export function DrinkTypePicker({
  value,
  onChange,
  disabled = false,
  className,
  columns = "default",
}: {
  value: DrinkType;
  onChange: (type: DrinkType) => void;
  disabled?: boolean;
  className?: string;
  /** popover 等窄容器用 compact：固定 4 列，避免 8 列把文案全挤成省略号。 */
  columns?: "default" | "compact";
}) {
  const { t } = useI18n();

  return (
    <div className={cn("space-y-3", className)}>
      {DRINK_TYPE_GROUPS.map((group) => (
        <div key={group.groupKey}>
          <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">
            {t(group.groupKey)}
          </p>
          <div
            className={cn(
              "grid gap-1.5",
              columns === "compact"
                ? "grid-cols-4"
                : "grid-cols-4 sm:grid-cols-8"
            )}
          >
            {group.types.map((type) => {
              const Icon = drinkTypeIcon(type);
              const selected = value === type;
              const tone = TONE_CLASSES[TONE_BY_TYPE[type]];
              return (
                <button
                  key={type}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  onClick={() => onChange(type)}
                  className={cn(
                    "flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl border px-1 py-1.5 text-[11px] leading-none transition-colors disabled:opacity-60",
                    selected
                      ? `${tone.active} font-medium`
                      : "border-border/60 hover:border-primary/40 hover:bg-muted/50"
                  )}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      selected ? tone.icon : "text-muted-foreground"
                    )}
                    aria-hidden
                  />
                  <span className="w-full truncate text-center">
                    {t(DRINK_TYPE_LABEL_KEYS[type])}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
