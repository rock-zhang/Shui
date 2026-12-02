"use client";

/**
 * 「我的」页顶部的身份卡。
 *
 * 移动端原先把登录藏在「云备份」卡片里——用户要给人解释清楚「为什么备份要
 * 登录」才能用上 Pro 权益。把身份提到第一屏：未登录时它是唯一的行动点，
 * 已登录时它回答「我现在是谁、Pro 解锁了没」。
 *
 * 这张卡只负责「状态」，不做导航：进「账号与同步」统一走下面的入口行，
 * 免得同一件事在首屏有两个入口。
 *
 * 这里刻意**不显示 Pro 权益**。免费包没有 Pro 代码也没有内购，权益恒为
 * free，「Pro 未解锁」会变成一句永远解不开的话；Pro 包的权益由下方
 * ProStatusLine 单独表达，放在这里会重复。两端都不该出现，所以整条删掉。
 */
import { UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { useCloudAccount } from "@/hooks/use-cloud-account";

export function MeIdentityCard() {
  const { t } = useI18n();
  const {
    ready,
    slow,
    account,
    googleAvailable,
    googleChecked,
    configured,
    busy,
    failed,
    signIn,
  } = useCloudAccount();

  // 没配 Firebase 就没有账号体系（FOSS 版），这块不该占版面。
  if (!configured) return null;
  // 身份还在恢复：给一句「处理中」而不是一块纯空白；断网时 3 秒后会降级成
  // 「网络不可用」，不会永远卡在这个占位。
  if (!ready) {
    return (
      <div
        role="status"
        className="mb-3 flex h-[92px] items-center justify-center rounded-2xl border border-border/70 bg-card shadow-sm"
      >
        <span className="text-xs text-muted-foreground">
          {t("settings.data.cloud.working")}
        </span>
      </div>
    );
  }

  if (!account) {
    // 平台能力还没问出结论时先占位，否则会先闪一句「当前平台不支持登录」。
    if (!googleChecked) {
      return <div className="mb-3 h-[92px] rounded-2xl border border-border/70 bg-card shadow-sm" aria-hidden="true" />;
    }

    return (
      <section className="mb-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <UserRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium leading-5">{t("account.notSignedIn")}</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {slow
                ? t("settings.data.cloud.error.network")
                : googleAvailable
                  ? t("account.signInHint")
                  : t("account.unavailable")}
            </p>
          </div>
        </div>
        {googleAvailable && (
          <Button
            className="mt-3 min-h-10 w-full"
            disabled={busy}
            onClick={() => void signIn()}
          >
            {busy
              ? t("settings.data.cloud.working")
              : t("settings.data.cloud.continueWithGoogle")}
          </Button>
        )}
        {failed && (
          <p role="alert" className="mt-2 text-xs leading-5 text-destructive">
            {t("settings.data.cloud.error.google")}
          </p>
        )}
      </section>
    );
  }

  const email = account.email ?? "";
  const initial = (email[0] ?? "?").toUpperCase();

  return (
    <section className="mb-3 flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-medium text-primary">
        {initial}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium leading-5">
          {email || t("settings.data.account.title")}
        </span>
      </span>
    </section>
  );
}
