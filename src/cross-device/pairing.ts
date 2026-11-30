/**
 * 免费同步的配对快照落盘。
 * 只保存房间摘要；真正的网络会话在 session.ts 里按需加载。
 */
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";
import type { CrossDeviceRoom, CrossDeviceSlots } from "./types";

const ROOM_KEY = "crossDeviceRoom";

function asSlots(value: unknown): CrossDeviceSlots | undefined {
  if (!value || typeof value !== "object") return undefined;
  const slots = value as Record<string, unknown>;
  return {
    desktop: typeof slots.desktop === "string" ? slots.desktop : "",
    mobile: typeof slots.mobile === "string" ? slots.mobile : "",
  };
}

function asRoom(value: unknown): CrossDeviceRoom | null {
  if (!value || typeof value !== "object") return null;
  const room = value as Record<string, unknown>;
  if (typeof room.roomId !== "string" || typeof room.inviteCode !== "string") {
    return null;
  }
  return {
    roomId: room.roomId,
    inviteCode: room.inviteCode,
    members: Array.isArray(room.members)
      ? room.members.filter((member): member is string => typeof member === "string")
      : [],
    timezone: typeof room.timezone === "string" ? room.timezone : "Asia/Shanghai",
    slots: asSlots(room.slots),
  };
}

export async function readPersistedRoom(): Promise<CrossDeviceRoom | null> {
  try {
    const store = await load(STORE_NAME.sync, { autoSave: false });
    return asRoom(await store.get(ROOM_KEY));
  } catch {
    return null;
  }
}

export async function writePersistedRoom(
  room: CrossDeviceRoom | null
): Promise<void> {
  try {
    const store = await load(STORE_NAME.sync, { autoSave: false });
    if (room) {
      await store.set(ROOM_KEY, room);
    } else {
      await store.delete(ROOM_KEY);
    }
    await store.save();
  } catch {
    // 落盘失败不影响当前会话，下次冷启动会走重新配对。
  }
}
