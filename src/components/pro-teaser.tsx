"use client";

/**
 * 免费版同步位置上的「升级 Pro」提示卡。
 *
 * 只出现在免费构建（proModule.SyncCard 为 null）。Pro 订阅目前通过
 * Android 版 Google Play 提供，桌面端 Pro 版由私有仓单独构建，所以这里
 * 只引导用户去商店，不提供本机支付。
 */
import { Sparkles } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

const STORE_URL = "https://play.google.com/store/apps/details?id=com.shui.app";

export function ProTeaser({ variant = "desktop" }: { variant?: "desktop" | "mobile" }) {
  const { t } = useI18n();
  const isMobile = variant === "mobile";
  const wrapper = isMobile
    ? "mb-3 rounded-xl border bg-card p-4 shadow-xs"
    : "rounded-lg border p-4 shadow-xs";

  return (
    <div className={wrapper}>
      <div className="flex items-start gap-3">
        <div className="rounded-full bg-primary/10 p-2 text-primary">
          <Sparkles className="h-4 w-4" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium">{t("pro.title")}</h4>
          <p className="mt-1 text-xs text-muted-foreground">{t("pro.tagline")}</p>
          <p className="mt-2 text-xs text-muted-foreground">{t("pro.availability")}</p>
          <Button
            className="mt-3"
            size="sm"
            onClick={() => void openUrl(STORE_URL).catch(() => {})}
          >
            {t("pro.cta")}
          </Button>
          <p className="mt-2 text-[11px] text-muted-foreground">{t("pro.freeNote")}</p>
        </div>
      </div>
    </div>
  );
}
