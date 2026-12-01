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
  Sparkles,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { PRO_COMPARE_ROWS, proCompareKey } from "@/lib/pro-copy";
import { useEntitlement } from "@/hooks/use-entitlement";
import {
  watchCloudIdentity,
  type CloudIdentity,
} from "@/lib/firebase/identity";

const STORE_URL = "https://play.google.com/store/apps/details?id=com.shui.app";

const FEATURES: Array<{
  icon: typeof Sparkles;
  title: MessageKey;
  description: MessageKey;
}> = [
  {
    icon: MonitorSmartphone,
    title: "pro.feature.sync.title",
    description: "pro.feature.sync.desc",
  },
  {
    icon: BellRing,
    title: "pro.feature.devices.title",
    description: "pro.feature.devices.desc",
  },
  {
    icon: KeyRound,
    title: "pro.feature.reminder.title",
    description: "pro.feature.reminder.desc",
  },
];

/** 对比表行序：按「用户一天里的疑问」排，从记录到提醒再到换设备。 */
const COMPARE_ROWS = PRO_COMPARE_ROWS;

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
        <Button
          className="mt-3"
          onClick={() => {
            trackFunnel("pro_cta_click", {
              surface: "pro_page",
              channel: "play",
            });
            void openUrl(STORE_URL).catch(() => {});
          }}
        >
          {t("pro.cta")}
          <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden />
        </Button>
        <p className="mt-3 text-xs text-muted-foreground">{t("pro.freeNote")}</p>
      </div>
    </div>
  );
}

/**
 * 桌面端的账号与买断状态。
 *
 * 桌面不做应用内支付：这里只展示是否已通过同一 Google 账号读到 Play 买断。
 * 登录入口在「数据」页的云备份卡片，未登录时仍显示登录按钮。
 */
function ProAccountStatus() {
  const { t } = useI18n();
  const { entitlement, loading } = useEntitlement();
  const [identity, setIdentity] = useState<CloudIdentity | null>(null);

  useEffect(() => watchCloudIdentity(setIdentity), []);

  if (loading) return null;

  const unlocked = entitlement.pro;

  return (
    <div className="mt-4 rounded-lg border bg-card p-4">
      <p className="flex items-center gap-1.5 text-sm font-medium">
        {unlocked ? (
          <Check className="h-4 w-4 text-primary" aria-hidden />
        ) : (
          <KeyRound className="h-4 w-4 text-amber-500" aria-hidden />
        )}
        {t(unlocked ? "pro.account.unlocked" : "pro.account.locked")}
      </p>
      {identity && !identity.anonymous && identity.email && (
        <p className="mt-1 break-all text-xs text-muted-foreground">
          {t("settings.data.cloud.signedInAs", { email: identity.email })}
        </p>
      )}
    </div>
  );
}
