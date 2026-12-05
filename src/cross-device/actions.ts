"use client";

/**
 * 跨端动作入口。Firebase 会话在这里按需加载，
 * 未配对用户的首屏不会下载 Firebase SDK。
 */
import type { CrossDeviceRole } from "./types";

export async function restoreCrossDevice(
  role: CrossDeviceRole
): Promise<void> {
  const { readPersistedRoom } = await import("./pairing");
  if (!(await readPersistedRoom())) return;
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.restore(role);
}

export async function createCrossDevice(role: CrossDeviceRole): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.create(role);
}

export async function joinCrossDevice(
  code: string,
  role: CrossDeviceRole
): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.join(code, role);
}

export async function refreshCrossDeviceCode(): Promise<string> {
  const { crossDeviceSession } = await import("./session");
  return crossDeviceSession.refreshInviteCode();
}

export async function unbindCrossDevice(
  keepCloudData: boolean
): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.unbind(keepCloudData);
}

export async function removeCrossDeviceDevice(uid: string): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.removeDevice(uid);
}

/**
 * Pro 层接管房间时调用：停掉免费会话的监听与状态。
 * 落盘房间保留，Pro 层原地升级同一房间，用户无需重新配对。
 */
export async function standDownCrossDevice(): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  crossDeviceSession.standDown();
}
