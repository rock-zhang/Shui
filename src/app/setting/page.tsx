"use client";

import { Switch } from "@/components/ui/switch";
import { useEffect, useState } from "react";
import { load } from "@tauri-apps/plugin-store";
import { isEnabled, disable } from "@tauri-apps/plugin-autostart";
import { invoke } from "@tauri-apps/api/core";
import { STORE_NAME } from "@/lib/constants";
import { usePlatform } from "@/hooks/use-platform";
import { getGeneralConfig } from "@/utils/store";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { track } from "@/lib/analytics";
import {
  isAnalyticsEnabled,
  setAnalyticsEnabled,
  trackNow,
} from "@/lib/analytics";
import { useI18n } from "@/lib/i18n";
import { LanguagePicker } from "@/components/language-picker";
import { SectionHeading } from "@/components/ui/section-heading";
import { useEntitlement } from "@/hooks/use-entitlement";

/**
 * 「通用」只放跨页面通用的东西：外观、应用行为、隐私。
 * 提醒怎么弹（倒计时 / 全屏 / 音效）属于提醒配置，已归入「提醒」页；
 * 多端同步是一块带配对码与状态的完整交互，独立成 /setting/sync。
 */

/** 与 Android config-context 的 setting_changed 参数名保持一致。 */
const GENERAL_ANALYTICS_KEYS: Record<string, string> = {
  isAutoStart: "autostart",
  isDesktopWidget: "desktop_widget",
  isDesktopWidgetAlwaysOnTop: "desktop_widget_always_on_top",
  isTrayProgress: "tray_progress",
};

export default function Home() {
  const { t } = useI18n();
  const themeOptions = [
    { value: "system", label: t("common.system") },
    { value: "light", label: t("common.light") },
    { value: "dark", label: t("common.dark") },
  ];
  const [config, setConfig] = useState({
    isAutoStart: false,
    isDesktopWidget: false,
    // 置顶开关：旧版本没有这个字段，默认开启。
    isDesktopWidgetAlwaysOnTop: true,
    // 菜单栏进度环：Pro 功能，默认开启。
    isTrayProgress: true,
  });
  const { hasFeature } = useEntitlement();
  const canWidget = hasFeature("widget");
  const { isMobile, isTauri } = usePlatform();
  const [analyticsOn, setAnalyticsOn] = useState(true);

  const { theme, setTheme } = useTheme();
  const [themeMounted, setThemeMounted] = useState(false);
  const [autoStartPending, setAutoStartPending] = useState(true);

  useEffect(() => setThemeMounted(true), []);

  useEffect(() => {
    async function loadConfig() {
      try {
        const [generalSetting, isAutoStart] = await Promise.all([
          getGeneralConfig(),
          isEnabled(),
        ]);

        setConfig((current) => ({
          ...current,
          // 桌面小组件：旧版本没有这个字段，默认关闭（不惊扰存量用户）。
          isDesktopWidget: generalSetting?.isDesktopWidget === true,
          // 置顶开关：旧版本没有这个字段，默认开启。
          isDesktopWidgetAlwaysOnTop:
            generalSetting?.isDesktopWidgetAlwaysOnTop !== false,
          isTrayProgress: generalSetting?.isTrayProgress !== false,
          isAutoStart,
        }));
      } catch (error) {
        console.error("读取通用设置失败:", error);
        toast.error(t("settings.general.error.load"));
      } finally {
        setAutoStartPending(false);
      }
    }

    loadConfig();
    isAnalyticsEnabled().then(setAnalyticsOn).catch(() => {});
  }, [t]);

  async function toggleAnalytics(next: boolean) {
    if (!next) {
      // 先等最后一条事件发出去，再关闭采集。
      await trackNow("analytics_opt_out");
    }
    setAnalyticsOn(next);
    await setAnalyticsEnabled(next);
    if (next) {
      // 开启必须在原生侧启用之后再上报，否则这条会被丢弃。
      await trackNow("analytics_opt_in");
    }
  }

  const saveConfig = async (filed: string, checked: boolean) => {
    const store = await load(STORE_NAME.config, { autoSave: false });
    const oldConfig = await store.get<{ value: number }>("general");

    track("setting_changed", {
      key: GENERAL_ANALYTICS_KEYS[filed] ?? filed,
      from: Boolean(
        (config as unknown as Record<string, unknown>)[filed]
      ),
      to: checked,
      reschedule: false,
    });

    setConfig((current) => ({
      ...current,
      [filed]: checked,
    }));

    await store.set("general", {
      ...oldConfig,
      [filed]: checked,
    });
    await store.save();
  };

  const handleAutoStartChange = async (checked: boolean) => {
    setAutoStartPending(true);
    try {
      if (checked) {
        await invoke("enable_silent_autostart");
      } else {
        await disable();
      }
      await saveConfig("isAutoStart", checked);
    } catch (error) {
      console.error("更新开机自启动失败:", error);
      toast.error(t("settings.general.error.autoStart"));
    } finally {
      setAutoStartPending(false);
    }
  };

  return (
    <div>
      <h3 className="mb-4 text-lg font-medium">
        {t("settings.general.title")}
      </h3>

      <SectionHeading first>{t("settings.section.appearance")}</SectionHeading>

      <div className="mb-4 flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
        <div>
          <label className="text-sm font-medium leading-none">
            {t("settings.general.language.title")}
          </label>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.general.language.description")}
          </p>
        </div>
        <LanguagePicker variant="desktop" />
      </div>

      <div className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
        <div>
          <label className="text-sm font-medium leading-none">
            {t("settings.general.appearance.title")}
          </label>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.general.appearance.description")}
          </p>
        </div>
        <Select
          value={themeMounted ? theme : "system"}
          disabled={!themeMounted}
          onValueChange={(next) => {
            const current = theme ?? "system";
            if (next !== current) {
              track("theme_changed", { from: current, to: next });
            }
            setTheme(next);
          }}
        >
          <SelectTrigger className="w-[150px]">
            <SelectValue
              placeholder={t("settings.general.appearance.placeholder")}
            />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {themeOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      <SectionHeading>{t("settings.section.behavior")}</SectionHeading>

      <div className="mb-4 flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
        <div>
          <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
            {t("settings.general.autoStart.title")}
          </label>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.general.autoStart.description")}
          </p>
        </div>
        <Switch
          checked={config.isAutoStart}
          disabled={autoStartPending}
          aria-label={t("settings.general.autoStart.title")}
          onCheckedChange={handleAutoStartChange}
        />
      </div>

      {/* 桌面小组件只有桌面端才有：手机上不渲染整行，而不是给一个禁用开关。 */}
      {!isMobile && (
        <>
          <div className="mb-4 flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
            <div>
              <label className="flex items-center gap-1.5 text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                {t("settings.general.trayRing.title")}
                {!canWidget && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600">
                    Pro
                  </span>
                )}
              </label>
              <p className="text-[0.8rem] text-muted-foreground">
                {t("settings.general.trayRing.description")}
              </p>
            </div>
            <Switch
              disabled={!isTauri || !canWidget}
              checked={config.isTrayProgress}
              aria-label={t("settings.general.trayRing.title")}
              onCheckedChange={async (checked) => {
                await saveConfig("isTrayProgress", checked);
              }}
            />
          </div>

          <div className="mb-4 flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
            <div>
              <label className="flex items-center gap-1.5 text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                {t("settings.general.desktopWidget.title")}
                {!canWidget && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600">
                    Pro
                  </span>
                )}
              </label>
              <p className="text-[0.8rem] text-muted-foreground">
                {t("settings.general.desktopWidget.description")}
              </p>
            </div>
            <Switch
              disabled={!isTauri || !canWidget}
              checked={config.isDesktopWidget}
              aria-label={t("settings.general.desktopWidget.title")}
              onCheckedChange={async (checked) => {
                await saveConfig("isDesktopWidget", checked);
                invoke("set_desktop_widget", { enabled: checked });
              }}
            />
          </div>

          {/* 置顶只是小组件的子选项：小组件关闭时不展示。 */}
          {config.isDesktopWidget && (
            <div className="mb-4 flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
              <div>
                <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                  {t("settings.general.desktopWidget.alwaysOnTop.title")}
                </label>
                <p className="text-[0.8rem] text-muted-foreground">
                  {t("settings.general.desktopWidget.alwaysOnTop.description")}
                </p>
              </div>
              <Switch
                disabled={!isTauri}
                checked={config.isDesktopWidgetAlwaysOnTop}
                aria-label={t(
                  "settings.general.desktopWidget.alwaysOnTop.title"
                )}
                onCheckedChange={async (checked) => {
                  await saveConfig("isDesktopWidgetAlwaysOnTop", checked);
                  invoke("set_desktop_widget_always_on_top", {
                    alwaysOnTop: checked,
                  });
                }}
              />
            </div>
          )}
        </>
      )}

      {/* 快捷键只有 Esc 一项且不可改，作为只读条目并入应用行为，不再单占一个菜单。 */}
      <div className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
        <div>
          <label className="text-sm font-medium leading-none">
            {t("settings.shortcut.title")}
          </label>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.shortcut.quit.description")}
          </p>
        </div>
        <span className="rounded bg-muted px-2 py-1 text-sm text-muted-foreground">
          Esc
        </span>
      </div>

      <SectionHeading>{t("settings.section.privacy")}</SectionHeading>

      <div className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
        <div>
          <label className="text-sm font-medium leading-none">
            {t("settings.general.analytics.title")}
          </label>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.general.analytics.description")}
          </p>
        </div>
        <Switch
          checked={analyticsOn}
          aria-label={t("settings.general.analytics.title")}
          onCheckedChange={(checked) => void toggleAnalytics(checked)}
        />
      </div>
    </div>
  );
}
