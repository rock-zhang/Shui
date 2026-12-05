import { useCallback, useEffect, useState } from "react";
import { TrayIcon } from "@tauri-apps/api/tray";
import {
  Menu,
  MenuItem,
  PredefinedMenuItem,
  Submenu,
} from "@tauri-apps/api/menu";
import { invoke } from "@tauri-apps/api/core";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getVersion } from "@tauri-apps/api/app";
import { platform } from "@tauri-apps/plugin-os";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import {
  DEFAULT_ALERT,
  emitRefresh,
  normalizeQuickAmounts,
  onRefresh,
  readConfig,
  type AlertConfig,
} from "@/lib/mobile";
import { track, trackDrinkRecorded } from "@/lib/analytics";
import { proModule } from "@/pro";
import {
  PRO_STALE_AFTER_MS,
  platformLabel,
  type ProSyncState,
} from "@/lib/pro-contract";
import { playConfirmSound } from "@/utils/sound";
import type { DrinkReceipt } from "@/lib/drink-day";

const TRAY_ID = "main-tray";

/** 托盘顶部两行只读文案：第一行说数据，第二行说谁在提醒、下次几点。 */
interface TraySyncStatus {
  status: string;
  /** 空串表示不显示第二行。 */
  reminder: string;
}

export function useTray() {
  const { t, locale } = useI18n();
  /** 托盘顶部的同步状态（只读）。null 表示没开同步，菜单保持原样。 */
  const [sync, setSync] = useState<TraySyncStatus | null>(null);

  /**
   * 把同步状态翻译成用户能直接读的两句话。
   *
   * 托盘里不放「已同步 / 等待连接」这类状态机词汇：用户关心的是
   * 「数据连上没」和「几点会被提醒、归哪台设备管」。设备名优先用具体平台
   * （iPhone / Mac），认不出来才退回「手机 / 电脑」。
   */
  const describeSync = useCallback((state: ProSyncState): TraySyncStatus | null => {
    if (!state.room || state.status === "disabled") return null;
    const peer = state.devices.find((device) => !device.isSelf);
    const device = peer
      ? platformLabel(peer.platform) ??
        (peer.role === "mobile" ? t("sync.deviceMobile") : t("sync.deviceDesktop"))
      : t("sync.deviceMobile");

    let status: string;
    if (state.pendingMerge || state.status === "connecting") {
      status = t("tray.sync.connecting");
    } else if (!state.paired) {
      status = t("tray.sync.waiting");
    } else if (state.status === "offline") {
      status = t("tray.sync.offline");
    } else if (state.status === "error") {
      status = t("tray.sync.error");
    } else {
      status = t("tray.sync.connected", { device });
    }

    // 只有一台设备、或还没连上/出异常时，归属尚未确定，别摆一行自相矛盾的提醒。
    if (
      !state.paired ||
      state.status === "connecting" ||
      state.status === "error"
    ) {
      return { status, reminder: "" };
    }

    // 已经过去的时间不再展示：对端承诺的时间已过，说明它正在重排下一次。
    const now = proModule.nowMs();
    const nextAt = state.nextReminderAt && state.nextReminderAt > now ? state.nextReminderAt : 0;
    const time = nextAt
      ? new Date(nextAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
      : "";

    if (state.isPrimary) {
      return {
        status,
        reminder: time ? t("tray.sync.remindSelfNext", { time }) : t("tray.sync.remindSelf"),
      };
    }
    // 对端本该负责却已失联：主设备裁决会切回本机，文案不能再说「由 iPhone 负责」。
    const peerStale =
      !peer || !peer.lastSeen || proModule.nowMs() - peer.lastSeen > PRO_STALE_AFTER_MS;
    if (peerStale) return { status, reminder: t("tray.sync.fallback", { device }) };
    return {
      status,
      reminder: time
        ? t("tray.sync.remindDeviceNext", { device, time })
        : t("tray.sync.remindDevice", { device }),
    };
  }, [t, locale]);

  // 菜单栏进度环是免费功能，由 Pro 接缝挂载两仓共享的实现。
  useEffect(() => proModule.startTrayRing(), []);

  useEffect(() => {
    let cancelled = false;
    // 托盘常驻，用户可能一直不进设置页：状态必须在这里就恢复出来，
    // 否则冷启动后托盘永远显示「未开启」，明明另一端还在同步。
    // 托盘只存在于桌面端，手机上不能在这里认领 desktop 身份，否则主设备裁决会错。
    void (async () => {
      try {
        const os = await platform();
        if (os === "ios" || os === "android") return;
      } catch {
        // 非 Tauri 环境（浏览器调试）继续走，TrayIcon 初始化自己会退出。
      }
      if (!cancelled) void proModule.restoreSync("desktop");
    })();
    const unsubscribe = proModule.subscribe((state) => {
      const next = describeSync(state);
      // 文案没变就不重建菜单：每次心跳都会推状态，重建会让菜单闪一下。
      setSync((prev) =>
        prev && next && prev.status === next.status && prev.reminder === next.reminder
          ? prev
          : next
      );
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [describeSync]);

  const checkTauriAndInit = async () => {
    try {
      // 尝试获取 Tauri 版本，如果失败则说明不在 Tauri 环境
      await getVersion();
    } catch (e) {
      console.log("非 Tauri 环境，跳过托盘初始化");
      throw e;
    }
  };

  const getMenu = useCallback(async () => {
    const menu = await Menu.new();
    const openSettings = async () => {
      track("tray_action", { action: "open_settings" });
      track("app_open", { launch_source: "tray", cold_start: false });
      const mainWindow = await WebviewWindow.getByLabel("main");
      if (mainWindow) {
        if (await mainWindow.isMinimized()) await mainWindow.unminimize();
        await mainWindow.show();
        await mainWindow.setFocus();
      }
    };
    if (typeof window !== "undefined") {
      window.__SHUI_NATIVE_SMOKE__?.setTrayAction(openSettings);
    }

    // 只读状态行放在最上面：托盘图标上看不到同步状态，这里是唯一入口。
    if (sync) {
      await menu.append(await MenuItem.new({ text: sync.status, enabled: false }));
      if (sync.reminder) {
        await menu.append(await MenuItem.new({ text: sync.reminder, enabled: false }));
      }
      await menu.append(await PredefinedMenuItem.new({ item: "Separator" }));
    }

    await menu.append(
      await MenuItem.new({
        text: t("tray.preferences"),
        action: openSettings,
      })
    );
    await menu.append(await PredefinedMenuItem.new({ item: "Separator" }));
    await menu.append(
      await MenuItem.new({
        text: t("tray.restNow"),
        action: async () => {
          track("tray_action", { action: "rest_now" });
          invoke("call_reminder");
        },
      })
    );

    // 托盘快捷记水：与通知按钮同一条 `record_drink` 落盘链路（带幂等 requestId），
    // 成功后广播刷新（饮水记录页、统计等监听者自行重读）并播确认音，对齐通知记水。
    // 档位读 `alert.quickAmounts`，重复值只保留一项，避免菜单出现多个相同条目。
    const alert = await readConfig<AlertConfig>("alert", DEFAULT_ALERT);
    const amounts = Array.from(
      new Set(normalizeQuickAmounts(alert.quickAmounts))
    );
    const drinkSubmenu = await Submenu.new({ text: t("tray.recordDrink") });
    for (const amount of amounts) {
      await drinkSubmenu.append(
        await MenuItem.new({
          text: `+${amount}ml`,
          action: async () => {
            try {
              const receipt = await invoke<DrinkReceipt>("record_drink", {
                amount,
                requestId: crypto.randomUUID(),
              });
              trackDrinkRecorded(receipt, amount, "tray");
              emitRefresh();
              void playConfirmSound();
            } catch (error) {
              console.error("托盘记水失败:", error);
              toast.error(t("common.manualDrink.uncertain"));
            }
          },
        })
      );
    }
    await menu.append(drinkSubmenu);

    // 创建子菜单
    const submenu = await Submenu.new({
      text: t("tray.timerControl"),
      items: [
        {
          text: t("tray.pause"),
          action: async () => {
            track("tray_action", { action: "pause" });
            invoke("pause_timer");
          },
        },
        {
          text: t("tray.restart"),
          action: async () => {
            track("tray_action", { action: "resume" });
            invoke("start_timer");
          },
        },
      ],
    });
    await menu.append(submenu);

    await menu.append(await PredefinedMenuItem.new({ item: "Separator" }));

    // 根据平台选择不同的退出菜单实现
    const currentPlatform = await platform();
    if (currentPlatform === "linux") {
      // Linux 系统使用普通的 MenuItem
      await menu.append(
        await MenuItem.new({
          text: t("tray.quit"),
          action: async () => {
            console.log("退出应用");
            invoke("quit");
          },
        })
      );
    } else {
      // 其他平台使用 PredefinedMenuItem
      await menu.append(
        await PredefinedMenuItem.new({ text: t("tray.quit"), item: "Quit" })
      );
    }

    return menu;
  }, [t, sync]);

  const setMenu = useCallback(async () => {
    let trayInstance: TrayIcon | null = null;

    try {
      await checkTauriAndInit();

      // 检查是否已存在托盘实例
      trayInstance = await TrayIcon.getById(TRAY_ID);
      console.log("trayInstance", trayInstance);

      if (trayInstance) {
        await trayInstance.setMenu(await getMenu());
        if (typeof window !== "undefined") {
          window.__SHUI_NATIVE_SMOKE__?.trayReady();
        }
      }
      // trayInstance?.setIconAsTemplate(true);
    } catch (error) {
      console.error("创建托盘失败:", error);
    }
  }, [getMenu]);

  // 语言切换或快捷杯量变更后（emitRefresh）用当前配置重建托盘菜单。
  useEffect(() => {
    void setMenu();
    return onRefresh(() => void setMenu());
  }, [setMenu]);
}
