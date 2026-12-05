/**
 * 免费同步的配对快照落盘。
 *
 * key 与 Pro 同步层共用同一个 "room"：用户从免费升到 Pro 时，Pro 层直接
 * 接管这份落盘房间原地升级（tier free → pro），不需要重新配对。
 * 真正的网络会话在 session.ts 里按需加载。
 */
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";
import type { CrossDeviceRoom, CrossDeviceSlots } from "./types";

const ROOM_KEY = "room";

function asSlots(value: unknown): CrossDeviceSlots | null {
  if (!value || typeof value !== "object") return null;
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
  const slots = asSlots(room.slots);
  if (!slots) return null;
  const owners: Record<string, string> = {};
  if (room.owners && typeof room.owners === "object") {
    for (const [deviceId, uid] of Object.entries(
      room.owners as Record<string, unknown>
    )) {
      if (deviceId && typeof uid === "string" && uid) owners[deviceId] = uid;
    }
  }
  return {
    roomId: room.roomId,
    inviteCode: room.inviteCode,
    members: Array.isArray(room.members)
      ? room.members.filter((member): member is string => typeof member === "string")
      : [],
    timezone: typeof room.timezone === "string" ? room.timezone : "Asia/Shanghai",
    slots,
    owners,
    primaryDevice:
      typeof room.primaryDevice === "string" ? room.primaryDevice : slots.desktop,
    // Pro 层写入的快照带 tier；免费层读原样保留，保证接管链路能识别档位。
    tier: room.tier === "pro" ? "pro" : "free",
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
