"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  BellRing,
  Briefcase,
  Check,
  Laptop,
  Settings,
  Smartphone,
  Sun,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  GAP_OPTIONS,
  detectPlatform,
  emitShowReminder,
} from "@/lib/mobile";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";
import { haptic } from "@/lib/haptics";
import { sendReminderNotification } from "@/utils/notification";
import { useMobileConfig } from "./config-context";
import { useNotificationPermission } from "./notification-permission-context";
import { GoalStepper } from "./goal-stepper";
import { useGoalSuggestion } from "@/hooks/use-goal-suggestion";
import { ProIntroSheet } from "./pro-intro-sheet";
import { useEntitlement } from "@/hooks/use-entitlement";
import { isProUnlocked } from "@/lib/entitlement";
import { NotificationHealthCard } from "./notification-health-card";
import { ExactAlarmNudge } from "./exact-alarm-nudge";
import { MobileRow, MobileSection, MobileTimeInput } from "./ui";
import {
  useI18n,
  WEEKDAY_LONG_KEYS,
  WEEKDAY_SHORT_KEYS,
  type MessageKey,
} from "@/lib/i18n";
import { endOfToday, isPauseActive, PAUSE_HOUR_MS } from "@/lib/pause";
import {
  REMINDER_PRESETS,
  findActivePreset,
  type ReminderPreset,
} from "@/lib/scene-presets";
function Chip({
  selected,
  onClick,
  children,
  sublabel,
  className,
  label,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
  sublabel?: string;
  className?: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        // iOS 选项切换的选择触感；Android 保持原有静默。
        if (!selected) haptic("selection");
        onClick();
      }}
      aria-pressed={selected}
      aria-label={label}
      data-mobile-press
      className={cn(
        "flex min-h-11 shrink-0 flex-col items-center justify-center rounded-xl px-4 text-sm font-medium tabular-nums transition-colors",
        selected
          ? "bg-primary text-primary-foreground shadow-sm"
          : "bg-muted text-muted-foreground",
        className
      )}
    >
      {children}
      {sublabel && (
        <span className="mt-0.5 text-[10px] font-normal leading-none opacity-75">
          {sublabel}
        </span>
      )}
    </button>
  );
}

/** Stable placeholder: never paints DEFAULT_ALERT before the stored config arrives. */
function ReminderSkeleton({ label }: { label: string }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label={label}>
      {[96, 96, 96, 96, 224, 168, 180].map((height, index) => (
        <Skeleton key={index} className="rounded-2xl" style={{ height }} />
      ))}
    </div>
  );
}

type PauseOptionKey = "hour1" | "hour2" | "today" | "forever";

/**
 * 暂停档位。`until` 在点击那一刻用当前时间求值，所以选「1 小时」永远是
 * 「从现在起一小时」，不会因为页面开着很久而缩水。
 */
const PAUSE_OPTIONS: {
  key: PauseOptionKey;
  labelKey: MessageKey;
  until: (now: number) => number;
}[] = [
  {
    key: "hour1",
    labelKey: "mobile.reminder.pause.hour1",
    until: (now) => now + PAUSE_HOUR_MS,
  },
  {
    key: "hour2",
    labelKey: "mobile.reminder.pause.hour2",
    until: (now) => now + PAUSE_HOUR_MS * 2,
  },
  {
    key: "today",
    labelKey: "mobile.reminder.pause.today",
    until: () => endOfToday(),
  },
  {
    key: "forever",
    labelKey: "mobile.reminder.pause.forever",
    until: () => 0,
  },
];

export function ReminderTab() {
  const { t, locale } = useI18n();
  const { alert, general, hydrated, patchAlert, patchGeneral } =
    useMobileConfig();
  const currentGoal = Number(alert.gold) || 1500;
  const goalSuggestion = useGoalSuggestion(currentGoal);
  const [shownFor, setShownFor] = useState<number | null>(null);
  const [proOpen, setProOpen] = useState(false);

  // 曝光埋点：同一建议值只报一次，避免切 tab 或刷新放大计数。
  useEffect(() => {
    const value = goalSuggestion.suggestion?.value;
    if (value === undefined || goalSuggestion.dismissed || shownFor === value) return;
    setShownFor(value);
    track("goal_suggestion_shown", { source: "behavior", value });
  }, [goalSuggestion.suggestion, goalSuggestion.dismissed, shownFor]);
  const { entitlement, loading: entitlementLoading, uncertain } =
    useEntitlement();
  // 权益落定前不渲染引导，避免已购用户先看到一次推销再翻成解锁态。
  const showRelayPro =
    !entitlementLoading && !uncertain && !isProUnlocked(entitlement);
  // 通知权限由 NotificationPermissionProvider 统一持有：今日 tab 的提示卡和
  // 这里的红字读同一份状态，切回前台也只查一次系统。
  const {
    permission,
    canRequest: notifCanRequest,
    request: requestNotification,
  } = useNotificationPermission();

  const toggleWeekday = (day: number) => {
    haptic("selection");
    const weekdays = alert.weekdays ?? [];
    patchAlert({
      weekdays: weekdays.includes(day)
        ? weekdays.filter((value) => value !== day)
        : [...weekdays, day].sort((a, b) => a - b),
    });
  };

  async function sendTestNotification() {
    // 未授权时原生投递不会报错，只会被系统静默丢弃，界面就成了「说发了但没响」。
    // 这种情况先走权限申请（能弹框就弹，已永久拒绝则跳系统设置）。
    if (permission === "denied") {
      track("test_notification_click", { success: false });
      await requestNotification("reminder_test");
      return;
    }
    try {
      await sendReminderNotification();
      track("test_notification_click", { success: true });
      toast.success(t("mobile.reminder.testSent"));
    } catch {
      track("test_notification_click", { success: false });
      toast.error(t("settings.general.notification.testFailed"));
    }
  }

  if (!hydrated) return <ReminderSkeleton label={t("mobile.reminder.loading")} />;

  // 暂停是「临时中断」而不是「关掉功能」，所以界面上必须一直说清什么时候回来：
  // 限时档位写明恢复时刻，无限期档位写明要靠手动恢复，否则用户第二天发现不提醒
  // 只会认为 App 坏了。
  const pauseActive = isPauseActive(general);
  const pausedUntil = general.pausedUntil ?? 0;
  const pauseDescription = pauseActive
    ? pausedUntil > 0
      ? t("mobile.reminder.pause.until", {
          time: new Date(pausedUntil).toLocaleTimeString(locale, {
            hour: "2-digit",
            minute: "2-digit",
          }),
        })
      : t("mobile.reminder.pause.forever")
    : t("mobile.reminder.pause.description");

  /** 档位高亮用剩余时长反推，存的是绝对时刻，没有额外状态可依。 */
  const pauseSelected = (key: PauseOptionKey) => {
    if (!pauseActive) return false;
    if (key === "forever") return pausedUntil === 0;
    if (key === "today") return Math.abs(pausedUntil - endOfToday()) < 60_000;
    const remaining = pausedUntil - Date.now();
    return key === "hour1"
      ? remaining > 0 && remaining <= PAUSE_HOUR_MS
      : remaining > PAUSE_HOUR_MS && remaining <= PAUSE_HOUR_MS * 2;
  };

  // 「想收通知」与「系统允许通知」是两件事：前者是 App 偏好，后者是系统权限。
  // 两者同时成立才会真正到达，所以只在这一行做联动提示，不再单列一个开关。
  const notifBlocked = general.isNotification && permission === "denied";

  const activePreset = findActivePreset(alert, general);
  const applyPreset = (preset: ReminderPreset) => {
    if (activePreset?.id === preset.id) return;
    haptic("selection");
    // 先写节奏、再写文案语气/勿扰：语气由场景预设决定，不再单独暴露开关。
    // 两次 patch 各写各的键，最终都落进 config store。
    patchAlert({ ...preset.alert });
    patchGeneral({ ...preset.general });
    track("scene_preset_apply", { preset: preset.id });
    toast.success(
      t("mobile.reminder.scene.applied", { name: t(preset.titleKey) })
    );
  };

  return (
    <>
      <MobileSection
        title={t("mobile.reminder.scene.title")}
        description={t("mobile.reminder.scene.description")}
        tourId="scene"
        className="pt-4"
      >
        {/* 两张预设并排，压缩成两行小卡：这块是入口不是主内容，别把首屏撑满。
            安卓窄屏上长描述会被挤成竖排碎字：标题与描述各自占行、允许折行，
            min-w-0 + break-words 防止长串把卡片撑破。 */}
        <div className="grid grid-cols-2 gap-2">
          {REMINDER_PRESETS.map((preset) => {
            const active = activePreset?.id === preset.id;
            const Icon = preset.id === "office" ? Briefcase : Sun;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                data-mobile-press
                onClick={() => applyPreset(preset)}
                className={cn(
                  "flex min-w-0 flex-col items-stretch gap-1.5 rounded-xl border p-2.5 text-left transition-colors",
                  active
                    ? "border-sky-400/70 bg-sky-500/[0.07]"
                    : "border-border/70 bg-background hover:border-primary/30"
                )}
              >
                <span className="flex w-full min-w-0 items-center gap-1.5">
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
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
                    <Check className="h-3.5 w-3.5 shrink-0 text-sky-500" aria-hidden />
                  )}
                </span>
                <span className="block w-full min-w-0 break-words text-[11px] leading-[17px] text-muted-foreground">
                  {t(preset.descKey)}
                </span>
              </button>
            );
          })}
        </div>
      </MobileSection>

      <MobileSection
        title={t("mobile.reminder.goal.title")}
        description={t("mobile.reminder.goal.description")}
        tourId="goal"
      >
        <GoalStepper
          value={currentGoal}
          onChange={(next) => patchAlert({ gold: String(next) })}
          label={t("mobile.reminder.goal.aria", { amount: currentGoal })}
          caption={`${t("mobile.today.ring.cups", {
            count: Math.round(currentGoal / 250),
          })} · ${t("mobile.reminder.goal.stepHint")}`}
        />
        {!goalSuggestion.loading &&
          goalSuggestion.suggestion &&
          !goalSuggestion.dismissed && (
            <div className="mt-3 rounded-lg border border-primary/25 bg-primary/[0.04] px-3 py-2.5">
              <p className="text-[13px] font-medium leading-5">
                {t("mobile.reminder.goal.suggestion", {
                  amount: goalSuggestion.suggestion.value,
                })}
              </p>
              <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                {t("mobile.reminder.goal.suggestionBasis")} ·{" "}
                {Math.round(goalSuggestion.suggestion.median)} ml
              </p>
              <div className="mt-2 flex items-center gap-3">
                <button
                  type="button"
                  className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
                  onClick={() => {
                    const to = goalSuggestion.suggestion?.value;
                    if (to === undefined) return;
                    track("goal_suggestion_adopt", {
                      source: "behavior",
                      from: currentGoal,
                      to,
                    });
                    goalSuggestion.dismiss();
                    patchAlert({ gold: String(to) });
                  }}
                >
                  {t("mobile.reminder.goal.adopt")}
                </button>
                <button
                  type="button"
                  className="text-xs text-muted-foreground underline underline-offset-2"
                  onClick={() => {
                    track("goal_suggestion_dismiss", {
                      source: "behavior",
                      value: goalSuggestion.suggestion?.value ?? 0,
                    });
                    goalSuggestion.dismiss();
                  }}
                >
                  {t("mobile.reminder.goal.dismiss")}
                </button>
              </div>
              <p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">
                {t("mobile.reminder.goal.suggestionHint")}
              </p>
            </div>
          )}
      </MobileSection>

      <MobileSection
        title={t("mobile.reminder.gap.title")}
        description={t("mobile.reminder.gap.description")}
        tourId="gap"
      >
        <div
          className={cn(
            "grid gap-1.5",
            // 调试版会多一个「1 分钟」快测项，5 列会把第 6 个挤到下一行；
            // 正式版仍是 5 项，和 Android 一致。
            GAP_OPTIONS.length > 5 ? "grid-cols-6" : "grid-cols-5"
          )}
        >
          {GAP_OPTIONS.map((value) => (
            <Chip
              key={value}
              selected={alert.gap === value}
              onClick={() => patchAlert({ gap: value })}
              sublabel={t("mobile.reminder.gap.unit")}
              label={t("mobile.reminder.gap.aria", { minutes: value })}
              className="w-full shrink px-0"
            >
              {value}
            </Chip>
          ))}
        </div>
      </MobileSection>

      <MobileSection
        title={t("mobile.reminder.weekdays.title")}
        description={t("mobile.reminder.weekdays.description")}
        tourId="weekdays"
      >
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 7 }, (_, day) => {
            const selected = (alert.weekdays ?? []).includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={selected}
                aria-label={t(WEEKDAY_LONG_KEYS[day])}
                data-mobile-press
                onClick={() => toggleWeekday(day)}
                className={cn(
                  "flex h-11 min-w-0 items-center justify-center rounded-xl text-sm font-medium transition-colors",
                  selected
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                )}
              >
                <span aria-hidden="true">{t(WEEKDAY_SHORT_KEYS[day])}</span>
              </button>
            );
          })}
        </div>
      </MobileSection>

      <MobileSection
        title={t("mobile.reminder.time.title")}
        description={t("mobile.reminder.time.description")}
      >
        <div className="flex items-center gap-2">
          <MobileTimeInput
            label={t("settings.reminder.time.start")}
            value={alert.timeStart}
            onChange={(value) => patchAlert({ timeStart: value })}
            tourId="timeStart"
          />
          <span className="shrink-0 text-xs text-muted-foreground">
            {t("settings.reminder.time.separator")}
          </span>
          <MobileTimeInput
            label={t("settings.reminder.time.end")}
            value={alert.timeEnd}
            onChange={(value) => patchAlert({ timeEnd: value })}
            tourId="timeEnd"
          />
        </div>
      </MobileSection>

      <MobileSection
        title={t("mobile.reminder.quiet.title")}
        description={t("mobile.reminder.quiet.description")}
      >
        <MobileRow
          title={t("mobile.reminder.quiet.toggle")}
          description={t("mobile.reminder.quiet.toggleDescription")}
          control={
            <Switch
              checked={general.quietEnabled}
              onCheckedChange={(value) => patchGeneral({ quietEnabled: value })}
              aria-label={t("mobile.reminder.quiet.toggle")}
            />
          }
        />
        {general.quietEnabled && (
          <div className="flex items-center gap-2 pb-1 pt-2">
            <MobileTimeInput
              label={t("mobile.reminder.quiet.start")}
              value={general.quietStart}
              onChange={(value) => patchGeneral({ quietStart: value })}
            />
            <span className="shrink-0 text-xs text-muted-foreground">
              {t("settings.reminder.time.separator")}
            </span>
            <MobileTimeInput
              label={t("mobile.reminder.quiet.end")}
              value={general.quietEnd}
              onChange={(value) => patchGeneral({ quietEnd: value })}
            />
          </div>
        )}
      </MobileSection>

      {/* 提醒语气不再单独成块：它已被两个场景预设绑定（上班族=打工人文案、
          规律作息=标准文案）。单独开关会造出「选了场景又改语气 → 两张卡都不亮」
          的怪状态，且属于低频文案偏好，不值得占一屏。底层 reminderTone 字段与
          预设写入保持不变，老用户已存的语气继续生效。 */}
      <MobileSection
        title={t("mobile.reminder.methods.title")}
        description={t("mobile.reminder.methods.description")}
      >
        <MobileRow
          title={t("mobile.reminder.notification.title")}
          description={
            notifBlocked
              ? notifCanRequest
                ? t("mobile.reminder.notification.deniedRequestable")
                : t("mobile.reminder.notification.deniedBlocked")
              : general.isNotification
                ? t("mobile.reminder.notification.on")
                : t("mobile.reminder.notification.off")
          }
          descriptionClassName={notifBlocked ? "text-destructive" : undefined}
          control={
            <Switch
              checked={general.isNotification}
              onCheckedChange={(value) => patchGeneral({ isNotification: value })}
              aria-label={t("mobile.reminder.notification.title")}
            />
          }
          // 行内文字链接的点击区只有十来个像素高，在开关旁边根本不像能点。
          // 未授权是「这个开关此刻是假的」这种状态，必须给一个实心按钮。
          footer={
            notifBlocked ? (
              <Button
                variant="destructive"
                className="min-h-10 w-full"
                onClick={() => void requestNotification()}
              >
                {notifCanRequest ? (
                  <>
                    <BellRing className="mr-1.5 h-4 w-4" />
                    {t("mobile.reminder.notification.allow")}
                  </>
                ) : (
                  <>
                    <Settings className="mr-1.5 h-4 w-4" />
                    {t("mobile.reminder.notification.openSettings")}
                  </>
                )}
              </Button>
            ) : undefined
          }
        />
        <MobileRow
          title={t("mobile.reminder.fullscreen.title")}
          description={t("mobile.reminder.fullscreen.description")}
          control={
            <Switch
              checked={general.isFullScreen}
              onCheckedChange={(value) => patchGeneral({ isFullScreen: value })}
              aria-label={t("mobile.reminder.fullscreen.title")}
            />
          }
        />
        {detectPlatform() === "ios" && (
          <MobileRow
            title={t("mobile.reminder.liveActivity.title")}
            badge={
              <span className="rounded-full bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-sky-600 dark:text-sky-300">
                {t("mobile.reminder.liveActivity.badge")}
              </span>
            }
            description={t("mobile.reminder.liveActivity.description")}
            control={
              <Switch
                checked={general.isLiveActivity}
                onCheckedChange={(value) =>
                  patchGeneral({ isLiveActivity: value })
                }
                aria-label={t("mobile.reminder.liveActivity.title")}
              />
            }
          />
        )}
        <MobileRow
          title={t("mobile.reminder.sound.title")}
          description={t("mobile.reminder.sound.description")}
          control={
            <Switch
              checked={general.isSound}
              onCheckedChange={(value) => patchGeneral({ isSound: value })}
              aria-label={t("mobile.reminder.sound.title")}
            />
          }
        />
        <MobileRow
          title={t("mobile.reminder.pause.title")}
          description={pauseDescription}
          control={
            <Switch
              checked={pauseActive}
              onCheckedChange={(value) =>
                patchGeneral(
                  value
                    ? // 默认 1 小时：开会、专注这类临时中断是绝大多数场景，
                      // 让用户点一下就走，不必先想清楚要关多久。
                      { isPaused: true, pausedUntil: Date.now() + PAUSE_HOUR_MS }
                    : { isPaused: false, pausedUntil: 0 }
                )
              }
              aria-label={t("mobile.reminder.pause.title")}
            />
          }
          footer={
            pauseActive ? (
              <div className="flex flex-wrap gap-1.5 pb-1">
                {PAUSE_OPTIONS.map((option) => (
                  <Chip
                    key={option.key}
                    selected={pauseSelected(option.key)}
                    onClick={() =>
                      patchGeneral({
                        isPaused: true,
                        pausedUntil: option.until(Date.now()),
                      })
                    }
                  >
                    {t(option.labelKey)}
                  </Chip>
                ))}
              </div>
            ) : undefined
          }
        />
      </MobileSection>

      <ExactAlarmNudge />

      {/* 通知体检读的是 Android 的通知通道、精确闹钟与后台策略，iOS 上这些概念
          不存在，卡片只会显示「仅在 Android 内可用」。权限本身已由上方通知行
          与权限引导覆盖，iOS 直接不渲染这一块。 */}
      {detectPlatform() === "ios" ? null : <NotificationHealthCard />}
      {/* 两列等宽网格 + 允许换行：英文文案比中文长得多，flex-1 搭配
          Button 自带的 whitespace-nowrap/shrink-0 会把整行撑出屏幕，
          导致页面可以左右滑动。这里锁定列宽并让文字折行。 */}
      <div className="mb-3 grid grid-cols-2 gap-2">
        <Button
          className="h-auto min-h-12 min-w-0 whitespace-normal px-2.5 py-2 text-center text-[13px] leading-tight"
          onClick={() => {
            track("preview_reminder_click");
            emitShowReminder();
          }}
        >
          <BellRing className="h-4 w-4 shrink-0" />
          <span className="min-w-0">{t("mobile.reminder.preview")}</span>
        </Button>
        <Button
          variant="outline"
          className="h-auto min-h-12 min-w-0 whitespace-normal px-2.5 py-2 text-center text-[13px] leading-tight"
          onClick={sendTestNotification}
        >
          <span className="min-w-0">{t("mobile.reminder.testNotification")}</span>
        </Button>
      </div>

      {showRelayPro && (
        <button
          type="button"
          onClick={() => setProOpen(true)}
          className="mb-3 block w-full rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-sky-500/5 to-indigo-500/10 p-4 text-left shadow-sm transition-colors active:bg-sky-500/15 dark:border-sky-400/25 dark:from-sky-400/10 dark:to-indigo-400/10"
        >
          <span className="flex items-center gap-2" aria-hidden>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-sky-500/20 bg-card">
              <Laptop className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
            </span>
            <span className="relative h-px flex-1 border-t border-dashed border-sky-500/50">
              <span className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-500" />
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-sky-500/20 bg-card">
              <Smartphone className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
            </span>
          </span>
          <span className="mt-2.5 block text-sm font-semibold">
            {t("pro.feature.devices.title")}
          </span>
          <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
            {t("pro.relay.desc")}
          </span>
          <span className="mt-3 flex min-h-10 items-center justify-center gap-1 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-[13px] font-semibold text-white shadow-md shadow-sky-500/20">
            {t("pro.relay.open")}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </span>
        </button>
      )}

      <ProIntroSheet
        open={proOpen}
        onClose={() => setProOpen(false)}
        entry="reminder_tab"
      />
    </>
  );
}
