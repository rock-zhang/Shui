"use client";

/**
 * 免费构建里的「Shui Pro」引导卡。
 *
 * 免费包（com.shui.app.foss）与 Google Play 版（com.shui.app）是两个独立
 * 安装包，可以同时保留，互不覆盖；数据也不会自动迁移。升级前先在免费版
 * 导出备份，安装 Play 版后再导入；或登录同一 Google 账号使用云端备份。
 *
 * 同时保留「看看差别」入口，让还没决定的人先看能力对比，而不是被直接
 * 推去装包。
 */
import { useEffect, useState } from "react";
import { Download, Sparkles } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { track, trackFunnel } from "@/lib/analytics";
import { exportDrinkBackup } from "@/lib/data-backup";
import { PLAY_STORE_URL } from "@/lib/pro-links";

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
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    trackFunnel("pro_view", { surface: "sync_teaser" });
  }, []);

  /** 就地导出：这是迁移的第一步，不把用户支到别的页面去找。 */
  async function handleExport() {
    setExporting(true);
    try {
      const path = await exportDrinkBackup();
      track("backup_export", {
        result: path ? "success" : "canceled",
        surface: "pro_teaser",
      });
      if (path) toast.success(t("pro.migrate.exported"));
    } catch {
      track("backup_export", { result: "failed", surface: "pro_teaser" });
      toast.error(t("settings.data.error"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className={wrapper}>
      <div className="flex items-start gap-3">
        <div className="rounded-full bg-primary/10 p-2 text-primary">
          <Sparkles className="h-4 w-4" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium">{t("pro.migrate.title")}</h4>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {t("pro.migrate.desc")}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              className="min-h-9"
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
              {exporting ? t("settings.data.busy") : t("pro.migrate.export")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="min-h-9"
              onClick={() => {
                trackFunnel("pro_cta_click", {
                  surface: "sync_teaser",
                  channel: "play",
                });
                void openUrl(PLAY_STORE_URL).catch(() => {});
              }}
            >
              {t("pro.cta")}
            </Button>
          </div>

          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
            {t("pro.migrate.keepBoth")}
          </p>

          {onOpenDetails && (
            <button
              type="button"
              onClick={onOpenDetails}
              className="mt-1 flex min-h-9 items-center text-xs font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("pro.intro.open")}
            </button>
          )}
          <p className="mt-1 text-[11px] text-muted-foreground">{t("pro.freeNote")}</p>
        </div>
      </div>
    </div>
  );
}
