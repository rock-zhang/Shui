"use client";

import { useEffect, useRef, useState } from "react";
import { durationBucket, track, trackFunnel } from "@/lib/analytics";

/**
 * 免费桌面版的「升级 Pro」介绍页。
 *
 * Pro 只在 Android 版（Google Play）买断；桌面端不收费，登录同一 Google
 * 账号即按 uid 解锁。这里先讲清接力场景，再展示权益状态与完整差异。
 */
import {
  ArrowUpRight,
  Check,
  Download,
  KeyRound,
  Minus,
  RefreshCw,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ProRelayArt } from "@/components/pro-relay-art";
import { ProUncertainHint } from "@/components/pro-uncertain";
import { SignOutButton } from "@/components/sign-out-button";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { isProEdition } from "@/lib/edition";
import { isProUnlocked } from "@/lib/entitlement";
import {
  proCompareKey,
  type ProCompareRow,
} from "@/lib/pro-copy";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/pro-links";
import { openProDesktop } from "@/components/pro-desktop-build";
import { useEntitlement } from "@/hooks/use-entitlement";
import { useCloudEntitlement } from "@/hooks/use-cloud-entitlement";
import { useCloudAccount } from "@/hooks/use-cloud-account";
import { accountDisplayName } from "@/lib/account-display";
import { cn } from "@/lib/utils";

/**
 * Pro 专属能力置顶，其余按统计分组；免费版已有的配对与今日同步在表下注明。
 */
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

/**
 * 当前页面读取的权益来源。
 *
 * Pro 构建走 `proModule`（带本地缓存 / 离线兜底）；免费构建的 stub 恒返回
 * free，读不到手机上按 uid 写入的买断，会出现侧栏显示「Pro 已解锁」而这里
 * 显示「未检测到 Pro 购买」的割裂。免费构建改读共享只读 hook（直读同一份
 * 服务端文档），与侧边栏、Pro 桌面版下载引导保持同一口径。
 */
function usePageEntitlement() {
  const pro = useEntitlement();
  const cloud = useCloudEntitlement();
  if (isProEdition) {
    return {
      entitlement: pro.entitlement,
      loading: pro.loading,
      uncertain: pro.uncertain,
      refresh: pro.refresh,
    };
  }
  return {
    entitlement: cloud.entitlement,
    loading: cloud.loading,
    uncertain: cloud.uncertain,
    refresh: cloud.refresh,
  };
}

export default function ProPage() {
  const { t } = useI18n();
  const { entitlement, loading: entitlementLoading } = usePageEntitlement();
  // 已购但装的是免费包：CTA 改成「下载 Pro 桌面版」，避免引导重复购买。
  const unlocked = isProUnlocked(entitlement);

  const viewLogged = useRef(false);
  const openedAtRef = useRef(0);
  useEffect(() => {
    // 等权益落定再报：否则 pro_status 永远是 unknown，无法按是否已购拆转化。
    if (entitlementLoading || viewLogged.current) return;
    viewLogged.current = true;
    openedAtRef.current = Date.now();
    // 进入来源由各入口链接的 ?from= 传入（侧栏 / 统计锁 / 同步 gate 等）。
    let entry = "pro_page";
    try {
      const from = new URLSearchParams(window.location.search).get("from") ?? "";
      if (/^[a-z_]{1,24}$/.test(from)) entry = from;
    } catch {
      // 读不到查询参数时退回默认入口。
    }
    trackFunnel("pro_view", { surface: "pro_page", reason: entry });
    trackFunnel("pro_compare_view", { surface: "pro_page", reason: entry });
  }, [entitlementLoading]);
  useEffect(() => {
    return () => {
      if (!openedAtRef.current) return;
      track("pro_paywall_dismiss", {
        surface: "pro_page",
        reason: "leave",
        duration_bucket: durationBucket(Date.now() - openedAtRef.current),
      });
    };
  }, []);

  const openStore = () => {
    trackFunnel("pro_cta_click", { surface: "pro_page", channel: "play" });
    void openUrl(PLAY_STORE_URL).catch(() => {});
  };

  const buyOrDownload = (className = "mt-4") => (
    <Button
      className={className}
      onClick={unlocked ? () => openProDesktop("pro_page") : openStore}
    >
      {unlocked ? t("pro.desktopBuild.cta") : t("pro.cta")}
      {unlocked ? (
        <Download className="ml-1 h-4 w-4" aria-hidden />
      ) : (
        <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden />
      )}
    </Button>
  );

  return (
    <div className="max-w-2xl">
      <section className="rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-sky-500/5 to-indigo-500/10 p-6 dark:border-sky-400/25 dark:from-sky-400/10 dark:to-indigo-400/10">
        <div className="flex items-center gap-6">
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/25 bg-background/70 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Sparkles className="h-3 w-3 text-sky-500" aria-hidden />
              {t("pro.buy.once")}
            </span>
            <h2 className="mt-3 text-xl font-semibold tracking-tight">
              {t("pro.title")}
            </h2>
            <p className="mt-1 text-sm font-medium">{t("pro.tagline")}</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {t("pro.subtitle")}
            </p>
            {/* Pro 包里用户已经拥有这个构建，商店按钮只会跳回自己的应用页。 */}
            {!isProEdition && buyOrDownload()}
          </div>
          <div className="hidden w-44 shrink-0 sm:block">
            <ProRelayArt />
          </div>
        </div>
      </section>

      <ProAccountStatus />

      <div className="mt-8">
        <h4 className="text-sm font-medium">{t("pro.compare.title")}</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("pro.compare.note")}
        </p>
        <div className="mt-3 overflow-hidden rounded-lg border">
          <table className="w-full table-fixed border-collapse text-xs">
            <colgroup>
              <col className="w-[34%]" />
              <col className="w-[27%]" />
              <col className="w-[39%]" />
            </colgroup>
            <thead>
              <tr className="bg-muted/50">
                <th className="p-2.5 text-left font-medium break-words text-muted-foreground">
                  <span className="sr-only">{t("pro.compare.title")}</span>
                </th>
                <th className="p-2.5 text-left font-medium break-words text-muted-foreground">
                  {t("pro.compare.free")}
                </th>
                <th className="p-2.5 text-left font-medium break-words text-primary">
                  {t("pro.compare.pro")}
                </th>
              </tr>
            </thead>
            {COMPARE_GROUPS.map((group) => (
              <tbody key={group.key} className="divide-y">
                <tr>
                  <th
                    colSpan={3}
                    scope="colgroup"
                    className={cn(
                      "border-t p-2 text-left text-[11px] font-medium text-muted-foreground",
                      group.highlight ? "bg-transparent pt-3" : "bg-muted/40"
                    )}
                  >
                    {group.highlight ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 px-2.5 py-0.5 text-[11px] font-medium text-white">
                        <Sparkles className="h-3 w-3" aria-hidden />
                        {t(group.key)}
                      </span>
                    ) : (
                      t(group.key)
                    )}
                  </th>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row} className="align-top">
                    <th
                      scope="row"
                      className="p-2.5 text-left font-normal break-words text-muted-foreground"
                    >
                      {t(proCompareKey(row, "label"))}
                    </th>
                    <td className="p-2.5 break-words text-muted-foreground">
                      <span className="flex items-start gap-1.5">
                        <Minus
                          className="mt-0.5 h-3 w-3 shrink-0 opacity-50"
                          aria-hidden
                        />
                        <span className="min-w-0">
                          {t(proCompareKey(row, "free"))}
                        </span>
                      </span>
                    </td>
                    <td className="bg-primary/[0.04] p-2.5 break-words text-foreground">
                      <span className="flex items-start gap-1.5">
                        <Check
                          className="mt-0.5 h-3 w-3 shrink-0 text-primary"
                          aria-hidden
                        />
                        <span className="min-w-0">
                          {t(proCompareKey(row, "pro"))}
                        </span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-4 text-muted-foreground">
          <Check className="mt-0.5 h-3 w-3 shrink-0 text-primary" aria-hidden />
          <span>{t("pro.compare.freeIncludes")}</span>
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {t("pro.compare.keepLocal")}
        </p>
      </div>

      <div className="mt-8 flex flex-col gap-3 rounded-xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 to-indigo-500/10 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-sky-400/25 dark:from-sky-400/10 dark:to-indigo-400/10">
        <div className="min-w-0">
          <p className="text-sm font-medium">{t("pro.purchase.title")}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {t("pro.availability")}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {t("pro.freeNote")}
          </p>
        </div>
        {!isProEdition && buyOrDownload("shrink-0")}
      </div>
    </div>
  );
}

/**
 * 桌面端的账号与买断状态。
 *
 * 桌面不做应用内支付：这里只展示是否已通过同一 Google 账号读到 Play 买断。
 * 未登录时当场给登录按钮——这张卡片先说「你还没解锁」，就必须同时给出
 * 「怎么解锁」，让用户自己去别的页面找登录入口是断链。
 */
function ProAccountStatus() {
  const { t } = useI18n();
  const { entitlement, loading, uncertain, refresh } = usePageEntitlement();
  const {
    account,
    configured,
    providers,
    signInAvailable,
    busy,
    pendingProvider,
    signIn,
    signOut,
  } = useCloudAccount();
  const [checking, setChecking] = useState(false);

  // 权益首帧未知：整块不渲染，避免把已购用户标成「未购买」。
  if (loading) return null;

  // 确认不了：保留卡片外形写清状态并给重试。整块消失会让用户
  // 以为 Pro 入口被删了，比空白更糟。
  if (uncertain) {
    return (
      <div className="mt-3 rounded-xl border bg-card px-4 py-3">
        <ProUncertainHint onRetry={refresh} />
      </div>
    );
  }

  const unlocked = isProUnlocked(entitlement);

  // 桌面端装不了手机版，给 Android / iOS 两条入口让用户自己选。
  // 不按登录渠道推断手机系统：Apple 登录也可能配 Android 手机，送错商店
  // 等于把人带到装不了的应用页。
  const openMobileStore = (os: "android" | "ios") => {
    const url = os === "ios" ? APP_STORE_URL : PLAY_STORE_URL;
    if (!url) return;
    trackFunnel("pro_cta_click", {
      surface: "pro_page",
      channel: os === "ios" ? "appstore" : "play",
    });
    void openUrl(url).catch(() => {});
  };

  // 权益读取是异步的，给一次可见的反馈，否则点完像没反应。
  const recheck = () => {
    setChecking(true);
    refresh();
    window.setTimeout(() => setChecking(false), 900);
  };

  return (
    <div className="mt-3 rounded-xl border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          {unlocked ? (
            <Check className="h-4 w-4 text-primary" aria-hidden />
          ) : (
            <KeyRound className="h-4 w-4 text-primary" aria-hidden />
          )}
          {t(
            unlocked
              ? "pro.account.unlocked"
              : account
                ? "pro.account.noPurchase"
                : "account.notSignedIn"
          )}
        </p>
        {account && accountDisplayName(account) && (
          <p className="break-all text-xs text-muted-foreground">
            {t("settings.data.cloud.signedInAs", {
              email: accountDisplayName(account),
            })}
          </p>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {/* 未登录：唯一的动作是登录，登录后同一张卡会自动变成已解锁。 */}
          {!account && configured && signInAvailable && (
            <>
              {providers.map((item, index) => (
                <Button
                  key={item}
                  size="sm"
                  variant={index === 0 ? "default" : "outline"}
                  disabled={busy}
                  onClick={() => void signIn(item)}
                >
                  {busy && pendingProvider === item ? (
                    <>
                      <Spinner />
                      {t("settings.data.cloud.working")}
                    </>
                  ) : (
                    t(
                      item === "apple"
                        ? "settings.data.cloud.continueWithApple"
                        : "settings.data.cloud.continueWithGoogle"
                    )
                  )}
                </Button>
              ))}
            </>
          )}
          {/* 已登录但没有权益：给「重新检查」和「换账号」两条路。 */}
          {account && !unlocked && (
            <>
              <Button
                size="sm"
                className="h-8"
                disabled={checking}
                onClick={recheck}
              >
                <RefreshCw
                  className={cn("mr-1 h-3.5 w-3.5", checking && "animate-spin")}
                  aria-hidden
                />
                {t("pro.account.recheck")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8"
                disabled={busy}
                onClick={() => void signOut()}
              >
                {t("pro.account.switch")}
              </Button>
            </>
          )}
          {/* 已解锁后侧边栏账号卡会落到这一页，账号管理不能只剩「已解锁」：
              保留带确认弹窗的退出登录，退出/换账号不用再去数据与备份页找。 */}
          {account && unlocked && (
            <SignOutButton
              variant="outline"
              size="sm"
              className="h-8"
              disabled={busy}
            />
          )}
        </div>
      </div>

      {/* 已登录但没买到：直接写清「在哪买、买完这里怎么生效」，避免用户
          在桌面端找不到购买入口而以为 Pro 无法使用。 */}
      {account && !unlocked && (
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          {t("pro.account.locked")}
        </p>
      )}

      {/* 桌面买不到 Pro，把「去哪买」说清楚，避免用户在这一页反复找按钮。 */}
      {!unlocked && (
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          {t("pro.account.desktopHint")}
        </p>
      )}

      {/* 已解锁的用户也可能还没装手机端；这一条始终显示。两个商店都列出来
          让用户按自己手机选，不按登录渠道猜（Apple 登录也可能配 Android）。 */}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Smartphone className="h-3.5 w-3.5" aria-hidden />
          {t("pro.account.installMobile")}
        </span>
        <button
          type="button"
          onClick={() => openMobileStore("android")}
          className="text-sky-600 hover:underline dark:text-sky-400"
        >
          {t("desktop.phoneHandoff.playCta")}
        </button>
        {APP_STORE_URL ? (
          <button
            type="button"
            onClick={() => openMobileStore("ios")}
            className="text-sky-600 hover:underline dark:text-sky-400"
          >
            {t("desktop.phoneHandoff.appStoreCta")}
          </button>
        ) : (
          <span className="text-muted-foreground">
            {t("desktop.phoneHandoff.iosPending")}
          </span>
        )}
      </div>

      {/* 已买断却还在免费包里跑：钱已经花了，必须明确给出「换 Pro 桌面版」
          这一步，否则用户会以为买了个寂寞。 */}
      {unlocked && !isProEdition && (
        <div className="mt-3 rounded-lg border border-sky-500/30 bg-sky-500/10 p-3">
          <p className="text-sm font-medium">{t("pro.desktopBuild.title")}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {t("pro.desktopBuild.desc")}
          </p>
          <Button
            size="sm"
            className="mt-3"
            onClick={() => openProDesktop("pro_page")}
          >
            <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
            {t("pro.desktopBuild.cta")}
          </Button>
        </div>
      )}
    </div>
  );
}
