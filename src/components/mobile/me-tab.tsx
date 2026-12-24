"use client";

/**
 * 「我的」：身份卡 + Pro 卡 + 一张入口列表。
 *
 * 原先是把外观、账号、云备份、自动备份、导出导入、隐私、关于全摊在一屏里，
 * 要滚五屏；Pro 夹在中间，用户根本注意不到。现在照桌面端的模型来——
 * 桌面是「侧边栏一项一页」，移动端就「一屏入口、点进去是子页」，
 * 两端共用同一批卡片（SyncCard / CloudBackupCard / AutoBackupCard）。
 *
 * 入口行右侧保留状态摘要（谁登录着、备份开没开、当前主题与语言），
 * 这样收进子页之后，常用信息仍然一眼可见。关于与更新是低频内容，
 * 直接沉到列表最下面，不再单独开一层子页。
 */
import { useEffect, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import {
  HardDriveDownload,
  Mail,
  MonitorSmartphone,
  Palette,
  ShieldCheck,
} from "lucide-react";
import { proModule } from "@/pro";
import { LOCALE_DISPLAY_NAMES } from "@/lib/i18n/locales";
import { useI18n } from "@/lib/i18n";
import { isAnalyticsEnabled } from "@/lib/analytics";
import { isProEdition } from "@/lib/edition";
import { getAutoBackupStatus, isAutoBackupSupported } from "@/lib/auto-backup";
import { onOpenSync } from "@/lib/mobile";
import { ProIntroSheet } from "./pro-intro-sheet";
import { MeLocalBackup } from "./me-local-backup";
import { MeAbout, MeAppearance, MePrivacy } from "./me-preferences";
import { MobileSettingsPage } from "./settings-page";
import { MobileEntryRow } from "./ui";
import { SLIDE_MS } from "@/hooks/use-slide-in";

/** 两个仓都挂了卡片：免费仓是今日同步，Pro 仓是完整同步。 */
const SyncCard = proModule.SyncCard;

/** Firebase 账号状态（含 Pro 解锁）延迟加载，不把 auth SDK 拖进首屏。 */
const MeIdentityCard = dynamic(
  () => import("./me-identity-card").then((mod) => mod.MeIdentityCard),
  { ssr: false }
);

/** Firebase 只在真正打开「数据备份」时才加载。 */
const CloudBackupCard = dynamic(
  () => import("@/components/cloud-backup-card").then((mod) => mod.CloudBackupCard),
  { ssr: false }
);

/** 删号入口跟着云端数据放在二级页底部；未登录时组件自身不渲染。 */
const DeleteAccountButton = dynamic(
  () =>
    import("@/components/delete-account-button").then(
      (mod) => mod.DeleteAccountButton
    ),
  { ssr: false }
);

type SubPage = "account" | "backup" | "appearance" | "privacy";

export function MeTab({
  onOpenFeedback,
  parallaxStyle,
  onSubpageChange,
}: {
  onOpenFeedback: () => void;
  /** 由 mobile-app 传入：顶栏、内容、tab bar 三层共用同一份位移。 */
  parallaxStyle: CSSProperties;
  /** 子页开合上报上级，让顶栏与 tab bar 一起退回。 */
  onSubpageChange: (open: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const { theme } = useTheme();
  const [page, setPage] = useState<SubPage | null>(null);
  // 今日页标签直达同步子页时不切 tab，返回按钮要回到「今日」而不是「我的」。
  const [syncFromToday, setSyncFromToday] = useState(false);
  const [proIntroOpen, setProIntroOpen] = useState(false);
  const [proEntry, setProEntry] = useState("mobile_intro_sheet");
  const openPro = (entry: string) => {
    setProEntry(entry);
    setProIntroOpen(true);
  };
  const [backupEnabled, setBackupEnabled] = useState<boolean | null>(null);
  const [analyticsOn, setAnalyticsOn] = useState(true);

  // 从子页返回后重新读一次：用户可能刚在里面开了备份、改了分析开关或退了登录。
  // 关键：推迟到退场动画结束再读。原先 page 一变 null 就发异步请求，回来时的
  // setState 正好撞上子页滑出的头几帧，底层内容被重绘一次，用户看到的就是
  // 「闪一下」。延到动画收尾后读，视觉上已经是稳定的「我的」页。
  useEffect(() => {
    if (page !== null) return;
    const timer = window.setTimeout(() => {
      isAnalyticsEnabled().then(setAnalyticsOn).catch(() => {});
      if (!isAutoBackupSupported()) return;
      getAutoBackupStatus()
        .then((status) => setBackupEnabled(status.enabled))
        .catch(() => {});
    }, SLIDE_MS + 40);
    return () => window.clearTimeout(timer);
  }, [page]);

  // 任一子页展开时，底层主内容左移并压暗，和子页推入同一帧起拍。
  // 位移状态由 mobile-app 持有：顶栏、内容、tab bar 必须共用同一份 style，
  // 各层各自跑一份 rAF 会在低端机上错开一帧，看起来像「分层抖动」。
  const subpageOpen = page !== null || proIntroOpen;

  // 上报给 mobile-app，让顶栏、内容、tab bar 共用同一份位移。
  // 分开写成两个 effect：若把 onSubpageChange(false) 放进上面那个的 cleanup，
  // 每次 subpageOpen 变化都会先 false 再 true，视差会被重启一次、明显抖一下。
  useEffect(() => {
    onSubpageChange(subpageOpen);
  }, [subpageOpen, onSubpageChange]);

  useEffect(() => () => onSubpageChange(false), [onSubpageChange]);

  // 今日页点对端水量标签：不切 tab，直接把同步子页盖在当前页上，
  // 返回时仍停在今日页。
  useEffect(
    () =>
      onOpenSync(() => {
        if (!SyncCard) return;
        setSyncFromToday(true);
        setPage("account");
      }),
    []
  );

  const close = () => {
    setPage(null);
    setSyncFromToday(false);
  };
  const themeLabel =
    theme === "light"
      ? t("common.light")
      : theme === "dark"
        ? t("common.dark")
        : t("common.system");

  return (
    <>
      {/* 视差只作用在底层主内容上。子页是这份 fragment 的兄弟节点、fixed 定位，
          不在这一层 transform 里，否则子页会跟着一起左移、推入就废了。
          位移量由 mobile-app 统一生成，顶栏与 tab bar 用的是同一份 style。
          aria-hidden 在子页展开时挂上，避免读屏器读到被盖住的内容。 */}
      <div style={parallaxStyle} aria-hidden={subpageOpen}>
        {/* Pro 包：身份卡只做身份，Pro 权益行统一挂在卡外单独一行；价格留在
            Pro 介绍面板里。免费包不放整卡广告：升级引导跟着「多设备同步」
            入口走，在同步子页里按需展开（SyncCard 的 onUpgrade）。 */}
        <MeIdentityCard onUnlockPro={() => openPro("me_pro_row")} />

        <section className="mt-1 rounded-xl border border-border/70 bg-card px-3">
          {SyncCard && (
            <MobileEntryRow
              icon={<MonitorSmartphone className="h-4 w-4" />}
              title={t("sync.title")}
              status={!isProEdition ? "Pro" : undefined}
              onClick={() => setPage("account")}
            />
          )}
          {/* 本地导出/导入全平台可用，云备份取决于 Firebase 是否配置，
              所以入口不再跟着自动备份能力走。 */}
          <MobileEntryRow
            icon={<HardDriveDownload className="h-4 w-4" />}
            title={t("mobile.me.entry.backup")}
            status={
              !isAutoBackupSupported() || backupEnabled === null
                ? undefined
                : backupEnabled
                  ? t("mobile.me.state.on")
                  : t("mobile.me.state.off")
            }
            onClick={() => setPage("backup")}
          />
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
            icon={<Mail className="h-4 w-4" />}
            title={t("mobile.me.entry.feedback")}
            onClick={onOpenFeedback}
          />
        </section>

        {/* 关于与更新沉到最下面：版本、更新与开源信息是低频内容，
            单独占一层子页反而多两次点击。卡片上方补分组标题，
            否则卡片里只有项目介绍，看不出这块是「关于」。 */}
        <div className="mt-4">
          <p className="m-text-caption mb-1.5 px-1 text-xs font-medium text-muted-foreground">
            {t("mobile.me.about.title")}
          </p>
          <MeAbout />
        </div>
      </div>

      <MobileSettingsPage
        open={page === "account"}
        title={t("sync.title")}
        backLabel={syncFromToday ? t("mobile.tab.today") : t("mobile.tab.me")}
        screen="me_sync"
        onBack={close}
      >
        {SyncCard && (
          <SyncCard
            variant="mobile"
            showTitle={false}
            onUpgrade={() => openPro("sync_teaser")}
          />
        )}
      </MobileSettingsPage>

      <MobileSettingsPage
        open={page === "backup"}
        title={t("mobile.me.data.title")}
        description={t("mobile.me.data.description")}
        backLabel={t("mobile.tab.me")}
        screen="me_backup"
        onBack={close}
      >
        {/* 备份按存放位置分两组：云端跟账号走，本地文件自己保管。 */}
        <p className="mb-1.5 px-1 text-xs font-medium text-muted-foreground">
          {t("settings.data.cloud.group")}
        </p>
        <CloudBackupCard variant="mobile" />
        <p className="mb-1.5 mt-4 px-1 text-xs font-medium text-muted-foreground">
          {t("settings.data.local.title")}
        </p>
        <MeLocalBackup />
        {/* 账号级破坏性操作放在整页最底部：与云端备份同页（删号即删除云端
            数据），但用灰字小号降到视觉末位，不干扰正常备份流程。 */}
        <div className="mt-6 flex justify-center">
          <DeleteAccountButton
            variant="ghost"
            className="text-xs text-muted-foreground"
          />
        </div>
      </MobileSettingsPage>

      <MobileSettingsPage
        open={page === "appearance"}
        title={t("settings.general.appearance.title")}
        backLabel={t("mobile.tab.me")}
        screen="me_appearance"
        onBack={close}
      >
        <MeAppearance />
      </MobileSettingsPage>

      <MobileSettingsPage
        open={page === "privacy"}
        title={t("mobile.me.privacy.title")}
        description={t("mobile.me.privacy.description")}
        backLabel={t("mobile.tab.me")}
        screen="me_privacy"
        onBack={close}
      >
        <MePrivacy />
      </MobileSettingsPage>

      <ProIntroSheet
        open={proIntroOpen}
        onClose={() => setProIntroOpen(false)}
        entry={proEntry}
      />
    </>
  );
}
