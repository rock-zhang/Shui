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

export async function createCrossDevice(): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.create();
}

export async function joinCrossDevice(code: string): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.join(code);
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
