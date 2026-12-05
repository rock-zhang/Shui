/**
 * 今日合计的纯计算：本地 + 对端，按 requestId 去重并剔除撤销项。
 * 抽出来是为了单测，不依赖 Firebase / Tauri。
 */
import { normalizeDrinkType } from "../lib/drink-types";
import type { DrinkDayRecord, DrinkEntry } from "@/lib/drink-day";
import type { CrossDeviceEntry, CrossDeviceRemoteDay } from "./types";

export interface CombinedToday {
  total: number;
  localAmount: number;
  remoteAmount: number;
  goal: number;
  /** 对端独有、未被撤销的记录：本地明细里要按这些行补上。 */
  remoteEntries: CrossDeviceEntry[];
}

export function combineToday(
  localEntries: CrossDeviceEntry[],
  localGoal: number,
  localRevoked: string[],
  remote: CrossDeviceRemoteDay | null
): CombinedToday {
  const localIds = new Set(localEntries.map((entry) => entry.requestId));
  const merged = new Map<string, CrossDeviceEntry>();
  for (const entry of localEntries) merged.set(entry.requestId, entry);
  for (const entry of remote?.entries ?? []) {
    if (!merged.has(entry.requestId)) merged.set(entry.requestId, entry);
  }

  const revoked = new Set([
    ...(remote?.revokedRequestIds ?? []),
    ...localRevoked,
  ]);
  let total = 0;
  let localAmount = 0;
  let remoteAmount = 0;
  const remoteEntries: CrossDeviceEntry[] = [];
  for (const entry of merged.values()) {
    if (revoked.has(entry.requestId)) continue;
    total += entry.amount;
    if (localIds.has(entry.requestId)) {
      localAmount += entry.amount;
    } else {
      remoteAmount += entry.amount;
      remoteEntries.push(entry);
    }
  }

  return {
    total,
    localAmount,
    remoteAmount,
    goal: localGoal || remote?.goal || 0,
    remoteEntries,
  };
}

export interface MergedTodayEntries {
  total: number;
  remoteAmount: number;
  entries: DrinkEntry[];
}

/**
 * 把对端独有记录并进本地今日明细。
 *
 * - 按 requestId 与本地去重：本地已有的以本地为准，避免同一杯算两次；
 * - 剔除撤销项，包括「本地刚撤销、云端快照还没更新」的短暂窗口；
 * - 对端记录打 `remote` 标记，展示层据此隐藏撤销入口并标注来源。
 *
 * `total` 用本地总量加对端独有之和：本地总量里可能含没有逐笔明细的历史水量，
 * 只按条目求和会把它丢掉。
 */
export function mergeRemoteEntries(
  local: DrinkDayRecord,
  remoteEntries: CrossDeviceEntry[],
  revokedIds: string[] = []
): MergedTodayEntries {
  const revoked = new Set(revokedIds);
  const localIds = new Set<string>();
  const entries = local.entries.filter((entry) => {
    if (entry.requestId) localIds.add(entry.requestId);
    return !entry.requestId || !revoked.has(entry.requestId);
  });

  let remoteAmount = 0;
  for (const entry of remoteEntries) {
    if (revoked.has(entry.requestId) || localIds.has(entry.requestId)) continue;
    remoteAmount += entry.amount;
    entries.push({
      requestId: entry.requestId,
      amount: entry.amount,
      timestamp: entry.timestamp,
      type: normalizeDrinkType(entry.type),
      remote: true,
    });
  }
  entries.sort(
    (left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp)
  );

  return { total: local.total + remoteAmount, remoteAmount, entries };
}
