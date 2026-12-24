"use client";

/**
 * Pro 包专属的权益状态行。
 *
 * 免费包不进这里——它的 Pro 引导在同步子页与 ProIntroSheet 里，语义是
 * 「去商店买」，不在「我的」首屏占位。
 * Pro 包的用户手里已经是这个包，任何「去 Google Play 获取」都指向他自己
 * 所在的商店页，所以未解锁时只能给应用内购买入口；这里只把它摆到首屏，
 * 不再重复一张和免费版一模一样的广告卡。
 *
 * 四态：权益读取中不渲染（避免先把已购用户标成未解锁）、确认不了时只写
 * 「暂时无法确认」并给重试、已购一行灰字（首屏可点，回看权益）、未购一条
 * 琥珀竖线加解锁入口。
 */
import Link from "next/link";
import { Check, ChevronRight, Sparkles } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { isProEdition } from "@/lib/edition";
import { isProUnlocked } from "@/lib/entitlement";
import { useEntitlement } from "@/hooks/use-entitlement";
import { useBillingPrice } from "@/hooks/use-billing-price";
import { Button } from "@/components/ui/button";
import { ProUncertainHint } from "@/components/pro-uncertain";
import { cn } from "@/lib/utils";

export function ProStatusLine(props: {
  /**
   * `inline` 用于合并进「我的」页身份卡：没有外边距和左侧竖线，
   * 只保留一行权益文案 + 解锁按钮。
   */
  variant?: "desktop" | "mobile" | "inline";
  /** 移动端没有 /setting/pro 路由，传回调打开 Pro 介绍与内购。 */
  onUnlock?: () => void;
}) {
  // 免费包不展示，也不订阅权益：那套引导在同步子页与 ProIntroSheet 里。
  // 判断放在外层，避免免费包白白跑一次 useEntitlement。
  if (!isProEdition) return null;
  return <ProStatus {...props} />;
}

/**
 * 只有非首屏的 `mobile` 变体才拼价格：那时用户已经在看 Pro 引导，
 * 价格是决策信息。首屏（`inline`）只写「解锁」，避免把账号区变成广告位，
 * 也避免 Billing 未就绪时首屏文案抖动。
 */
function PricedUnlockText() {
  const { t } = useI18n();
  const price = useBillingPrice();
  return (
    <>{price ? t("pro.status.unlockWithPrice", { price }) : t("pro.status.unlock")}</>
  );
}

function ProStatus({
  variant = "desktop",
  onUnlock,
}: {
  variant?: "desktop" | "mobile" | "inline";
  onUnlock?: () => void;
}) {
  const { t } = useI18n();
  const { entitlement, loading, uncertain, refresh } = useEntitlement();
  const isInline = variant === "inline";

  // 首帧恒为 free，加载完才刷新。这里不能先按「未解锁」渲染，
  // 否则网络慢时已购买的用户会看到一瞬间的「未解锁」。
  if (loading) {
    return (
      <div
        className={cn(
          isInline
            ? "h-6"
            : variant === "mobile"
              ? "mb-3 h-[38px]"
              : "mb-4 h-[34px]"
        )}
        aria-hidden="true"
      />
    );
  }

  // 超时仍拿不到权益：说「确认不了」，并给一次重试。
  // 不能落回「未解锁」——确认不了 ≠ 没买。
  if (uncertain) {
    return (
      <ProUncertainHint
        onRetry={refresh}
        className={cn(
          isInline ? "" : variant === "mobile" ? "mb-3 px-1" : "mb-4"
        )}
      />
    );
  }

  if (isProUnlocked(entitlement)) {
    if (isInline) {
      // 解锁后「我的」页会失去所有 Pro 入口，用户想回看权益（或找恢复购买）
      // 只能自己翻商店页。这一行本身做成入口：点开同一张 Pro 面板看对比表。
      if (onUnlock) {
        return (
          <button
            type="button"
            onClick={onUnlock}
            className="-my-1 flex w-full items-center gap-1.5 py-1 text-left text-xs leading-5 text-muted-foreground transition-colors active:text-foreground"
          >
            <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              {t("pro.status.unlocked")}
            </span>
            <ChevronRight
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70"
              aria-hidden
            />
          </button>
        );
      }
      return (
        <p className="flex items-center gap-1.5 text-xs leading-5 text-muted-foreground">
          <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
          {t("pro.status.unlocked")}
        </p>
      );
    }
    return (
      <p
        className={cn(
          "text-xs leading-5 text-muted-foreground",
          variant === "mobile" ? "mb-3 px-1" : "mb-4"
        )}
      >
        {t("pro.status.unlocked")}
      </p>
    );
  }

  // 身份卡内的一行式：权益文案在左，解锁按钮在右；窄屏允许换行。
  if (isInline) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-xs leading-5">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
          <span className="truncate">{t("pro.status.locked")}</span>
        </p>
        <Button
          size="sm"
          className="h-7 px-2.5 text-xs"
          onClick={onUnlock}
        >
          {t("pro.status.unlock")}
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    );
  }

  const action =
    variant === "mobile" ? (
      <button
        type="button"
        onClick={onUnlock}
        className="mt-0.5 flex min-h-6 items-center gap-0.5 text-xs font-medium text-primary"
      >
        <PricedUnlockText />
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    ) : (
      <Link
        href="/setting/pro/?from=pro_status"
        className="mt-0.5 flex min-h-6 items-center gap-0.5 text-xs font-medium text-primary hover:underline"
      >
        {t("pro.upgrade")}
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    );

  return (
    <div
      className={cn(
        "border-l-2 border-amber-500 py-0.5 pl-3",
        variant === "mobile" ? "mb-3" : "mb-4"
      )}
    >
      <p className="text-sm font-medium leading-5">{t("pro.status.locked")}</p>
      {action}
    </div>
  );
}
