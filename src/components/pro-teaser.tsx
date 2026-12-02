"use client";

/**
 * 免费构建里的「Shui Pro」引导卡。
 *
 * 免费包与 Play 版是**两个独立应用**（com.shui.app.foss / com.shui.app），
 * 包名不同，装上去是并存的两个图标，数据不会自动带过去。原来的实现只有
 * 一个「在 Google Play 查看」按钮，用户点完装上一个空应用，回头才发现
 * 几十天的记录还留在旧包里——这是这个卡片最需要修的地方。
 *
 * 所以这里不只是「换个按钮」，而是把迁移路径写明：
 *   1. 先导出备份（就地可执行，不跳页）。
 *   2. 再去商店装 Pro 版。
 *   3. 装好后在 Pro 版的「数据」里导入。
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
import { PRO_STORE_URL } from "@/lib/pro-links";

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
        result: path ? "success" : "cancel",
        surface: "pro_teaser",
      });
      if (path) toast.success(t("pro.migrate.exported"));
    } catch {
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
              onClick={() => {
                trackFunnel("pro_cta_click", {
                  surface: "sync_teaser",
                  channel: "play",
                });
                void openUrl(PRO_STORE_URL).catch(() => {});
              }}
            >
              {t("pro.cta")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="min-h-9"
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
              {exporting ? t("settings.data.busy") : t("pro.migrate.export")}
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
