import { invoke } from "@tauri-apps/api/core";
import { detectPlatform } from "./mobile";
import { EDITION, type ProChannel } from "./edition";
import {
  KNOWN_EVENT_NAMES,
  type AnalyticsEventName,
} from "./analytics/events";

export type { AnalyticsEventName } from "./analytics/events";

/**
 * Firebase 埋点的 JS 封装。
 *
 * 所有事件最终落到原生侧：Android 是 Kotlin 的 AnalyticsTracker（Firebase
 * Android SDK），iOS 与桌面是 Rust 的 GA4 Measurement Protocol，事件名、
 * 参数名、用户属性三端一致。JS 不直接依赖 Firebase SDK，调用方也不需要
 * 判断平台。
 */

type ParamValue = string | number | boolean;
export type AnalyticsParams = Record<string, ParamValue>;

let errorTrackingInstalled = false;
let lastScreen: string | undefined;

function platformKind(): "android" | "ios" | "desktop" | "web" {
  try {
    const kind = detectPlatform();
    if (kind === "android") return "android";
    if (kind === "ios") return "ios";
    if (kind === "macos" || kind === "windows" || kind === "linux") {
      return "desktop";
    }
    return "web";
  } catch {
    return "web";
  }
}

/**
 * 手机端走 Firebase 原生 SDK（Android）或 GA4 Measurement Protocol（iOS），
 * 桌面走 GA4 Measurement Protocol。三端共用同一个命令名和方法签名。
 */
function canTrack(): boolean {
  return typeof window !== "undefined" && platformKind() !== "web";
}

/**
 * 构建版本：来自打包时的 NEXT_PUBLIC_EDITION。
 * 用于区分「FOSS 免费构建」与「Pro 构建」，与用户的购买状态是两回事。
 */
const APP_BUILD =
  process.env.NEXT_PUBLIC_EDITION === "pro" ? "pro" : "free";

/**
 * 当前权益状态：由 useEntitlement 在权益解析后写入。
 * 事件级参数，便于后续按「构建 × 是否已购」拆开分析。
 *
 * 免费包永远不可能有付费权益，直接初始化为 free；否则购买卡这类没挂
 * useEntitlement 的入口会把 pro_status 永远报成 unknown。
 */
let proStatus: "unknown" | "free" | "pro" =
  EDITION === "free" ? "free" : "unknown";

export function setAnalyticsProStatus(pro: boolean): void {
  proStatus = pro ? "pro" : "free";
}

function withBuildContext(params: AnalyticsParams): AnalyticsParams {
  // 构建与权益状态放在展开之后：业务参数不能覆盖这两个关键维度。
  return { ...params, app_build: APP_BUILD, pro_status: proStatus };
}

export function track(
  name: AnalyticsEventName,
  params: AnalyticsParams = {}
): void {
  if (!canTrack()) return;
  if (process.env.NODE_ENV !== "production" && !KNOWN_EVENT_NAMES.has(name)) {
    // 类型已经拦住绝大多数情况；这里兜住 any/as 绕过类型时的手误。
    console.warn(`[analytics] 未登记的事件名: ${name}`);
  }
  void invoke("analytics_log", { name, params: withBuildContext(params) }).catch(() => {
    // 埋点失败绝不影响业务：通知、记水、引导都要照常工作。
  });
}

/**
 * 会话级去重：同一 key 在一段时间内只上报一次。
 *
 * 用于挂在 useEffect / 轮询里的「曝光类」事件（同步卡、跨端入口等），
 * 避免组件反复挂载把一次曝光放大成十几次。
 *
 * 用 localStorage 而不是 sessionStorage：桌面端主窗口、小组件、全屏提醒
 * 是不同的 WebView，sessionStorage 各存一份，同一个曝光会被重复计数。
 * 这里按 30 分钟窗口合并（约等于一次会话），比「每个窗口各报一次」更接近
 * 真实曝光。
 *
 * 写入失败（隐私模式）时宁可照常上报，也不静默丢数据。
 */
const ONCE_WINDOW_MS = 30 * 60 * 1000;

export function trackOnce(
  key: string,
  name: AnalyticsEventName,
  params: AnalyticsParams = {}
): void {
  if (typeof window === "undefined") {
    track(name, params);
    return;
  }
  const storageKey = `shui.analytics.once.${key}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) {
      const at = Number(raw);
      if (Number.isFinite(at) && Date.now() - at < ONCE_WINDOW_MS) return;
    }
    window.localStorage.setItem(storageKey, String(Date.now()));
  } catch {
    // 忽略：下面照常上报。
  }
  track(name, params);
}

/**
 * 等待上报完成。只用于「关闭统计」这类必须在停止采集前落地的最后一条事件，
 * 普通业务埋点请用 track()，不要阻塞交互。
 */
export async function trackNow(
  name: AnalyticsEventName,
  params: AnalyticsParams = {}
): Promise<void> {
  if (!canTrack()) return;
  try {
    await invoke("analytics_log", {
      name,
      params: withBuildContext(params),
    });
  } catch {
    // 忽略：关闭统计本身不能因为埋点失败而失败。
  }
}

/** 当前页面名，供 JS 异常上报带上上下文。 */
export function setCurrentScreen(screen: string): void {
  lastScreen = screen;
}

export function screenView(
  screen: string,
  previous?: string,
  isSwitch = false
): void {
  // 不能用 firebase_screen / firebase_screen_class：Measurement Protocol 的
  // 参数名不允许以 firebase_ / ga_ / google_ / _ 开头，带了会被 GA4 校验器
  // 判为 NAME_RESERVED，整条请求不写库。屏幕维度只用自定义参数 screen_name。
  const params: AnalyticsParams = {
    screen_name: screen,
    is_switch: isSwitch,
  };
  if (previous) params.previous_screen = previous;
  track("screen_view", params);
  setCurrentScreen(screen);
}

/**
 * 喝水记录统一入口：只有真正新增时上报；幂等命中走 duplicate 事件。
 * 来源区分 manual_today / tray / fullscreen / notification。
 */
export function trackDrinkRecorded(
  receipt: { total: number; goal: number; goalReached: boolean; added: boolean },
  amount: number,
  source: "manual_today" | "tray" | "fullscreen" | "notification" | "widget"
): void {
  if (!receipt.added) {
    track("drink_duplicate_ignored", { source, amount_bucket: amountBucket(amount) });
    return;
  }
  const justReached =
    receipt.goalReached &&
    receipt.goal > 0 &&
    receipt.total - amount < receipt.goal;
  track("drink_recorded", {
    amount_bucket: amountBucket(amount),
    source,
    progress_bucket: progressBucket(receipt.total, receipt.goal),
    goal_reached: receipt.goalReached,
    deferred: false,
    is_first_today: receipt.total - amount <= 0,
  });
  if (justReached) {
    track("drink_goal_reached", {
      progress_bucket: progressBucket(receipt.total, receipt.goal),
      source,
    });
  }
}

/** 水量分桶：精确毫升数只留在本机，分析平台只看到区间。 */
export function amountBucket(amount: number): string {
  if (amount <= 100) return "le_100";
  if (amount <= 200) return "le_200";
  if (amount <= 300) return "le_300";
  return "gt_300";
}

export function progressBucket(total: number, goal: number): string {
  if (!goal || goal <= 0) return "no_goal";
  const ratio = total / goal;
  if (ratio < 0.25) return "lt_25";
  if (ratio < 0.5) return "25_50";
  if (ratio < 0.75) return "50_75";
  if (ratio < 1) return "75_100";
  return "100";
}

/** 分钟分桶，避免把精确时间写进分析平台。 */
export function minutesBucket(minutes: number): string {
  if (minutes <= 15) return "le_15";
  if (minutes <= 60) return "15_60";
  if (minutes <= 6 * 60) return "1_6h";
  if (minutes <= 24 * 60) return "6_24h";
  return "gt_24h";
}

/** 安装天数分桶：转化漏斗按「用了多久才买」分组的关键维度。 */
export function installDaysBucket(days: number): string {
  if (days <= 3) return "0_3";
  if (days <= 14) return "4_14";
  if (days <= 30) return "15_30";
  return "gt_30";
}

/**
 * Pro 转化漏斗统一埋点入口。
 *
 * surface 标记事件发生在哪个入口（侧栏/统计锁定/同步teaser/购买页），
 * 便于按入口算转化率；platform 由原生侧自动补齐，install_days 以
 * user property 形式随事件附带（原生实现负责），这里不重复计算。
 *
 * `onceKey` 用于「需求信号」这类会随点击/重渲染反复触发的事件：
 * 传入后本次会话只报一次，同时仍保留 platform 等漏斗维度。
 */
export function trackFunnel(
  name: ProFunnelEvent,
  params: { surface?: ProSurface; channel?: ProChannel; [key: string]: string | number | boolean | undefined } = {},
  onceKey?: string
): void {
  const clean: AnalyticsParams = { platform: platformKind() };
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) clean[key] = value;
  }
  if (onceKey) {
    trackOnce(onceKey, name, clean);
  } else {
    track(name, clean);
  }
}

/**
 * Pro 能力首次使用：每个功能每台设备只上报一次。
 *
 * 用 localStorage 落标记而不是原生计数，是因为「首次」只需要去重、不需要
 * 跨端同步；写入失败（隐私模式）时宁可不报，也不重复污染漏斗。
 */
export function trackProFirstUse(feature: "sync"): void {
  if (typeof window === "undefined" || !canTrack()) return;
  const key = `shui.pro_first_use.${feature}`;
  try {
    if (window.localStorage.getItem(key)) return;
    window.localStorage.setItem(key, "1");
  } catch {
    return;
  }
  trackFunnel("pro_first_use", { feature });
}

export type ProFunnelEvent =
  | "pro_need_signal"
  | "pro_view"
  | "pro_compare_view"
  | "pro_cta_click"
  | "purchase_start"
  | "purchase_success"
  | "purchase_cancelled"
  | "purchase_pending"
  | "purchase_failed"
  | "purchase_restore"
  | "pro_first_use";

export type ProSurface =
  | "sidebar"
  | "stats_lock"
  | "sync_teaser"
  | "pro_page"
  | "purchase_card"
  | "duplicate_hint"
  | "desktop_build_banner"
  | "website";

export function syncAnalyticsProperties(): void {
  if (!canTrack()) return;
  void invoke("analytics_sync_properties").catch(() => {});
}

export async function isAnalyticsEnabled(): Promise<boolean> {
  if (!canTrack()) return false;
  try {
    return await invoke<boolean>("analytics_is_enabled");
  } catch {
    return false;
  }
}

export async function setAnalyticsEnabled(enabled: boolean): Promise<void> {
  if (!canTrack()) return;
  try {
    await invoke("analytics_set_enabled", { enabled });
  } catch {
    // 开关失败时保持原状态即可，下次启动会重新读取。
  }
}

/**
 * 同一类异常每天只上报一次。
 *
 * 渲染树里反复抛错会在一个会话内刷出成百上千条同样的事件，首条已经足够
 * 定位问题；用 message + 栈前缀做指纹，跨窗口共享 localStorage 去重。
 */
function errorFingerprint(message: string, stack: string | undefined): string {
  const raw = `${message}|${(stack ?? "").slice(0, 300)}`;
  let hash = 5381;
  for (let i = 0; i < raw.length; i += 1) {
    hash = ((hash << 5) + hash + raw.charCodeAt(i)) | 0;
  }
  return `shui.analytics.error.${Math.abs(hash).toString(36)}`;
}

function shouldReportError(fingerprint: string): boolean {
  try {
    const today = new Date().toISOString().slice(0, 10);
    if (window.localStorage.getItem(fingerprint) === today) return false;
    window.localStorage.setItem(fingerprint, today);
    return true;
  } catch {
    // 存储不可用时宁可重复上报，也不吞掉异常。
    return true;
  }
}

function reportException(
  message: string,
  stack: string | undefined,
  fatal: boolean
): void {
  if (!canTrack()) return;
  if (!shouldReportError(errorFingerprint(message, stack))) return;
  void invoke("analytics_record_exception", {
    message: fatal ? `[fatal] ${message}` : message,
    stack: (stack ?? "").slice(0, 3500),
    screen: lastScreen ?? "",
  }).catch(() => {});
}

/**
 * 捕获 WebView 内的 JS 异常，作为 Crashlytics non-fatal 上报。
 * 原生崩溃与 Kotlin 未捕获异常由 Crashlytics SDK 自动处理。
 */
export function installErrorTracking(): void {
  if (errorTrackingInstalled || typeof window === "undefined") return;
  errorTrackingInstalled = true;

  window.addEventListener("error", (event) => {
    const error = event.error as Error | undefined;
    reportException(
      error?.message ?? event.message ?? "Unknown error",
      error?.stack,
      false
    );
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    if (reason instanceof Error) {
      reportException(reason.message, reason.stack, false);
      return;
    }
    reportException(String(reason ?? "Unhandled rejection"), undefined, false);
  });
}
