"use client";

/**
 * 权益「确认不了」时的唯一提示。
 *
 * 后台读不到 `entitlements/{uid}`（国内直连 Firestore 不通、本地缓存 uid 对不上）
 * 时，既不能当成已购，也不能当成未购——两者都会撒谎。这里只陈述事实
 * 「暂时无法确认」，并给一次重试，把决定权交回用户。
 *
 * 故意不带「未解锁 / 去购买」字样：那会把网络问题误报成没买过。
 */
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function ProUncertainHint({
  onRetry,
  className,
}: {
  /** 传了才显示重试；嵌在链接里的场景（侧边栏）不传。 */
  onRetry?: () => void;
  className?: string;
}) {
  const { t } = useI18n();

  return (
    <span className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", className)}>
      <span className="text-xs leading-5 text-muted-foreground">
        {t("pro.uncertain.status")}
      </span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="text-xs font-medium text-primary underline-offset-2 hover:underline"
        >
          {t("pro.uncertain.retry")}
        </button>
      )}
    </span>
  );
}
