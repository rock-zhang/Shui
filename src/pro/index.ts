/**
 * 付费功能接缝（公开仓 stub）。
 *
 * 公开仓只保留这个文件，导出空实现；私有 pro 仓替换本文件并在构建时设置
 * `NEXT_PUBLIC_EDITION=pro`。所有付费 UI 都必须从这里挂载，避免公开代码里
 * 出现付费实现，也避免两边改同一批组件造成同步冲突。
 *
 * 硬性约束：本仓 `src/pro/` 下只允许存在本文件，其余付费文件一律不得进入本仓。
 */
import dynamic from "next/dynamic";
import type { ProModule, ProSyncState } from "@/lib/pro-contract";
import { freeEntitlement } from "@/lib/entitlement";
import { subscribeCrossDevice } from "@/cross-device/state";
import type { CrossDeviceState } from "@/cross-device/types";

/**
 * 免费版挂载的「今日同步」卡片。
 *
 * 这不是付费实现：只同步今天的进度，历史合并、配置同步、提醒接管都由
 * 私有仓的 Pro 模块提供。Firebase 在卡片或 restore 真正需要时才加载。
 */
const SyncCard = dynamic(
  () => import("@/cross-device/card").then((module) => module.CrossDeviceCard),
  { ssr: false }
);

/** 把免费同步状态映射成托盘 / 今日页消费的公开子集。 */
function toProSyncState(state: CrossDeviceState): ProSyncState {
  const status: ProSyncState["status"] =
    state.status === "connected"
      ? "synced"
      : state.status === "disabled"
        ? "disabled"
        : state.status;
  return {
    status,
    room: state.room
      ? { roomId: state.room.roomId, members: state.room.members }
      : null,
    // 免费版没有主设备裁决，两台设备都配对成功才算「已配对」。
    paired: Boolean(state.room && state.room.members.length > 1),
    // 免费版没有主设备裁决，每台设备各自负责自己的提醒。
    isPrimary: true,
    devices: state.devices.map((device) => ({
      deviceId: device.deviceId,
      uid: device.uid,
      role: device.role,
      platform: device.platform,
      isSelf: device.isSelf,
      isPrimary: device.isSelf,
      available: device.online,
      reason: device.online ? "active" : "offline",
      lastSeen: device.lastSeen,
    })),
    configAppliedAt: null,
    pendingMerge: null,
    // 免费版不接管对端提醒，托盘只展示「本机提醒」。
    nextReminderAt: null,
  };
}

export const proModule: ProModule = {
  SyncCard,

  async restoreSync(role) {
    const { restoreCrossDevice } = await import("@/cross-device");
    await restoreCrossDevice(role);
  },

  subscribe(listener) {
    return subscribeCrossDevice((state) => listener(toProSyncState(state)));
  },

  nowMs() {
    return Date.now();
  },

  async getEntitlement() {
    return freeEntitlement();
  },

  subscribeEntitlement(listener) {
    listener(freeEntitlement());
    return () => {};
  },

  async getBillingPrice() {
    // 免费版没有 Play 内购，永远回退到不带价格的文案。
    return null;
  },

  StatsPanel: null,
  PurchaseCard: null,

  startTrayRing() {
    // 免费功能：共享实现位于 src/lib/tray-ring.ts，不依赖权益。
    let stopped = false;
    let dispose: (() => void) | null = null;
    void import("@/lib/tray-ring")
      .then((module) => {
        if (stopped) return;
        dispose = module.startTrayRing();
      })
      .catch(() => {});
    return () => {
      stopped = true;
      dispose?.();
    };
  },
};
