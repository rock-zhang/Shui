import type { MessageKey } from "./i18n/messages";

/**
 * 支持的饮品类型。
 *
 * 必须与 Rust 侧 `drink_store::DRINK_TYPES` 保持一致；新增类型时两处同步，
 * 否则记录会被后端拒绝。旧记录没有该字段，统一按 `water` 处理。
 */
export const DRINK_TYPES = [
  "water",
  "sparkling",
  "tea",
  "coffee",
  "milk",
  "yogurt",
  "soy_milk",
  "coconut",
  "juice",
  "soda",
  "bubble_tea",
  "energy",
  "beer",
  "wine",
  "soup",
  "other",
] as const;

export type DrinkType = (typeof DRINK_TYPES)[number];

export const DEFAULT_DRINK_TYPE: DrinkType = "water";

/** 选择器按组分栏，降低类型变多后的查找成本。 */
export const DRINK_TYPE_GROUPS: Array<{
  groupKey: MessageKey;
  types: DrinkType[];
}> = [
  {
    groupKey: "drink.group.hydration",
    types: ["water", "sparkling", "tea", "coffee"],
  },
  {
    groupKey: "drink.group.dairy",
    types: ["milk", "yogurt", "soy_milk", "coconut"],
  },
  {
    groupKey: "drink.group.sweet",
    types: ["juice", "soda", "bubble_tea", "energy"],
  },
  {
    groupKey: "drink.group.other",
    types: ["beer", "wine", "soup", "other"],
  },
];

export const DRINK_TYPE_LABEL_KEYS: Record<DrinkType, MessageKey> = {
  water: "drink.type.water",
  sparkling: "drink.type.sparkling",
  tea: "drink.type.tea",
  coffee: "drink.type.coffee",
  milk: "drink.type.milk",
  yogurt: "drink.type.yogurt",
  soy_milk: "drink.type.soy_milk",
  coconut: "drink.type.coconut",
  juice: "drink.type.juice",
  soda: "drink.type.soda",
  bubble_tea: "drink.type.bubble_tea",
  energy: "drink.type.energy",
  beer: "drink.type.beer",
  wine: "drink.type.wine",
  soup: "drink.type.soup",
  other: "drink.type.other",
};

export function isDrinkType(value: unknown): value is DrinkType {
  return (
    typeof value === "string" &&
    (DRINK_TYPES as readonly string[]).includes(value)
  );
}

export function normalizeDrinkType(value: unknown): DrinkType {
  return isDrinkType(value) ? value : DEFAULT_DRINK_TYPE;
}
