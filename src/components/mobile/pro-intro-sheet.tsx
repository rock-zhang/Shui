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
import { ProRelayArt } from "@/components/pro-relay-art";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useSlideIn } from "@/hooks/use-slide-in";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { hasProCode } from "@/lib/edition";
import {
  proCompareKey,
  type ProCompareRow,
} from "@/lib/pro-copy";
import { PLAY_STORE_URL } from "@/lib/pro-links";
import { proModule } from "@/pro";
import { MobileSection } from "./ui";

/** Pro 专属能力置顶，其余按统计分组；免费已有的配对在表下注明。 */
const COMPARE_GROUPS: Array<{
  key: MessageKey;
  rows: ProCompareRow[];
  highlight?: boolean;
}> = [
  {
    key: "pro.compare.group.pro",
    rows: ["ring", "takeover", "records", "settings"],
    highlight: true,
  },
  {
    key: "pro.compare.group.stats",
    rows: ["heatmap", "export"],
  },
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
  // 挂 mounted 而不是 open，退场动画结束后才注销返回键接管。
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
        <div className="mb-3 rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-sky-500/5 to-indigo-500/10 p-4 dark:border-sky-400/25 dark:from-sky-400/10 dark:to-indigo-400/10">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/25 bg-background/70 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            <Sparkles className="h-3 w-3 text-sky-500" aria-hidden />
            {t("pro.buy.once")}
          </span>
          <ProRelayArt className="mt-2 h-24" />
          <p className="mt-2 text-sm font-semibold">{t("pro.tagline")}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {t("pro.subtitle")}
          </p>
        </div>

        {PurchaseCard && (
          <div className="mb-3">
            <PurchaseCard variant="mobile" />
          </div>
        )}

        <MobileSection
          title={t("pro.compare.title")}
          description={t("pro.compare.note")}
        >
          {COMPARE_GROUPS.map((group) => (
            <div key={group.key} className="mb-3 last:mb-0">
              {group.highlight ? (
                <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 px-2.5 py-0.5 text-[11px] font-medium text-white">
                  <Sparkles className="h-3 w-3" aria-hidden />
                  {t(group.key)}
                </p>
              ) : (
                <p className="mb-2 text-[11px] font-medium text-muted-foreground">
                  {t(group.key)}
                </p>
              )}
              <div className="space-y-2">
                {group.rows.map((row) => (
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
                        <span className="font-medium">
                          {t("pro.compare.free")}
                        </span>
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
            </div>
          ))}
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-5 text-muted-foreground">
            <Check
              className="mt-1 h-3 w-3 shrink-0 text-primary"
              aria-hidden
            />
            <span>{t("pro.compare.freeIncludes")}</span>
          </p>
          <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
            {t("pro.compare.keepLocal")}
          </p>
        </MobileSection>

        {/* 只有免费包需要「去商店」：Pro 包里上方 PurchaseCard 已是完整购买
            链路（含「已拥有」与恢复购买），再放一个商店按钮会跳回同一个页。
            免费包与 Play 版是两个独立安装包，可同时保留；数据不会自动迁移，
            需要先在「我的 → 数据备份」导出，安装 Play 版后再导入。 */}
        {!hasProCode && (
          <div className="mb-3 rounded-xl border bg-card p-3">
            <p className="text-xs leading-5">{t("pro.migrate.desc")}</p>
            <Button
              className="mt-2 min-h-11 w-full"
              onClick={() => void openUrl(PLAY_STORE_URL).catch(() => {})}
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
