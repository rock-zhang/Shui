/**
 * 菜单栏环形进度（免费功能，两仓共享）。
 *
 * 用 canvas 画一张 36×36 的 RGBA 图，交给 TrayIcon 作为 macOS 模板图标：
 * 系统只使用 alpha 通道并按菜单栏前景色着色，所以轨道用半透明、进度用不透明。
 * 必须用 `setIconWithAsTemplate(image, true)`，`setIcon` 会把模板模式关掉。
 */
import { listen } from "@tauri-apps/api/event";
import { Image } from "@tauri-apps/api/image";
import { resolveResource } from "@tauri-apps/api/path";
import { TrayIcon } from "@tauri-apps/api/tray";
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";
import { normalizeDrinkDay, type DrinkHistoryValue } from "@/lib/drink-day";
import { readTodayCache } from "@/cross-device/cache";
import { onRefresh } from "@/lib/mobile";

const TRAY_ID = "main-tray";
const SIZE = 36;
const CENTER = SIZE / 2;
const RADIUS = 13;
const STROKE = 4;
const MIN_INTERVAL_MS = 2000;
const TICK_MS = 60_000;

function isTauriDesktop(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in window &&
    !/Android/i.test(navigator.userAgent)
  );
}

function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(
    now.getDate()
  ).padStart(2, "0")}`;
}

async function readProgress(): Promise<{
  total: number;
  goal: number;
  enabled: boolean;
}> {
  try {
    const [configStore, historyStore] = await Promise.all([
      load(STORE_NAME.config, { autoSave: false }),
      load(STORE_NAME.drink_history, { autoSave: false }),
    ]);
    const [alert, general, today] = await Promise.all([
      configStore.get<{ gold?: string | number }>("alert"),
      configStore.get<{ isTrayProgress?: boolean }>("general"),
      historyStore.get<DrinkHistoryValue>(todayKey()),
    ]);
    const goal = Number(alert?.gold) || 0;
    // 跨端配对后进度环也按两端合计：对端水量来自主窗口写下的缓存。
    const remote = await readTodayCache(todayKey());
    return {
      total: normalizeDrinkDay(today, goal).total + remote,
      goal,
      enabled: general?.isTrayProgress !== false,
    };
  } catch {
    return { total: 0, goal: 0, enabled: false };
  }
}

function renderRing(ratio: number): Uint8Array {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext("2d");
  if (!context) return new Uint8Array(SIZE * SIZE * 4);
  context.clearRect(0, 0, SIZE, SIZE);

  context.lineWidth = STROKE;
  context.strokeStyle = "rgba(0,0,0,0.30)";
  context.beginPath();
  context.arc(CENTER, CENTER, RADIUS, 0, Math.PI * 2);
  context.stroke();

  if (ratio > 0) {
    const clamped = Math.min(1, ratio);
    context.strokeStyle = "rgba(0,0,0,1)";
    context.lineCap = clamped >= 0.999 ? "butt" : "round";
    context.beginPath();
    context.arc(
      CENTER,
      CENTER,
      RADIUS,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * clamped
    );
    context.stroke();
  }

  const data = context.getImageData(0, 0, SIZE, SIZE).data;
  return new Uint8Array(data);
}

/**
 * 启动环形进度；返回停止函数。
 *
 * 免费功能：桌面上直接启动，是否显示由用户的「菜单栏进度环」开关决定。
 */
export function startTrayRing(): () => void {
  if (!isTauriDesktop()) return () => {};

  let disposed = false;
  let started = false;
  let tray: TrayIcon | null = null;
  let previous: Image | null = null;
  let updating = false;
  let lastPercent = -1;
  let lastUpdate = 0;
  const cleanups: Array<() => void> = [];

  const restoreDefault = async () => {
    if (!tray) return;
    try {
      const path = await resolveResource("icons/icon-tray.ico");
      const image = await Image.fromPath(path);
      await tray.setIconWithAsTemplate(image, true);
      image.close();
    } catch {
      // 资源路径不可用时退化为空进度环，至少不会把旧进度留在菜单栏。
      try {
        const image = await Image.new(renderRing(0), SIZE, SIZE);
        await tray.setIconWithAsTemplate(image, true);
        image.close();
      } catch {
        // 图标更新失败不影响提醒。
      }
    }
  };

  const draw = async (force = false) => {
    if (disposed || !started || !tray || updating) return;
    const now = Date.now();
    if (!force && now - lastUpdate < MIN_INTERVAL_MS) return;

    const { total, goal, enabled } = await readProgress();
    if (!enabled) {
      if (lastPercent !== -2) {
        lastPercent = -2;
        await restoreDefault();
      }
      return;
    }
    const percent = goal > 0 ? Math.round((total / goal) * 100) : 0;
    if (!force && percent === lastPercent) return;

    updating = true;
    lastUpdate = now;
    lastPercent = percent;
    try {
      const image = await Image.new(
        renderRing(goal > 0 ? total / goal : 0),
        SIZE,
        SIZE
      );
      await tray.setIconWithAsTemplate(image, true);
      previous?.close();
      previous = image;
    } catch {
      // 图标更新失败不影响主流程。
    } finally {
      updating = false;
    }
  };

  const stopRing = () => {
    if (!started) return;
    started = false;
    lastPercent = -1;
    void restoreDefault();
  };

  const startRing = () => {
    if (started || disposed) return;
    started = true;
    void draw(true);
  };

  void (async () => {
    try {
      tray = await TrayIcon.getById(TRAY_ID);
    } catch {
      return;
    }
    if (!tray || disposed) return;

    startRing();

    const unlistenRefresh = onRefresh(() => void draw());
    cleanups.push(unlistenRefresh);

    const unlistenStore = await listen<{ path?: unknown }>(
      "store://change",
      (event) => {
        const path = event.payload?.path;
        if (typeof path !== "string") return;
        if (
          path.endsWith(STORE_NAME.config) ||
          path.endsWith(STORE_NAME.drink_history) ||
          path.endsWith(STORE_NAME.crossDevice)
        ) {
          void draw();
        }
      }
    );
    cleanups.push(unlistenStore);

    const timer = window.setInterval(() => void draw(), TICK_MS);
    cleanups.push(() => window.clearInterval(timer));
  })();

  return () => {
    disposed = true;
    stopRing();
    for (const cleanup of cleanups) cleanup();
    previous?.close();
    previous = null;
  };
}
