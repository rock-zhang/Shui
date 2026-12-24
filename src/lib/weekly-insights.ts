/**
 * 每周小结（统计页隐藏入口）的确定性计算。
 *
 * 设计边界：
 * - 纯函数、零外部依赖、不联网：数据全部来自本机 store，结论可用手算复核。
 * - 时间窗口只取「完整天」：最近 7 个完整天（截止昨天）对比再前 7 天，
 *   今天的半截进度不参与，避免早上打开时看到假的环比下跌。
 * - 不自动改任何设置：只给出可采纳的「建议」，由用户点击后写入。
 */

export interface WeeklyInsightEntry {
  timestamp: string;
  amount: number;
}

export interface WeeklyReminderHour {
  completed?: number;
  confirmed?: number;
  skipped?: number;
  timedOut?: number;
}

export interface WeeklyReminderDay {
  completed?: number;
  confirmed?: number;
  skipped?: number;
  timedOut?: number;
  /** 键为两位小时（"00"–"23"）；旧版本记录没有该字段。 */
  hours?: Record<string, WeeklyReminderHour>;
}

export interface WeeklyInsightDay {
  key: string;
  total: number;
  goal: number;
  entries: WeeklyInsightEntry[];
  reminders?: WeeklyReminderDay | null;
}

export interface WeeklyInsightInput {
  /** 连续 14 个完整天，本地日期键升序；最后一个必须是昨天。 */
  days: WeeklyInsightDay[];
  /** 当前提醒间隔（分钟），对应 alert.gap。 */
  currentGap: number;
  /** 当前每日目标（ml），对应 alert.gold。 */
  currentGoal: number;
}

export interface WeeklyWeakestSlot {
  /** 2 小时槽的起始小时（偶数，0–22）。 */
  startHour: number;
  /** 结束小时（不含），startHour + 2。 */
  endHour: number;
  /** 该槽内关闭的提醒会话数。 */
  reminders: number;
  /** 其中确认喝水的次数。 */
  confirmed: number;
  /** confirmed / reminders，0–1。 */
  rate: number;
}

export interface WeeklyWeekdayWeak {
  /** 0 = 周日 … 6 = 周六。 */
  weekday: number;
  /** 近 14 天里该星期几有记录的天数。 */
  samples: number;
  /** 该星期几的平均完成率（total/goal 截断到 1），0–1。 */
  avgRatio: number;
}

export interface WeeklyLowConfirmStreak {
  /** 从昨天往前连续「低确认日」的天数。 */
  days: number;
  /** 这几天的提醒会话总数。 */
  reminders: number;
  /** 其中确认喝水的次数。 */
  confirmed: number;
}

export type WeeklySuggestion =
  | { kind: "gap"; from: number; to: number }
  | { kind: "goal"; from: number; to: number };

export interface WeeklyInsight {
  /** 近 7 天至少有 3 天留下记录，才给出结论。 */
  hasEnoughData: boolean;
  /** 近 7 天里「喝过水或有提醒会话」的天数。 */
  recordedDays: number;
  /** 近 7 个完整天达标天数（total ≥ 当天 goal）。 */
  completedThisWeek: number;
  /** 再前 7 个完整天达标天数。 */
  completedPrevWeek: number;
  /** completedThisWeek - completedPrevWeek。 */
  delta: number;
  /** 近 7 天是否含小时级提醒样本（旧数据或新版本前记录为 false）。 */
  hasHourlyData: boolean;
  weakestSlot: WeeklyWeakestSlot | null;
  /** 近 14 天里完成率明显偏低、且至少有两周样本的星期几。 */
  weakestWeekday: WeeklyWeekdayWeak | null;
  /** 最近连续几天提醒确认率偏低（截至昨天）。 */
  lowConfirmStreak: WeeklyLowConfirmStreak | null;
  /** 近 7 天完成度 ≥ 80% 但未达标的天数。 */
  nearMissDays: number;
  /** 近 7 天平均完成率，0–100 整数；没有可比较的天时为 null。 */
  averageCompletionPct: number | null;
  /** 连续多天平均完成率偏低，建议把目标降一档。 */
  goalTooHigh: boolean;
  /** 近 7 天 11:00 前饮水量占全天总量的百分比（四舍五入整数）。 */
  morningSharePct: number | null;
  suggestion: WeeklySuggestion | null;
}

/** 合法提醒间隔档位，必须与提醒页 gapList 保持一致。 */
export const GAP_OPTIONS = [10, 20, 30, 45, 60] as const;
/** 合法每日目标档位（100ml 一档），必须与提醒页步进器范围保持一致。 */
export const GOAL_OPTIONS = Array.from(
  { length: (3000 - 1000) / 100 + 1 },
  (_, index) => 1000 + index * 100
) as number[];

export const MIN_RECORDED_DAYS = 3;
export const MIN_SLOT_REMINDERS = 3;
/**
 * 只有确认率不高于 60% 的时段才算「容易漏」。
 * 用绝对阈值而不是跟整体均值比：整体都很低时不该挑一个背锅，整体都很高时
 * 也不该因为最小的那个略低就制造建议。
 */
export const WEAK_RATE_CEILING = 0.6;
/** 11:00 之前计入「上午」。 */
export const MORNING_CUTOFF_HOUR = 11;

/** 星期几洞察：每个星期几至少要有 2 天样本，且比整体平均低 15 个百分点。 */
export const MIN_WEEKDAY_SAMPLES = 2;
export const WEEKDAY_WEAK_MARGIN = 0.15;

/** 低确认日：当天至少 3 次提醒会话、确认率不超过 50%，连续 2 天才提示。 */
export const MIN_STREAK_REMINDERS = 3;
export const LOW_CONFIRM_RATE = 0.5;
export const MIN_STREAK_DAYS = 2;

/** 目标偏高：至少记录 4 天、达标不超过 1 天、平均完成率不超过 60%。 */
export const MIN_GOAL_DAYS = 4;
export const MAX_COMPLETED_FOR_GOAL_DOWN = 1;
export const LOW_COMPLETION_CEILING = 0.6;

/** 差一点达标：单日完成度 ≥ 80% 且未达标；至少 2 天才提示。 */
export const NEAR_MISS_RATIO = 0.8;
export const NEAR_MISS_MIN_DAYS = 2;

function toCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function isDayCompleted(day: WeeklyInsightDay): boolean {
  return day.goal > 0 && day.total >= day.goal;
}

function isDayRecorded(day: WeeklyInsightDay): boolean {
  return day.total > 0 || toCount(day.reminders?.completed) > 0;
}

function parseHour(value: string): number | null {
  if (!/^\d{2}$/.test(value)) return null;
  const hour = Number(value);
  return hour >= 0 && hour <= 23 ? hour : null;
}

function weekdayOfKey(key: string): number | null {
  if (!/^\d{8}$/.test(key)) return null;
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(4, 6)) - 1;
  const date = Number(key.slice(6, 8));
  const parsed = new Date(year, month, date);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month ||
    parsed.getDate() !== date
  ) {
    return null;
  }
  return parsed.getDay();
}

function emptyResult(recordedDays: number): WeeklyInsight {
  return {
    hasEnoughData: false,
    recordedDays,
    completedThisWeek: 0,
    completedPrevWeek: 0,
    delta: 0,
    hasHourlyData: false,
    weakestSlot: null,
    weakestWeekday: null,
    lowConfirmStreak: null,
    nearMissDays: 0,
    averageCompletionPct: null,
    goalTooHigh: false,
    morningSharePct: null,
    suggestion: null,
  };
}

export function buildWeeklyInsight(input: WeeklyInsightInput): WeeklyInsight {
  const days = input.days.slice(-14);
  const split = Math.max(0, days.length - 7);
  const prevWeek = days.slice(0, split);
  const week = days.slice(split);

  const recordedDays = week.filter(isDayRecorded).length;
  if (recordedDays < MIN_RECORDED_DAYS) {
    return emptyResult(recordedDays);
  }

  const completedThisWeek = week.filter(isDayCompleted).length;
  const completedPrevWeek = prevWeek.filter(isDayCompleted).length;

  // 小时级提醒样本：按 2 小时槽聚合 completed / confirmed。
  const slotTotals = new Map<number, { reminders: number; confirmed: number }>();
  let hasHourlyData = false;
  for (const day of week) {
    const hours = day.reminders?.hours;
    if (!hours || typeof hours !== "object") continue;
    for (const [hourKey, counts] of Object.entries(hours)) {
      const hour = parseHour(hourKey);
      if (hour === null || !counts || typeof counts !== "object") continue;
      const completed = toCount(counts.completed);
      if (completed === 0) continue;
      hasHourlyData = true;
      const slot = Math.floor(hour / 2) * 2;
      const total = slotTotals.get(slot) ?? { reminders: 0, confirmed: 0 };
      total.reminders += completed;
      total.confirmed += Math.min(toCount(counts.confirmed), completed);
      slotTotals.set(slot, total);
    }
  }

  // 只在样本足够的 2 小时槽里挑确认率最低的一个；确认率高于阈值说明整体没
  // 有明显漏点，不制造结论。
  let weakestSlot: WeeklyWeakestSlot | null = null;
  for (const [startHour, total] of [...slotTotals.entries()].sort(
    (left, right) => left[0] - right[0]
  )) {
    if (total.reminders < MIN_SLOT_REMINDERS) continue;
    const rate = total.confirmed / total.reminders;
    if (rate > WEAK_RATE_CEILING) continue;
    if (
      weakestSlot === null ||
      rate < weakestSlot.rate - 1e-9 ||
      (Math.abs(rate - weakestSlot.rate) <= 1e-9 &&
        total.reminders > weakestSlot.reminders)
    ) {
      weakestSlot = {
        startHour,
        endHour: startHour + 2,
        reminders: total.reminders,
        confirmed: total.confirmed,
        rate,
      };
    }
  }

  // 星期几最弱：用近 14 天（两周）给每个星期几攒 2 个样本，再挑平均完成率
  // 明显低于整体的一天；全部都低或全部都高都不点名。
  const weekdayStats = new Map<number, { sum: number; samples: number }>();
  let overallRatioSum = 0;
  let overallRatioSamples = 0;
  for (const day of days) {
    if (!isDayRecorded(day) || day.goal <= 0) continue;
    const weekday = weekdayOfKey(day.key);
    if (weekday === null) continue;
    const ratio = Math.min(day.total / day.goal, 1);
    overallRatioSum += ratio;
    overallRatioSamples += 1;
    const stat = weekdayStats.get(weekday) ?? { sum: 0, samples: 0 };
    stat.sum += ratio;
    stat.samples += 1;
    weekdayStats.set(weekday, stat);
  }
  const overallAverageRatio =
    overallRatioSamples > 0 ? overallRatioSum / overallRatioSamples : 0;
  let weakestWeekday: WeeklyWeekdayWeak | null = null;
  for (const [weekday, stat] of [...weekdayStats.entries()].sort(
    (left, right) => left[0] - right[0]
  )) {
    if (stat.samples < MIN_WEEKDAY_SAMPLES) continue;
    const avgRatio = stat.sum / stat.samples;
    if (avgRatio > WEAK_RATE_CEILING) continue;
    if (overallAverageRatio - avgRatio + 1e-9 < WEEKDAY_WEAK_MARGIN) continue;
    if (
      weakestWeekday === null ||
      avgRatio < weakestWeekday.avgRatio - 1e-9 ||
      (Math.abs(avgRatio - weakestWeekday.avgRatio) <= 1e-9 &&
        stat.samples > weakestWeekday.samples)
    ) {
      weakestWeekday = { weekday, samples: stat.samples, avgRatio };
    }
  }

  // 连续低确认：从昨天往前数，连续几天提醒确认率 ≤ 50%。
  // 某天提醒会话太少（< 3 次）或没有数据就停下，避免拿缺数据的天凑连续。
  let streakDays = 0;
  let streakReminders = 0;
  let streakConfirmed = 0;
  for (let index = week.length - 1; index >= 0; index -= 1) {
    const reminders = week[index].reminders;
    const completed = toCount(reminders?.completed);
    if (completed < MIN_STREAK_REMINDERS) break;
    const confirmed = Math.min(toCount(reminders?.confirmed), completed);
    if (confirmed / completed > LOW_CONFIRM_RATE) break;
    streakDays += 1;
    streakReminders += completed;
    streakConfirmed += confirmed;
  }
  const lowConfirmStreak: WeeklyLowConfirmStreak | null =
    streakDays >= MIN_STREAK_DAYS
      ? { days: streakDays, reminders: streakReminders, confirmed: streakConfirmed }
      : null;

  // 近 7 天平均完成率、差一点达标的天数。
  let weekRatioSum = 0;
  let weekRatioDays = 0;
  let nearMissDays = 0;
  for (const day of week) {
    if (day.goal <= 0) continue;
    weekRatioDays += 1;
    const rawRatio = day.total / day.goal;
    weekRatioSum += Math.min(rawRatio, 1);
    if (day.total < day.goal && rawRatio >= NEAR_MISS_RATIO) nearMissDays += 1;
  }
  const averageCompletionRatio =
    weekRatioDays > 0 ? weekRatioSum / weekRatioDays : null;
  const averageCompletionPct =
    averageCompletionRatio === null
      ? null
      : Math.round(averageCompletionRatio * 100);

  // 11:00 前饮水占比：按条目时间戳（本地时区）聚合近 7 天。
  let totalAmount = 0;
  let morningAmount = 0;
  for (const day of week) {
    for (const entry of day.entries) {
      const amount = Number(entry.amount);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const date = new Date(entry.timestamp);
      if (!Number.isFinite(date.getTime())) continue;
      totalAmount += amount;
      if (date.getHours() < MORNING_CUTOFF_HOUR) morningAmount += amount;
    }
  }
  const morningSharePct =
    totalAmount > 0 ? Math.round((morningAmount / totalAmount) * 100) : null;

  // 建议：稳定达标优先提目标；连续偏低先降目标；否则针对最弱时段降一档间隔。
  let suggestion: WeeklySuggestion | null = null;
  const nextGoal = GOAL_OPTIONS.find((goal) => goal > input.currentGoal);
  const prevGoal = [...GOAL_OPTIONS]
    .reverse()
    .find((goal) => goal < input.currentGoal);
  const nextGap = [...GAP_OPTIONS]
    .reverse()
    .find((gap) => gap < input.currentGap);
  const goalTooHigh =
    recordedDays >= MIN_GOAL_DAYS &&
    completedThisWeek <= MAX_COMPLETED_FOR_GOAL_DOWN &&
    averageCompletionRatio !== null &&
    averageCompletionRatio <= LOW_COMPLETION_CEILING &&
    input.currentGoal > 0 &&
    prevGoal !== undefined;
  if (
    week.length >= 7 &&
    completedThisWeek >= 6 &&
    input.currentGoal > 0 &&
    nextGoal !== undefined
  ) {
    suggestion = { kind: "goal", from: input.currentGoal, to: nextGoal };
  } else if (goalTooHigh && prevGoal !== undefined) {
    suggestion = { kind: "goal", from: input.currentGoal, to: prevGoal };
  } else if (weakestSlot && nextGap !== undefined) {
    suggestion = { kind: "gap", from: input.currentGap, to: nextGap };
  }

  return {
    hasEnoughData: true,
    recordedDays,
    completedThisWeek,
    completedPrevWeek,
    delta: completedThisWeek - completedPrevWeek,
    hasHourlyData,
    weakestSlot,
    weakestWeekday,
    lowConfirmStreak,
    nearMissDays,
    averageCompletionPct,
    goalTooHigh,
    morningSharePct,
    suggestion,
  };
}
