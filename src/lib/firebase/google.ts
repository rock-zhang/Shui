/**
 * Google 登录的 JS 入口。
 *
 * Android 由 Credential Manager 原生弹窗拿 ID token（GoogleAuthPlugin.kt），
 * 桌面由 Rust 走系统浏览器 + 127.0.0.1 回环 OAuth（google_auth.rs）。
 * 两边都只返回 id_token，再由 Firebase Auth 换成同一个 uid。
 */
import { PLATFORM_OS } from "@/lib/constants";
import { detectPlatform } from "@/lib/mobile";

/** 必须写成静态 process.env.NEXT_PUBLIC_*，Next 才会在编译期内联。 */
const WEB_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? "";

/** 最近一次拿到的 id_token 的 aud，用于排查 audience 不匹配。 */
let lastAudience = "";

/**
 * 只解出 aud/iss/email，绝不输出 token 本体。
 * Firebase 的 INVALID_IDP_RESPONSE 几乎都是 aud 与 provider 配置的 Web client 不一致。
 */
function describeIdToken(token: string): string {
  try {
    const part = token.split(".")[1] ?? "";
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(base64)) as {
      aud?: string;
      iss?: string;
      email?: string;
    };
    lastAudience = json.aud ?? "";
    return `aud=${json.aud} iss=${json.iss} email=${json.email ?? "-"}`;
  } catch {
    return "aud=unparsable";
  }
}

/** 当前 Web client ID（诊断用）。 */
export function googleWebClientId(): string {
  return WEB_CLIENT_ID;
}

/** 最近一次 id_token 的 aud（诊断用）。 */
export function googleLastAudience(): string {
  return lastAudience;
}

function normalizeError(error: unknown): Error {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : String(error ?? "");
  if (message.includes("google_cancelled") || message.includes("user_canceled")) {
    return new Error("google_cancelled");
  }
  if (message.includes("not_configured")) {
    return new Error("google_not_configured");
  }
  if (message.includes("google_no_credential") || message.includes("unavailable")) {
    return new Error("google_unavailable");
  }
  return new Error("google_failed");
}

/** 当前平台是否具备 Google 登录能力（外部配置缺失时返回 false）。 */
export async function googleSignInAvailable(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const kind = detectPlatform();
  if (kind === PLATFORM_OS.ANDROID) return Boolean(WEB_CLIENT_ID);
  if (kind === "web") return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("google_oauth_available");
  } catch {
    return false;
  }
}

/** 拉起 Google 登录并返回 id_token；取消抛 google_cancelled。 */
export async function requestGoogleIdToken(): Promise<string> {
  const kind = detectPlatform();
  try {
    if (kind === PLATFORM_OS.ANDROID) {
      if (!WEB_CLIENT_ID) throw new Error("google_not_configured");
      const { invoke } = await import("@tauri-apps/api/core");
      const token = await invoke<string>("google_auth_sign_in", {
        webClientId: WEB_CLIENT_ID,
      });
      if (!token) throw new Error("google_failed");
      console.warn(`[google] id_token ${describeIdToken(token)}`);
      return token;
    }
    if (kind === "web") throw new Error("google_not_configured");
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<string>("google_oauth_sign_in");
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("google_")) throw error;
    throw normalizeError(error);
  }
}
