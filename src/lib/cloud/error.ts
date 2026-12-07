import type { MessageKey } from "@/lib/i18n";

/**
 * 把云端 / 认证操作抛出的错误映射成 i18n 键。
 *
 * 备份卡、退出登录按钮等多处共用同一份映射，避免文案漂移——
 * 同一个 auth/network-request-failed 不该在 A 处说「网络不可用」、
 * B 处说「操作失败」。
 */
export function cloudErrorKey(error: unknown): MessageKey {
  const message = error instanceof Error ? error.message : "";
  if (message === "cloud_backup_empty") return "settings.data.cloud.empty";
  if (message === "cloud_backup_too_large") return "settings.data.cloud.tooLarge";
  if (message === "cloud_backup_missing") return "settings.data.cloud.noCloud";
  if (message === "cloud_account_required") return "settings.data.cloud.needAccount";
  if (message === "email_required") return "settings.data.cloud.error.emailLink";
  if (message.startsWith("google_")) return "settings.data.cloud.error.google";

  const code =
    error && typeof error === "object"
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  switch (code) {
    case "auth/email-already-in-use":
    case "auth/credential-already-in-use":
      return "settings.data.cloud.error.emailInUse";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "settings.data.cloud.error.invalidCredentials";
    case "auth/weak-password":
      return "settings.data.cloud.error.weakPassword";
    case "auth/invalid-email":
      return "settings.data.cloud.error.invalidEmail";
    case "auth/invalid-action-code":
    case "auth/expired-action-code":
      return "settings.data.cloud.error.emailLink";
    case "auth/network-request-failed":
      return "settings.data.cloud.error.network";
    case "auth/requires-recent-login":
      return "settings.data.cloud.error.recentLogin";
    default:
      return "settings.data.cloud.error.generic";
  }
}
