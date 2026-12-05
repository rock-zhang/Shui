"use client";

import { useSyncExternalStore } from "react";
import { getCrossDeviceState, subscribeCrossDevice } from "./state";
import type { CrossDeviceDevice } from "./types";

/**
 * 房间里的对端设备（不含本机）。未配对或对端还没上报 presence 时为 null。
 *
 * 只读轻量状态层，调用方不会被拖进 Firebase / 同步卡片的依赖。
 */
export function usePeerDevice(): CrossDeviceDevice | null {
  const { devices } = useSyncExternalStore(
    subscribeCrossDevice,
    getCrossDeviceState,
    getCrossDeviceState
  );
  return devices.find((device) => !device.isSelf) ?? null;
}
