/**
 * Sign in with Apple 的 JS 入口。
 *
 * 与 `google.ts` 同构：原生（Swift + AuthenticationServices）只负责弹系统
 * 授权面板并返回 `identityToken`，换 Firebase 账号仍然由 `identity.ts` 完成，
 * 三端最终落到同一个 uid。
 *
 * iOS 上首选 Apple 登录有两个原因：
 *  1. App Store 审核 4.8 规定「提供第三方登录就必须提供 Apple 登录」；
 *  2. iOS 用户不需要额外注册，Face ID / 密码一步过，转化率高于邮箱密码。
 */
import { PLATFORM_OS } from "@/lib/constants";
import { detectPlatform } from "@/lib/mobile";

export interface AppleCredential {
  /** Apple 签发的 JWT，交给 Firebase 换成 uid。 */
  idToken: string;
  /** 发起授权时的未哈希 nonce，Firebase 用它校验 token。 */
  rawNonce: string;
  email: string | null;
  fullName: string | null;
}

/** 当前平台是否具备 Apple 登录能力（只有 iOS 有）。 */
export async function appleSignInAvailable(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (detectPlatform() !== PLATFORM_OS.IOS) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("apple_sign_in_available");
  } catch {
    return false;
  }
}

/**
 * 拉起 Apple 授权并返回凭据。
 * 用户取消抛 `apple_cancelled`（UI 不该报错），其余失败抛 `apple_failed`。
 */
export async function requestAppleIdToken(): Promise<AppleCredential> {
  if (detectPlatform() !== PLATFORM_OS.IOS) {
    throw new Error("apple_unavailable");
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const result = await invoke<{
      identityToken?: string;
      rawNonce?: string;
      email?: string | null;
      fullName?: string | null;
    }>("apple_sign_in");
    if (!result?.identityToken || !result?.rawNonce) {
      throw new Error("apple_failed");
    }
    return {
      idToken: result.identityToken,
      rawNonce: result.rawNonce,
      email: result.email ?? null,
      fullName: result.fullName ?? null,
    };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("apple_")) throw error;
    const message =
      typeof error === "string"
        ? error
        : error instanceof Error
          ? error.message
          : String(error ?? "");
    if (message.includes("apple_cancelled")) {
      throw new Error("apple_cancelled");
    }
    throw new Error("apple_failed");
  }
}
