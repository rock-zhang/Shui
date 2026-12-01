import { invoke } from "@tauri-apps/api/core";
import type { Locale } from "./i18n";

export interface ImportPreview {
  token: string;
  fileName: string;
  days: number;
  newDays: number;
  skippedDays: number;
  newAmount: number;
  detailedEntries: number;
  firstDate: string;
  lastDate: string;
}

export interface ImportReceipt {
  importedDays: number;
  skippedDays: number;
  importedAmount: number;
  alreadyImported: boolean;
}

export const exportDrinkBackup = () => invoke<string | null>("export_drink_backup");
export const previewDrinkImport = () => invoke<ImportPreview | null>("preview_drink_import");
export const confirmDrinkImport = (token: string) => invoke<ImportReceipt>("confirm_drink_import", { token });

/**
 * 用口令解一份加密备份（`.shui`）再预览。
 *
 * 只在 Android 原生环境可用：口令派生密钥要走 Android 侧的实现，
 * 桌面端在 `previewDrinkImport` 阶段就会被拦下并给出指引。
 */
export const previewEncryptedImport = (passphrase: string) =>
  invoke<ImportPreview>("auto_backup_import_encrypted", { passphrase });

/**
 * 导入被拦下的原因。
 *
 * `passphrase` 表示选中的是加密备份，需要口令而不是报错；
 * 其余两种要直接展示给用户，不能落到通用的「操作失败」。
 */
export type ImportGate = "passphrase" | "wrong-passphrase" | "android-only" | null;

export function importGate(error: unknown): ImportGate {
  const raw =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";
  if (raw.includes("backup_needs_passphrase")) return "passphrase";
  if (raw.includes("auto_backup_wrong_passphrase")) return "wrong-passphrase";
  if (raw.includes("backup_encrypted_desktop")) return "android-only";
  return null;
}

export function formatBackupDate(key: string) {
  return `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
}

const HAS_CHINESE = /[\u3400-\u9fff]/;

/**
 * Tauri invoke 把 Rust 的中文错误消息原样抛回来。英文界面下不展示中文原文：
 * 回退调用方传入的通用提示，原文只留 console 供排查。
 */
export function backupError(
  error: unknown,
  fallback = "操作失败，请重试",
  locale: Locale = "zh-CN"
) {
  const raw =
    typeof error === "string" ? error : error instanceof Error ? error.message : fallback;
  // 繁中与简中同为中文界面，原生报错原样展示。
  if (locale !== "zh-CN" && locale !== "zh-TW" && HAS_CHINESE.test(raw)) {
    console.error("[data-backup] native error (zh):", raw);
    return fallback;
  }
  return raw;
}
