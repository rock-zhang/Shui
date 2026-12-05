"use client";

import { useSyncExternalStore } from "react";
import { getCrossDeviceState, subscribeCrossDevice } from "./state";
import { isCrossDevicePaired, type CrossDeviceEntry } from "./types";

/**
 * 对端今天的饮水记录（已按 requestId 与本地去重、已剔除撤销）。
 *
 * 只有「两台设备都在房间里」且状态里的日期与当前展示日期一致时才返回：
 * 单机使用、还没收到对端快照、跨天瞬间都不会把别人的数据混进今日明细。
 */
export function useRemoteToday(dateKey: string): CrossDeviceEntry[] | null {
  const state = useSyncExternalStore(
    subscribeCrossDevice,
    getCrossDeviceState,
    getCrossDeviceState
  );
  if (!state.room || !isCrossDevicePaired(state.room)) return null;
  const today = state.today;
  if (!today || today.dateKey !== dateKey || today.entries.length === 0) {
    return null;
  }
  return today.entries;
}
