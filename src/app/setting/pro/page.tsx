"use client";

/**
 * 免费桌面版的「升级 Pro」介绍页。
 *
 * 免费版已经支持今日进度同步；本页只介绍 Pro 在免费能力之上增加的
 * 历史合并、配置同步与提醒接管。
 *
 * Pro 只在 Android 版（Google Play）售卖；桌面端不内置支付，桌面 Pro
 * 版本从官网下载，需配合 Android 上的 Pro 使用。
 *
 * 首屏复用移动端的 ProTeaser，保证两端卖点与按钮完全一致；
 * 下面再补桌面端有空间展示的同步规则。
 */
import { MonitorSmartphone, RefreshCw, Smartphone } from "lucide-react";
import { ProTeaser } from "@/components/pro-teaser";
import { useI18n, type MessageKey } from "@/lib/i18n";

const FEATURES: Array<{
  icon: typeof MonitorSmartphone;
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
      <h3 className="text-lg font-medium">{t("pro.title")}</h3>

      <div className="mt-4 max-w-md">
        <ProTeaser />
      </div>

      <p className="mt-7 text-sm font-medium">{t("pro.rulesTitle")}</p>
      <ul className="mt-3 space-y-4">
        {FEATURES.map((feature) => (
          <li key={feature.title} className="flex items-start gap-3">
            <div className="rounded-full bg-primary/10 p-2 text-primary">
              <feature.icon className="h-4 w-4" aria-hidden />
            </div>
            <div>
              <p className="text-sm font-medium">{t(feature.title)}</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                {t(feature.description)}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
