/**
 * 跨端同步的落盘缓存，两种用途分两个 store：
 *
 * - `today`：对端今日合计。会话只在主窗口运行，桌面小窗（/widget）和菜单栏
 *   进度环没有 Firebase 监听，彼此又只是独立 WebView；写进 crossDevice store
 *   后其他窗口靠 `store://change` 重读，就能和主界面显示同一个数。
 * - `cardSnapshot`：主界面卡片的今日合计与设备列表。写进 sync store，冷启动
 *   先用它水合，避免每次杀 App 回来都要盯着 0 ml 等网络。
 */
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";
import type {
  CrossDeviceDevice,
  CrossDeviceEntry,
  CrossDeviceToday,
} from "./types";

interface TodayCache {
  dateKey: string;
  remoteAmount: number;
}

/** 值没变就不重复写盘：recompute 会跟着每次快照与上传触发。 */
let lastWritten = "";
/** 串行化写入：清空与新值可能几乎同时发起，乱序落盘会把缓存留在旧状态。 */
let queue: Promise<void> = Promise.resolve();

export function writeTodayCache(
  dateKey: string,
  remoteAmount: number
): Promise<boolean> {
  const next = `${dateKey}:${remoteAmount}`;
  if (next === lastWritten) return Promise.resolve(false);
  let changed = false;
  queue = queue.then(async () => {
    // 排队期间可能已被同值写入，避免重复落盘与重复触发原生刷新。
    if (next === lastWritten) return;
    try {
      const store = await load(STORE_NAME.crossDevice, { autoSave: false });
      await store.set("today", { dateKey, remoteAmount });
      await store.save();
      lastWritten = next;
      changed = true;
    } catch {
      // 缓存只服务小窗 / 进度环，写失败不影响同步本身。
    }
  });
  return queue.then(() => changed);
}

export async function readTodayCache(dateKey: string): Promise<number> {
  try {
    const store = await load(STORE_NAME.crossDevice, { autoSave: false });
    const today = await store.get<TodayCache>("today");
    if (!today || today.dateKey !== dateKey) return 0;
    const amount = Number(today.remoteAmount);
    return Number.isFinite(amount) && amount > 0 ? amount : 0;
  } catch {
    return 0;
  }
}

/** 解除配对 / 交给 Pro 层时清空，避免小窗继续加旧房间的水量。 */
export function clearTodayCache(): Promise<boolean> {
  return writeTodayCache("", 0);
}

/**
 * 卡片快照：上次看到的今日合计与设备列表。
 *
 * 房间快照（pairing.ts）只记「配没配对」；杀掉 App 再进来时，今日合计和设备
 * 列表仍要等 Firestore 首帧推送，用户会先看到 0 ml 和一台设备都没有。这里把
 * 上一次的展示态落盘，冷启动先水合，联网后由真实快照校正。
 *
 * 写进 sync_store.json 而不是 crossDevice 那个小窗缓存：小窗和菜单栏进度环
 * 监听的是 crossDevice 路径，放这里可以避免多存一份明细就触发它们重绘。
 */
export interface CrossDeviceCardSnapshot {
  today: CrossDeviceToday | null;
  devices: CrossDeviceDevice[];
}

const CARD_KEY = "cardSnapshot";

/** 值没变就不重复写盘：recompute 会跟着每次快照与本地记水触发。 */
let cardWritten = "";
/** 与 today 缓存一样串行化，避免先后两次写入乱序落盘。 */
let cardQueue: Promise<void> = Promise.resolve();

function asNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function asEntry(value: unknown): CrossDeviceEntry | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const amount = Number(item.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (typeof item.timestamp !== "string" || !item.timestamp) return null;
  if (typeof item.requestId !== "string" || !item.requestId) return null;
  return {
    amount,
    timestamp: item.timestamp,
    requestId: item.requestId,
    type: typeof item.type === "string" ? item.type : "water",
    tzOffset: typeof item.tzOffset === "number" ? item.tzOffset : null,
  };
}

function asToday(value: unknown): CrossDeviceToday | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.dateKey !== "string" || !item.dateKey) return null;
  return {
    dateKey: item.dateKey,
    total: asNumber(item.total),
    goal: asNumber(item.goal),
    localAmount: asNumber(item.localAmount),
    remoteAmount: asNumber(item.remoteAmount),
    entries: Array.isArray(item.entries)
      ? item.entries.flatMap((entry) => {
          const parsed = asEntry(entry);
          return parsed ? [parsed] : [];
        })
      : [],
  };
}

function asDevice(value: unknown): CrossDeviceDevice | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.uid !== "string" || !item.uid) return null;
  return {
    deviceId: typeof item.deviceId === "string" ? item.deviceId : "",
    uid: item.uid,
    role: item.role === "desktop" || item.role === "mobile" ? item.role : null,
    platform: typeof item.platform === "string" ? item.platform : "",
    isSelf: item.isSelf === true,
    online: item.online === true,
    lastSeen: asNumber(item.lastSeen),
  };
}

export async function readCardSnapshot(): Promise<CrossDeviceCardSnapshot | null> {
  try {
    const store = await load(STORE_NAME.sync, { autoSave: false });
    const value = await store.get<Record<string, unknown>>(CARD_KEY);
    if (!value || typeof value !== "object") return null;
    return {
      today: asToday(value.today),
      devices: Array.isArray(value.devices)
        ? value.devices.flatMap((device) => {
            const parsed = asDevice(device);
            return parsed ? [parsed] : [];
          })
        : [],
    };
  } catch {
    return null;
  }
}

export function writeCardSnapshot(
  snapshot: CrossDeviceCardSnapshot
): Promise<void> {
  const next = JSON.stringify(snapshot);
  if (next === cardWritten) return cardQueue;
  cardQueue = cardQueue.then(async () => {
    if (next === cardWritten) return;
    try {
      const store = await load(STORE_NAME.sync, { autoSave: false });
      await store.set(CARD_KEY, snapshot);
      await store.save();
      cardWritten = next;
    } catch {
      // 快照只服务冷启动首帧，写失败不影响同步本身。
    }
  });
  return cardQueue;
}

/** 解绑 / 被移出 / 交给 Pro 层时清掉，避免下次启动水合出已经不存在的房间。 */
export function clearCardSnapshot(): Promise<void> {
  cardWritten = "";
  cardQueue = cardQueue.then(async () => {
    try {
      const store = await load(STORE_NAME.sync, { autoSave: false });
      await store.delete(CARD_KEY);
      await store.save();
    } catch {
      // 同上：清理失败只影响一次水合。
    }
  });
  return cardQueue;
}
