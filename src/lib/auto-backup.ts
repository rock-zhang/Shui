import { invoke, isTauri } from "@tauri-apps/api/core";
import { detectPlatform } from "./mobile";
import type { ImportPreview } from "./data-backup";

/** Android 端加密自动备份的状态。桌面端不支持，调用前先看 isAutoBackupSupported()。 */
export interface AutoBackupStatus {
  enabled: boolean;
  folderName: string;
  folderAvailable: boolean;
  lastBackupAt: number | null;
  fileCount: number;
  lastError: string | null;
}

export interface AutoBackupFile {
  name: string;
  size: number;
  modifiedAt: number;
}

/** 加密备份只在 Android 原生环境提供；桌面端与浏览器预览不显示入口。 */
export function isAutoBackupSupported(): boolean {
  if (typeof window === "undefined") return false;
  return isTauri() && detectPlatform() === "android";
}

export const getAutoBackupStatus = () =>
  invoke<AutoBackupStatus>("auto_backup_status");

export const pickAutoBackupFolder = () =>
  invoke<AutoBackupStatus>("auto_backup_pick_folder");

export const enableAutoBackup = (passphrase: string) =>
  invoke<AutoBackupStatus>("auto_backup_enable", { passphrase });

export const runAutoBackup = (force = true) =>
  invoke<AutoBackupStatus>("auto_backup_run", { force });

export const disableAutoBackup = () =>
  invoke<AutoBackupStatus>("auto_backup_disable");

export const listAutoBackups = () =>
  invoke<AutoBackupFile[]>("auto_backup_list");

export const previewAutoBackup = (name: string, passphrase: string) =>
  invoke<ImportPreview>("auto_backup_preview", { name, passphrase });

export const deleteAutoBackup = (name: string) =>
  invoke<void>("auto_backup_delete", { name });

/**
 * 启动 / 回前台时静默补一次备份。
 *
 * 后端自己会按「数据是否变化 + 6 小时间隔」节流，这里只负责触发；
 * 失败不打扰用户，状态卡里会显示 lastError。
 */
export async function maybeRunAutoBackup(): Promise<void> {
  if (!isAutoBackupSupported()) return;
  try {
    const status = await getAutoBackupStatus();
    if (!status.enabled || !status.folderAvailable) return;
    await runAutoBackup(false);
  } catch {
    // 自动备份失败不影响记录与提醒。
  }
}
