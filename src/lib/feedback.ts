import { invoke } from "@tauri-apps/api/core";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { hasProCode, resolveProChannel } from "./edition";
import {
  DEFAULT_ALERT,
  DEFAULT_GENERAL,
  detectPlatform,
  readConfig,
  type AlertConfig,
  type GeneralConfig,
} from "./mobile";
import { isPauseActive } from "./pause";
import { readPersistedRoom } from "../cross-device/pairing";
import type { MessageKey } from "./i18n";
import { cloudFirestore, ensureCloudUid } from "./firebase/identity";

/**
 * 用户反馈的投递层。
 *
 * 设计原则：
 * 1. 主路径是写入 Firestore 的 `feedback` 集合（客户端只写，读取仅限控制台），
 *    用户不必配置邮件客户端也能提交。
 * 2. 最小化信息：只写用户主动填写的内容、分类、界面语言、App 版本、构建渠道，
 *    以及排障必需的系统环境与设置状态（系统版本、机型、通知权限、提醒间隔等）；
 *    不写 uid、设备标识 / 广告 ID / 位置、饮水明细，也不从系统账号推断回信地址。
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
  // 规则里 environment 上限 200，超长会被整条拒绝，这里先截断。
  if (environment) {
    payload.environment = environment.slice(0, MAX_ENVIRONMENT_LENGTH);
  }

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
  /** 排障用的环境与设置状态（见 `loadAppEnvironment`）；取不到时为空串。 */
  environment?: string;
};

type AppRuntimeInfo = {
  os_version?: string;
  os_arch?: string;
  chip_info?: string;
};

/** 环境串上限：与 Firestore 规则里 environment 的 200 字符白名单口径一致。 */
const MAX_ENVIRONMENT_LENGTH = 200;

/** `std::env::consts` 给的是裸常量，转成用户和排查者都认得的写法。 */
const OS_LABELS: Record<string, string> = {
  macos: "macOS",
  windows: "Windows",
  linux: "Linux",
  android: "Android",
  ios: "iOS",
};
const ARCH_LABELS: Record<string, string> = {
  aarch64: "arm64",
  x86_64: "x64",
  x86: "x86",
  arm: "arm32",
};

/** 原生侧只用于排障的展示字段；取不到时返回 null，反馈本身照常可用。 */
async function readRuntimeInfo(): Promise<AppRuntimeInfo | null> {
  try {
    return await invoke<AppRuntimeInfo>("get_app_runtime_info");
  } catch {
    return null;
  }
}

type UserAgentHints = {
  platform?: string;
  platformVersion?: string;
  model?: string;
};

/**
 * 高熵 UA 客户端提示：Android 10+ 的 UA 被缩减成 `Android 10; K`，
 * 真实系统版本与机型只剩这里能拿到（Chromium 内核提供，iOS 没有）。
 */
async function readUserAgentHints(): Promise<UserAgentHints | null> {
  if (typeof navigator === "undefined") return null;
  const data = (
    navigator as Navigator & {
      userAgentData?: {
        getHighEntropyValues?: (hints: string[]) => Promise<UserAgentHints>;
      };
    }
  ).userAgentData;
  if (typeof data?.getHighEntropyValues !== "function") return null;
  try {
    return await data.getHighEntropyValues([
      "platform",
      "platformVersion",
      "model",
    ]);
  } catch {
    return null;
  }
}

/** "14.0.0" → "14.0"：排障只关心大版本，小版本号只会占掉长度预算。 */
function shortVersion(value: string): string {
  return value.split(".").slice(0, 2).join(".");
}

function describeDesktop(runtime: AppRuntimeInfo | null): string {
  const [os = "", arch = ""] = (runtime?.os_version ?? "").trim().split(/\s+/);
  const system = [OS_LABELS[os] ?? os, ARCH_LABELS[arch] ?? arch]
    .filter(Boolean)
    .join(" ");
  const chip = runtime?.chip_info?.trim() ?? "";
  return [system, chip === "Unknown" ? "" : chip].filter(Boolean).join(" · ");
}

/** 移动端系统版本与机型；拿不到的部分直接省略，不写 "unknown" 占位。 */
async function describeMobile(): Promise<string> {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const hints = await readUserAgentHints();

  if (/Android/i.test(ua)) {
    const fallback = /Android\s+([\d.]+);\s*([^;)]+?)(?:\s+Build[/;]|[;)])/.exec(ua);
    const release =
      (hints?.platform === "Android" ? hints.platformVersion : undefined) ||
      fallback?.[1];
    const model =
      hints?.model && hints.model !== "K" ? hints.model : undefined;
    // 缩减后的 UA 机型位置是 "K"，不能当成真实机型发出去。
    const fallbackModel = fallback?.[2] === "K" ? undefined : fallback?.[2];
    return [
      release ? `Android ${shortVersion(release)}` : "Android",
      model ?? fallbackModel,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  // WKWebView 的 UA 只给系统版本和设备类别，机型标识（iPhone16,2）拿不到。
  const release = /OS\s+(\d+(?:[._]\d+)*)\s+like\s+Mac\s+OS\s+X/i.exec(ua)?.[1];
  const device = /iPad/i.test(ua) ? "iPad" : /iPod/i.test(ua) ? "iPod" : "iPhone";
  return [
    release ? `iOS ${release.replace(/_/g, ".")}` : "iOS",
    device,
  ].join(" · ");
}

async function describeDevice(runtime: AppRuntimeInfo | null): Promise<string> {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  return /Android|iPhone|iPad|iPod/i.test(ua)
    ? describeMobile()
    : describeDesktop(runtime);
}

/**
 * 通知权限：提醒不响的第一大原因，必须排在最前面。
 * 移动端读原生权限态，桌面端读 UserNotifications / 注册表状态。
 */
async function describePermission(): Promise<string> {
  const host = detectPlatform();
  try {
    if (host === "android" || host === "ios") {
      const state = await invoke<{ granted?: boolean }>(
        "notification_permission_state"
      );
      return `notif=${state.granted ? "granted" : "denied"}`;
    }
    const state = await invoke<{ status?: string }>(
      "get_desktop_notification_state"
    );
    return `notif=${state.status ?? "unknown"}`;
  } catch {
    return "notif=unknown";
  }
}

/** 是否已配对，以及房间档位；只给一个枚举，不带房间号或设备信息。 */
async function describeSync(): Promise<string> {
  try {
    const room = await readPersistedRoom();
    return `sync=${room?.tier ?? "off"}`;
  } catch {
    return "sync=off";
  }
}

/**
 * 会影响「提不提醒、提醒长什么样」的设置状态。
 *
 * 只取开关与档位，不取饮水明细；目标水量是用户自己设的整百毫升档，
 * 用于判断「进度条 / 达标判定」类问题，不构成健康数据画像。
 */
async function describeSettings(): Promise<string[]> {
  const [alert, general] = await Promise.all([
    readConfig<AlertConfig>("alert", DEFAULT_ALERT),
    readConfig<GeneralConfig>("general", DEFAULT_GENERAL),
  ]);

  const channels = [
    general.isNotification ? "notify" : "",
    general.isFullScreen ? "full" : "",
    general.isSound ? "sound" : "",
  ].filter(Boolean);

  const parts: string[] = [];
  if (channels.length > 0) parts.push(`ch=${channels.join("+")}`);
  if (alert.gap) parts.push(`${alert.gap}m@${alert.timeStart}-${alert.timeEnd}`);
  if (Number(alert.gold) > 0) parts.push(`goal=${alert.gold}ml`);
  if (isPauseActive(general)) parts.push("paused");
  if (general.quietEnabled) {
    parts.push(`quiet=${general.quietStart}-${general.quietEnd}`);
  }
  return parts;
}

function timezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * 反馈要附带的排障信息：设备 → 渠道 → 版本档位 → 权限 → 同步 → 提醒配置 → 时区。
 *
 * 按重要性排序：万一超出 200 字符上限，被截掉的只会是末尾的时区，
 * 不会丢掉机型、渠道和权限这些定位问题的关键字段。
 * 原生调用失败（Web 预览等）时各段自动降级，反馈本身照常可用。
 */
export async function loadAppEnvironment(): Promise<string> {
  const [runtime, permission, sync, settings] = await Promise.all([
    readRuntimeInfo(),
    describePermission(),
    describeSync(),
    describeSettings(),
  ]);

  const parts = [
    await describeDevice(runtime),
    `${resolveProChannel()} · ${hasProCode ? "pro" : "free"}`,
    permission,
    sync,
    ...settings,
    `tz=${timezone()}`,
  ].filter(Boolean);

  return parts.join(" · ").slice(0, MAX_ENVIRONMENT_LENGTH);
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
  lines.push("", "(No device IDs, location or account data are attached.)");

  const body = lines.join("\n");
  return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(
    FEEDBACK_SUBJECT
  )}&body=${encodeURIComponent(body)}`;
}
