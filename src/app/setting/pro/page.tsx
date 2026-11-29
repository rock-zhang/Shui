"use client";

/**
 * 免费桌面版的「升级 Pro」介绍页。
 *
 * Pro 订阅目前只在 Android 版（Google Play）提供；桌面端不内置支付，
 * 所以这里只说明能力与获取方式，主按钮跳商店。Pro 桌面版构建
 * （NEXT_PUBLIC_EDITION=pro）侧栏会换回「多端同步」，不会进入本页。
 */
import {
  ArrowUpRight,
  MonitorSmartphone,
  RefreshCw,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { useI18n, type MessageKey } from "@/lib/i18n";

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
    icon: Smartphone,
    title: "pro.feature.devices.title",
    description: "pro.feature.devices.desc",
  },
  {
    icon: RefreshCw,
    title: "pro.feature.reminder.title",
    description: "pro.feature.reminder.desc",
  },
];

export default function ProPage() {
  const { t } = useI18n();

  return (
    <div className="max-w-2xl">
      <div className="flex items-center gap-2">
        <Sparkles className="h-5 w-5 text-primary" aria-hidden />
        <h3 className="text-lg font-medium">{t("pro.title")}</h3>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{t("pro.tagline")}</p>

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

      <div className="mt-8 rounded-lg border bg-card p-4">
        <p className="text-sm">{t("pro.availability")}</p>
        <Button
          className="mt-3"
          onClick={() => void openUrl(STORE_URL).catch(() => {})}
        >
          {t("pro.cta")}
          <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden />
        </Button>
        <p className="mt-3 text-xs text-muted-foreground">{t("pro.freeNote")}</p>
      </div>
    </div>
  );
}
