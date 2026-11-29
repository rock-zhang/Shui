import { invoke } from "@tauri-apps/api/core";
import type { MessageKey } from "./i18n";

/**
 * 用户反馈的投递层，对齐 easy china（china_travel_essentials）的 FeedbackService。
 *
 * 设计原则：
 * 1. 主路径是 `mailto:` + 系统邮件客户端，不经过任何自建后端、不自动上传。
 * 2. 最小化信息：正文只含用户主动填写的内容、分类、界面语言、App 版本，
 *    不含设备标识 / 广告 ID / 位置 / 账号，也不从系统账号推断回信地址。
 * 3. 不谎报「提交成功」：拉起邮件客户端只代表预填草稿已生成，
 *    邮件是否真正发出由用户在邮件 App 里确认。
 */

/** 收件邮箱。换地址只需改这一处。 */
export const FEEDBACK_EMAIL = "hey47_zhang@163.com";

/** 邮件主题固定英文，不随界面语言变化（收件端分拣友好）。 */
export const FEEDBACK_SUBJECT = "Shui - User Feedback";

/**
 * 邮件正文里的 Category 固定英文标识；界面上的分类名仍按用户语言显示，
 * 投递出去的邮件不做本地化，方便收件端检索。
 */
export const FEEDBACK_CATEGORIES = [
  "General",
  "Bug Report",
  "Feature Request",
  "Translation Issue",
  "Content Issue",
  "Other",
] as const;

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

/** 分类的英文标识 → 界面文案 key；邮件正文仍用英文标识。 */
export const CATEGORY_MESSAGE_KEYS: Record<FeedbackCategory, MessageKey> = {
  General: "feedback.category.general",
  "Bug Report": "feedback.category.bug",
  "Feature Request": "feedback.category.feature",
  "Translation Issue": "feedback.category.translation",
  "Content Issue": "feedback.category.content",
  Other: "feedback.category.other",
};

/** 界面上的最大输入长度（与 easy china 反馈页一致）。 */
export const MAX_FEEDBACK_LENGTH = 2000;

/** 邮件正文里正文段的上限，防止超长内容塞爆 mailto URI。 */
const MAX_MESSAGE_LENGTH = 4000;

export type BuildMailtoInput = {
  message: string;
  category: FeedbackCategory;
  locale: string;
  version: string;
  replyEmail?: string;
  /** 排障用的系统环境（系统/架构，桌面附芯片型号）；取不到时为空串。 */
  environment?: string;
};

type AppRuntimeInfo = {
  os_version?: string;
  os_arch?: string;
  chip_info?: string;
};

/**
 * 读取反馈邮件要附带的最小环境信息。
 *
 * 只取系统/架构/芯片这类排障必需的展示字段，绝不把 get_app_runtime_info
 * 返回的完整 app_settings 带进邮件——那会把用户的全部设置一起发出去。
 * 原生调用失败（Web 预览等）时返回空串，反馈本身照常可用。
 */
export async function loadAppEnvironment(): Promise<string> {
  try {
    const info = await invoke<AppRuntimeInfo>("get_app_runtime_info");
    const system = info.os_version?.trim() || info.os_arch?.trim() || "";
    const chip = info.chip_info?.trim() || "";
    return [system, chip === "Unknown" ? "" : chip].filter(Boolean).join(" · ");
  } catch {
    return "";
  }
}

/** 构造预填主题与正文的 mailto URI。 */
export function buildFeedbackMailto({
  message,
  category,
  locale,
  version,
  replyEmail,
  environment,
}: BuildMailtoInput): string {
  const trimmed = message.trim();
  const bodyMessage =
    trimmed.length > MAX_MESSAGE_LENGTH
      ? trimmed.slice(0, MAX_MESSAGE_LENGTH)
      : trimmed;

  const lines = [bodyMessage, "", "", "— — —", `Category: ${category}`];

  // 回信邮箱只在用户主动填写时出现，绝不从系统账号推断。
  const reply = replyEmail?.trim();
  if (reply) lines.push(`Reply to: ${reply}`);

  lines.push(`Locale: ${locale}`, `Shui ${version || "—"}`);
  const env = environment?.trim();
  if (env) lines.push(`Environment: ${env}`);
  lines.push("", "(No device IDs or personal data are attached.)");

  const body = lines.join("\n");
  return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(
    FEEDBACK_SUBJECT
  )}&body=${encodeURIComponent(body)}`;
}
