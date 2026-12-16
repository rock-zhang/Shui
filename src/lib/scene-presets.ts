/**
 * 提醒场景预设：给打工人一键配好「工作日节奏」。
 *
 * 只写已有配置字段（重复日 / 时间范围 / 间隔 / 勿扰 / 语气），不另建配置结构，
 * 也不碰提醒服务本身的逻辑；应用后用户在提醒页还能继续逐项细调。
 * 文案 key 由渲染层翻译，这里不持有任何语言文案，与 onboarding.ts 同一约定。
 */
import type { MessageKey } from "@/lib/i18n";
import type { AlertConfig, GeneralConfig, ReminderTone } from "@/lib/mobile";

export type ReminderPresetId = "office" | "daily";

export interface ReminderPreset {
  id: ReminderPresetId;
  titleKey: MessageKey;
  descKey: MessageKey;
  alert: Pick<AlertConfig, "gap" | "weekdays" | "timeStart" | "timeEnd">;
  general: Pick<
    GeneralConfig,
    "quietEnabled" | "quietStart" | "quietEnd" | "reminderTone"
  >;
}

/**
 * 上班族：工作日 09:00–18:00 每 20 分钟一次，午休 12:00–13:30 静默，配打工人文案。
 * 规律作息：每天 08:00–22:00 每 30 分钟一次，无勿扰，标准文案。
 *
 * 上班族用 20 分钟（GAP_OPTIONS 里既有项）：办公室有效时段 7.5 小时约 22 次，
 * 每次几口就够 2000ml；一小时太久、45 分钟偏稀。
 * 规律作息覆盖全天 14 小时，仍用 30 分钟，免得次数过密反而打扰。
 */
export const REMINDER_PRESETS: readonly ReminderPreset[] = [
  {
    id: "office",
    titleKey: "mobile.reminder.scene.office.title",
    descKey: "mobile.reminder.scene.office.desc",
    alert: {
      gap: "20",
      weekdays: [1, 2, 3, 4, 5],
      timeStart: "09:00",
      timeEnd: "18:00",
    },
    general: {
      quietEnabled: true,
      quietStart: "12:00",
      quietEnd: "13:30",
      reminderTone: "office",
    },
  },
  {
    id: "daily",
    titleKey: "mobile.reminder.scene.daily.title",
    descKey: "mobile.reminder.scene.daily.desc",
    alert: {
      gap: "30",
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      timeStart: "08:00",
      timeEnd: "22:00",
    },
    general: {
      quietEnabled: false,
      quietStart: "22:00",
      quietEnd: "07:00",
      reminderTone: "default",
    },
  },
];

function sameWeekdays(a: number[] | null | undefined, b: number[]): boolean {
  const left = [...(a ?? [])].sort((x, y) => x - y);
  const right = [...b].sort((x, y) => x - y);
  return left.length === right.length && left.every((day, i) => day === right[i]);
}

/** 当前配置是否正好等于某个预设（忽略预设没有管的字段）。 */
export function matchesPreset(
  preset: ReminderPreset,
  alert: AlertConfig,
  general: GeneralConfig
): boolean {
  return (
    alert.gap === preset.alert.gap &&
    alert.timeStart === preset.alert.timeStart &&
    alert.timeEnd === preset.alert.timeEnd &&
    sameWeekdays(alert.weekdays, preset.alert.weekdays) &&
    general.quietEnabled === preset.general.quietEnabled &&
    general.quietStart === preset.general.quietStart &&
    general.quietEnd === preset.general.quietEnd &&
    general.reminderTone === preset.general.reminderTone
  );
}

export function findActivePreset(
  alert: AlertConfig,
  general: GeneralConfig
): ReminderPreset | null {
  return REMINDER_PRESETS.find((preset) => matchesPreset(preset, alert, general)) ?? null;
}

export function isReminderTone(value: unknown): value is ReminderTone {
  return value === "default" || value === "office";
}
