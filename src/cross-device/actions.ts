"use client";

/**
 * 跨端动作入口。Firebase 会话在这里按需加载，
 * 未配对用户的首屏不会下载 Firebase SDK。
 */
import { ensureDeviceId } from "@/lib/device-id";
import { readCardSnapshot } from "./cache";
import { readPersistedRoom } from "./pairing";
import { getCrossDeviceState, setCrossDeviceState } from "./state";
import { dateKeyInZone, localDateKey } from "./time";
import { CROSS_DEVICE_STALE_MS, type CrossDeviceRole } from "./types";

/**
 * 冷启动水合：只读本地落盘（房间快照 + 上次的合计与设备），不产生网络请求。
 *
 * 从「杀掉 App 再进来」到 Firestore 首帧推送之间通常要等一会儿，不水合的话
 * 用户会先看到 0 ml 和一台设备都没有，像数据丢了。已水合过或会话已接回时直接
 * 跳过，避免每次挂载卡片都重刷一遍状态。
 */
export async function hydrateCrossDevice(): Promise<void> {
  const room = await readPersistedRoom();
  if (!room || getCrossDeviceState().room?.roomId === room.roomId) return;
  const snapshot = await readCardSnapshot();
  if (!snapshot) {
    setCrossDeviceState({ status: "offline", room });
    return;
  }
  // 跨天后不能拿昨天的合计冒充今天；设备列表与日期无关，仍然复用。
  const now = Date.now();
  const key = dateKeyInZone(now, room.timezone) ?? localDateKey(now) ?? "";
  const today =
    snapshot.today && key && snapshot.today.dateKey === key
      ? snapshot.today
      : null;
  // 缓存里的 isSelf 是上一个进程的判断，本机 deviceId 变过（清缓存、换
  // WebView origin）就会残留错值：自己的设备被当成对端，列表上多出「移除」
  // 按钮，点一下就是「确认删除」。按当前 deviceId 重算，落盘值不可信。
  const selfId = await ensureDeviceId();
  const devices = snapshot.devices
    // 旧版本落盘的设备没有 deviceId：无法与 owners 对账，保留并按落盘的 isSelf
    // 使用；否则整份设备列表会被过滤光，今日页只能显示笼统的「另一台设备」。
    .filter(
      (device) => !device.deviceId || room.owners[device.deviceId] === device.uid
    )
    .map((device) => {
      const isSelf = device.deviceId
        ? device.deviceId === selfId
        : device.isSelf;
      return {
        ...device,
        isSelf,
        // 落盘的 online 是上一个进程的判断；按上次心跳重算，别把睡了一夜的对端
        // 显示成在线。
        online:
          isSelf ||
          (device.lastSeen > 0 &&
            now - device.lastSeen <= CROSS_DEVICE_STALE_MS),
      };
    });
  setCrossDeviceState({ status: "offline", room, today, devices });
}

export async function restoreCrossDevice(
  role: CrossDeviceRole
): Promise<void> {
  if (!(await readPersistedRoom())) return;
  await hydrateCrossDevice();
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.restore(role);
}

export async function createCrossDevice(role: CrossDeviceRole): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.create(role);
}

export async function joinCrossDevice(
  code: string,
  role: CrossDeviceRole,
  options?: { replace?: boolean }
): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.join(code, role, options);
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

export async function removeCrossDeviceDevice(deviceId: string): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  await crossDeviceSession.removeDevice(deviceId);
}

/**
 * Pro 层接管房间时调用：停掉免费会话的监听与状态。
 * 落盘房间保留，Pro 层原地升级同一房间，用户无需重新配对。
 */
export async function standDownCrossDevice(): Promise<void> {
  const { crossDeviceSession } = await import("./session");
  crossDeviceSession.standDown();
}
