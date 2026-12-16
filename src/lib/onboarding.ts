/**
 * 首次启动个性化引导的状态与步骤定义。
 *
 * 引导不在弹窗里改配置，而是直接高亮「提醒」页的真实控件；这里的步骤只负责
 * 顺序、文案 key 与目标锚点，配置保存仍走 reminder-tab 自己的 patchAlert。
 * 文案 key 与渲染层的词典对齐，纯函数不持有具体语言文案。
 */

export type OnboardingOutcome = "completed" | "dismissed" | "limit";

export type OnboardingStepKey =
  | "scene"
  | "goal"
  | "gap"
  | "weekdays"
  | "timeStart"
  | "timeEnd";

export interface OnboardingStep {
  key: OnboardingStepKey;
  titleKey: string;
  bodyKey: string;
}

/**
 * 首步先给场景预设（上班族 / 规律作息），一键把重复日、时间范围、间隔、
 * 午休静默和文案语气都配好；后续步骤仍可逐项细调，不做强制绑定。
 * 开始与结束时间分开两步：时间范围是两次独立选择，不能并成一个高亮框。
 */
export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  { key: "scene", titleKey: "mobile.onboarding.step.scene.title", bodyKey: "mobile.onboarding.step.scene.body" },
  { key: "goal", titleKey: "mobile.onboarding.step.goal.title", bodyKey: "mobile.onboarding.step.goal.body" },
  { key: "gap", titleKey: "mobile.onboarding.step.gap.title", bodyKey: "mobile.onboarding.step.gap.body" },
  { key: "weekdays", titleKey: "mobile.onboarding.step.weekdays.title", bodyKey: "mobile.onboarding.step.weekdays.body" },
  { key: "timeStart", titleKey: "mobile.onboarding.step.timeStart.title", bodyKey: "mobile.onboarding.step.timeStart.body" },
  { key: "timeEnd", titleKey: "mobile.onboarding.step.timeEnd.title", bodyKey: "mobile.onboarding.step.timeEnd.body" },
];

/**
 * 时间选择器确认事件。
 *
 * 提醒页的时间控件是自绘的滚轮面板，不是原生 `<input type="time">`：点开面板
 * 只代表用户开始选，点「完成」才是这一步结束。控件与引导没有父子关系，
 * 用事件解耦，避免在控件里反向依赖引导。
 */
export const ONBOARDING_TIME_CONFIRMED_EVENT = "shui:onboarding-time-confirmed";

export interface OnboardingTimeConfirmedDetail {
  /** 对应 `data-onboarding` 锚点，即步骤 key。 */
  step: string;
}

export const ONBOARDING_SEEN_KEY = "shui:onboarding-seen";
/** 流程结构升级时 +1，老版本标记失效后会重新引导。 */
export const ONBOARDING_SEEN_VERSION = "1";

export const ONBOARDING_DISMISS_KEY = "shui:onboarding-dismiss";
/** 用户跳过或按返回键关闭一次后，就不再自动弹出。 */
export const ONBOARDING_DISMISS_LIMIT = 1;

export function readOnboardingSeen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(ONBOARDING_SEEN_KEY) === ONBOARDING_SEEN_VERSION;
  } catch {
    return false;
  }
}

export function markOnboardingSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ONBOARDING_SEEN_KEY, ONBOARDING_SEEN_VERSION);
  } catch {
    // 存储不可用时仅影响自动弹出，不阻塞用户继续使用。
  }
}

export function readOnboardingDismissCount(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = Number(window.localStorage.getItem(ONBOARDING_DISMISS_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

export function bumpOnboardingDismiss(): number {
  const next = readOnboardingDismissCount() + 1;
  if (typeof window === "undefined") return next;
  try {
    window.localStorage.setItem(ONBOARDING_DISMISS_KEY, String(next));
  } catch {
    // 存储不可用时本次仍按已跳过一次处理。
  }
  return next;
}

/**
 * 下一步序号；最后一步返回 done，由调用方落完成标记。
 * 抽成纯函数是为了让「最后一步不能越界」这类回归可被单测覆盖。
 */
export function nextOnboardingIndex(
  current: number,
  total: number = ONBOARDING_STEPS.length
): number | "done" {
  return current + 1 < total ? current + 1 : "done";
}

export interface BubbleLayoutInput {
  targetTop: number;
  targetBottom: number;
  bubbleHeight: number;
  viewportHeight: number;
  safeTop?: number;
  safeBottom?: number;
}

/**
 * 气泡优先放在目标下方；下方放不下翻到上方；两侧都放不下时夹在视口内，
 * 宁可轻微遮挡目标也不能让气泡跑出屏幕。
 */
export function computeBubbleLayout({
  targetTop,
  targetBottom,
  bubbleHeight,
  viewportHeight,
  safeTop = 8,
  safeBottom = 8,
}: BubbleLayoutInput): { top: number } {
  const margin = 12;
  const below = targetBottom + margin;
  if (below + bubbleHeight <= viewportHeight - safeBottom) {
    return { top: below };
  }
  const above = targetTop - margin - bubbleHeight;
  if (above >= safeTop) {
    return { top: above };
  }
  return {
    top: Math.max(safeTop, Math.min(below, viewportHeight - safeBottom - bubbleHeight)),
  };
}

/** 气泡跟随目标横向移动，但不越过左右安全边距。 */
export function clampBubbleLeft(
  targetLeft: number,
  bubbleWidth: number,
  viewportWidth: number,
  gutter = 16
): number {
  const max = Math.max(gutter, viewportWidth - bubbleWidth - gutter);
  return Math.min(Math.max(targetLeft, gutter), max);
}
