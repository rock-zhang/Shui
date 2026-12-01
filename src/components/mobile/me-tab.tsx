"use client";

/**
 * 「我的」：身份卡 + Pro 卡 + 一张入口列表。
 *
 * 原先是把外观、账号、云备份、自动备份、导出导入、隐私、关于全摊在一屏里，
 * 要滚五屏；Pro 夹在中间，用户根本注意不到。现在照桌面端的模型来——
 * 桌面是「侧边栏一项一页」，移动端就「一屏入口、点进去是子页」，
 * 两端共用同一批卡片（SyncCard / CloudBackupCard / AutoBackupCard）。
 *
 * 入口行右侧保留状态摘要（谁登录着、备份开没开、什么版本），
 * 这样收进子页之后，常用信息仍然一眼可见。
 */
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import {
  HardDriveDownload,
  Info,
  Mail,
  Palette,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { getVersion } from "@tauri-apps/api/app";
import { proModule } from "@/pro";
import { isProEdition } from "@/lib/edition";
import { useEntitlement } from "@/hooks/use-entitlement";
import { LOCALE_DISPLAY_NAMES } from "@/lib/i18n/locales";
import { useI18n } from "@/lib/i18n";
import { isAnalyticsEnabled } from "@/lib/analytics";
import { getAutoBackupStatus, isAutoBackupSupported } from "@/lib/auto-backup";
import { ProTeaser } from "@/components/pro-teaser";
import { ProIntroSheet } from "./pro-intro-sheet";
import { MeLocalBackup } from "./me-local-backup";
import { MeAbout, MeAppearance, MePrivacy } from "./me-preferences";
import { MobileSettingsPage } from "./settings-page";
import { MobileEntryRow } from "./ui";

/** 免费版为 null，渲染升级提示；Pro 版是真实同步卡片。 */
const SyncCard = proModule.SyncCard;

/** Firebase 账号状态（含 Pro 解锁）延迟加载，不把 auth SDK 拖进首屏。 */
const MeIdentityCard = dynamic(
  () => import("./me-identity-card").then((mod) => mod.MeIdentityCard),
  { ssr: false }
);

/** 同上：入口行右侧的邮箱摘要也要等 auth 加载完才能出。 */
const MeAccountStatus = dynamic(
  () => import("./me-account-status").then((mod) => mod.MeAccountStatus),
  { ssr: false }
);

/** Firebase 只在真正打开「账号与同步」时才加载。 */
const CloudBackupCard = dynamic(
  () => import("@/components/cloud-backup-card").then((mod) => mod.CloudBackupCard),
  { ssr: false }
);

type SubPage = "account" | "backup" | "appearance" | "privacy" | "about";

export function MeTab({ onOpenFeedback }: { onOpenFeedback: () => void }) {
  const { t, locale } = useI18n();
  const { theme } = useTheme();
  const { entitlement } = useEntitlement();
  const [page, setPage] = useState<SubPage | null>(null);
  const [proIntroOpen, setProIntroOpen] = useState(false);
  const [version, setVersion] = useState("");
  const [backupEnabled, setBackupEnabled] = useState<boolean | null>(null);
  const [analyticsOn, setAnalyticsOn] = useState(true);

  // 从子页返回后重新读一次：用户可能刚在里面开了备份、改了分析开关或退了登录。
  useEffect(() => {
    if (page !== null) return;
    getVersion().then(setVersion).catch(() => {});
    isAnalyticsEnabled().then(setAnalyticsOn).catch(() => {});
    if (!isAutoBackupSupported()) return;
    getAutoBackupStatus()
      .then((status) => setBackupEnabled(status.enabled))
      .catch(() => {});
  }, [page]);

  const close = () => setPage(null);
  const themeLabel =
    theme === "light"
      ? t("common.light")
      : theme === "dark"
        ? t("common.dark")
        : t("common.system");

  return (
    <>
      <MeIdentityCard />

      {/* Pro 是这台设备上唯一需要「被发现」的东西，给它独立的卡和按钮，
          而不是塞进某张设置卡的角落。已解锁后整块消失。 */}
      {(!isProEdition || !entitlement.pro) && (
        <ProTeaser variant="mobile" onOpenDetails={() => setProIntroOpen(true)} />
      )}

      <section className="mt-1 rounded-2xl border border-border/70 bg-card px-3 shadow-sm">
        <MobileEntryRow
          icon={<UserRound className="h-4 w-4" />}
          title={t("mobile.me.entry.account")}
          status={<MeAccountStatus />}
          onClick={() => setPage("account")}
        />
        {isAutoBackupSupported() && (
          <MobileEntryRow
            icon={<HardDriveDownload className="h-4 w-4" />}
            title={t("mobile.me.entry.backup")}
            status={
              backupEnabled === null
                ? undefined
                : backupEnabled
                  ? t("mobile.me.state.on")
                  : t("mobile.me.state.off")
            }
            onClick={() => setPage("backup")}
          />
        )}
        <MobileEntryRow
          icon={<Palette className="h-4 w-4" />}
          title={t("mobile.me.entry.appearance")}
          status={`${themeLabel} · ${LOCALE_DISPLAY_NAMES[locale]}`}
          onClick={() => setPage("appearance")}
        />
        <MobileEntryRow
          icon={<ShieldCheck className="h-4 w-4" />}
          title={t("mobile.me.entry.privacy")}
          status={analyticsOn ? t("mobile.me.state.on") : t("mobile.me.state.off")}
          onClick={() => setPage("privacy")}
        />
        <MobileEntryRow
          icon={<Info className="h-4 w-4" />}
          title={t("mobile.me.entry.about")}
          status={version ? `v${version}` : undefined}
          onClick={() => setPage("about")}
        />
        <MobileEntryRow
          icon={<Mail className="h-4 w-4" />}
          title={t("mobile.me.entry.feedback")}
          onClick={onOpenFeedback}
        />
      </section>

      <MobileSettingsPage
        open={page === "account"}
        title={t("settings.data.account.title")}
        description={t("settings.data.account.description")}
        onBack={close}
      >
        {SyncCard && <SyncCard variant="mobile" />}
        <CloudBackupCard variant="mobile" />
      </MobileSettingsPage>

      <MobileSettingsPage
        open={page === "backup"}
        title={t("mobile.me.data.title")}
        description={t("mobile.me.data.description")}
        onBack={close}
      >
        <MeLocalBackup />
      </MobileSettingsPage>

      <MobileSettingsPage
        open={page === "appearance"}
        title={t("settings.general.appearance.title")}
        onBack={close}
      >
        <MeAppearance />
      </MobileSettingsPage>

      <MobileSettingsPage
        open={page === "privacy"}
        title={t("mobile.me.privacy.title")}
        description={t("mobile.me.privacy.description")}
        onBack={close}
      >
        <MePrivacy />
      </MobileSettingsPage>

      <MobileSettingsPage
        open={page === "about"}
        title={t("mobile.me.about.title")}
        onBack={close}
      >
        <MeAbout />
      </MobileSettingsPage>

      <ProIntroSheet
        open={proIntroOpen}
        onClose={() => setProIntroOpen(false)}
      />
    </>
  );
}
