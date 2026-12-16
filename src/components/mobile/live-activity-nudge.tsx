"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { track } from "@/lib/analytics";
import { haptic } from "@/lib/haptics";
import { detectPlatform } from "@/lib/mobile";
import { useI18n } from "@/lib/i18n";
import { useMobileConfig } from "./config-context";

/** 点「以后再说」或开启后写死：引导只出现一次，不在每次记水后重复弹。 */
const DISMISS_KEY = "shui:live-activity-nudge-dismissed";

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    // 存储不可用时按「没关过」处理，只影响本次会话内多展示一次。
    return false;
  }
}

function persistDismissed() {
  try {
    window.localStorage.setItem(DISMISS_KEY, "1");
  } catch {
    // 同上：仅本次会话生效。
  }
}

/**
 * 首次记水后出现的灵动岛 / 锁屏实时活动引导卡（仅 iOS）。
 *
 * 实时活动开关默认关闭：锁屏常驻卡片比较显眼，按 Apple HIG 应由用户主动开启。
 * 所以不在设置里静默打开，而是在用户完成第一杯记录、刚体验到记水后，
 * 给一次带开关的轻量引导；点了开启或「以后再说」就永久收起。
 */
export function LiveActivityNudge({ hasDrinkToday }: { hasDrinkToday: boolean }) {
  const { t } = useI18n();
  const { general, hydrated, patchGeneral } = useMobileConfig();
  const [dismissed, setDismissed] = useState<boolean | null>(null);
  const isIOS = detectPlatform() === "ios";

  useEffect(() => {
    setDismissed(readDismissed());
  }, []);

  const close = useCallback(() => {
    persistDismissed();
    setDismissed(true);
  }, []);

  const enable = useCallback(() => {
    haptic("selection");
    patchGeneral({ isLiveActivity: true });
    track("live_activity_nudge_action", { action: "enable" });
    toast.success(t("mobile.liveNudge.enabled"));
    // 开启后也写死：以后用户自己在设置里关掉时，不要每隔一天又弹回来。
    close();
  }, [close, patchGeneral, t]);

  const dismiss = useCallback(() => {
    track("live_activity_nudge_action", { action: "dismiss" });
    close();
  }, [close]);

  const visible =
    isIOS &&
    hydrated &&
    hasDrinkToday &&
    !general.isLiveActivity &&
    dismissed === false;

  const shownLogged = useRef(false);
  useEffect(() => {
    if (!visible || shownLogged.current) return;
    shownLogged.current = true;
    track("live_activity_nudge_shown");
  }, [visible]);

  if (!visible) return null;

  return (
    <section
      aria-label={t("mobile.liveNudge.aria")}
      className="c-glass relative mb-3 mt-1 flex items-start gap-3 p-3.5"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-300">
        <Smartphone className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-5 text-foreground">
          {t("mobile.liveNudge.title")}
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {t("mobile.liveNudge.body")}
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="mt-1.5 text-[11px] font-medium text-muted-foreground underline-offset-2 hover:underline"
        >
          {t("mobile.liveNudge.later")}
        </button>
      </div>
      <Switch
        checked={false}
        onCheckedChange={(checked) => {
          if (checked) enable();
        }}
        aria-label={t("mobile.liveNudge.title")}
      />
    </section>
  );
}
