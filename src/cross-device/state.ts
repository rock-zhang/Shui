/**
 * 跨端同步的轻量状态容器。
 *
 * 刻意不 import Firebase：未配对用户打开「我的」时只加载这一层，
 * 真正需要网络时再由 session.ts 动态加载 SDK。
 */
import {
  INITIAL_CROSS_DEVICE_STATE,
  type CrossDeviceState,
} from "./types";

let state: CrossDeviceState = INITIAL_CROSS_DEVICE_STATE;
const listeners = new Set<(state: CrossDeviceState) => void>();

export function getCrossDeviceState(): CrossDeviceState {
  return state;
}

export function setCrossDeviceState(patch: Partial<CrossDeviceState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    try {
      listener(state);
    } catch {
      // 单个订阅者异常不能影响其余 UI。
    }
  }
}

export function resetCrossDeviceState(): void {
  setCrossDeviceState({ ...INITIAL_CROSS_DEVICE_STATE });
}

export function subscribeCrossDevice(
  listener: (state: CrossDeviceState) => void
): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}
