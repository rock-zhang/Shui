"use client";

/**
 * 多端同步独立成页：它带配对码输入、状态徽章与错误提示，是一块完整交互，
 * 塞进「通用」页的开关列表里既看不全状态，也容易被误触。
 *
 * 注意 `proModule.SyncCard` 在两个仓里都不是 null：免费仓挂的是「今日同步」
 * （CrossDeviceCard），Pro 仓挂的是 SyncGateCard。所以免费用户进来看到的是
 * 可用的今日同步，不是空页面。下面的 replace 只是防御——万一以后某个构建
 * 真的没挂卡片，别让用户停在一片空白上。
 */
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { proModule } from "@/pro";

const SyncCard = proModule.SyncCard;

export default function SyncPage() {
  const { t } = useI18n();
  const router = useRouter();

  useEffect(() => {
    if (!SyncCard) router.replace("/setting/pro/?from=sync_page");
  }, [router]);

  if (!SyncCard) return null;

  return (
    <div>
      <h3 className="mb-4 text-lg font-medium">{t("sync.title")}</h3>
      <SyncCard variant="desktop" showTitle={false} />
    </div>
  );
}
