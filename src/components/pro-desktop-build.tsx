"use client";

/**
 * 免费桌面版 + 账号已在手机买断 Pro 时的下载引导。
 *
 * 免费包没有 Pro 实现，但权益仍按 uid 读取：检测到已买断就必须明确告诉
 * 用户「去换 Pro 桌面版」，否则看起来像钱花了功能没到。
 */
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Download, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { arch, platform } from "@tauri-apps/plugin-os";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { isProEdition } from "@/lib/edition";
import { isProUnlocked } from "@/lib/entitlement";
import { PRO_DESKTOP_URL, resolveProDesktopUrl } from "@/lib/pro-links";
import { track, trackFunnel, type ProSurface } from "@/lib/analytics";
import { useEntitlement } from "@/hooks/use-entitlement";
import { useCloudAccount } from "@/hooks/use-cloud-account";

const DISMISS_PREFIX = "shui:pro-desktop-nudge:";

/** 统一入口：埋点 channel 固定 desktop，surface 区分展示位置。 */
export function openProDesktop(surface: ProSurface) {
  trackFunnel("pro_cta_click", { surface, channel: "desktop" });
  let url = PRO_DESKTOP_URL;
  try {
    // 桌面端可直接问到宿主 platform/arch；浏览器预览或未授权时回落落地页。
    // 手机端走不到这里（同步卡片直接 openUrl），自然也不会拿手机架构去选桌面包。
    url = resolveProDesktopUrl(platform(), arch());
  } catch {
    // 权限缺失或 web 预览：保持官网下载页，让用户自己选平台。
  }
  void openUrl(url).catch(() => {});
}

/**
 * 当前是否该提示「换 Pro 桌面版」。
 *
 * 四个条件缺一不可：免费包（Pro 包本身就是目标版本）、已登录（权益按 uid
 * 读）、已读到买断、没被这个账号关掉过。权益确认不了时不提示，避免误伤。
 */
export function useProDesktopNudge() {
  const { entitlement, loading, uncertain } = useEntitlement();
  const { account } = useCloudAccount();
  const uid = account?.uid ?? null;
  // 首帧按「已关闭」处理，避免本地存储还没读出来就先闪一条横幅。
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (!uid) {
      setDismissed(true);
      return;
    }
    try {
      setDismissed(localStorage.getItem(DISMISS_PREFIX + uid) === "1");
    } catch {
      setDismissed(false);
    }
  }, [uid]);

  const dismiss = useCallback(() => {
    setDismissed(true);
    if (uid) {
      try {
        localStorage.setItem(DISMISS_PREFIX + uid, "1");
      } catch {
        // 隐私模式禁写本地存储：本次关掉即可，下次再提示。
      }
    }
    track("pro_desktop_nudge_dismiss");
  }, [uid]);

  const show =
    !isProEdition &&
    !!uid &&
    !loading &&
    !uncertain &&
    isProUnlocked(entitlement) &&
    !dismissed;

  return { show, dismiss };
}

/** 设置窗口顶部的一次性横幅：登录后检测到买断就出现，可按账号关闭。 */
export function ProDesktopBuildBanner() {
  const { t } = useI18n();
  const pathname = usePathname();
  const { show, dismiss } = useProDesktopNudge();
  // 这一页本身就有同一条提示卡，横幅再出现一次是重复。
  if (!show || pathname?.startsWith("/setting/pro")) return null;

  return (
    <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-sky-500/30 bg-gradient-to-r from-sky-500/10 to-indigo-500/10 px-4 py-3">
      <Download
        className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400"
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{t("pro.desktopBuild.title")}</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
          {t("pro.desktopBuild.desc")}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          size="sm"
          onClick={() => openProDesktop("desktop_build_banner")}
        >
          {t("pro.desktopBuild.cta")}
        </Button>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t("pro.desktopBuild.dismiss")}
          title={t("pro.desktopBuild.dismiss")}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
