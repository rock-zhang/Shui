"use client";

import { useSyncExternalStore } from "react";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { platformLabel } from "@/lib/pro-contract";
import { getCrossDeviceState, subscribeCrossDevice } from "./state";
import type { CrossDeviceDevice } from "./types";

/** 只取 key 的 t 函数：deviceDisplayName 不插值，约束更窄避免误用。 */
type TFunc = (key: MessageKey) => string;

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

/**
 * 设备显示名：角色 · 平台（如「手机 · iPhone」），与同步卡下方设备列表同一套口径。
 * 只写「电脑 / 手机」时分不清同类设备；平台名来自 pro-contract 的共享映射，
 * 托盘、Pro 卡片也用同一份，避免各写一套称呼。
 */
export function deviceDisplayName(device: CrossDeviceDevice, t: TFunc): string {
  const role =
    device.role === "desktop"
      ? t("crossDevice.desktop")
      : device.role === "mobile"
        ? t("crossDevice.mobile")
        : "";
  const platform = platformLabel(device.platform);
  if (role && platform) return `${role} · ${platform}`;
  return role || platform || t("sync.title");
}

/**
 * 进度条 / 饮水明细里标注的「对端」名称：取占了席位的非本机设备，
 * 与下方设备列表同名，不再显示笼统的「另一台设备」。
 *
 * - 只取占席对端：owners 里可能残留旧设备，它们不占席、也不贡献今日水量；
 * - 配对时桌面 / 移动两席位各一台，这里恒为对端那一台；
 * - 极端无对端时回退到「另一台设备」文案。
 */
export function useRemoteDeviceLabel(): string {
  const { t } = useI18n();
  const state = useSyncExternalStore(
    subscribeCrossDevice,
    getCrossDeviceState,
    getCrossDeviceState
  );
  const room = state.room;
  const others = state.devices.filter((device) => !device.isSelf);
  const seated = room
    ? others.filter(
        (device) =>
          room.slots.desktop === device.deviceId ||
          room.slots.mobile === device.deviceId
      )
    : [];
  const candidates = seated.length ? seated : others;
  if (!candidates.length) return t("common.details.remoteDevice");
  return candidates.map((device) => deviceDisplayName(device, t)).join(", ");
}
