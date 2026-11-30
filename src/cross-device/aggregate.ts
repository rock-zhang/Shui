/**
 * 今日合计的纯计算：本地 + 对端，按 requestId 去重并剔除撤销项。
 * 抽出来是为了单测，不依赖 Firebase / Tauri。
 */
import type { CrossDeviceEntry, CrossDeviceRemoteDay } from "./types";

export interface CombinedToday {
  total: number;
  localAmount: number;
  remoteAmount: number;
  goal: number;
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
  for (const entry of merged.values()) {
    if (revoked.has(entry.requestId)) continue;
    total += entry.amount;
    if (localIds.has(entry.requestId)) localAmount += entry.amount;
    else remoteAmount += entry.amount;
  }

  return {
    total,
    localAmount,
    remoteAmount,
    goal: localGoal || remote?.goal || 0,
  };
}
