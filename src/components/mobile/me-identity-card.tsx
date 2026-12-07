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
 * Pro 包：已登录时把 Pro 权益并进同一张卡（身份在上、权益在下），
 * 未登录时权益行仍单独放在登录卡下方，保持「先登录才能解锁」的路径。
 * 免费包不进这一段——它没有 Pro 代码，升级引导在同步子页里按需展开。
 */
import { UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SignOutButton } from "@/components/sign-out-button";
import { useI18n } from "@/lib/i18n";
import { useCloudAccount } from "@/hooks/use-cloud-account";
import { isProEdition } from "@/lib/edition";
import { ProStatusLine } from "@/components/pro-status";

export function MeIdentityCard({
  onUnlockPro,
}: {
  /** Pro 包里点「立即解锁」打开 Pro 介绍面板。 */
  onUnlockPro?: () => void;
}) {
  const { t } = useI18n();
  const {
    ready,
    slow,
    account,
    provider,
    signInAvailable,
    signInChecked,
    configured,
    busy,
    failed,
    signIn,
  } = useCloudAccount();

  // 没配 Firebase 时没有账号体系（自建 FOSS 包）；不要整块隐藏，下面给出说明。
  // Pro 包仍保留独立的解锁入口，避免配置异常时把入口一起吞掉。
  const proRow = isProEdition ? (
    <ProStatusLine variant="inline" onUnlock={onUnlockPro} />
  ) : null;

  if (!configured) {
    // 自建 FOSS 包可能没有 Firebase 配置。不要整块消失：
    // 至少说明账号服务未接入，本地记录与提醒不受影响；Pro 包仍保留解锁入口。
    return (
      <>
        <section className="mb-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <UserRound className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-5">
                {t("account.notConfigured.title")}
              </p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                {t("account.notConfigured.desc")}
              </p>
            </div>
          </div>
        </section>
        {proRow && <div className="mb-3 px-1">{proRow}</div>}
      </>
    );
  }
  // 身份还在恢复：给一句「处理中」而不是一块纯空白；断网时 3 秒后会降级成
  // 「网络不可用」，不会永远卡在这个占位。
  if (!ready) {
    return (
      <>
        <div
          role="status"
          className="mb-3 flex h-[92px] items-center justify-center rounded-2xl border border-border/70 bg-card shadow-sm"
        >
          <span className="text-xs text-muted-foreground">
            {t("settings.data.cloud.working")}
          </span>
        </div>
        {proRow && <div className="mb-3 px-1">{proRow}</div>}
      </>
    );
  }

  if (!account) {
    // 平台能力还没问出结论时先占位，否则会先闪一句「当前平台不支持登录」。
    if (!signInChecked) {
      return (
        <>
          <div
            className="mb-3 h-[92px] rounded-2xl border border-border/70 bg-card shadow-sm"
            aria-hidden="true"
          />
          {proRow && <div className="mb-3 px-1">{proRow}</div>}
        </>
      );
    }

    return (
      <>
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
                  : signInAvailable
                    ? t("account.signInHint")
                    : t("account.unavailable")}
              </p>
            </div>
          </div>
          {signInAvailable && (
            <Button
              className="mt-3 min-h-10 w-full"
              disabled={busy}
              onClick={() => void signIn()}
            >
              {busy
                ? t("settings.data.cloud.working")
                : t(
                    provider === "apple"
                      ? "settings.data.cloud.continueWithApple"
                      : "settings.data.cloud.continueWithGoogle"
                  )}
            </Button>
          )}
          {failed && (
            <p role="alert" className="mt-2 text-xs leading-5 text-destructive">
              {t(
                provider === "apple"
                  ? "settings.data.cloud.error.apple"
                  : "settings.data.cloud.error.google"
              )}
            </p>
          )}
        </section>
        {proRow && <div className="mb-3 px-1">{proRow}</div>}
      </>
    );
  }

  const email = account.email ?? "";
  const initial = (email[0] ?? "?").toUpperCase();

  return (
    <section className="mb-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-medium text-primary">
          {initial}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium leading-5">
            {email || t("settings.data.account.title")}
          </span>
          {proRow && (
            <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
              {t(
                provider === "apple"
                  ? "account.appleAccount"
                  : "account.googleAccount"
              )}
            </span>
          )}
        </span>
        {/* 退出登录是账户级操作，放在首屏身份卡里：用户一看就知道
            「这是我的账号，退出在这里」，不用再钻到备份二级页。 */}
        <SignOutButton
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted-foreground"
        />
      </div>
      {proRow && (
        <>
          <div className="my-3 h-px bg-border/70" aria-hidden="true" />
          {proRow}
        </>
      )}
    </section>
  );
}
