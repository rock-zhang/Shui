"use client";

/**
 * 「我的」里的三个只读/轻交互子页：外观与语言、隐私与统计、关于与更新。
 *
 * 三者内容都短，合并在一个文件里，省得每个都开一个只有二十行的模块。
 */
import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Download,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { LanguagePicker } from "@/components/language-picker";
import { useUpdate } from "@/components/update-provider";
import { UpdateDot } from "@/components/ui/update-dot";
import {
  isAnalyticsEnabled,
  setAnalyticsEnabled as setNativeAnalyticsEnabled,
  track,
  trackNow,
} from "@/lib/analytics";
import {
  readHealthSyncState,
  requestHealthAuthorization,
  setHealthSyncEnabled,
  syncHealthToday,
  type HealthSyncState,
} from "@/lib/mobile";
import { detectPlatform, isSideloadBuild } from "@/lib/mobile";
import { useI18n } from "@/lib/i18n";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/pro-links";
import { MobileRow, MobileSegmented } from "./ui";


const PRIVACY_URL = "https://getshui.com/privacy-policy.html";
const GITHUB_URL = "https://github.com/rock-zhang/Shui";

const CARD = "rounded-2xl border border-border/70 bg-card p-4 shadow-sm";

/** 子页之间的通用外链打开；桌面预览没有 opener 插件，退化成提示。 */
async function openExternal(url: string) {
  try {
    await openUrl(url);
  } catch {
    // 浏览器预览里没有原生 opener，静默即可。
  }
}

export function MeAppearance() {
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const options = [
    { value: "system", label: t("common.system") },
    { value: "light", label: t("common.light") },
    { value: "dark", label: t("common.dark") },
  ];

  return (
    <section className={CARD}>
      <p className="mb-2 text-xs leading-5 text-muted-foreground">
        {t("settings.general.appearance.description")}
      </p>
      <MobileSegmented
        value={mounted ? (theme ?? "system") : "system"}
        options={options}
        onChange={(next) => {
          const current = theme ?? "system";
          if (next !== current) {
            track("theme_changed", { from: current, to: next });
          }
          setTheme(next);
        }}
        label={t("settings.general.appearance.title")}
      />
      <MobileRow
        className="mt-3 border-t border-border/50 pt-2"
        title={t("settings.general.language.title")}
        description={t("settings.general.language.description")}
        control={<LanguagePicker variant="mobile" />}
      />
    </section>
  );
}

export function MePrivacy() {
  const { t } = useI18n();
  const [analyticsOn, setAnalyticsOn] = useState(true);
  const canSelfUpdate = isSideloadBuild();
  // Apple 健康只在 iOS 存在；可用性由原生侧回答，Android / 桌面端拿到 false 后整行不渲染。
  const showHealth = detectPlatform() === "ios";
  const [health, setHealth] = useState<HealthSyncState | null>(null);
  const [healthDenied, setHealthDenied] = useState(false);

  useEffect(() => {
    isAnalyticsEnabled().then(setAnalyticsOn).catch(() => {});
  }, []);

  useEffect(() => {
    if (!showHealth) return;
    void readHealthSyncState()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, [showHealth]);

  /**
   * 开启前先要授权：健康权限只能由系统面板授予，用户拒绝后开关保持关闭，
   * 并给出「去系统设置」的说明，而不是假装已经打开。
   */
  async function toggleHealth(next: boolean) {
    if (!next) {
      setHealthDenied(false);
      setHealth((prev) => (prev ? { ...prev, enabled: false } : prev));
      await setHealthSyncEnabled(false).catch(() => {});
      return;
    }
    if (!health?.authorized) {
      const granted = await requestHealthAuthorization().catch(() => false);
      if (!granted) {
        setHealthDenied(true);
        return;
      }
    }
    setHealthDenied(false);
    await setHealthSyncEnabled(true).catch(() => {});
    setHealth((prev) =>
      prev ? { ...prev, enabled: true, authorized: true } : prev,
    );
    // 刚打开就先拉一次，用户不用等下一次回前台才看到健康里的水量。
    await syncHealthToday().catch(() => {});
    track("health_sync_toggle", { enabled: true });
  }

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

  return (
    <section className={CARD}>
      <MobileRow
        title={t("mobile.me.analytics.title")}
        description={
          analyticsOn ? t("mobile.me.analytics.on") : t("mobile.me.analytics.off")
        }
        control={
          <Switch
            checked={analyticsOn}
            onCheckedChange={(next) => void toggleAnalytics(next)}
            aria-label={t("mobile.me.analytics.title")}
          />
        }
      />
      {showHealth && health?.available && (
        <MobileRow
          title={t("mobile.me.health.title")}
          description={
            healthDenied
              ? t("mobile.me.health.denied")
              : health.enabled
                ? t("mobile.me.health.on")
                : t("mobile.me.health.off")
          }
          control={
            <Switch
              checked={Boolean(health.enabled)}
              onCheckedChange={(next) => void toggleHealth(next)}
              aria-label={t("mobile.me.health.title")}
            />
          }
        />
      )}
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
              onClick={() => void openExternal(PRIVACY_URL)}
            >
              <ExternalLink className="mr-1 h-3.5 w-3.5" />
              {t("mobile.me.privacy.policyAction")}
            </Button>
          }
        />
      )}
    </section>
  );
}

export function MeAbout() {
  const { t } = useI18n();
  const [version, setVersion] = useState("");
  const {
    available: updateAvailable,
    latestVersion,
    installing,
    progress,
    checking,
    selfUpdate,
    canCheck,
    channel,
    readyToRestart,
    downloading,
    storeFallback,
    checkNow,
    install,
  } = useUpdate();
  // 桌面 / Android 侧载 / Play 都能在应用内完成更新；iOS 只能跳 App Store。
  const canSelfUpdate = selfUpdate;
  // 商店地址按平台取：Android 走 Google Play，iOS 走 App Store。
  // 平台只能在客户端判定（服务端渲染拿不到），放 effect 里避免首帧不一致。
  const [storeUrl, setStoreUrl] = useState(PLAY_STORE_URL);
  const [isIOS, setIsIOS] = useState(false);
  useEffect(() => {
    if (detectPlatform() === "ios") {
      setIsIOS(true);
      setStoreUrl(APP_STORE_URL);
    }
  }, []);

  useEffect(() => {
    import("@tauri-apps/api/app")
      .then((mod) => mod.getVersion())
      .then(setVersion)
      .catch(() => {});
  }, []);

  const storeButton = (label: string) => (
    <Button
      size="sm"
      className="min-h-10"
      onClick={() => {
        track("update_install", { channel: channel ?? "unknown" });
        void openExternal(storeUrl);
      }}
    >
      <ExternalLink className="mr-1 h-3.5 w-3.5" />
      {label}
    </Button>
  );

  const checkButton = (
    <Button
      variant="outline"
      size="sm"
      className="min-h-10"
      disabled={checking}
      onClick={() => {
        track("update_check", { channel: channel ?? "unknown" });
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
  );

  return (
    <div className="space-y-3">
      <section className={CARD}>
        <div className="relative mb-3 rounded-xl bg-gradient-to-br from-blue-50 to-indigo-50 p-4 dark:from-blue-950/40 dark:to-indigo-950/30">
          {/* 和桌面端一致：开源仓库只放一个图标在卡片右上角。 */}
          <button
            type="button"
            onClick={() => void openExternal(GITHUB_URL)}
            aria-label={t("settings.about.project.repo")}
            title={t("settings.about.project.repo")}
            className="absolute right-3 top-3 z-20 inline-flex h-7 w-7 items-center justify-center rounded-md text-blue-700/60 transition-colors hover:bg-blue-600/10 hover:text-blue-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:text-blue-200/60 dark:hover:bg-blue-300/10 dark:hover:text-blue-100"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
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
            updateAvailable ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span>{version || "—"}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-1.5 py-0.5 text-[11px] font-medium leading-none text-red-600 dark:text-red-400">
                  <span className="h-1 w-1 rounded-full bg-red-500" />
                  {latestVersion || t("updater.badgeNew")}
                </span>
              </span>
            ) : (
              version || "—"
            )
          }
          // 更新入口统一收进版本行，不再单独渲染「检查更新」行：
          // - 桌面 / Android 侧载 / Play 正常：检查更新 → 立即更新 / 重启完成更新
          // - iOS（只能跳 App Store）与 Play 服务不可用兜底：检查更新 → 前往商店
          control={
            !canCheck
              ? undefined
              : canSelfUpdate
                ? storeFallback && storeUrl ? (
                    <div className="relative">
                      {storeButton(t("mobile.me.about.store"))}
                      {updateAvailable && <UpdateDot className="-right-1 -top-1" />}
                    </div>
                  ) : (
                    <div className="relative">
                      {updateAvailable ? (
                        <Button
                          size="sm"
                          className="min-h-10"
                          disabled={installing || (downloading && !readyToRestart)}
                          onClick={() => {
                            track("update_install", {
                              channel: channel ?? "unknown",
                            });
                            void install();
                          }}
                        >
                          <Download className="mr-1 h-3.5 w-3.5" />
                          {installing && channel !== "play"
                            ? t("settings.about.installing", { progress })
                            : readyToRestart
                              ? t("mobile.me.about.restartToUpdate")
                              : downloading || (channel === "play" && installing)
                                ? t("mobile.me.about.downloading")
                                : t("mobile.me.about.updateNow")}
                        </Button>
                      ) : (
                        checkButton
                      )}
                      {updateAvailable && <UpdateDot className="-right-1 -top-1" />}
                    </div>
                  )
                : storeUrl ? (
                    <div className="relative">
                      {updateAvailable
                        ? storeButton(
                            isIOS
                              ? t("mobile.me.about.appStore")
                              : t("mobile.me.about.store")
                          )
                        : checkButton}
                      {updateAvailable && <UpdateDot className="-right-1 -top-1" />}
                    </div>
                  ) : undefined
          }
        />
      </section>
    </div>
  );
}
