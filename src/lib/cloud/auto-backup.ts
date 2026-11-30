/**
 * 云备份自动化：记水或改设置后去抖上传。
 *
 * Firebase 与备份实现都按需动态加载：只有用户开启过云备份才初始化，
 * 没开过的安装不会因为挂在根布局就产生任何网络请求。
 */
import { listen } from "@tauri-apps/api/event";
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";

const ENABLED_KEY = "enabled";
const LAST_AT_KEY = "lastBackupAt";
const DEBOUNCE_MS = 20_000;

async function cloudStore() {
  return load(STORE_NAME.cloud, { autoSave: false });
}

export async function readCloudBackupEnabled(): Promise<boolean> {
  try {
    const store = await cloudStore();
    return (await store.get<boolean>(ENABLED_KEY)) === true;
  } catch {
    return false;
  }
}

export async function setCloudBackupEnabled(enabled: boolean): Promise<void> {
  const store = await cloudStore();
  await store.set(ENABLED_KEY, enabled);
  await store.save();
}

export async function readCloudBackupLastAt(): Promise<number> {
  try {
    const store = await cloudStore();
    const value = await store.get<number>(LAST_AT_KEY);
    return typeof value === "number" ? value : 0;
  } catch {
    return 0;
  }
}

export async function markCloudBackupDone(at: number): Promise<void> {
  try {
    const store = await cloudStore();
    await store.set(LAST_AT_KEY, at);
    await store.save();
  } catch {
    // 仅影响「上次备份时间」展示，不影响备份本身。
  }
}

let running = false;

/**
 * 启动自动备份监听。监听器本身很轻；未开启时 run() 只读本地开关，
 * 不会初始化 Firebase。返回清理函数；重复调用共享同一个运行实例。
 */
export function startCloudAutoBackup(): () => void {
  if (typeof window === "undefined" || running) return () => {};
  running = true;

  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let unsubs: Array<() => void> = [];

  const run = async () => {
    if (cancelled) return;
    try {
      if (!(await readCloudBackupEnabled())) return;
      const identity = await import("@/lib/firebase/identity");
      const current = identity.currentCloudIdentity();
      if (!current || current.anonymous) {
        await identity.ensureCloudUid();
      }
      const account = identity.currentCloudIdentity();
      if (!account || account.anonymous) return;
      const backup = await import("./backup");
      const result = await backup.uploadCloudBackup();
      await markCloudBackupDone(result.updatedAt);
    } catch {
      // 自动备份失败不打扰用户；下一次记水 / 联网会重试。
    }
  };

  const schedule = () => {
    if (cancelled) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void run();
    }, DEBOUNCE_MS);
  };

  void (async () => {
    // 监听器本身不联网；是否上传由 run() 先读本地开关再决定。
    // 这样用户在本机开启云备份后，无需重启 App 也能立即生效。
    try {
      const cleanups = await Promise.all([
        listen("shui:drink-recorded", schedule),
        listen("store://change", (event) => {
          // 不同版本的 store 插件分别用字符串或 { path } 作为 payload，两种都兼容。
          const payload = event.payload as unknown;
          const path =
            typeof payload === "string"
              ? payload
              : payload && typeof payload === "object"
                ? String((payload as { path?: unknown }).path ?? "")
                : "";
          if (path.endsWith(STORE_NAME.config)) schedule();
        }),
      ]);
      if (cancelled) {
        cleanups.forEach((unlisten) => unlisten());
        return;
      }
      unsubs = cleanups;
      window.addEventListener("online", schedule);
      schedule();
    } catch {
      running = false;
    }
  })();

  return () => {
    cancelled = true;
    running = false;
    if (timer) clearTimeout(timer);
    unsubs.forEach((unlisten) => unlisten());
    unsubs = [];
    window.removeEventListener("online", schedule);
  };
}
