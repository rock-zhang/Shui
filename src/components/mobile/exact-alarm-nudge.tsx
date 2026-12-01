"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Timer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { track } from "@/lib/analytics";
import { useI18n } from "@/lib/i18n";
import { readNotificationHealth, rescheduleReminders } from "@/lib/mobile";
import { isPauseActive } from "@/lib/pause";
import { useMobileConfig } from "./config-context";

/** 从系统设置返回后短轮询：精确闹钟的开关改动不会派发可见性事件。 */
const POLL_INTERVAL_MS = 1200;
const POLL_TOTAL_MS = 30_000;

/**
 * 提醒页顶部的「闹钟和提醒」权限提示。
 *
 * Android 14+ 新装应用默认不授予 SCHEDULE_EXACT_ALARM，调度器会退化成
 * setAndAllowWhileIdle：系统把闹钟塞进「09:00 ± 1 小时」这类窗口，
 * 用户设的间隔基本失效。通知体检里虽有这一项，但要用户主动点进去才会看到，
 * 所以这里在提醒页常驻一条，直到权限真正开启。
 */
export function ExactAlarmNudge() {
  const { t } = useI18n();
  const { general, hydrated } = useMobileConfig();
  // null = 还没读到状态：先不渲染，避免每次冷启动闪一下。
  const [granted, setGranted] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const alive = useRef(true);
  const timer = useRef<number | null>(null);
  const shownLogged = useRef(false);

  const stopPolling = useCallback(() => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  }, []);

  const read = useCallback(async () => {
    const health = await readNotificationHealth();
    if (alive.current && health) setGranted(health.exactAlarm);
    return health;
  }, []);

  useEffect(() => {
    alive.current = true;
    void read();
    const onForeground = () => {
      if (document.visibilityState === "visible") void read();
    };
    document.addEventListener("visibilitychange", onForeground);
    window.addEventListener("focus", onForeground);
    return () => {
      alive.current = false;
      stopPolling();
      document.removeEventListener("visibilitychange", onForeground);
      window.removeEventListener("focus", onForeground);
    };
  }, [read, stopPolling]);

  const startPolling = useCallback(() => {
    stopPolling();
    const deadline = Date.now() + POLL_TOTAL_MS;
    const tick = async () => {
      const health = await read();
      if (health?.exactAlarm) {
        stopPolling();
        track("exact_alarm_nudge_result", { granted: true });
        toast.success(t("mobile.exactAlarm.granted"));
        // 已排的那一次仍是非精确的，必须按原锚点立刻重排。
        void rescheduleReminders();
        return;
      }
      if (!alive.current || Date.now() >= deadline) {
        stopPolling();
        track("exact_alarm_nudge_result", { granted: false });
      }
    };
    void tick();
    timer.current = window.setInterval(() => void tick(), POLL_INTERVAL_MS);
  }, [read, stopPolling, t]);

  async function openSettings() {
    setPending(true);
    track("settings_opened", { target: "exact_alarm", source: "reminder_banner" });
    try {
      await invoke("open_exact_alarm_settings");
      startPolling();
    } catch {
      toast.error(t("mobile.exactAlarm.openFailed"));
    } finally {
      setPending(false);
    }
  }

  // 用户自己关掉通知或暂停提醒时，不准时已经无所谓，再提示只是噪音。
  const wanted = general.isNotification && !isPauseActive(general);
  const visible = hydrated && wanted && granted === false;

  useEffect(() => {
    if (!visible || shownLogged.current) return;
    shownLogged.current = true;
    track("exact_alarm_nudge_shown");
  }, [visible]);

  if (!visible) return null;

  return (
    <section
      aria-label={t("mobile.exactAlarm.aria")}
      className="mb-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5"
    >
      <div className="flex gap-2.5">
        <Timer
          aria-hidden="true"
          className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium leading-5 text-amber-700 dark:text-amber-300">
            {t("mobile.exactAlarm.title")}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-amber-700/80 dark:text-amber-300/70">
            {t("mobile.exactAlarm.body")}
          </p>
        </div>
      </div>
      <div className="mt-2 flex justify-end">
        <Button
          size="sm"
          disabled={pending}
          className="min-h-9 bg-amber-600 text-white shadow-none hover:bg-amber-700 dark:bg-amber-500 dark:text-amber-950 dark:hover:bg-amber-400"
          onClick={() => void openSettings()}
        >
          {t("mobile.exactAlarm.open")}
        </Button>
      </div>
    </section>
  );
}
