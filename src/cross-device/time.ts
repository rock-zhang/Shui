/**
 * 跨端同步用到的纯函数：房间时区、日期 key、配对码。
 * 不依赖 Firebase / Tauri，便于单测与首屏轻量加载。
 */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";

function randomCode(length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

export function newRoomId(): string {
  return randomCode(8);
}

export function newInviteCode(): string {
  return randomCode(8);
}

export function normalizeInviteCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isInviteCodeValid(input: string): boolean {
  const code = normalizeInviteCode(input);
  return code.length === 8 && [...code].every((char) => CODE_ALPHABET.includes(char));
}

export function roomTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
  } catch {
    return "Asia/Shanghai";
  }
}

export function localDateKey(ms: number): string | null {
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}${month}${day}`;
}

/** 绝对时间戳在指定时区下的 YYYYMMDD。 */
export function dateKeyInZone(ms: number, timeZone: string): string | null {
  if (!Number.isFinite(ms)) return null;
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = new Map<string, string>();
    for (const part of formatter.formatToParts(new Date(ms))) {
      if (part.type !== "literal") parts.set(part.type, part.value);
    }
    const year = parts.get("year");
    const month = parts.get("month");
    const day = parts.get("day");
    return year && month && day ? `${year}${month}${day}` : null;
  } catch {
    return null;
  }
}

/** Firestore 的 serverTimestamp 读回时可能是 Timestamp 对象。 */
export function toMillis(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof value === "object") {
    const maybe = value as { toMillis?: unknown };
    if (typeof maybe.toMillis === "function") {
      const millis = maybe.toMillis();
      return typeof millis === "number" ? millis : 0;
    }
  }
  return 0;
}

/** 从 WebView UA 识别平台，设备列表用它区分 Mac / iPhone / Android。 */
export function detectPlatformLabel(): string {
  if (typeof navigator === "undefined") return "";
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
  if (/Linux/i.test(ua)) return "linux";
  return "";
}
