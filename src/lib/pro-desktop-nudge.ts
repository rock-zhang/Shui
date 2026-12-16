/**
 * 「免费桌面版 + 账号已买断」升级提醒的三态。
 *
 * 状态按 uid 存本地：unseen（默认，弹窗 + 红点）→ later（点了「稍后」，
 * 弹窗不再弹但红点保留）→ seen（点了任一「下载」，红点灭、入口常驻）。
 * 换账号按新 uid 重读，绝不继承上一个账号的「已忽略」，否则新账号的
 * 强提醒会被静默吞掉。
 *
 * 纯函数放这里供单测覆盖，真实的读写与 React 订阅在 pro-desktop-build.tsx。
 */
export type ProNudgeState = "unseen" | "later" | "seen";

/** 存储键前缀；uid 直接拼在后面，天然按账号隔离。 */
export const PRO_NUDGE_KEY_PREFIX = "shui:pro-desktop-nudge:";

export function proNudgeKey(uid: string): string {
  return `${PRO_NUDGE_KEY_PREFIX}${uid}`;
}

/** 非法值一律回落到 unseen——宁可多提醒一次，也不能静默吞掉强提醒。 */
export function parseProNudgeState(raw: string | null | undefined): ProNudgeState {
  return raw === "later" || raw === "seen" ? raw : "unseen";
}

/** later 与 unseen 都亮红点；只有 seen 灭。 */
export function shouldShowProNudgeDot(state: ProNudgeState): boolean {
  return state !== "seen";
}

/** 只有 unseen 弹模态；用户主动选过「稍后」后就不再打扰。 */
export function shouldShowProNudgeDialog(state: ProNudgeState): boolean {
  return state === "unseen";
}
