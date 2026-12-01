/**
 * 「暂停提醒」的三态判定。
 *
 * 这个开关原来是纯布尔值：一关就是无限期，恢复全靠用户自己记得回设置页打开。
 * 实际使用里绝大多数场景是「开个会 / 专注两小时」这种临时中断，忘了恢复就等于
 * App 坏了——第二天不提醒，用户不会想到是自己昨天关掉了。
 *
 * 所以拆成两个字段，语义组合出三种状态：
 *
 *   isPaused=false                        → 未暂停
 *   isPaused=true,  pausedUntil=0         → 暂停，直到手动恢复
 *   isPaused=true,  pausedUntil=<时间戳>  → 暂停，到点自动恢复
 *
 * 时间戳用毫秒，和 store 里其它时间字段一致。判定一律走 isPauseActive()，不要
 * 各处直接读 isPaused——原生侧（ReminderReceiver.isPaused）有一份同口径实现，
 * 两边算出来的结论必须一致，否则会出现「界面显示已恢复、通知仍然不响」。
 */

/** 一次性暂停的常用档位。 */
export const PAUSE_HOUR_MS = 60 * 60 * 1000;

export interface PauseFields {
  isPaused: boolean;
  /** 0 或缺省表示「直到手动恢复」；>0 表示到该毫秒时间戳自动恢复。 */
  pausedUntil?: number;
}

/**
 * 暂停此刻是否真的生效。
 *
 * 过期的 `isPaused=true` 一律视为未暂停，而不是等谁把它写回 false——后台拉起
 * 进程的闹钟检查、小组件渲染都不会先跑一次归一化，靠「读的时候算一遍」才可靠。
 */
export function isPauseActive(
  fields: PauseFields,
  now: number = Date.now()
): boolean {
  if (!fields.isPaused) return false;
  const until = fields.pausedUntil ?? 0;
  return until <= 0 || now < until;
}

/** 暂停到「今天结束」（本地时区的次日 0 点）。 */
export function endOfToday(now: number = Date.now()): number {
  const date = new Date(now);
  date.setHours(24, 0, 0, 0);
  return date.getTime();
}

/** 归一化：暂停已过期时返回未暂停的字段，否则原样返回。 */
export function normalizePause<T extends PauseFields>(
  fields: T,
  now: number = Date.now()
): T {
  if (!fields.isPaused) {
    // 未暂停却留着旧的 pausedUntil，会让下次开启时莫名其妙地立刻过期。
    return fields.pausedUntil === 0 || fields.pausedUntil === undefined
      ? fields
      : { ...fields, pausedUntil: 0 };
  }
  return isPauseActive(fields, now)
    ? fields
    : { ...fields, isPaused: false, pausedUntil: 0 };
}
