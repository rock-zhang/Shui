"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { syncAnalyticsProperties, track } from "@/lib/analytics";
import {
  DEFAULT_ALERT,
  DEFAULT_GENERAL,
  emitRefresh,
  GAP_OPTIONS,
  normalizeQuickAmounts,
  onRefresh,
  readConfig,
  rescheduleReminders,
  syncReminderConfig,
  writeConfig,
  type AlertConfig,
  type GeneralConfig,
} from "@/lib/mobile";
import { useI18n } from "@/lib/i18n";
import { proModule } from "@/pro";

interface MobileConfigValue {
  alert: AlertConfig;
  general: GeneralConfig;
  /** False until the on-disk config has been read: consumers render a placeholder
   * instead of the defaults, so no value can flash before the real one arrives. */
  hydrated: boolean;
  /** 递增表示原生闹钟已按新配置重排，今日页据此重新读取下一次时间。 */
  scheduleRevision: number;
  patchAlert: (patch: Partial<AlertConfig>) => void;
  patchGeneral: (patch: Partial<GeneralConfig>) => void;
}

const MobileConfigContext = createContext<MobileConfigValue | null>(null);

/** 只有这些字段真正影响「下一次提醒时间」，其余开关不该重排闹钟。 */
const ALERT_SCHEDULE_FIELDS = [
  "gap",
  "weekdays",
  "timeStart",
  "timeEnd",
] as const;
const GENERAL_SCHEDULE_FIELDS = [
  "isPaused",
  "quietEnabled",
  "quietStart",
  "quietEnd",
] as const;

/** 埋点用的字段名：只记录真正会改变行为或提醒节奏的开关。 */
const ALERT_ANALYTICS_KEYS: Record<string, string> = {
  gap: "gap",
  gold: "goal_ml",
  weekdays: "weekdays",
  timeStart: "time_start",
  timeEnd: "time_end",
  quickAmounts: "quick_amounts",
};
const GENERAL_ANALYTICS_KEYS: Record<string, string> = {
  isNotification: "is_notification",
  isFullScreen: "is_full_screen",
  isSound: "is_sound",
  isPaused: "is_paused",
  quietEnabled: "quiet_enabled",
  quietStart: "quiet_start",
  quietEnd: "quiet_end",
  isLiveActivity: "is_live_activity",
  reminderTone: "reminder_tone",
};

function formatSetting(value: unknown): string {
  if (Array.isArray(value)) return value.join(",");
  if (value === null || value === undefined) return "none";
  return String(value).slice(0, 100);
}

type SettingChange = {
  key: string;
  from: string;
  to: string;
  reschedule: boolean;
};

/**
 * 逐字段合并上报变化。
 *
 * 目标步进器长按每 110ms 调一次 patchAlert，同字段在 800ms 内只保留
 * 「最初 from → 最终 to」一条事件，避免一次调目标灌出几十条 setting_changed
 * （线上 iOS 曾出现人均 30 次）。合并后顺带产出 goal_changed /
 * reminder_gap_changed 两个专用事件，用来关联后续 D7 达标率。
 */
const pendingSettingChanges = new Map<string, SettingChange>();
let settingChangeTimer: ReturnType<typeof setTimeout> | null = null;

function trackSettingChanges(
  prev: object,
  next: object,
  mapping: Record<string, string>,
  reschedule: boolean
) {
  for (const [field, key] of Object.entries(mapping)) {
    const before = (prev as Record<string, unknown>)[field];
    const after = (next as Record<string, unknown>)[field];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    const existing = pendingSettingChanges.get(key);
    pendingSettingChanges.set(key, {
      key,
      from: existing ? existing.from : formatSetting(before),
      to: formatSetting(after),
      reschedule: reschedule || Boolean(existing?.reschedule),
    });
  }
  if (pendingSettingChanges.size === 0) return;
  if (settingChangeTimer) clearTimeout(settingChangeTimer);
  settingChangeTimer = setTimeout(() => {
    settingChangeTimer = null;
    for (const change of pendingSettingChanges.values()) {
      // 800ms 内改了又改回原值：对外没有可观察变化，不必上报。
      if (change.from === change.to) continue;
      track("setting_changed", change);
      if (change.key === "goal_ml") {
        track("goal_changed", { from: change.from, to: change.to, source: "mobile_settings" });
      } else if (change.key === "gap") {
        track("reminder_gap_changed", { from: change.from, to: change.to, source: "mobile_settings" });
      }
    }
    pendingSettingChanges.clear();
  }, 800);
}

function scheduleChanged<T extends object>(
  prev: T,
  next: T,
  fields: readonly (keyof T)[]
) {
  return fields.some(
    (field) => JSON.stringify(prev[field]) !== JSON.stringify(next[field])
  );
}

/**
 * One config owner for the whole mobile shell. It loads once (not on every tab
 * switch) and keeps Today's "提醒节奏" in sync with the reminder settings.
 */
export function MobileConfigProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [alert, setAlert] = useState<AlertConfig>(DEFAULT_ALERT);
  const [general, setGeneral] = useState<GeneralConfig>(DEFAULT_GENERAL);
  const [hydrated, setHydrated] = useState(false);
  const [scheduleRevision, setScheduleRevision] = useState(0);
  // Refs keep rapid successive taps from basing a patch on a stale render.
  const alertRef = useRef(alert);
  const generalRef = useRef(general);
  // 每次本地补丁递增，用来识别「读盘结果比本地状态旧」的竞态。
  const patchEpochRef = useRef(0);
  // 落盘任务队列：连续快速修改（长按步进器）合并成最新快照的一次写入，
  // 既避免多个异步写盘乱序互相覆盖，也不会每点一下都同步一次原生。
  const flushRef = useRef({
    running: false,
    alert: false,
    general: false,
    alertReschedule: false,
    generalReschedule: false,
    goalChanged: false,
  });

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      readConfig<AlertConfig>("alert", DEFAULT_ALERT),
      readConfig<GeneralConfig>("general", DEFAULT_GENERAL),
    ])
      .then(([loadedAlert, generalConfig]) => {
        if (cancelled) return;
        // release 包不再提供 1 分钟测试档。旧 debug 包可能把它写进了 store，
        // 若继续沿用，界面上没有任何选项匹配、原生侧也会按 1 分钟疯狂提醒。
        // 归一到默认值并写回，让前后端口径重新一致。
        const gapValid = GAP_OPTIONS.includes(loadedAlert.gap);
        const alertConfig = gapValid
          ? loadedAlert
          : { ...loadedAlert, gap: DEFAULT_ALERT.gap };
        // 旧版本 store 没有 quickAmounts，或历史写入含非法值时归一到合法档位。
        const normalized = normalizeQuickAmounts(alertConfig.quickAmounts);
        const amountsDirty =
          JSON.stringify(normalized) !==
          JSON.stringify(alertConfig.quickAmounts);
        const alertNormalized = amountsDirty
          ? { ...alertConfig, quickAmounts: normalized }
          : alertConfig;
        if (!gapValid || amountsDirty) {
          void writeConfig("alert", alertNormalized).catch((error) =>
            console.error("归一化提醒间隔失败", error)
          );
        }
        alertRef.current = alertNormalized;
        generalRef.current = generalConfig;
        setAlert(alertNormalized);
        setGeneral(generalConfig);
        setHydrated(true);
      })
      .catch((failure) => {
        console.error("读取提醒配置失败", failure);
        if (!cancelled) setHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 从 store 重读整份配置。同步层写远端值后会调用，否则界面停在挂载时的旧值。
  const reload = useCallback(() => {
    // 记录读盘开始时的本地补丁序号：读盘期间若用户又改了配置（比如长按
    // 步进器连发），这次读到的可能是旧快照，直接丢弃，别把数字闪回上一档。
    const epochAtStart = patchEpochRef.current;
    void Promise.all([
      readConfig<AlertConfig>("alert", DEFAULT_ALERT),
      readConfig<GeneralConfig>("general", DEFAULT_GENERAL),
    ])
      .then(([nextAlert, nextGeneral]) => {
        if (
          epochAtStart !== patchEpochRef.current ||
          flushRef.current.running
        ) {
          return;
        }
        alertRef.current = nextAlert;
        generalRef.current = nextGeneral;
        setAlert(nextAlert);
        setGeneral(nextGeneral);
        // 提醒节奏可能被远端改过，今日页要重新取下一次提醒时间。
        setScheduleRevision((revision) => revision + 1);
      })
      .catch((failure) => console.error("重新读取提醒配置失败", failure));
  }, []);

  // 同步层把远端设置写进 store 后会广播 refresh：这里重读一次，
  // 否则界面停在挂载时的旧值，用户还得重启 App 才看得到同步结果。
  useEffect(() => onRefresh(reload), [reload]);

  // 另一台设备改了提醒设置时，页面上的数值会突然跳变。
  // 同步层负责把值写进来，这里补一句「是谁改的」提示，否则用户会以为
  // App 自己乱改设置，甚至怀疑没保存成功。
  const appliedAtRef = useRef<number | null>(null);
  useEffect(() => {
    const unsubscribe = proModule.subscribe((sync) => {
      const appliedAt = sync.configAppliedAt;
      if (!appliedAt || appliedAt === appliedAtRef.current) return;
      appliedAtRef.current = appliedAt;
      toast.message(t("mobile.config.remoteApplied"));
      // toast 与界面更新同源：不只依赖 shui:refresh 事件，
      // 避免事件没送达时出现「弹了提示但数值没变」。
      reload();
    });
    return unsubscribe;
  }, [t, reload]);

  /**
   * 落盘工作循环：把排队期间的多次修改合并成「写最新快照一次」。
   * 写盘、原生同步严格串行，避免多个异步写乱序把旧值盖回 store；
   * 目标变化的 refresh 广播也合并到这一拍，而不是每点一下都广播一次。
   */
  const flush = useCallback(async () => {
    const state = flushRef.current;
    if (state.running) return;
    state.running = true;
    try {
      while (state.alert || state.general) {
        const writeAlert = state.alert;
        const writeGeneral = state.general;
        const reschedule =
          (writeAlert && state.alertReschedule) ||
          (writeGeneral && state.generalReschedule);
        const goalChanged = writeAlert && state.goalChanged;
        state.alert = false;
        state.general = false;
        state.alertReschedule = false;
        state.generalReschedule = false;
        state.goalChanged = false;
        try {
          // 写的是 ref 里的最新值：循环排队期间用户可能又点了好几下。
          if (writeAlert) await writeConfig("alert", alertRef.current);
          if (writeGeneral) await writeConfig("general", generalRef.current);
          if (reschedule) {
            await rescheduleReminders();
            // 通知今日页：原生已按新配置重排，重新读取下次提醒时间。
            setScheduleRevision((revision) => revision + 1);
          } else {
            // 不改变节奏的开关（音效/通知/目标/全屏）也要让 Kotlin 拿到新配置，
            // 否则原生会继续按旧值决定是否发通知、走哪个渠道、是否已达标。
            await syncReminderConfig();
          }
          // 目标量 / 间隔 / 提醒模式变了，user properties 也要跟着更新，
          // 否则受众分组会一直停在旧值上。
          syncAnalyticsProperties();
          if (goalChanged) {
            // 目标变了要让「今日」页的进度区重新读取：写盘成功后再广播，
            // 否则监听方可能读到旧值。
            emitRefresh();
          }
        } catch (failure) {
          console.error("保存提醒配置失败", failure);
          toast.error(t("mobile.config.saveFailed"));
        }
      }
    } finally {
      state.running = false;
    }
  }, [t]);

  const patchAlert = useCallback(
    (patch: Partial<AlertConfig>) => {
      const goalChanged =
        patch.gold !== undefined &&
        String(patch.gold) !== String(alertRef.current.gold);
      const next = { ...alertRef.current, ...patch };
      const reschedule = scheduleChanged(
        alertRef.current,
        next,
        ALERT_SCHEDULE_FIELDS
      );
      trackSettingChanges(alertRef.current, next, ALERT_ANALYTICS_KEYS, reschedule);
      patchEpochRef.current += 1;
      alertRef.current = next;
      setAlert(next);
      flushRef.current.alert = true;
      if (reschedule) flushRef.current.alertReschedule = true;
      if (goalChanged) flushRef.current.goalChanged = true;
      void flush();
    },
    [flush]
  );

  const patchGeneral = useCallback(
    (patch: Partial<GeneralConfig>) => {
      const next = { ...generalRef.current, ...patch };
      const reschedule = scheduleChanged(
        generalRef.current,
        next,
        GENERAL_SCHEDULE_FIELDS
      );
      trackSettingChanges(generalRef.current, next, GENERAL_ANALYTICS_KEYS, reschedule);
      patchEpochRef.current += 1;
      generalRef.current = next;
      setGeneral(next);
      flushRef.current.general = true;
      if (reschedule) flushRef.current.generalReschedule = true;
      void flush();
    },
    [flush]
  );

  /**
   * 限时暂停到期后自动恢复。
   *
   * 原生侧（ReminderReceiver.isPaused）也会按 pausedUntil 判过期，所以即使这
   * 个定时器没跑，后台提醒也不会被误吞。但只在界面上「算成已恢复」不够：
   * 配置里 isPaused 还是 true，下次原生读到旧副本时行为会不一致。所以到期
   * 走一遍 patchGeneral，让新配置下发 + 按恢复后的节奏重排闹钟。
   *
   * 上限取 2^31-1 毫秒（setTimeout 的极限）：当前的档位最长是「今天」，
   * 远小于这个值，加钳制只是防止以后加「暂停一周」时静默变成立即执行。
   */
  useEffect(() => {
    if (!hydrated || !general.isPaused) return;
    const until = general.pausedUntil ?? 0;
    if (until <= 0) return;
    const delay = Math.min(until - Date.now(), 2 ** 31 - 1);
    if (delay <= 0) {
      patchGeneral({ isPaused: false, pausedUntil: 0 });
      return;
    }
    const timer = window.setTimeout(() => {
      patchGeneral({ isPaused: false, pausedUntil: 0 });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [hydrated, general.isPaused, general.pausedUntil, patchGeneral]);

  const value = useMemo<MobileConfigValue>(
    () => ({
      alert,
      general,
      hydrated,
      scheduleRevision,
      patchAlert,
      patchGeneral,
    }),
    [alert, general, hydrated, scheduleRevision, patchAlert, patchGeneral]
  );

  return (
    <MobileConfigContext.Provider value={value}>
      {children}
    </MobileConfigContext.Provider>
  );
}

export function useMobileConfig(): MobileConfigValue {
  const value = useContext(MobileConfigContext);
  if (!value) {
    throw new Error("useMobileConfig must be used inside MobileConfigProvider");
  }
  return value;
}
