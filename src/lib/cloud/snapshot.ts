/**
 * 云快照的纯数据层：解析、汇总、大小判断。
 *
 * 真正的读写与本地合并都在 Rust（data_backup.rs），这里只处理从 Firestore
 * 读回来的普通对象，方便在浏览器与 Node 单测里复用。
 */
export const CLOUD_SNAPSHOT_FORMAT = "shui-cloud-backup";
export const CLOUD_SNAPSHOT_VERSION = 1;
/** Firestore 单文档上限 1 MiB，留出字段名与元数据的余量。 */
export const CLOUD_MAX_BYTES = 900 * 1024;

export interface CloudSnapshot {
  format: string;
  version: number;
  exportedAt: string;
  drinkHistory: Record<string, unknown>;
  config: Record<string, unknown>;
  reminderHistory: Record<string, unknown>;
}

export interface CloudSummary {
  days: number;
  entries: number;
  amount: number;
  reminderDays: number;
  configKeys: number;
  firstDate: string;
  lastDate: string;
}

const DATE_KEY = /^\d{8}$/;

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

function validDays(history: Record<string, unknown>): string[] {
  return Object.keys(history)
    .filter((key) => DATE_KEY.test(key))
    .sort();
}

function dayAmount(value: unknown): number {
  if (typeof value === "number") return asNumber(value);
  return asNumber(asRecord(value).total);
}

/**
 * 只保留云快照的数据字段，剥离 `summary` / `updatedAt` 等元数据。
 * 读取到脏文档时返回 null，调用方据此提示「云端备份不可用」。
 */
export function sanitizeCloudSnapshot(raw: unknown): CloudSnapshot | null {
  if (raw === null || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (
    data.format !== CLOUD_SNAPSHOT_FORMAT ||
    data.version !== CLOUD_SNAPSHOT_VERSION
  ) {
    return null;
  }
  return {
    format: CLOUD_SNAPSHOT_FORMAT,
    version: CLOUD_SNAPSHOT_VERSION,
    exportedAt:
      typeof data.exportedAt === "string" && data.exportedAt
        ? data.exportedAt
        : new Date().toISOString(),
    drinkHistory: asRecord(data.drinkHistory),
    config: asRecord(data.config),
    reminderHistory: asRecord(data.reminderHistory),
  };
}

/** 汇总云端快照，容忍缺失或脏字段；只统计合法的 8 位日期。 */
export function summarizeCloudSnapshot(raw: unknown): CloudSummary {
  const data = asRecord(raw);
  const history = asRecord(data.drinkHistory);
  const keys = validDays(history);
  let entries = 0;
  let amount = 0;
  for (const key of keys) {
    const day = asRecord(history[key]);
    entries += Array.isArray(day.entries) ? day.entries.length : 0;
    amount += dayAmount(history[key]);
  }

  const config = asRecord(data.config);
  const configKeys =
    Object.keys(asRecord(config.alert)).length +
    Object.keys(asRecord(config.general)).length +
    (typeof config.language === "string" ? 1 : 0);

  const reminderDays = validDays(asRecord(data.reminderHistory)).length;

  return {
    days: keys.length,
    entries,
    amount,
    reminderDays,
    configKeys,
    firstDate: keys[0] ?? "",
    lastDate: keys[keys.length - 1] ?? "",
  };
}

/** 序列化后的字节数；无法序列化时按最大值处理，让调用方拒绝上传。 */
export function cloudBackupSize(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

export function cloudBackupTooLarge(value: unknown): boolean {
  return cloudBackupSize(value) > CLOUD_MAX_BYTES;
}
