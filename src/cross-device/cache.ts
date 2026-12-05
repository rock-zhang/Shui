/**
 * 对端今日水量的落盘缓存。
 *
 * 会话只在主窗口运行，桌面小窗（/widget）和菜单栏进度环没有 Firebase 监听，
 * 彼此又只是独立 WebView。这里把「对端今天的合计」写进一个小 store，
 * 其他窗口靠 `store://change` 重读，就能和主界面显示同一个数。
 */
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";

interface TodayCache {
  dateKey: string;
  remoteAmount: number;
}

/** 值没变就不重复写盘：recompute 会跟着每次快照与上传触发。 */
let lastWritten = "";
/** 串行化写入：清空与新值可能几乎同时发起，乱序落盘会把缓存留在旧状态。 */
let queue: Promise<void> = Promise.resolve();

export function writeTodayCache(
  dateKey: string,
  remoteAmount: number
): Promise<boolean> {
  const next = `${dateKey}:${remoteAmount}`;
  if (next === lastWritten) return Promise.resolve(false);
  let changed = false;
  queue = queue.then(async () => {
    // 排队期间可能已被同值写入，避免重复落盘与重复触发原生刷新。
    if (next === lastWritten) return;
    try {
      const store = await load(STORE_NAME.crossDevice, { autoSave: false });
      await store.set("today", { dateKey, remoteAmount });
      await store.save();
      lastWritten = next;
      changed = true;
    } catch {
      // 缓存只服务小窗 / 进度环，写失败不影响同步本身。
    }
  });
  return queue.then(() => changed);
}

export async function readTodayCache(dateKey: string): Promise<number> {
  try {
    const store = await load(STORE_NAME.crossDevice, { autoSave: false });
    const today = await store.get<TodayCache>("today");
    if (!today || today.dateKey !== dateKey) return 0;
    const amount = Number(today.remoteAmount);
    return Number.isFinite(amount) && amount > 0 ? amount : 0;
  } catch {
    return 0;
  }
}

/** 解除配对 / 交给 Pro 层时清空，避免小窗继续加旧房间的水量。 */
export function clearTodayCache(): Promise<boolean> {
  return writeTodayCache("", 0);
}
