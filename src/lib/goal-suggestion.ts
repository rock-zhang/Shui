/**
 * 每日目标建议（A 方案：行为自校准）。
 *
 * 设计边界：
 * - 纯函数、零外部依赖、不联网：只用本机已有的饮水记录，结论可手算复核。
 * - 只给建议，不写任何设置；采纳与否由调用方决定。
 * - 档位跨度 100ml（1000–3000），取整步长与档位跨度一致：取整即落档，
 *   不再产生 2050 这种既非档位、又要在跨端显示临时 Chip 的值。
 */

/** 最小每日目标（ml）。 */
export const GOAL_MIN = 1000;
/** 最大每日目标（ml）。4000 几乎没人选，砍掉。 */
export const GOAL_MAX = 3000;
/** 档位跨度（ml），也是建议值的取整步长。 */
export const GOAL_STEP = 100;

/** 合法每日目标档位：1000–3000，100ml 一档，共 21 档。 */
export const GOAL_OPTIONS: readonly number[] = Array.from(
  { length: (GOAL_MAX - GOAL_MIN) / GOAL_STEP + 1 },
  (_, index) => GOAL_MIN + index * GOAL_STEP
);

/** 至少要有几天记录才给建议，避免两三天样本制造噪声。 */
export const MIN_SUGGEST_DAYS = 3;
/** 达标天足够多时，改用达标天的中位数，避免被断水日拉低。 */
export const MIN_COMPLETED_DAYS = 3;
/** 经验系数：在历史中位数上略微上浮，鼓励逐步接近但不冒进。 */
export const SUGGEST_FACTOR = 1.05;

export interface GoalSuggestionDay {
  total: number;
  goal: number;
}

export interface GoalSuggestion {
  /** 建议目标（ml），必为 100 的倍数、落在 1000–3000。 */
  value: number;
  /** 取值依据：达标天的中位数，或全部记录天的中位数。 */
  basis: "completed" | "all";
  /** 参与计算的天数。 */
  sampleDays: number;
  /** 取整前的原始中位数（ml），供文案说明。 */
  median: number;
}

/** 把任意数值吸附到最近档位，并夹在 1000–3000。 */
export function snapGoal(raw: number): number {
  if (!Number.isFinite(raw)) return GOAL_MIN;
  const snapped = Math.round(raw / GOAL_STEP) * GOAL_STEP;
  return Math.min(GOAL_MAX, Math.max(GOAL_MIN, snapped));
}

/** 档位的字符串形式，供桌面下拉框等需要 string 的控件复用。 */
export const GOAL_OPTION_VALUES: readonly string[] = GOAL_OPTIONS.map(String);

/**
 * 桌面端下拉选项：固定 21 档 + 当前值兜底。
 *
 * Pro 同步可能从旧版本/其他端送来非当前档位的值（如 3500、4000）。不能
 * 静默改写成 3000（用户设置不能被自动覆盖），但也不能让下拉框找不到选中项
 * 而显示空白。兜底项按数值大小插入，用户一旦改选就自然落回新档位。
 */
export function goalSelectOptions(current?: string | null): string[] {
  const base = [...GOAL_OPTION_VALUES];
  if (!current || base.includes(current)) return base;
  const merged = [...base, current];
  if (!Number.isFinite(Number(current))) return merged;
  return merged.sort((a, b) => Number(a) - Number(b));
}

/**
 * 步进器单步结果；返回 null 表示已到边界、不应变化。
 *
 * 同步来的旧值可能越界（旧档位 3500/4000，或极小值）：此时按 100ml 逐步
 * 走向合法区间，而不是一步跳到边界（3500 点一次 − 不该直接掉到 3000）。
 */
export function stepGoalValue(current: number, direction: -1 | 1): number | null {
  if (!Number.isFinite(current)) return null;
  if (direction > 0) {
    if (current >= GOAL_MAX) return null;
    if (current < GOAL_MIN) return Math.min(GOAL_MIN, current + GOAL_STEP);
    return Math.min(GOAL_MAX, current + GOAL_STEP);
  }
  if (current <= GOAL_MIN) return null;
  if (current > GOAL_MAX) return Math.max(GOAL_MAX, current - GOAL_STEP);
  return Math.max(GOAL_MIN, current - GOAL_STEP);
}

function medianOf(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * 基于最近 7 个完整天（最后一个是昨天）算每日目标建议。
 *
 * 规则：
 * - 有记录的天数 < 3：不出建议（冷启动保护）。
 * - 达标天 ≥ 3：取达标天饮水量的中位数；否则取全部记录天的中位数。
 * - 建议值 = 中位数 × 1.05，按 100ml 取整，夹在 1000–3000。
 * - 取整后等于当前目标：不出建议（不打扰）。
 *
 * @param days 最近 7 个完整天，按日期升序。
 * @param currentGoal 当前每日目标（ml）。
 */
export function buildGoalSuggestion(
  days: readonly GoalSuggestionDay[],
  currentGoal: number
): GoalSuggestion | null {
  const recorded = days.filter((day) => day.total > 0);
  if (recorded.length < MIN_SUGGEST_DAYS) return null;

  const completed = recorded.filter(
    (day) => day.goal > 0 && day.total >= day.goal
  );
  const basis: GoalSuggestion["basis"] =
    completed.length >= MIN_COMPLETED_DAYS ? "completed" : "all";
  const pool = basis === "completed" ? completed : recorded;

  const median = medianOf(pool.map((day) => day.total));
  if (median === null) return null;

  const value = snapGoal(median * SUGGEST_FACTOR);
  if (value === currentGoal) return null;

  return { value, basis, sampleDays: pool.length, median };
}
