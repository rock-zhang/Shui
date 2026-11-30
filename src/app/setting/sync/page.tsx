"use client";

/**
 * 多端同步独立成页：它带配对码输入、状态徽章与错误提示，是一块完整交互。
 *
 * 免费版渲染今日同步卡片（配对 + 今日合计）；Pro 版渲染完整多端同步卡片。
 */
import { useI18n } from "@/lib/i18n";
import { proModule } from "@/pro";

const SyncCard = proModule.SyncCard;

export default function SyncPage() {
  const { t } = useI18n();

  if (!SyncCard) return null;

  return (
    <div>
      <h3 className="mb-4 text-lg font-medium">{t("sync.title")}</h3>
      <SyncCard variant="desktop" showTitle={false} />
    </div>
  );
}
