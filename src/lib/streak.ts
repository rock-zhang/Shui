import { invoke } from "@tauri-apps/api/core";

export interface MakeupCandidate {
  /** `YYYY-MM-DD`。 */
  date: string;
  total: number;
  missing: number;
  /** 补上这天之后会变成的连续天数。 */
  resultingCurrent: number;
}

export interface StreakInfo {
  current: number;
  best: number;
  todayCompleted: boolean;
  /** 需要庆祝一次的里程碑；0 表示没有。 */
  milestone: number;
  /** 本月剩余补签卡张数。 */
  cardsLeft: number;
  /** 本月已用于补签的日期（`YYYY-MM-DD`）。 */
  makeups: string[];
  /** 最近 3 天内可补签的日期，最近的排在最前。 */
  candidates: MakeupCandidate[];
}

/** 读取连续达标信息；非 Tauri 环境（浏览器预览）返回 null。 */
export async function getStreak(): Promise<StreakInfo | null> {
  try {
    return await invoke<StreakInfo>("get_streak");
  } catch {
    return null;
  }
}

/** 记录已庆祝的里程碑，传 0 表示断连后允许重新庆祝。 */
export async function ackStreak(days: number): Promise<void> {
  try {
    await invoke("ack_streak", { days });
  } catch {
    // 浏览器预览或写入失败时静默；下次读取会重新提示一次，不影响数据。
  }
}

/** 把候选日期解析成本地零点时间，格式异常时返回 null 让调用方退回原始文本。 */
export function makeupDate(date: string): Date | null {
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** 用一张补签卡把窗口内的某天记为达标；失败时在 reject 里带原生错误码。 */
export async function ackMakeup(date: string): Promise<StreakInfo | null> {
  return await invoke<StreakInfo>("ack_makeup", { date });
}
