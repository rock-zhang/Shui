/**
 * 云备份读写：Firestore `users/{uid}` + Rust 全量快照。
 *
 * 只有邮箱账号能上传（Firestore 规则同样限制），匿名账号的数据留在本机，
 * 避免产生无法找回的孤儿备份。恢复动作只补缺失日期，重复执行幂等。
 */
import { invoke } from "@tauri-apps/api/core";
import { deleteDoc, doc, getDocFromServer, setDoc } from "firebase/firestore";
import {
  cloudFirestore,
  currentCloudIdentity,
} from "@/lib/firebase/identity";
import { emitRefresh } from "@/lib/mobile";
import {
  cloudBackupTooLarge,
  sanitizeCloudSnapshot,
  summarizeCloudSnapshot,
  type CloudSnapshot,
  type CloudSummary,
} from "./snapshot";

export interface CloudBackupState {
  summary: CloudSummary;
  updatedAt: number;
}

export interface CloudRestoreReceipt {
  importedDays: number;
  skippedDays: number;
  importedAmount: number;
  reminderDays: number;
  configKeys: number;
}

function requireAccount() {
  const identity = currentCloudIdentity();
  if (!identity || identity.anonymous) throw new Error("cloud_account_required");
  const db = cloudFirestore();
  if (!db) throw new Error("cloud_not_configured");
  return { db, uid: identity.uid };
}

/** 导出本机全量数据并覆盖云端快照。 */
export async function uploadCloudBackup(): Promise<CloudBackupState> {
  const { db, uid } = requireAccount();
  const snapshot = await invoke<CloudSnapshot>("export_cloud_snapshot");
  const clean = sanitizeCloudSnapshot(snapshot);
  if (!clean) throw new Error("cloud_backup_invalid");
  const summary = summarizeCloudSnapshot(clean);
  if (summary.days === 0) throw new Error("cloud_backup_empty");
  if (cloudBackupTooLarge({ ...clean, summary })) {
    throw new Error("cloud_backup_too_large");
  }
  const updatedAt = Date.now();
  await setDoc(doc(db, "users", uid), { ...clean, summary, updatedAt });
  return { summary, updatedAt };
}

/** 读取云端快照摘要；不存在时返回 null。 */
export async function readCloudBackupState(): Promise<CloudBackupState | null> {
  const { db, uid } = requireAccount();
  const snapshot = await getDocFromServer(doc(db, "users", uid));
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  return {
    summary: summarizeCloudSnapshot(data),
    updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : 0,
  };
}

/** 下载云端快照并交给 Rust 合并；完成后广播刷新，各页面重新读本地数据。 */
export async function restoreCloudBackup(): Promise<CloudRestoreReceipt> {
  const { db, uid } = requireAccount();
  const snapshot = await getDocFromServer(doc(db, "users", uid));
  if (!snapshot.exists()) throw new Error("cloud_backup_missing");
  const clean = sanitizeCloudSnapshot(snapshot.data());
  if (!clean) throw new Error("cloud_backup_invalid");
  const receipt = await invoke<CloudRestoreReceipt>("restore_cloud_snapshot", {
    payload: clean,
  });
  emitRefresh();
  return receipt;
}

/** 删除云端快照；本机数据不受影响。 */
export async function deleteCloudBackup(): Promise<void> {
  const { db, uid } = requireAccount();
  await deleteDoc(doc(db, "users", uid));
}
