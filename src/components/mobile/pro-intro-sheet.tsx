"use client";

/**
 * 手机端 Pro 介绍面板。
 *
 * 桌面端有独立的 /setting/pro 页面承载完整介绍，移动端没有侧栏、
 * 也没有这个路由，所以把同一套内容做成全屏面板，从「升级 Pro」卡片进入。
 * 对比表在窄屏上不能用三列表格，改成逐行堆叠：一行一个问题，下面两行
 * 分别是免费版和 Pro 的答案。
 */
import { ArrowLeft, Check, Minus, Sparkles } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useSlideIn } from "@/hooks/use-slide-in";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { hasProCode } from "@/lib/edition";
import { PRO_COMPARE_ROWS, proCompareKey } from "@/lib/pro-copy";
import { PRO_STORE_URL } from "@/lib/pro-links";
import { proModule } from "@/pro";
import { MobileSection } from "./ui";

const FEATURES: Array<{ title: MessageKey; desc: MessageKey }> = [
  { title: "pro.feature.sync.title", desc: "pro.feature.sync.desc" },
  { title: "pro.feature.devices.title", desc: "pro.feature.devices.desc" },
  { title: "pro.feature.reminder.title", desc: "pro.feature.reminder.desc" },
];

export function ProIntroSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const PurchaseCard = proModule.PurchaseCard;
  const { mounted, style, handleTransitionEnd } = useSlideIn(open);

  // 面板铺满全屏，必须吃掉 Android 返回键，否则一次返回就退回桌面。
  // 挂 mounted 而不是 open，让哨兵在退场动画结束后才回收。
  useBackToClose(mounted, onClose);

  if (!mounted) return null;

  return (
    <div
      className="mobile-root fixed inset-0 z-50 flex flex-col bg-background shadow-[0_0_48px_rgba(0,0,0,0.12)]"
      style={style}
      onTransitionEnd={handleTransitionEnd}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 pb-2 pt-1.5">
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0"
          aria-label={t("pro.back")}
          onClick={onClose}
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold">
          {t("pro.title")}
        </h1>
      </header>

      <div className="mobile-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3">
        <div className="mb-3 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 p-4 dark:from-blue-950/40 dark:to-indigo-950/30">
          <div className="mb-2 flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold">{t("pro.tagline")}</span>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {t("pro.subtitle")}
          </p>
        </div>

        {PurchaseCard && (
          <div className="mb-3">
            <PurchaseCard variant="mobile" />
          </div>
        )}

        <MobileSection>
          {FEATURES.map((feature) => (
            <div
              key={feature.title}
              className="border-b border-border/50 py-2.5 last:border-0"
            >
              <p className="text-sm font-medium">{t(feature.title)}</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                {t(feature.desc)}
              </p>
            </div>
          ))}
        </MobileSection>

        <MobileSection
          title={t("pro.compare.title")}
          description={t("pro.compare.note")}
        >
          <div className="space-y-3">
            {PRO_COMPARE_ROWS.map((row) => (
              <div
                key={row}
                className="rounded-xl border border-border/60 bg-muted/20 p-3"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  {t(proCompareKey(row, "label"))}
                </p>
                <div className="mt-2 flex items-start gap-1.5">
                  <Minus
                    className="mt-0.5 h-3 w-3 shrink-0 opacity-50"
                    aria-hidden
                  />
                  <p className="min-w-0 text-xs leading-5 text-muted-foreground">
                    <span className="font-medium">{t("pro.compare.free")}</span>
                    {" · "}
                    {t(proCompareKey(row, "free"))}
                  </p>
                </div>
                <div className="mt-1 flex items-start gap-1.5">
                  <Check
                    className="mt-0.5 h-3 w-3 shrink-0 text-primary"
                    aria-hidden
                  />
                  <p className="min-w-0 text-xs leading-5 text-foreground">
                    <span className="font-medium text-primary">
                      {t("pro.compare.pro")}
                    </span>
                    {" · "}
                    {t(proCompareKey(row, "pro"))}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
            {t("pro.compare.keepLocal")}
          </p>
        </MobileSection>

        {/* 只有免费包需要「去商店」：Pro 包里上方 PurchaseCard 已是完整购买
            链路（含「已拥有」与恢复购买），再放一个商店按钮会跳回同一个页。
            免费包与 Play 版是两个独立应用，这里必须把「并存 + 先导出」写出来，
            否则用户装完 Play 版会发现旧记录不在。 */}
        {!hasProCode && (
          <div className="mb-3 rounded-xl border bg-card p-3">
            <p className="text-xs leading-5">{t("pro.migrate.desc")}</p>
            <Button
              className="mt-2 min-h-11 w-full"
              onClick={() => void openUrl(PRO_STORE_URL).catch(() => {})}
            >
              {t("pro.cta")}
            </Button>
            <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
              {t("pro.migrate.keepBoth")}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {t("pro.freeNote")}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
