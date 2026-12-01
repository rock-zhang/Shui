"use client";

/**
 * 免费版同步位置上的「升级 Pro」提示卡。
 *
 * 只出现在免费构建（proModule.SyncCard 为 null）。Pro 只在 Android 版
 * Google Play 买断，桌面端不收费、登录同一 Google 账号即解锁，所以这里
 * 只引导用户去商店，不提供本机支付。
 */
import { useEffect } from "react";
import { Sparkles } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { trackFunnel } from "@/lib/analytics";

const STORE_URL = "https://play.google.com/store/apps/details?id=com.shui.app";

export function ProTeaser({
  variant = "desktop",
  onOpenDetails,
}: {
  variant?: "desktop" | "mobile";
  /** 移动端没有 Pro 介绍页，传回调时给出一行「查看差别」入口。 */
  onOpenDetails?: () => void;
}) {
  const { t } = useI18n();
  const isMobile = variant === "mobile";
  const wrapper = isMobile
    ? "mb-3 rounded-xl border bg-card p-4 shadow-xs"
    : "rounded-lg border p-4 shadow-xs";

  useEffect(() => {
    trackFunnel("pro_view", { surface: "sync_teaser" });
  }, []);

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
            onClick={() => {
              trackFunnel("pro_cta_click", {
                surface: "sync_teaser",
                channel: "play",
              });
              void openUrl(STORE_URL).catch(() => {});
            }}
          >
            {t("pro.cta")}
          </Button>
          {onOpenDetails && (
            <button
              type="button"
              onClick={onOpenDetails}
              className="mt-2 flex min-h-9 items-center text-xs font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("pro.intro.open")}
            </button>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">{t("pro.freeNote")}</p>
        </div>
      </div>
    </div>
  );
}
