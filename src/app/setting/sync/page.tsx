"use client";

/**
 * 多端同步独立成页：它带配对码输入、状态徽章与错误提示，是一块完整交互，
 * 塞进「通用」页的开关列表里既看不全状态，也容易被误触。
 *
 * 免费版没有同步实现（proModule.SyncCard 为 null），直接跳回「升级 Pro」页，
 * 避免免费用户进入一个空页面。Pro 版才渲染真实卡片。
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
    if (!SyncCard) router.replace("/setting/pro/");
  }, [router]);

  if (!SyncCard) return null;

  return (
    <div>
      <h3 className="mb-4 text-lg font-medium">{t("sync.title")}</h3>
      <SyncCard variant="desktop" showTitle={false} />
    </div>
  );
}
