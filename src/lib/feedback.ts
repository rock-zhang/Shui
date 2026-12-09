import { invoke } from "@tauri-apps/api/core";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import type { MessageKey } from "./i18n";
import { cloudFirestore, ensureCloudUid } from "./firebase/identity";

/**
 * 用户反馈的投递层。
 *
 * 设计原则：
 * 1. 主路径是写入 Firestore 的 `feedback` 集合（客户端只写，读取仅限控制台），
 *    用户不必配置邮件客户端也能提交。
 * 2. 最小化信息：只写用户主动填写的内容、分类、界面语言、App 版本与系统环境，
 *    不写 uid、设备标识 / 广告 ID / 位置，也不从系统账号推断回信地址。
 * 3. 无 Firebase 配置或云端不可用时回落到 `mailto:`，不谎报「提交成功」：
 *    拉起邮件客户端只代表预填草稿已生成，是否发出由用户在邮件 App 里确认。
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

/** Firestore 反馈集合：客户端只创建，读取 / 修改 / 删除都只在控制台或 Admin 侧。 */
export const FEEDBACK_COLLECTION = "feedback";

/** 提交来源平台，与 Firestore 规则里的白名单保持一致。 */
export type FeedbackPlatform = "desktop" | "android" | "ios";

export type SubmitFeedbackInput = {
  message: string;
  category: FeedbackCategory;
  locale: string;
  version: string;
  platform: FeedbackPlatform;
  replyEmail?: string;
  environment?: string;
};

/** 没有 Firebase 配置（纯 Web 预览 / 未注入环境变量）时抛出，调用方回落到邮件。 */
export class FeedbackCloudUnavailableError extends Error {
  constructor() {
    super("feedback_cloud_unavailable");
    this.name = "FeedbackCloudUnavailableError";
  }
}

/** 反馈写入的超时时间：离线时 Firestore 会把写操作挂起，不能一直转圈。 */
const FEEDBACK_WRITE_TIMEOUT_MS = 20000;

/**
 * 写入 Firestore。匿名登录只用于通过规则校验，uid 不会写进文档，
 * 因此反馈本身不与账号或云备份身份关联。
 */
export async function submitFeedback(
  input: SubmitFeedbackInput
): Promise<void> {
  const db = cloudFirestore();
  if (!db) throw new FeedbackCloudUnavailableError();

  const uid = await ensureCloudUid();
  if (!uid) throw new FeedbackCloudUnavailableError();

  const payload: Record<string, unknown> = {
    message: input.message.trim().slice(0, MAX_FEEDBACK_LENGTH),
    category: input.category,
    locale: input.locale,
    version: input.version || "",
    platform: input.platform,
    createdAt: serverTimestamp(),
  };

  // 选填字段只在用户真的填写时出现，避免空串占用规则里的字段白名单。
  const reply = input.replyEmail?.trim();
  if (reply) payload.replyEmail = reply;
  const environment = input.environment?.trim();
  if (environment) payload.environment = environment;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      addDoc(collection(db, FEEDBACK_COLLECTION), payload),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("feedback_timeout")),
          FEEDBACK_WRITE_TIMEOUT_MS
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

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
