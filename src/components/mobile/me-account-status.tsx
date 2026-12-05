"use client";

/**
 * 「账号与同步」入口行右侧的状态摘要。
 *
 * 单独拆出来是为了让 auth SDK 不进首屏：它跟着 MeIdentityCard 一起延迟加载，
 * 「我的」页主 chunk 里就不会出现 firebase/auth。
 */
import { useI18n } from "@/lib/i18n";
import { useCloudAccount } from "@/hooks/use-cloud-account";

export function MeAccountStatus() {
  const { t } = useI18n();
  const { ready, account } = useCloudAccount();
  if (!ready) return null;
  // 已登录时顶部身份卡已经展示过邮箱，这里不再重复：邮箱一长（尤其英文）
  // 就会把左侧的「账号与同步」文案挤掉，只保留未登录时的提示。
  if (account) return null;
  return <>{t("account.notSignedIn")}</>;
}
