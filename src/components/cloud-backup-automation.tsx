"use client";

import { useEffect } from "react";
import { startCloudAutoBackup } from "@/lib/cloud/auto-backup";

/** 挂在根布局：只有本机开启过云备份时才会初始化 Firebase 并监听记水事件。 */
export function CloudBackupAutomation() {
  useEffect(() => startCloudAutoBackup(), []);
  return null;
}
