/**
 * 设备级密钥：让通知栏记水在没有 WebView 的情况下也能同步到对端。
 *
 * 为什么需要它：Android 通知 Action 是原生进程里的一路，App 没打开时没有
 * Firebase 登录态，不能直接写 Firestore。设备在本机生成一个随机密钥，只把
 * SHA-256 指纹写到 `rooms/{roomId}/relayKeys/{deviceId}`；Cloudflare Worker
 * 用服务账号校验「指纹对得上 + deviceId 确实属于该房间」，再把这一杯并进
 * 当日饮水文档。
 *
 * 密钥本身只存在本机 `sync_store.json`（按 roomId 隔离），云端永远拿不到原文。
 * 免费与 Pro 共用同一套 Worker：免费用户同样需要通知栏记水立刻同步。
 */
import { deleteDoc, doc, serverTimestamp, setDoc, type Firestore } from "firebase/firestore";
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";

const RELAY_KEY = "relayKey";

interface StoredRelayKey {
  roomId: string;
  key: string;
}

/** store 不可用（浏览器调试）时的进程内兜底，避免每次调用都换一把新钥匙。 */
let memory: StoredRelayKey | null = null;
/** 本次会话已经确认写进云端的指纹，避免每次 attach 都重复一次写请求。 */
let registered = "";

function isKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function createKey(): string {
  const bytes = new Uint8Array(32);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return base64Url(bytes);
}

async function sha256Hex(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("CRYPTO_UNAVAILABLE");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

async function readStored(roomId: string): Promise<StoredRelayKey | null> {
  if (memory && memory.roomId === roomId) return memory;
  try {
    const store = await load(STORE_NAME.sync, { autoSave: false });
    const value = await store.get<{ roomId?: unknown; key?: unknown }>(RELAY_KEY);
    if (value && value.roomId === roomId && isKey(value.key)) {
      memory = { roomId, key: value.key };
      return memory;
    }
  } catch {
    // store 不可用时用进程内密钥，本次运行仍可补传。
  }
  return null;
}

async function persist(value: StoredRelayKey): Promise<void> {
  memory = value;
  try {
    const store = await load(STORE_NAME.sync, { autoSave: false });
    await store.set(RELAY_KEY, value);
    await store.save();
  } catch {
    // 落盘失败只影响下次启动需要重新生成（旧指纹会被新指纹覆盖）。
  }
}

/**
 * 确保本机在房间里有可用的设备级密钥，并把指纹写到云端。
 *
 * 全程 best-effort：离线、规则未部署、WebCrypto 不可用时都只是让通知栏
 * 补传失效，原生 pending 回灌链路不受影响。
 */
export async function ensureRelayKey(
  db: Firestore,
  roomId: string,
  deviceId: string
): Promise<string> {
  if (!roomId || !deviceId) return "";
  let stored = await readStored(roomId);
  if (!stored) {
    stored = { roomId, key: createKey() };
    await persist(stored);
  }
  const stamp = `${roomId}:${deviceId}:${stored.key}`;
  if (registered === stamp) return stored.key;
  try {
    const hash = await sha256Hex(stored.key);
    await setDoc(doc(db, "rooms", roomId, "relayKeys", deviceId), {
      hash,
      roomId,
      deviceId,
      updatedAt: serverTimestamp(),
    });
    registered = stamp;
  } catch {
    // 规则未部署 / 离线：下次 attach 会再试；期间通知栏 POST 会被 Worker 拒绝，
    // 仍由 pending_drinks.json 在 App 启动后回灌。
  }
  return stored.key;
}

/**
 * 读取本机已落盘的设备级密钥（只读本地，不发网络请求）。
 *
 * 给「桌面记水后通知对端刷新小组件」用：Worker 用它鉴权，确认这条通知
 * 确实来自房间内的一台设备。没有密钥时返回空串，调用方直接跳过。
 */
export async function readRelayKey(roomId: string): Promise<string> {
  if (!roomId) return "";
  const stored = await readStored(roomId);
  return stored?.key ?? "";
}

/** 解绑 / 换房间时清掉本机密钥，避免旧房间的指纹继续可用。 */
export async function clearRelayKey(): Promise<void> {
  memory = null;
  registered = "";
  try {
    const store = await load(STORE_NAME.sync, { autoSave: false });
    await store.delete(RELAY_KEY);
    await store.save();
  } catch {
    // 清不掉时下次生成新密钥会覆盖云端指纹。
  }
}

/** 解绑时顺手删掉云端指纹；被对端移除时规则会拒绝，忽略即可。 */
export async function deleteRelayKeyDoc(
  db: Firestore | null,
  roomId: string,
  deviceId: string
): Promise<void> {
  registered = "";
  if (!db || !roomId || !deviceId) return;
  try {
    await deleteDoc(doc(db, "rooms", roomId, "relayKeys", deviceId));
  } catch {
    // 已不存在或已被移出房间。
  }
}
