/**
 * 一次性修复被旧版 Pro 同步层写坏的 config_store.json。
 *
 * ## 事故回顾
 *
 * 同步层把 plugin-store 的 `values()`（只返回值、没有键名）当成了
 * `Record<string, unknown>`，于是：
 *
 * 1. **上传端**：`values.alert` 永远是 `undefined`，共享配置恒为空对象
 *    → 对端永远收不到本机的提醒设置（手机端弹出「已同步为对方的设置」，
 *    但页面数值一点没变）。
 * 2. **应用端**：合并基底取不到 `alert`/`general`，回写时把这两段重写成
 *    只剩共享字段 → 本机其余设置（提醒时段、快捷杯量、通知开关…）被抹掉。
 * 3. **回写**：`Object.entries(数组)` 得到的是 "0"/"1"/… 下标键，
 *    store 里因此多出几十个数字键，每个都是某个值的副本。
 *
 * ## 这里做什么
 *
 * 删掉数字键；再把 `alert`/`general` 里**被抹掉的字段**按「历史副本多数投票」
 * 补回来。用户当前已有的值一律不动——本机设置永远优先于历史副本。
 *
 * 刻意不恢复「当下状态」类字段（`isPaused`/`pausedUntil`）：那是某一时刻的状态，
 * 不是用户偏好，缺失时用默认值更合适。
 *
 * 本模块是纯函数（无 import），便于单测；落盘由
 * `src/components/config-store-repair.tsx` 负责。
 */

/** 数字键：旧版同步层回写时留下的下标垃圾。 */
const NUMERIC_KEY = /^\d+$/;

/** 当下状态类字段：缺失时用默认值，不从历史副本恢复。 */
const TRANSIENT_FIELDS = new Set(["isPaused", "pausedUntil"]);

/** 像 alert 的历史副本：含提醒节奏字段。 */
const ALERT_MARKERS = [
  "gap",
  "gold",
  "weekdays",
  "timeStart",
  "timeEnd",
  "quickAmounts",
];

/** 像 general 的历史副本：含开关类字段。 */
const GENERAL_MARKERS = [
  "isCountDown",
  "isFullScreen",
  "isSound",
  "isAutoStart",
  "isNotification",
  "isPaused",
  "pausedUntil",
  "quietEnabled",
  "quietStart",
  "quietEnd",
  "isLiveActivity",
  "reminderTone",
  "isDesktopWidget",
  "isDesktopWidgetAlwaysOnTop",
  "isTrayProgress",
  "fullScreenScope",
  "whitelistBehavior",
];

export interface ConfigStoreRepairPlan {
  /** 修复后的 store：删掉数字键，alert/general 补回缺失字段。 */
  store: Record<string, unknown>;
  /** 被删掉的数字键。 */
  removedKeys: string[];
  /** 从历史副本补回的 alert 字段名。 */
  restoredAlert: string[];
  /** 从历史副本补回的 general 字段名。 */
  restoredGeneral: string[];
  /** 是否需要写盘。干净的 store 返回 false，避免多余的 store://change 事件。 */
  changed: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasAny(value: Record<string, unknown>, markers: string[]): boolean {
  return markers.some((marker) => marker in value);
}

/**
 * 同一个字段在多份历史副本里的取值投票。
 *
 * 多数票优先；票数相同时取「来源副本字段更全」的那份——字段更全的副本
 * 来自配置更完整的时刻，更接近用户当时的真实设置。
 */
function voteValue(
  candidates: Record<string, unknown>[],
  field: string
): { value: unknown; found: boolean } {
  const buckets = new Map<
    string,
    { value: unknown; count: number; richness: number }
  >();
  for (const candidate of candidates) {
    if (!(field in candidate)) continue;
    const value = candidate[field];
    const key = JSON.stringify(value ?? null);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.richness = Math.max(bucket.richness, Object.keys(candidate).length);
    } else {
      buckets.set(key, {
        value,
        count: 1,
        richness: Object.keys(candidate).length,
      });
    }
  }
  if (buckets.size === 0) return { value: undefined, found: false };
  let best = buckets.values().next().value as {
    value: unknown;
    count: number;
    richness: number;
  };
  for (const bucket of buckets.values()) {
    if (
      bucket.count > best.count ||
      (bucket.count === best.count && bucket.richness > best.richness)
    ) {
      best = bucket;
    }
  }
  return { value: best.value, found: true };
}

/**
 * 计算修复方案。纯函数，不碰磁盘。
 *
 * @param input config_store.json 的完整内容（键 → 值）
 */
export function planConfigStoreRepair(
  input: Record<string, unknown>
): ConfigStoreRepairPlan {
  const removedKeys: string[] = [];
  const store: Record<string, unknown> = {};
  const history: Record<string, unknown>[] = [];

  for (const [key, value] of Object.entries(input)) {
    if (NUMERIC_KEY.test(key)) {
      removedKeys.push(key);
      // 数字键的值是历史副本，留着投票用，但本身是要删掉的垃圾。
      if (isPlainObject(value) && Object.keys(value).length > 0) {
        history.push(value);
      }
      continue;
    }
    store[key] = value;
  }

  const alertCandidates = history.filter((value) => hasAny(value, ALERT_MARKERS));
  const generalCandidates = history.filter((value) =>
    hasAny(value, GENERAL_MARKERS)
  );

  const hadAlert = "alert" in store;
  const hadGeneral = "general" in store;
  const currentAlert = isPlainObject(store.alert) ? store.alert : {};
  const currentGeneral = isPlainObject(store.general) ? store.general : {};

  const restoredAlert: string[] = [];
  const restoredGeneral: string[] = [];

  const nextAlert = { ...currentAlert };
  for (const field of collectFields(alertCandidates)) {
    if (field in nextAlert) continue;
    if (TRANSIENT_FIELDS.has(field)) continue;
    const { value, found } = voteValue(alertCandidates, field);
    if (!found) continue;
    nextAlert[field] = value;
    restoredAlert.push(field);
  }

  const nextGeneral = { ...currentGeneral };
  for (const field of collectFields(generalCandidates)) {
    if (field in nextGeneral) continue;
    if (TRANSIENT_FIELDS.has(field)) continue;
    const { value, found } = voteValue(generalCandidates, field);
    if (!found) continue;
    nextGeneral[field] = value;
    restoredGeneral.push(field);
  }

  // 没有 alert/general 段、也没补回任何字段时，不凭空造出这两个键。
  if (hadAlert || restoredAlert.length > 0) store.alert = nextAlert;
  if (hadGeneral || restoredGeneral.length > 0) store.general = nextGeneral;

  return {
    store,
    removedKeys,
    restoredAlert,
    restoredGeneral,
    changed:
      removedKeys.length > 0 ||
      restoredAlert.length > 0 ||
      restoredGeneral.length > 0,
  };
}

function collectFields(candidates: Record<string, unknown>[]): string[] {
  const fields = new Set<string>();
  for (const candidate of candidates) {
    for (const field of Object.keys(candidate)) fields.add(field);
  }
  return [...fields];
}
