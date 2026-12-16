"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { PlayStoreQr } from "@/components/play-store-qr";
import { track, trackOnce } from "@/lib/analytics";
import { useI18n } from "@/lib/i18n";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/pro-links";
import { isCrossDeviceConfigured } from "@/cross-device/firebase-config";
import {
  getCrossDeviceState,
  subscribeCrossDevice,
} from "@/cross-device/state";
import { isCrossDevicePaired } from "@/cross-device/types";

type PhoneOs = "android" | "ios";

/**
 * 桌面端「手机上也装一个」的常驻入口。
 *
 * 桌面版只在电脑开着时提醒，合盖、锁屏、下班路上是空档——这是产品缺口，
 * 不是营销话术，所以文案只讲这个事实，不承诺免费版没有的接力提醒。
 *
 * 为什么让用户自己选手机系统而不是按宿主平台推断：macOS 用户用 Android
 * 手机的并不少，猜错会把人送到装不了的应用页。iOS 未上架时明确说「开发中」，
 * 比按宿主平台藏掉整块更诚实，也顺带回答了 iPhone 用户的疑问。
 */
export function PhoneHandoff() {
  const { t } = useI18n();
  const [os, setOs] = useState<PhoneOs>("android");

  // 这块卡片的目的是「让还没装手机版的人装上」。已经配对成功的用户，
  // 手机版显然装好了，再占首屏最贵的一整块就是纯干扰，收敛成一行状态即可。
  const state = useSyncExternalStore(
    subscribeCrossDevice,
    getCrossDeviceState,
    getCrossDeviceState
  );
  const paired = Boolean(state.room && isCrossDevicePaired(state.room));
  // 免费房间只同步今天的饮水量，接力提醒是 Pro 能力：文案必须跟着房间档位走，
  // 否则免费用户会以为锁屏后手机也会响。
  const freeRoom = paired && state.room?.tier === "free";
  const configured = isCrossDeviceConfigured();

  // 常规页是默认落地页，不该为了判断配对把 Firebase 链路拖进首屏：
  // 动态引入，且 restoreCrossDevice 在无落盘房间时直接返回、不发网络请求。
  useEffect(() => {
    if (!configured) return;
    void import("@/cross-device/actions")
      .then((module) => module.restoreCrossDevice("desktop"))
      .catch(() => {});
  }, [configured]);

  useEffect(() => {
    if (paired) return;
    trackOnce("phone_handoff", "phone_handoff_impression");
  }, [paired]);

  const iosAvailable = APP_STORE_URL.length > 0;

  const open = (next: PhoneOs) => {
    const url = next === "ios" ? APP_STORE_URL : PLAY_STORE_URL;
    if (!url) return;
    track("phone_handoff_click", { os: next });
    void openUrl(url).catch(() => {});
  };

  if (paired) {
    return (
      <Link
        href="/setting/sync/"
        className="mb-4 flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-[0.8rem] text-muted-foreground transition-colors hover:bg-muted/40"
      >
        <CheckCircle2
          className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          {freeRoom
            ? t("desktop.phoneHandoff.pairedLineFree")
            : t("desktop.phoneHandoff.pairedLine")}
        </span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </Link>
    );
  }

  return (
    <div className="mb-4 rounded-lg border p-4 shadow-xs">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium leading-none">
            {t("desktop.phoneHandoff.title")}
          </h4>
          <p className="mt-1.5 text-[0.8rem] leading-relaxed text-muted-foreground">
            {t("desktop.phoneHandoff.body")}
          </p>

          <div
            role="group"
            aria-label={t("desktop.phoneHandoff.title")}
            className="mt-3 inline-flex rounded-md border p-0.5"
          >
            {(["android", "ios"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={os === value}
                onClick={() => {
                  setOs(value);
                  track("phone_handoff_click", { os: value, kind: "switch" });
                }}
                className={`rounded px-2.5 py-1 text-[0.75rem] transition-colors ${
                  os === value
                    ? "bg-secondary font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {value === "android"
                  ? t("desktop.phoneHandoff.android")
                  : t("desktop.phoneHandoff.ios")}
              </button>
            ))}
          </div>

          <div className="mt-3">
            {os === "android" ? (
              <Button size="sm" onClick={() => open("android")}>
                {t("desktop.phoneHandoff.playCta")}
              </Button>
            ) : iosAvailable ? (
              <Button size="sm" onClick={() => open("ios")}>
                {t("desktop.phoneHandoff.appStoreCta")}
              </Button>
            ) : (
              <p className="text-[0.8rem] leading-relaxed text-muted-foreground">
                {t("desktop.phoneHandoff.iosPending")}
              </p>
            )}
          </div>
        </div>

        {os === "android" && (
          <div className="flex shrink-0 flex-col items-center gap-1.5">
            <PlayStoreQr size={76} />
            <span className="text-[0.7rem] text-muted-foreground">
              {t("desktop.phoneHandoff.qrHint")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
