"use client";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCallback, useEffect, useState } from "react";
import { load } from "@tauri-apps/plugin-store";
import { invoke } from "@tauri-apps/api/core";
import { STORE_NAME } from "@/lib/constants";
import {
  DEFAULT_ALERT,
  DEFAULT_GENERAL,
  emitRefresh,
  onRefresh,
} from "@/lib/mobile";
import { Switch } from "@/components/ui/switch";
import { SectionHeading } from "@/components/ui/section-heading";
import {
  AlertTriangle,
  Briefcase,
  Check as CheckIcon,
  ExternalLink,
  SendHorizontal,
  Sun,
} from "lucide-react";
import { toast } from "sonner";
import {
  getDesktopNotificationState,
  openNotificationSettings,
  sendTestNotification,
  type DesktopNotificationStatus,
} from "@/utils/notification";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { usePlatform } from "@/hooks/use-platform";
import { track } from "@/lib/analytics";
import {
  REMINDER_PRESETS,
  findActivePreset,
  type ReminderPreset,
} from "@/lib/scene-presets";
import { goalSelectOptions } from "@/lib/goal-suggestion";
import {
  useI18n,
  WEEKDAY_LONG_KEYS,
  WEEKDAY_SHORT_KEYS,
  type Locale,
} from "@/lib/i18n";

// 每日目标 100ml 一档（1000–3000），与移动端步进器、周报 GOAL_OPTIONS 保持一致。
// 选项由 goalSelectOptions() 生成：Pro 同步来的旧档位值（3500/4000）会作为兜底项
// 插入，既不丢用户设置，也不会让下拉框显示空白。
const gapList = ["10", "20", "30", "45", "60"];
/** 星期缩写与全称共用一份映射，避免此处再手抄七行 key。 */
const weekdayKeys = WEEKDAY_SHORT_KEYS;

/** 与 Android config-context 的 setting_changed 参数名保持一致。 */
const GENERAL_ANALYTICS_KEYS: Record<string, string> = {
  isCountDown: "countdown",
  isFullScreen: "is_full_screen",
  isSound: "is_sound",
  whitelistBehavior: "whitelist_behavior",
};

if (process.env.NODE_ENV === "development") {
  gapList.unshift("1");
}

export default function Home() {
  const { t, locale } = useI18n();
  const [config, setConfig] = useState({
    gold: "1500",
    gap: gapList[0],
    weekdays: [0, 1, 2, 3, 4, 5, 6] as number[],
    timeStart: "09:00",
    timeEnd: "18:00",
    whitelist_apps: [] as string[],
  });
  // 提醒的呈现方式（倒计时 / 全屏 / 音效）存在 general 里，与提醒节奏分开。
  const [general, setGeneral] = useState({
    isCountDown: false,
    isFullScreen: false,
    fullScreenScope: "all",
    isSound: true,
    // 默认「到点仅通知」，与 Rust 侧读取口径一致；只有显式选过「完全暂停」才为 pause。
    whitelistBehavior: "notify",
    quietEnabled: false,
    quietStart: "22:00",
    quietEnd: "07:00",
    reminderTone: "default",
  });
  const [generalLoaded, setGeneralLoaded] = useState(false);
  const [notificationStatus, setNotificationStatus] =
    useState<DesktopNotificationStatus | null>(null);
  const [testPending, setTestPending] = useState(false);
  const [installedApps, setInstalledApps] = useState<string[]>([]);
  const { isMacOS, isWindows, isTauri, isMobile } = usePlatform();

  useEffect(() => {
    // 加载已安装应用列表
    if (isMacOS) {
      invoke<string[]>("get_installed_apps").then(setInstalledApps);
    }
  }, [isMacOS]);

  /**
   * 读本机配置。远端配置落盘后同步层会 emitRefresh，这里必须跟着重读，
   * 否则手机上改了提醒设置，桌面这一页要重启才显示新值。
   */
  const loadConfig = useCallback(async () => {
    const store = await load(STORE_NAME.config, { autoSave: false });
    const [val, savedGeneral] = await Promise.all([
      store.get<{
        gold: string;
        gap: string;
        weekdays: number[];
        timeStart: string;
        timeEnd: string;
      }>("alert"),
      store.get<Record<string, unknown>>("general"),
    ]);

    setGeneral({
      isCountDown: savedGeneral?.isCountDown === true,
      isFullScreen: savedGeneral?.isFullScreen === true,
      // 旧版本没有这个字段：默认所有屏都铺，与 Rust 侧口径一致。
      fullScreenScope: (savedGeneral?.fullScreenScope as string) ?? "all",
      // 旧版本没有这个字段：默认开启，与移动端口径一致。
      isSound: savedGeneral?.isSound !== false,
      // 默认「到点仅通知」；只有用户显式选过 pause 才按完全暂停处理。
      whitelistBehavior:
        savedGeneral?.whitelistBehavior === "pause" ? "pause" : "notify",
      quietEnabled: savedGeneral?.quietEnabled === true,
      quietStart: (savedGeneral?.quietStart as string) ?? "22:00",
      quietEnd: (savedGeneral?.quietEnd as string) ?? "07:00",
      reminderTone:
        savedGeneral?.reminderTone === "office" ? "office" : "default",
    });
    setGeneralLoaded(true);

    // 正式包的 gapList 不含 1 分钟测试档。旧 debug 配置若残留 gap="1"，
    // 下拉会显示空白、原生仍按 1 分钟提醒；归一到合法值并写回。
    if (val?.gap && !gapList.includes(val.gap)) {
      const normalized = { ...val, gap: "20" };
      await store.set("alert", normalized);
      await store.save();
      setConfig((current) => ({ ...current, ...normalized }));
      return;
    }
    setConfig((current) => ({ ...current, ...val }));
  }, []);

  useEffect(() => {
    void loadConfig();
    return onRefresh(() => void loadConfig());
  }, [loadConfig]);

  /** 写 general：提醒呈现方式的开关，不重排闹钟（音效除外同样不涉及节奏）。 */
  const saveGeneral = async (field: string, value: boolean | string) => {
    const store = await load(STORE_NAME.config, { autoSave: false });
    const oldConfig = await store.get<Record<string, unknown>>("general");

    track("setting_changed", {
      key:
        field === "fullScreenScope"
          ? "full_screen_scope"
          : GENERAL_ANALYTICS_KEYS[field] ?? field,
      from: String(
        (general as unknown as Record<string, unknown>)[field]
      ),
      to: String(value),
      reschedule: false,
    });

    setGeneral((current) => ({ ...current, [field]: value }));

    await store.set("general", {
      ...oldConfig,
      [field]: value,
    });
    await store.save();
  };

  // 全屏提醒关闭后能否收到提醒，取决于系统设置里有没有给 Shui 授权。
  // 桌面端由 Rust 读取真实状态（macOS 走 UserNotifications，Windows 读注册表，
  // Linux 无统一接口只能 unknown），打开设置时也由 Rust 拼好深链。
  const goToNotificationSettings = async () => {
    try {
      await openNotificationSettings();
      track("settings_opened", {
        target: "notification",
        source: "reminder_page",
      });
    } catch {
      toast.info(
        isMacOS
          ? t("settings.general.notification.openHintMac")
          : isWindows
            ? t("settings.general.notification.openHintWindows")
            : t("settings.general.notification.openHintLinux")
      );
    }
  };

  // 发一条测试通知：macOS 会顺带请求一次授权，用户从系统弹窗回来后靠
  // window focus 重新读取状态，警告卡片会自动消失。
  const sendTest = async () => {
    setTestPending(true);
    try {
      await sendTestNotification();
      track("test_notification_click", {
        success: true,
        surface: "desktop_settings",
      });
      toast.info(t("settings.general.notification.testSent"), {
        duration: 6000,
      });
    } catch (error) {
      track("test_notification_click", {
        success: false,
        surface: "desktop_settings",
      });
      // Rust 侧会把投递失败的真实原因带回来（Linux 常见是没有通知守护进程），
      // 一并展示出来，否则用户只能看到「失败」却无从下手。
      const detail = error instanceof Error ? error.message : String(error);
      toast.error(t("settings.general.notification.testFailed"), {
        description: detail || undefined,
      });
    } finally {
      setTestPending(false);
    }
  };

  // 用户从系统设置切回来时窗口会重新聚焦，这时再读一次，
  // 不必关掉设置页重开。移动端与浏览器预览没有这条命令。
  const refreshNotificationStatus = useCallback(async () => {
    if (!isTauri || isMobile) return;
    try {
      const state = await getDesktopNotificationState();
      setNotificationStatus(state.status);
    } catch (error) {
      console.warn("读取系统通知授权状态失败", error);
      setNotificationStatus(null);
    }
  }, [isTauri, isMobile]);

  useEffect(() => {
    void refreshNotificationStatus();
    const onFocus = () => void refreshNotificationStatus();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshNotificationStatus]);

  // 有权限时整块提示都不展示，只有 denied / unknown 才需要提醒用户去授权。
  const notificationCard =
    notificationStatus === "denied"
      ? {
          tone: "border-destructive/40 bg-destructive/5",
          icon: "text-destructive",
          title: "text-destructive",
          titleText: t("settings.general.notification.deniedTitle"),
          description: t("settings.general.notification.deniedDescription"),
        }
      : {
          tone: "border-amber-500/40 bg-amber-50 dark:bg-amber-950/20",
          icon: "text-amber-600 dark:text-amber-400",
          title: "text-amber-800 dark:text-amber-300",
          titleText: t("settings.general.notification.unknownTitle"),
          description: t("settings.general.notification.unknownDescription"),
        };

  const saveConfig = async (
    filed: string,
    value: string | number[] | string[]
  ) => {
    const mapping: Record<string, string> = {
      gold: "goal_ml",
      gap: "gap",
      weekdays: "weekdays",
    };
    const format = (input: unknown) =>
      Array.isArray(input) ? input.join(",") : String(input ?? "none");
    const from = format((config as unknown as Record<string, unknown>)[filed]);
    const to = format(value);
    const key = mapping[filed] ?? filed;
    track("setting_changed", { key, from, to, reschedule: true });
    if (key === "goal_ml") {
      track("goal_changed", { from, to, source: "desktop_settings" });
    } else if (key === "gap") {
      track("reminder_gap_changed", { from, to, source: "desktop_settings" });
    }

    const store = await load(STORE_NAME.config, { autoSave: false });
    const current = (await store.get<Record<string, unknown>>("alert")) ?? {};
    setConfig((previous) => ({
      ...previous,
      [filed]: value,
    }));

    // 只合并本次改动的字段：alert 里还有 quickAmounts 等桌面页不编辑、
    // 但会被 Pro 同步带上/带下的字段，整份覆盖会被静默抹掉。
    await store.set("alert", {
      ...current,
      [filed]: value,
    });
    await store.save();

    // 重置计时器
    invoke("reset_timer");
    // 目标等配置落盘后广播刷新，让喝水历史、统计等已挂载页面立即重读。
    emitRefresh();
  };

  // 场景预设与移动端共用 REMINDER_PRESETS 定义：一次写入节奏 + 语气 + 勿扰。
  const activePreset = findActivePreset(
    { ...DEFAULT_ALERT, ...config },
    {
      ...DEFAULT_GENERAL,
      ...general,
      reminderTone:
        general.reminderTone === "office" ? "office" : "default",
    }
  );
  const applyPreset = async (preset: ReminderPreset) => {
    if (activePreset?.id === preset.id) return;
    const store = await load(STORE_NAME.config, { autoSave: false });
    const currentAlert =
      (await store.get<Record<string, unknown>>("alert")) ?? {};
    const currentGeneral =
      (await store.get<Record<string, unknown>>("general")) ?? {};
    // 只合并预设负责的字段，其余本机字段（快捷杯量、白名单…）原样保留。
    await store.set("alert", { ...currentAlert, ...preset.alert });
    await store.set("general", { ...currentGeneral, ...preset.general });
    await store.save();
    setConfig((previous) => ({ ...previous, ...preset.alert }));
    setGeneral((previous) => ({ ...previous, ...preset.general }));
    track("scene_preset_apply", { preset: preset.id });
    toast.success(
      t("mobile.reminder.scene.applied", { name: t(preset.titleKey) })
    );
    invoke("reset_timer");
    emitRefresh();
  };

  const selectedApp = config.whitelist_apps.filter((app) =>
    installedApps.includes(app)
  );

  return (
    <div>
      <h3 className="mb-4 text-lg font-medium">
        {t("settings.reminder.title")}
      </h3>

      <SectionHeading first>{t("settings.section.plan")}</SectionHeading>

      <div className="mb-4 rounded-lg border p-3 shadow-xs">
        <div className="mb-3">
          <label className="text-sm font-medium leading-none">
            {t("mobile.reminder.scene.title")}
          </label>
          <p className="mt-1 text-[0.8rem] text-muted-foreground">
            {t("mobile.reminder.scene.description")}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {REMINDER_PRESETS.map((preset) => {
            const active = activePreset?.id === preset.id;
            const Icon = preset.id === "office" ? Briefcase : Sun;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => void applyPreset(preset)}
                className={cn(
                  "flex min-w-0 flex-col items-stretch gap-1.5 rounded-lg border p-2.5 text-left transition-colors",
                  active
                    ? "border-sky-400/70 bg-sky-500/[0.07]"
                    : "border-border/70 bg-background hover:border-primary/30"
                )}
              >
                <span className="flex w-full min-w-0 items-center gap-1.5">
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-md",
                      preset.id === "office"
                        ? "bg-sky-500/10 text-sky-600 dark:text-sky-300"
                        : "bg-indigo-500/10 text-indigo-600 dark:text-indigo-300"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 break-words text-[13px] font-medium leading-tight">
                    {t(preset.titleKey)}
                  </span>
                  {active && (
                    <CheckIcon
                      className="h-3.5 w-3.5 shrink-0 text-sky-500"
                      aria-hidden
                    />
                  )}
                </span>
                <span className="block w-full min-w-0 break-words text-[11px] leading-[17px] text-muted-foreground">
                  {t(preset.descKey)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        data-desktop-onboarding="goal"
        className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs mb-4"
      >
        <div>
          <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
            {t("settings.reminder.goal.title")}
          </label>
          <p
            id=":r233:-form-item-description"
            className="text-[0.8rem] text-muted-foreground"
          >
            {t("settings.reminder.goal.description")}
          </p>
        </div>
        <Select
          value={config.gold}
          onValueChange={(value) => {
            saveConfig("gold", value);
          }}
          defaultValue={config.gold}
        >
          <SelectTrigger className="w-[120px]">
            <SelectValue placeholder={t("settings.reminder.goal.placeholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>{t("settings.reminder.goal.hint")}</SelectLabel>
              {goalSelectOptions(config.gold).map((gold) => (
                <SelectItem key={gold} value={gold}>
                  {t("settings.reminder.goal.option", { amount: gold })}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <div
        data-desktop-onboarding="gap"
        className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs mb-4"
      >
        <div>
          <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
            {t("settings.reminder.gap.title")}
          </label>
          <p
            id=":r233:-form-item-description"
            className="text-[0.8rem] text-muted-foreground"
          >{t("mobile.reminder.gap.description")}</p>
        </div>
        <Select
          value={config.gap}
          onValueChange={(value) => {
            saveConfig("gap", value);
          }}
          defaultValue={config.gap}
        >
          <SelectTrigger className="w-[120px]">
            <SelectValue
              placeholder={t("settings.reminder.gap.placeholder")}
            />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {/* <SelectLabel>分钟</SelectLabel> */}
              {gapList.map((gap) => (
                <SelectItem key={gap} value={gap}>
                  {t("settings.reminder.gap.option", { minutes: gap })}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      <div
        data-desktop-onboarding="weekdays"
        className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs mb-4"
      >
        <div>
          <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
            {t("settings.reminder.weekdays.title")}
          </label>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.reminder.weekdays.description")}
          </p>
        </div>
        <div className="flex gap-2">
          {weekdayKeys.map((key, index) => (
            <button
              key={key}
              type="button"
              aria-pressed={Boolean(config.weekdays?.includes(index))}
              aria-label={t(WEEKDAY_LONG_KEYS[index])}
              className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-sm font-medium transition-colors cursor-pointer
                ${
                  config.weekdays?.includes(index)
                    ? "bg-primary text-primary-foreground"
                    : "border bg-background hover:bg-accent hover:text-accent-foreground"
                }`}
              onClick={() => {
                const weekdays = config.weekdays || [];
                const newWeekdays = weekdays.includes(index)
                  ? weekdays.filter((d) => d !== index)
                  : [...weekdays, index];

                saveConfig("weekdays", newWeekdays);
              }}
            >
              <span aria-hidden="true">{t(key)}</span>
            </button>
          ))}
        </div>
      </div>

      <div
        data-desktop-onboarding="time"
        className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs mb-4"
      >
        <div>
          <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
            {t("settings.reminder.time.title")}
          </label>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.reminder.time.description")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            value={config.timeStart}
            onValueChange={(value) => {
              if (value >= config.timeEnd && config.timeEnd !== "00:00") {
                const nextTimeIndex = timeList.indexOf(value) + 1;
                const newEndTime = timeList[nextTimeIndex] || "00:00";
                saveConfig("timeEnd", newEndTime);
              }
              saveConfig("timeStart", value);
            }}
            defaultValue={config.timeStart}
          >
            <SelectTrigger className="w-[104px]">
              <SelectValue
                placeholder={t("settings.reminder.time.start")}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {timeList.slice(0, -1).map((time) => (
                  <SelectItem key={time} value={time}>
                    {formatTimeOption(time, locale)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <span className="text-sm text-muted-foreground">
            {t("settings.reminder.time.separator")}
          </span>
          <Select
            value={config.timeEnd}
            onValueChange={(value) => {
              saveConfig("timeEnd", value);
            }}
            defaultValue={config.timeEnd}
          >
            <SelectTrigger className="w-[104px]">
              <SelectValue placeholder={t("settings.reminder.time.end")} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {[
                  ...timeList.filter((time) => time > config.timeStart),
                  "00:00",
                ].map((time) => (
                  <SelectItem key={time} value={time}>
                    {formatTimeOption(time, locale)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="mb-4 rounded-lg border p-3 shadow-xs">
        <div className="mb-2">
          <label className="text-sm font-medium leading-none">
            {t("mobile.reminder.quiet.title")}
          </label>
          <p className="mt-1 text-[0.8rem] text-muted-foreground">
            {t("mobile.reminder.quiet.description")}
          </p>
        </div>
        <div className="flex flex-row items-center justify-between gap-3 border-t pt-3">
          <div>
            <span className="text-sm font-medium leading-none">
              {t("mobile.reminder.quiet.toggle")}
            </span>
            <p className="text-[0.8rem] text-muted-foreground">
              {t("mobile.reminder.quiet.toggleDescription")}
            </p>
          </div>
          <Switch
            checked={general.quietEnabled}
            aria-label={t("mobile.reminder.quiet.toggle")}
            onCheckedChange={(checked) =>
              void saveGeneral("quietEnabled", checked)
            }
          />
        </div>
        {general.quietEnabled && (
          <div className="mt-3 flex items-center gap-2 border-t pt-3">
            <Select
              value={general.quietStart}
              onValueChange={(value) => void saveGeneral("quietStart", value)}
            >
              <SelectTrigger
                className="w-[104px]"
                aria-label={t("mobile.reminder.quiet.start")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {quietTimeList.map((time) => (
                    <SelectItem key={time} value={time}>
                      {formatTimeOption(time, locale)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <span className="text-sm text-muted-foreground">
              {t("settings.reminder.time.separator")}
            </span>
            <Select
              value={general.quietEnd}
              onValueChange={(value) => void saveGeneral("quietEnd", value)}
            >
              <SelectTrigger
                className="w-[104px]"
                aria-label={t("mobile.reminder.quiet.end")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {quietTimeList.map((time) => (
                    <SelectItem key={time} value={time}>
                      {formatTimeOption(time, locale)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <SectionHeading>{t("settings.section.channel")}</SectionHeading>

      <div className="mb-4 flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
        <div>
          <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
            {t("settings.general.countdown.title")}
          </label>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.general.countdown.description")}
          </p>
        </div>
        <Switch
          disabled={isWindows}
          checked={general.isCountDown}
          aria-label={t("settings.general.countdown.title")}
          onCheckedChange={async (checked) => {
            await saveGeneral("isCountDown", checked);
            // 重置计时器
            invoke("reset_timer");
          }}
        />
      </div>

      <div className="mb-4 flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
        <div>
          <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
            {t("settings.general.fullScreen.title")}
          </label>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.general.fullScreen.description")}
          </p>
        </div>
        <Switch
          checked={general.isFullScreen}
          aria-label={t("settings.general.fullScreen.title")}
          onCheckedChange={async (checked) => {
            await saveGeneral("isFullScreen", checked);
            if (!checked) {
              // 关闭全屏提醒的当下就把话说清楚：能否收到取决于系统通知权限。
              // toast 的 action 让用户可以一键直达，不必自己翻系统设置。
              toast.warning(t("settings.general.fullScreen.turnOffToast"), {
                duration: 8000,
                action: {
                  label: t("settings.general.fullScreen.authorize"),
                  onClick: () => void goToNotificationSettings(),
                },
              });
            }
          }}
        />
      </div>

      {general.isFullScreen && !isMobile && (
        <div className="mb-4 flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
          <div>
            <label className="text-sm font-medium leading-none">
              {t("settings.general.fullScreen.scopeTitle")}
            </label>
            <p className="text-[0.8rem] text-muted-foreground">
              {t("settings.general.fullScreen.scopeDescription")}
            </p>
          </div>
          <Select
            value={general.fullScreenScope}
            onValueChange={(next) => void saveGeneral("fullScreenScope", next)}
          >
            <SelectTrigger
              className="w-[150px]"
              aria-label={t("settings.general.fullScreen.scopeTitle")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">
                  {t("settings.general.fullScreen.scopeAll")}
                </SelectItem>
                <SelectItem value="primary">
                  {t("settings.general.fullScreen.scopePrimary")}
                </SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      )}

      {generalLoaded &&
        !general.isFullScreen &&
        notificationStatus !== "granted" && (
          <div
            className={`mb-4 flex flex-row items-start gap-3 rounded-lg border p-3 shadow-xs ${notificationCard.tone}`}
          >
            <AlertTriangle
              className={`mt-0.5 size-4 shrink-0 ${notificationCard.icon}`}
            />
            <div className="flex-1">
              <p
                className={`text-sm font-medium leading-none ${notificationCard.title}`}
              >
                {notificationCard.titleText}
              </p>
              <p className="mt-1.5 text-[0.8rem] text-muted-foreground">
                {notificationCard.description}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void goToNotificationSettings()}
                >
                  <ExternalLink className="mr-1.5 size-3.5" />
                  {t("settings.general.notification.openSettings")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={testPending}
                  onClick={() => void sendTest()}
                >
                  <SendHorizontal className="mr-1.5 size-3.5" />
                  {t("settings.general.notification.sendTest")}
                </Button>
              </div>
            </div>
          </div>
        )}

      <div className="mb-4 flex flex-row items-center justify-between rounded-lg border p-3 shadow-xs">
        <div>
          <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
            {t("settings.general.sound.title")}
          </label>
          <p className="text-[0.8rem] text-muted-foreground">
            {t("settings.general.sound.description")}
          </p>
        </div>
        <Switch
          checked={general.isSound}
          aria-label={t("settings.general.sound.title")}
          onCheckedChange={async (checked) => {
            await saveGeneral("isSound", checked);
          }}
        />
      </div>

      {/* 白名单只对 macOS 生效，且是低频配置项：放在整页最后，不打断计划与方式的阅读顺序。 */}
      {isMacOS && (
        <div className="rounded-lg border p-3 shadow-xs">
          <div className="flex flex-row items-center justify-between gap-3">
            <div>
              <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                {t("settings.reminder.whitelist.title")}
              </label>
              <p className="text-[0.8rem] text-muted-foreground">
                {t("settings.reminder.whitelist.description")}
              </p>
            </div>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className="w-[200px] h-auto min-h-[36px] justify-between"
                >
                  <div className="flex flex-wrap gap-1 pr-2">
                    {selectedApp.length > 0 ? (
                      selectedApp.map((app) => (
                        <Badge
                          variant="secondary"
                          key={app}
                          className="truncate max-w-[120px]"
                        >
                          {app}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-muted-foreground">
                        {t("settings.reminder.whitelist.placeholder")}
                      </span>
                    )}
                  </div>
                  <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                className="w-[200px] p-0"
                style={{ maxHeight: "300px" }}
              >
                <Command>
                  <CommandInput
                    placeholder={t("settings.reminder.whitelist.search")}
                  />
                  <CommandEmpty>
                    {t("settings.reminder.whitelist.empty")}
                  </CommandEmpty>
                  <CommandGroup className="max-h-[250px] overflow-y-auto">
                    {installedApps.map((app) => (
                      <CommandItem
                        key={app}
                        onSelect={() => {
                          const newApps = selectedApp.includes(app)
                            ? selectedApp.filter((a) => a !== app)
                            : [...selectedApp, app];
                          saveConfig("whitelist_apps", newApps);
                        }}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            selectedApp.includes(app)
                              ? "opacity-100"
                              : "opacity-0"
                          )}
                        />
                        {app}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </Command>
              </PopoverContent>
            </Popover>
          </div>

          {/* 全屏提醒关闭后，到点本来就是系统通知，白名单的「仅通知」与「暂停」
              没有区别，因此置灰并说明，避免用户改了也没效果。 */}
          <div className="mt-3 flex flex-row items-center justify-between gap-3 border-t pt-3">
            <div>
              <span className="text-sm font-medium leading-none">
                {t("settings.reminder.whitelist.behavior.label")}
              </span>
              <p className="text-[0.8rem] text-muted-foreground">
                {!general.isFullScreen
                  ? t("settings.reminder.whitelist.behavior.disabledHint")
                  : general.whitelistBehavior === "notify"
                    ? t("settings.reminder.whitelist.behavior.notifyHint")
                    : t("settings.reminder.whitelist.behavior.pauseHint")}
              </p>
            </div>
            <Select
              value={general.whitelistBehavior}
              disabled={!general.isFullScreen}
              onValueChange={(next) =>
                void saveGeneral("whitelistBehavior", next)
              }
            >
              <SelectTrigger
                className="w-[150px]"
                aria-label={t("settings.reminder.whitelist.behavior.label")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="notify">
                    {t("settings.reminder.whitelist.behavior.notify")}
                  </SelectItem>
                  <SelectItem value="pause">
                    {t("settings.reminder.whitelist.behavior.pause")}
                  </SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          {/* 「仅通知」依赖系统通知权限；未授权时到点的提醒会直接丢失，
              这里复用设置页已有的授权入口，不再另造一套引导。 */}
          {general.isFullScreen &&
            general.whitelistBehavior === "notify" &&
            notificationStatus !== "granted" && (
              <div className="mt-3 flex flex-row items-start gap-2 rounded-md border border-amber-500/40 bg-amber-50 p-2.5 dark:bg-amber-950/20">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="flex-1">
                  <p className="text-[0.8rem] text-amber-800 dark:text-amber-300">
                    {t("settings.reminder.whitelist.permissionWarning")}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    onClick={() => void goToNotificationSettings()}
                  >
                    <ExternalLink className="mr-1.5 size-3.5" />
                    {t("settings.general.notification.openSettings")}
                  </Button>
                </div>
              </div>
            )}
        </div>
      )}

      {/* <div className="flex justify-end">
        <Button
          onClick={() => {
            invoke("call_reminder");
          }}
        >
          预览
        </Button>
      </div> */}
    </div>
  );
}

// 在文件顶部添加时间列表
// 修改时间列表生成逻辑
/** 勿扰时段的候选项按 10 分钟一档，与手机端滚轮一致。 */
const quietTimeList = Array.from({ length: 24 * 6 }, (_, index) => {
  const hour = Math.floor(index / 6)
    .toString()
    .padStart(2, "0");
  const minute = ((index % 6) * 10).toString().padStart(2, "0");
  return `${hour}:${minute}`;
});

const timeList = [
  ...Array.from({ length: 24 }, (_, i) => {
    const hour = i.toString().padStart(2, "0");
    return [`${hour}:00`, `${hour}:30`];
  }).flat(),
  "00:00", // 添加 0 点选项
];

/** 存储值始终是 24h 字符串，仅在显示层按语言派生 12/24 小时制标签。 */
function formatTimeOption(value: string, locale: Locale): string {
  if (locale !== "en-US") return value;
  const [hour, minute] = value.split(":").map(Number);
  const suffix = hour < 12 ? "AM" : "PM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${minute.toString().padStart(2, "0")} ${suffix}`;
}
