"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTheme } from "next-themes";
import {
  ChevronRight,
  Download,
  ExternalLink,
  Mail,
  RefreshCw,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  backupError,
  confirmDrinkImport,
  exportDrinkBackup,
  formatBackupDate,
  previewDrinkImport,
  type ImportPreview,
} from "@/lib/data-backup";
import {
  isAnalyticsEnabled,
  setAnalyticsEnabled as setNativeAnalyticsEnabled,
  track,
  trackNow,
} from "@/lib/analytics";
import { emitRefresh, isSideloadBuild } from "@/lib/mobile";
import { useUpdate } from "@/components/update-provider";
import { UpdateDot } from "@/components/ui/update-dot";
import {
  useI18n,
  type MessageKey,
} from "@/lib/i18n";
import { LanguagePicker } from "@/components/language-picker";
import { proModule } from "@/pro";
import { isProEdition } from "@/lib/edition";
import { useEntitlement } from "@/hooks/use-entitlement";
import { ProTeaser } from "@/components/pro-teaser";
import { AutoBackupCard } from "./auto-backup-card";
import { isAutoBackupSupported } from "@/lib/auto-backup";
import { ProIntroSheet } from "./pro-intro-sheet";
import { MobileRow, MobileSection, MobileSegmented } from "./ui";

/** 免费版为 null，渲染升级提示；Pro 版是真实同步卡片。 */
const SyncCard = proModule.SyncCard;

/** Firebase 只在真正渲染云备份这一块时才加载。 */
const CloudBackupCard = dynamic(
  () => import("@/components/cloud-backup-card").then((mod) => mod.CloudBackupCard),
  { ssr: false }
);

const STORE_URL = "https://play.google.com/store/apps/details?id=com.shui.app";
const PRIVACY_URL = "https://getshui.com/privacy-policy.html";
const GITHUB_URL = "https://github.com/rock-zhang/Shui";

type Notice = { key: MessageKey; params?: Record<string, string | number> };

export function MeTab({ onOpenFeedback }: { onOpenFeedback: () => void }) {
  const { t, locale } = useI18n();
  const themeOptions = [
    { value: "system", label: t("common.system") },
    { value: "light", label: t("common.light") },
    { value: "dark", label: t("common.dark") },
  ];
  const { theme, setTheme } = useTheme();
  const { entitlement } = useEntitlement();
  const [mounted, setMounted] = useState(false);
  const [version, setVersion] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState("");
  const [analyticsOn, setAnalyticsOn] = useState(true);
  const [proIntroOpen, setProIntroOpen] = useState(false);
  const locked = useRef(false);
  const {
    available: updateAvailable,
    latestVersion,
    installing,
    progress,
    checking,
    checkNow,
    install,
  } = useUpdate();
  // 侧载包能自己装（原生下载 + 系统安装器）；Play 包原生产物里没有安装
  // 权限，只能引导去商店——这条分流和原生能力必须一致，否则按钮点了必然失败。
  const canSelfUpdate = isSideloadBuild();

  useEffect(() => {
    setMounted(true);
    getVersion().then(setVersion).catch(() => {});
    isAnalyticsEnabled().then(setAnalyticsOn).catch(() => {});
  }, []);

  async function toggleAnalytics(next: boolean) {
    if (!next) {
      // 先等最后一条事件落到原生，再关闭采集；否则这条也会被一起丢掉。
      await trackNow("analytics_opt_out");
    }
    setAnalyticsOn(next);
    await setNativeAnalyticsEnabled(next);
    if (next) {
      // 开启必须在原生侧启用之后再上报，否则这条会被丢弃。
      await trackNow("analytics_opt_in");
    }
  }

  async function run(operation: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    setNotice(null);
    try {
      await operation();
    } catch (failure) {
      setError(backupError(failure, t("settings.data.error"), locale));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const chooseFile = () =>
    run(async () => {
      setPreview(null);
      const selected = await previewDrinkImport();
      setPreview(selected);
      if (selected) {
        track("backup_import_preview", {
          days: selected.days,
          new_days: selected.newDays,
          skipped_days: selected.skippedDays,
        });
      } else {
        setNotice({ key: "settings.data.import.canceled" });
      }
    });

  const confirm = () =>
    run(async () => {
      if (!preview) return;
      const receipt = await confirmDrinkImport(preview.token);
      track("backup_import_confirm", {
        imported_days: receipt.importedDays,
        imported_amount: receipt.importedAmount,
        skipped_days: receipt.skippedDays,
        already_imported: receipt.alreadyImported,
      });
      setPreview(null);
      setNotice({
        key: receipt.alreadyImported
          ? "settings.data.import.alreadyReceived"
          : "settings.data.import.received",
        params: {
          days: receipt.importedDays,
          amount: receipt.importedAmount,
          skipped: receipt.skippedDays,
        },
      });
      // Tabs stay mounted; broadcast so Today / Data pick up the imported days.
      emitRefresh();
    });

  const openExternal = async (url: string, target: "store" | "github" | "privacy") => {
    try {
      await openUrl(url);
      track("external_link_open", { target });
    } catch {
      toast.info(t("mobile.me.desktopPreview"));
    }
  };

  return (
    <>
      <MobileSection
        title={t("settings.general.appearance.title")}
        description={t("settings.general.appearance.description")}
      >
        <MobileSegmented
          value={mounted ? theme ?? "system" : "system"}
          options={themeOptions}
          onChange={(next) => {
            const current = theme ?? "system";
            if (next !== current) {
              track("theme_changed", { from: current, to: next });
            }
            setTheme(next);
          }}
          label={t("settings.general.appearance.title")}
        />
        {/* 语言同属界面偏好，和主题合并进一张卡片，避免两块碎片化设置。 */}
        <MobileRow
          className="mt-3 border-t border-border/50 pt-2"
          title={t("settings.general.language.title")}
          description={t("settings.general.language.description")}
          control={<LanguagePicker variant="mobile" />}
        />
      </MobileSection>

      {SyncCard && <SyncCard variant="mobile" />}
      {(!isProEdition || !entitlement.pro) && (
        <ProTeaser
          variant="mobile"
          onOpenDetails={() => setProIntroOpen(true)}
        />
      )}

      <MobileSection
        title={t("mobile.me.data.title")}
        description={t("mobile.me.data.description")}
      >
        {mounted && isAutoBackupSupported() && (
          <div className="mb-3">
            <AutoBackupCard onImported={emitRefresh} />
          </div>
        )}
        <CloudBackupCard />
        <MobileRow
          title={t("mobile.me.export.title")}
          description={t("mobile.me.export.description")}
          control={
            <Button
              variant="outline"
              size="sm"
              className="min-h-10"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const path = await exportDrinkBackup();
                  track("backup_export", {
                    result: path ? "success" : "cancel",
                  });
                  setNotice({
                    key: path
                      ? "settings.data.backup.saved"
                      : "settings.data.backup.canceled",
                  });
                })
              }
            >
              <Download className="mr-1 h-3.5 w-3.5" />
              {t("mobile.me.export.action")}
            </Button>
          }
        />
        <MobileRow
          title={t("mobile.me.import.title")}
          description={t("mobile.me.import.description")}
          control={
            <Button
              variant="outline"
              size="sm"
              className="min-h-10"
              disabled={busy}
              onClick={chooseFile}
            >
              <Upload className="mr-1 h-3.5 w-3.5" />
              {t("mobile.me.import.choose")}
            </Button>
          }
        />

        {preview && (
          <div className="mt-3 rounded-xl bg-muted/50 p-3">
            <p className="break-all text-sm font-medium">{preview.fileName}</p>
            <p className="mb-3 mt-1 text-xs text-muted-foreground">
              {t("settings.data.import.range", {
                from: formatBackupDate(preview.firstDate),
                to: formatBackupDate(preview.lastDate),
              })}
            </p>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-[11px] text-muted-foreground">
                  {t("settings.data.import.backupRecords")}
                </dt>
                <dd>
                  {t("mobile.me.import.count", {
                    days: preview.days,
                    entries: preview.detailedEntries,
                  })}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">
                  {t("settings.data.import.expectedNew")}
                </dt>
                <dd>
                  {t("settings.data.import.expectedNewValue", {
                    days: preview.newDays,
                    amount: preview.newAmount,
                  })}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">
                  {t("settings.data.import.existingDates")}
                </dt>
                <dd>
                  {t("settings.data.import.existingDatesValue", {
                    days: preview.skippedDays,
                  })}
                </dd>
              </div>
            </dl>
            <div className="mt-3 flex gap-2">
              <Button
                className="min-h-11 flex-1"
                disabled={busy || preview.newDays === 0}
                onClick={confirm}
              >
                {busy
                  ? t("mobile.me.import.importing")
                  : t("mobile.me.import.confirm")}
              </Button>
              <Button
                variant="ghost"
                className="min-h-11"
                disabled={busy}
                onClick={() => {
                  track("backup_import_cancel");
                  setPreview(null);
                  setNotice({ key: "settings.data.import.canceledNotice" });
                }}
              >
                {t("common.cancel")}
              </Button>
            </div>
            {preview.newDays === 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                {t("settings.data.import.allExist")}
              </p>
            )}
          </div>
        )}
        {notice && (
          <p role="status" className="mt-3 text-xs leading-5">
            {t(notice.key, notice.params)}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 break-words text-xs leading-5 text-destructive">
            {error}
          </p>
        )}
      </MobileSection>

      <MobileSection
        title={t("mobile.me.privacy.title")}
        description={t("mobile.me.privacy.description")}
      >
        <MobileRow
          title={t("mobile.me.analytics.title")}
          description={
            analyticsOn
              ? t("mobile.me.analytics.on")
              : t("mobile.me.analytics.off")
          }
          control={
            <Switch
              checked={analyticsOn}
              onCheckedChange={(next) => void toggleAnalytics(next)}
              aria-label={t("mobile.me.analytics.title")}
            />
          }
        />
        {/* 隐私政策入口只在 Play 包（AAB）展示，侧载 APK 不展示。 */}
        {!canSelfUpdate && (
          <MobileRow
            title={t("mobile.me.privacy.policyTitle")}
            description={t("mobile.me.privacy.policyDescription")}
            control={
              <Button
                variant="ghost"
                size="sm"
                className="h-9 shrink-0 px-2"
                onClick={() => void openExternal(PRIVACY_URL, "privacy")}
              >
                <ExternalLink className="mr-1 h-3.5 w-3.5" />
                {t("mobile.me.privacy.policyAction")}
              </Button>
            }
          />
        )}
      </MobileSection>

      <MobileSection title={t("mobile.me.about.title")}>
        <div className="relative mb-3 rounded-xl bg-gradient-to-br from-blue-50 to-indigo-50 p-4 dark:from-blue-950/40 dark:to-indigo-950/30">
          {/* 和桌面端一致：开源仓库只放一个图标在卡片右上角。 */}
          <button
            type="button"
            onClick={() => void openExternal(GITHUB_URL, "github")}
            aria-label={t("settings.about.project.repo")}
            title={t("settings.about.project.repo")}
            className="absolute right-3 top-3 z-20 inline-flex h-7 w-7 items-center justify-center rounded-md text-blue-700/60 transition-colors hover:bg-blue-600/10 hover:text-blue-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:text-blue-200/60 dark:hover:bg-blue-300/10 dark:hover:text-blue-100"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
            </svg>
          </button>
          <p className="pr-8 text-sm leading-6">
            {t("mobile.me.about.description")}
          </p>
        </div>
        <MobileRow
          title={t("mobile.me.about.version")}
          description={
            updateAvailable && latestVersion ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span>{version || "—"}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-1.5 py-0.5 text-[11px] font-medium leading-none text-red-600 dark:text-red-400">
                  <span className="h-1 w-1 rounded-full bg-red-500" />
                  {latestVersion}
                </span>
              </span>
            ) : (
              version || "—"
            )
          }
          // 侧载包把更新入口收进版本行：不再单独占一行「检查更新」，
          // 有更新时直接给「立即更新」，否则给手动检查。
          control={
            canSelfUpdate ? (
              <div className="relative">
                {updateAvailable ? (
                  <Button
                    size="sm"
                    className="min-h-10"
                    disabled={installing}
                    onClick={() => {
                      track("update_install");
                      void install();
                    }}
                  >
                    <Download className="mr-1 h-3.5 w-3.5" />
                    {installing
                      ? t("settings.about.installing", { progress })
                      : t("mobile.me.about.updateNow")}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-10"
                    disabled={checking}
                    onClick={() => {
                      track("update_check");
                      void checkNow();
                    }}
                  >
                    <RefreshCw
                      className={`mr-1 h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`}
                    />
                    {checking
                      ? t("settings.about.checking")
                      : t("mobile.me.about.checkNow")}
                  </Button>
                )}
                {/* 红点挂在按钮上：进入「我」tab 后 tab 红点会灭，这里继续
                    提示「有东西可点」，直到真正装上。 */}
                {updateAvailable && <UpdateDot className="-right-1 -top-1" />}
              </div>
            ) : undefined
          }
        />
        {/* 只有 Google Play 包才引导去商店；侧载包的原生产物里没有商店
            渠道可言，跳过去只会让用户装到另一个签名的包。 */}
        {!canSelfUpdate && (
          <MobileRow
            title={t("mobile.me.about.updateTitle")}
            description={t("mobile.me.about.updateDescription")}
            control={
              <Button
                variant="outline"
                size="sm"
                className="min-h-10"
                onClick={() => openExternal(STORE_URL, "store")}
              >
                <ExternalLink className="mr-1 h-3.5 w-3.5" />
                {t("mobile.me.about.store")}
              </Button>
            }
          />
        )}
        {/* 开源仓库入口在「关于」卡片的右上角。 */}
      </MobileSection>

      {/* 反馈入口：不出现邮箱（截图/爬虫拿不到），文案直接指向「意见反馈」，
          完整邮箱只在反馈页里提供一键复制。 */}
      <button
        type="button"
        onClick={() => {
          track("feedback_entry_open");
          onOpenFeedback();
        }}
        className="mb-3 flex w-full items-center gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3 text-left shadow-sm transition-colors hover:bg-muted/50 active:bg-muted"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Mail className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{t("feedback.title")}</span>
          <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
            {t("mobile.me.contact.description")}
          </span>
        </span>
        <ChevronRight
          className="h-4 w-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </button>

      <ProIntroSheet
        open={proIntroOpen}
        onClose={() => setProIntroOpen(false)}
      />
    </>
  );
}
