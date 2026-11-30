"use client";

/**
 * 免费版同步位置上的「升级 Pro」提示卡。
 *
 * 只出现在免费构建（proModule.SyncCard 为 null）。Pro 只在 Android 版
 * Google Play 售卖；桌面 Pro 版从官网下载，需配合 Android Pro 使用，
 * 所以这里不做本机支付。
 */
import { Download, MonitorSmartphone } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { PRO_DESKTOP_URL, PRO_STORE_URL } from "@/lib/pro-links";

export function ProTeaser({ variant = "desktop" }: { variant?: "desktop" | "mobile" }) {
  const { t } = useI18n();
  const isMobile = variant === "mobile";
  const wrapper = isMobile
    ? "mb-3 rounded-xl border bg-card p-4 shadow-xs"
    : "rounded-lg border p-4 shadow-xs";

  return (
    <div className={wrapper}>
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MonitorSmartphone className="h-4 w-4" aria-hidden />
        </span>
        <h4 className="text-sm font-medium">{t("pro.title")}</h4>
        <span className="rounded-full bg-primary/10 px-1.5 text-[0.65rem] font-medium leading-4 text-primary">
          PRO
        </span>
      </div>

      {/* 首屏先给卖点，平台限制和免费说明放注脚。 */}
      <p className="mt-2 text-sm leading-5">{t("pro.pitch")}</p>
      <ul className="mt-2 flex flex-col gap-1">
        <li className="flex items-start gap-1.5 text-xs">
          <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary" aria-hidden />
          {t("pro.point1")}
        </li>
        <li className="flex items-start gap-1.5 text-xs">
          <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary" aria-hidden />
          {t("pro.point2")}
        </li>
      </ul>

      <div
        className={`mt-3 flex gap-2 ${
          isMobile ? "flex-col items-stretch" : "flex-wrap items-center"
        }`}
      >
        <Button
          size="sm"
          className="min-h-10"
          onClick={() => void openUrl(PRO_STORE_URL).catch(() => {})}
        >
          {t("pro.cta")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="min-h-10"
          onClick={() => void openUrl(PRO_DESKTOP_URL).catch(() => {})}
        >
          <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
          {t("pro.desktopCta")}
        </Button>
      </div>

      <p className="mt-2 text-[11px] text-muted-foreground">
        {t("pro.noAccount")} · {t("pro.freeNote")}
      </p>
    </div>
  );
}
