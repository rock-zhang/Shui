"use client";

/**
 * 免费版跨端功能的公开入口。
 * 状态层保持轻量；网络与 Firebase 在 actions / session 里按需加载。
 */
export { CrossDeviceCard } from "./card";
export { getCrossDeviceState, subscribeCrossDevice } from "./state";
export {
  createCrossDevice,
  hydrateCrossDevice,
  joinCrossDevice,
  refreshCrossDeviceCode,
  removeCrossDeviceDevice,
  restoreCrossDevice,
  standDownCrossDevice,
  unbindCrossDevice,
} from "./actions";
