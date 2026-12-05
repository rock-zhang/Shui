import { normalizeDrinkType, type DrinkType } from "./drink-types";

export interface DrinkEntry {
  requestId?: string;
  amount: number;
  timestamp: string;
  /** 饮品类型；旧记录没有该字段，归一化后一律为 water。 */
  type: DrinkType;
  /** 跨端同步补进来的对端记录：仅用于展示，不写回本地账本。 */
  remote?: boolean;
}

export interface DrinkDayRecord {
  schemaVersion: 1;
  total: number;
  goal: number;
  entries: DrinkEntry[];
}

export type DrinkHistoryValue = number | Partial<DrinkDayRecord> | null | undefined;

function nonNegative(value: unknown, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

export function getLocalDateKey(date = new Date()) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

export function getRecentDates(dayCount: number, endDate = new Date()) {
  return Array.from({ length: dayCount }, (_, index) => {
    const date = new Date(endDate);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (dayCount - index - 1));
    return date;
  });
}

export interface NormalizeDrinkDayOptions {
  /**
   * 「今天」的进度应跟随最新设置的目标，而不是记水时写进记录的旧快照；
   * 历史日期仍优先用当天保存的快照，保证「是否达标」按当时目标判断。
   */
  preferFallbackGoal?: boolean;
}

export function normalizeDrinkDay(
  value: DrinkHistoryValue,
  fallbackGoal: number,
  options?: NormalizeDrinkDayOptions
): DrinkDayRecord {
  const savedGoal = typeof value === "object" && value ? nonNegative(value.goal) : 0;
  const currentGoal = nonNegative(fallbackGoal);
  const preferFallback = options?.preferFallbackGoal === true && currentGoal > 0;
  return {
    schemaVersion: 1,
    total: nonNegative(typeof value === "number" ? value : value?.total),
    goal: preferFallback || savedGoal <= 0 ? currentGoal : savedGoal,
    entries: typeof value === "object" && Array.isArray(value?.entries)
      ? value.entries.filter(entry => typeof entry?.timestamp === "string" && nonNegative(entry?.amount) > 0)
        .map(entry => ({
          ...(typeof entry.requestId === "string" ? { requestId: entry.requestId } : {}),
          amount: Number(entry.amount),
          timestamp: entry.timestamp,
          type: normalizeDrinkType(entry.type),
          ...(entry.remote === true ? { remote: true } : {}),
        }))
      : [],
  };
}

/** 读出记录里的撤销墓碑；只有原始存储值才带这个字段。 */
export function readRevokedRequestIds(value: DrinkHistoryValue): string[] {
  if (!value || typeof value !== "object") return [];
  const raw = (value as { revokedRequestIds?: unknown }).revokedRequestIds;
  return Array.isArray(raw)
    ? raw.filter((id): id is string => typeof id === "string")
    : [];
}

export interface DrinkReceipt {
  date: string;
  total: number;
  goal: number;
  added: boolean;
  goalReached: boolean;
  /**
   * 记水后重锚得到的下一次提醒时刻（毫秒）。
   * Android 且真正新增时才 > 0；0 表示桌面端、幂等命中或已达标。
   */
  nextAt?: number;
}
