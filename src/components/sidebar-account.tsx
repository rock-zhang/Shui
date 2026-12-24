"use client";

/**
 * 侧边栏底部的账号入口。
 *
 * 桌面端不做应用内支付，Pro 权益靠「登录同一 Google 账号」按 uid 解锁，
 * 所以登录不是「备份功能的附属步骤」，而是全局状态。放在侧边栏底部：
 * 永远可见（0 步），未登录时一步拉起授权，已登录时顺带回答「我解锁了没」。
 *
 * 未登录文案不给「登录 / 注册」这类空话——用户点它得有理由，
 * 所以提示行直接写明登录换来什么（换设备解锁 Pro）。
 */
import { useEffect, useRef } from "react";
import Link from "next/link";
import { ChevronRight, Download } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { isProEdition } from "@/lib/edition";
import { trackOnce } from "@/lib/analytics";
import {
  openProDesktop,
  useProDesktopNudge,
} from "@/components/pro-desktop-build";
import { UpdateDot } from "@/components/ui/update-dot";
import { Spinner } from "@/components/ui/spinner";
import { AccountAvatar } from "@/components/ui/account-avatar";
import { useCloudAccount } from "@/hooks/use-cloud-account";
import { useCloudEntitlement } from "@/hooks/use-cloud-entitlement";
import { isProUnlocked } from "@/lib/entitlement";
import { accountDisplayName } from "@/lib/account-display";
import { cn } from "@/lib/utils";

export function SidebarAccount() {
  const { t } = useI18n();
  const {
    ready,
    account,
    providers,
    signInAvailable,
    signInChecked,
    configured,
    busy,
    pendingProvider,
    signIn,
  } = useCloudAccount();
  // 公开仓的 useEntitlement 走 stub 恒返回 free，读不到手机上的买断；
  // 这里改用共享只读 hook，两仓都按 uid 读同一份服务端文档。
  const {
    entitlement,
    loading: entitlementLoading,
    uncertain,
  } = useCloudEntitlement();
  const { showDot } = useProDesktopNudge();

  // 侧栏 Pro 入口曝光：之前只有点击没有曝光，算不出入口级转化率。
  const proViewLogged = useRef(false);
  useEffect(() => {
    if (proViewLogged.current || !ready || !account) return;
    if (entitlementLoading || uncertain) return;
    if (isProUnlocked(entitlement)) return;
    proViewLogged.current = true;
    trackOnce("pro_view:sidebar", "pro_view", {
      surface: "sidebar",
      reason: "account_entry",
      channel: "desktop",
    });
  }, [ready, account, entitlement, entitlementLoading, uncertain]);

  // 没配 Firebase 就没有账号体系，入口不该出现。
  if (!configured) return null;
  // 身份确定前占住高度：Firebase 恢复持久化用户是异步的，
  // 先渲染按钮再跳成邮箱会让每次启动都闪一下。
  if (!ready) return <div className="h-[54px]" aria-hidden="true" />;

  if (!account) {
    // 平台能力还没问出结论，先占位。这里若当成 false，会先闪一句
    // 「当前平台不支持登录」再变成按钮——比空白更难解释。
    if (!signInChecked) return <div className="h-[54px]" aria-hidden="true" />;
    if (!signInAvailable) {
      return (
        <p className="px-2 text-[11px] leading-4 text-muted-foreground">
          {t("account.unavailable")}
        </p>
      );
    }
    return (
      <div>
        <div className="space-y-1.5">
          {providers.map((item, index) => (
            <button
              key={item}
              type="button"
              disabled={busy}
              onClick={() => void signIn(item)}
              className={cn(
                "flex h-8 w-full items-center justify-center rounded-md px-2 text-xs font-medium transition-colors disabled:opacity-50",
                // 上次用过的登录方式排第一并保持实心，其余为描边次按钮。
                index === 0
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : "border border-border hover:bg-accent"
              )}
            >
              {busy && pendingProvider === item ? (
                <>
                  <Spinner className="mr-1.5 h-3 w-3" />
                  {t("settings.data.cloud.working")}
                </>
              ) : (
                t(
                  item === "apple"
                    ? "settings.data.cloud.continueWithApple"
                    : "settings.data.cloud.continueWithGoogle"
                )
              )}
            </button>
          ))}
        </div>
        <p className="mt-1.5 px-1 text-[11px] leading-4 text-muted-foreground">
          {t("account.signInHint")}
        </p>
      </div>
    );
  }

  const unlocked = isProUnlocked(entitlement);
  // 昵称优先、邮箱兜底；uid 对用户无意义，任何界面都不展示。
  const label = accountDisplayName(account);

  return (
    <>
      {/* 点开看的是「我是谁、Pro 解锁没、怎么换账号」，对应独立的
          「账户与 Pro」页；数据与备份页只承载云备份/导入导出，不再作为
          账号入口的落地页（旧版曾链到 /setting/data/，是加入 Pro 页前的遗留）。 */}
      <Link
        href="/setting/pro/?from=sidebar"
        title={label || t("settings.data.account.title")}
        className="flex min-h-[54px] items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-accent"
      >
        <AccountAvatar account={account} className="h-7 w-7 text-[11px]" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs leading-4">
            {label || t("settings.data.account.title")}
          </span>
          <span
            className={cn(
              "block text-[11px] leading-4",
              unlocked || uncertain
                ? "text-muted-foreground"
                : "text-amber-600 dark:text-amber-500",
              // 权益首帧恒为 free，加载完再刷新。占着位置但不可见，
              // 否则每次启动都会先闪一行琥珀色的「Pro 未解锁」。
              // 确认不了时不再藏起来，而是明说「暂时无法确认」——留白
              // 会让用户以为 Pro 功能被删了。
              entitlementLoading && "invisible"
            )}
          >
            {entitlementLoading || uncertain
              ? t("pro.uncertain.status")
              : t(unlocked ? "pro.account.unlocked" : "account.proLocked")}
          </span>
        </span>
        <ChevronRight
          className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </Link>

      {/* 免费包里读到买断时，「已解锁」不能停在字面上：给一条常驻的
          「下载 Pro 桌面版」，从任何页面都能一步到达。点了弹窗「稍后」
          之后红点留在这个入口上——忽略强提醒也丢不了升级路径。 */}
      {!isProEdition && unlocked && (
        <button
          type="button"
          onClick={() => openProDesktop("sidebar")}
          className="relative mt-0.5 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-sky-600 transition-colors hover:bg-accent dark:text-sky-400"
        >
          {showDot && <UpdateDot className="-left-0.5 top-1/2 -translate-y-1/2" />}
          <Download className="h-3 w-3 shrink-0" aria-hidden />
          {t("pro.desktopBuild.cta")}
        </button>
      )}
    </>
  );
}
