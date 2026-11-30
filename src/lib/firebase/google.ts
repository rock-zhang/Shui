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
