/**
 * 本机设备标识。
 *
 * 跨端同步的席位、presence 与写入归属都以设备为单位，而不是账号：
 * 同一 Google 账号登录的两台设备 uid 完全相同，只有 deviceId 能区分它们。
 *
 * 为什么不用 localStorage：Tauri dev 模式下 WebView 的 origin 会随 Next.js
 * 端口漂移（3000 被占就变 3001），localStorage 按 origin 隔离，一重启 App
 * 就生成新 deviceId，云端席位立刻对不上，表现为「重启后同步状态丢了」。
 * 因此持久化放在 Tauri plugin-store（appdata，与房间快照同一个存储）。
 */
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";

const KEY = "deviceId";
const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
const DEVICE_ID_LENGTH = 20;
const LEGACY_KEY = "shui.deviceId";

let cached = "";
let loading: Promise<string> | null = null;

function isValid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    new RegExp(`^[${ALPHABET}]{${DEVICE_ID_LENGTH}}$`).test(value)
  );
}

function createId(): string {
  const bytes = new Uint8Array(DEVICE_ID_LENGTH);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

/** 早期版本把 deviceId 存在 localStorage；有效就迁移过来，保证身份连续。 */
function readLegacy(): string {
  try {
    if (typeof localStorage === "undefined") return "";
    const value = localStorage.getItem(LEGACY_KEY);
    return isValid(value) ? value : "";
  } catch {
    return "";
  }
}

/** 同步读取当前值；只有 `ensureDeviceId()` 之后才有值。 */
export function currentDeviceId(): string {
  return cached;
}

/** 取本机 deviceId：首次调用时从持久化存储读取（没有则生成并落盘）。 */
export async function ensureDeviceId(): Promise<string> {
  if (cached) return cached;
  if (loading) return loading;
  loading = (async () => {
    try {
      const store = await load(STORE_NAME.sync, { autoSave: false });
      const stored = await store.get<string>(KEY);
      if (isValid(stored)) {
        cached = stored;
        return cached;
      }
      cached = readLegacy() || createId();
      await store.set(KEY, cached);
      await store.save();
      return cached;
    } catch {
      // plugin-store 不可用（浏览器调试）时退回 localStorage / 内存。
      cached = readLegacy() || createId();
      return cached;
    }
  })().finally(() => {
    loading = null;
  });
  return loading;
}

/**
 * 用云端席位上记录的 deviceId 覆盖本机身份。
 *
 * 用于自愈：本机 deviceId 丢了（清缓存、换 origin、重装）时，房间席位仍属于
 * 本机账号，直接沿用旧值就能接回房间，而不是被当成「已被移除的设备」。
 */
export async function adoptDeviceId(value: string): Promise<void> {
  if (!isValid(value) || value === cached) return;
  cached = value;
  try {
    const store = await load(STORE_NAME.sync, { autoSave: false });
    await store.set(KEY, value);
    await store.save();
  } catch {
    // 落盘失败只影响下次启动，本次运行内身份仍正确。
  }
}
