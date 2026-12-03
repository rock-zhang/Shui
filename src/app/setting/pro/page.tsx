"use client";

import { useEffect, useState } from "react";
import { trackFunnel } from "@/lib/analytics";

/**
 * 免费桌面版的「升级 Pro」介绍页。
 *
 * Pro 只在 Android 版（Google Play）买断；桌面端不收费，登录同一 Google
 * 账号即按 uid 解锁。这里说明能力与获取方式，主按钮跳商店。
 */
import {
  ArrowUpRight,
  BellRing,
  Check,
  KeyRound,
  Minus,
  MonitorSmartphone,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { ProUncertainHint } from "@/components/pro-uncertain";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { isProEdition } from "@/lib/edition";
import { isProUnlocked } from "@/lib/entitlement";
import { PRO_COMPARE_ROWS, proCompareKey } from "@/lib/pro-copy";
import { PRO_STORE_URL } from "@/lib/pro-links";
import { useEntitlement } from "@/hooks/use-entitlement";
import { useCloudAccount } from "@/hooks/use-cloud-account";
import { cn } from "@/lib/utils";

const FEATURES: Array<{
  icon: typeof Sparkles;
  title: MessageKey;
  description: MessageKey;
}> = [
  {
    icon: BellRing,
    title: "pro.feature.devices.title",
    description: "pro.feature.devices.desc",
  },
  {
    icon: MonitorSmartphone,
    title: "pro.feature.sync.title",
    description: "pro.feature.sync.desc",
  },
  {
    icon: KeyRound,
    title: "pro.feature.reminder.title",
    description: "pro.feature.reminder.desc",
  },
];

/** 对比表行序：按「用户一天里的疑问」排，从记录到提醒再到换设备。 */
// 桌面端统计能力（热力图 / 导出）已免费开放，对比表只保留同步相关行，
// 避免用户以为这些桌面功能还需要付费。
const COMPARE_ROWS = PRO_COMPARE_ROWS.filter(
  (row) => row !== "heatmap" && row !== "export"
);

export default function ProPage() {
  const { t } = useI18n();

  useEffect(() => {
    trackFunnel("pro_view", { surface: "pro_page" });
  }, []);

  return (
    <div className="max-w-2xl">
      <div className="flex items-center gap-2">
        <Sparkles className="h-5 w-5 text-primary" aria-hidden />
        <h3 className="text-lg font-medium">{t("pro.title")}</h3>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{t("pro.tagline")}</p>
      <p className="mt-1 text-xs text-muted-foreground">{t("pro.subtitle")}</p>

      <ProAccountStatus />

      <ul className="mt-6 space-y-5">
        {FEATURES.map((feature) => (
          <li key={feature.title} className="flex items-start gap-3">
            <div className="rounded-full bg-primary/10 p-2 text-primary">
              <feature.icon className="h-4 w-4" aria-hidden />
            </div>
            <div>
              <p className="text-sm font-medium">{t(feature.title)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t(feature.description)}
              </p>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-8">
        <h4 className="text-sm font-medium">{t("pro.compare.title")}</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("pro.compare.note")}
        </p>
        <div className="mt-3 overflow-hidden rounded-lg border">
          <table className="w-full table-fixed text-xs">
            <thead>
              <tr className="bg-muted/50">
                <th className="p-2.5 text-left font-medium break-words text-muted-foreground">
                  <span className="sr-only">{t("pro.compare.title")}</span>
                </th>
                <th className="w-[27%] p-2.5 text-left font-medium break-words text-muted-foreground">
                  {t("pro.compare.free")}
                </th>
                <th className="w-[33%] p-2.5 text-left font-medium break-words text-primary">
                  {t("pro.compare.pro")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {COMPARE_ROWS.map((row) => (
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
                      <span className="min-w-0">{t(proCompareKey(row, "free"))}</span>
                    </span>
                  </td>
                  <td className="bg-primary/[0.04] p-2.5 break-words text-foreground">
                    <span className="flex items-start gap-1.5">
                      <Check
                        className="mt-0.5 h-3 w-3 shrink-0 text-primary"
                        aria-hidden
                      />
                      <span className="min-w-0">{t(proCompareKey(row, "pro"))}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          {t("pro.compare.keepLocal")}
        </p>
      </div>

      <div className="mt-8 rounded-lg border bg-card p-4">
        <p className="text-sm">{t("pro.availability")}</p>
        {/* Pro 包里用户已经拥有这个构建，商店按钮只会跳回自己所在的应用页。
            购买与恢复购买由 Android 端的 PurchaseCard 负责。 */}
        {!isProEdition && (
          <Button
            className="mt-3"
            onClick={() => {
              trackFunnel("pro_cta_click", {
                surface: "pro_page",
                channel: "play",
              });
              void openUrl(PRO_STORE_URL).catch(() => {});
            }}
          >
            {t("pro.cta")}
            <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden />
          </Button>
        )}
        <p className="mt-3 text-xs text-muted-foreground">{t("pro.freeNote")}</p>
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
 *
 * 修复前这里只有一句「Pro 尚未解锁」加一个邮箱，没有任何可点的东西：
 * 桌面 Pro 包既不能买（没有 Billing）也不能恢复（页面没挂购买卡），
 * 整页退化成一张只能看的对比表。现在补上两条真实可行的动作——
 * 「重新检查权益」刷新 Firestore 快照，「换个账号」处理买错账号的情况。
 */
function ProAccountStatus() {
  const { t } = useI18n();
  const { entitlement, loading, uncertain, refresh } = useEntitlement();
  const {
    account,
    configured,
    googleAvailable,
    busy,
    failed,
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
      <div className="mt-4 rounded-lg border bg-card p-4">
        <ProUncertainHint onRetry={refresh} />
      </div>
    );
  }

  const unlocked = isProUnlocked(entitlement);

  // 权益读取是异步的，给一次可见的反馈，否则点完像没反应。
  const recheck = () => {
    setChecking(true);
    refresh();
    window.setTimeout(() => setChecking(false), 900);
  };

  return (
    <div className="mt-4 rounded-lg border bg-card p-4">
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
      {account?.email && (
        <p className="mt-1 break-all text-xs text-muted-foreground">
          {t("settings.data.cloud.signedInAs", { email: account.email })}
        </p>
      )}

      {/* 已登录但没买到：直接写清「在哪买、买完这里怎么生效」，避免用户
          在桌面端找不到购买入口而以为 Pro 无法使用。 */}
      {account && !unlocked && (
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {t("pro.account.locked")}
        </p>
      )}

      {/* 未登录：唯一的动作是登录，登录后同一张卡会自动变成已解锁。 */}
      {!account && configured && googleAvailable && (
        <div className="mt-3">
          <Button size="sm" disabled={busy} onClick={() => void signIn()}>
            {busy
              ? t("settings.data.cloud.working")
              : t("settings.data.cloud.continueWithGoogle")}
          </Button>
          {failed && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {t("settings.data.cloud.error.google")}
            </p>
          )}
        </div>
      )}

      {/* 已登录但没有权益：给「重新检查」和「换账号」两条路。 */}
      {account && !unlocked && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" className="h-8" disabled={checking} onClick={recheck}>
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
        </div>
      )}

      {/* 桌面买不到 Pro，把「去哪买」说清楚，避免用户在这一页反复找按钮。 */}
      {!unlocked && (
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          {t("pro.account.desktopHint")}
        </p>
      )}
    </div>
  );
}
