/**
 * Sign in with Apple 的 JS 入口。
 *
 * 两端共用同一份凭据形状，换 Firebase 账号仍然由 `identity.ts` 完成：
 *  - iOS：Swift + AuthenticationServices 弹系统授权面板；
 *  - 桌面：Rust 打开系统浏览器走 Apple Web 授权，回调经 Worker 中转、
 *    由本机回环端口取回（见 `src-tauri/src/apple_auth.rs`）。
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
  /** 一次性授权码（5 分钟有效），仅删号撤销授权时用。 */
  authorizationCode: string | null;
}

/**
 * 购买校验 / 授权撤销共用的 Worker 地址（见 workers/purchase-verify）。
 * NEXT_PUBLIC_* 是构建期内联、没有运行时切换能力，故写成常量。
 * 与 src/pro/entitlement/index.ts 的 PURCHASE_VERIFY_ENDPOINT 指向同一服务。
 */
const ACCOUNT_SERVICE_ENDPOINT =
  "https://shui-purchase-verify.zsq276987359.workers.dev";

/** 当前平台是否具备 Apple 登录能力（iOS 原生面板，桌面走网页授权）。 */
export async function appleSignInAvailable(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const kind = detectPlatform();
  if (kind === "web" || kind === PLATFORM_OS.ANDROID) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>(
      kind === PLATFORM_OS.IOS
        ? "apple_sign_in_available"
        : "apple_oauth_available"
    );
  } catch {
    return false;
  }
}

/**
 * 拉起 Apple 授权并返回凭据。
 * 用户取消抛 `apple_cancelled`（UI 不该报错），其余失败抛 `apple_failed`。
 */
export async function requestAppleIdToken(): Promise<AppleCredential> {
  const kind = detectPlatform();
  if (kind === "web" || kind === PLATFORM_OS.ANDROID) {
    throw new Error("apple_unavailable");
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const result = await invoke<{
      identityToken?: string;
      rawNonce?: string;
      email?: string | null;
      fullName?: string | null;
      authorizationCode?: string | null;
    }>(kind === PLATFORM_OS.IOS ? "apple_sign_in" : "apple_oauth_sign_in");
    if (!result?.identityToken || !result?.rawNonce) {
      throw new Error("apple_failed");
    }
    return {
      idToken: result.identityToken,
      rawNonce: result.rawNonce,
      email: result.email ?? null,
      fullName: result.fullName ?? null,
      authorizationCode: result.authorizationCode ?? null,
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
    // 保留原生侧 / 桥接层给的错误码（如 apple_failed:1000，ASAuthorizationError
    // 1000=unknown）。之前统一压成 apple_failed 会丢掉唯一能定位的线索。
    if (message.startsWith("apple_failed")) {
      throw new Error(message);
    }
    throw new Error("apple_failed");
  }
}

/**
 * 撤销 Apple 侧授权（5.1.1(v) 删号要求）。
 *
 * 传一次性 authorizationCode + 当前 Firebase ID token 给 Worker，服务端用
 * Sign in with Apple 私钥换 refresh_token 再撤销。失败由调用方 best-effort
 * 处理——Apple 要求即使撤销失败也必须完成删号，不能让它卡住流程。
 */
export async function revokeAppleAuthorization(
  authorizationCode: string,
  idToken: string
): Promise<void> {
  const response = await fetch(`${ACCOUNT_SERVICE_ENDPOINT}/apple-revoke`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ authorizationCode }),
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(data?.error || `apple_revoke_http_${response.status}`);
  }
}
