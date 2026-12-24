"use client";

import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { load as loadStore } from "@tauri-apps/plugin-store";
import "./index.css";
import { STORE_NAME } from "@/lib/constants";
import { readTodayCache } from "@/cross-device/cache";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "next-themes";
import { useDayChange } from "@/hooks/use-day-change";
import {
  normalizeDrinkDay,
  type DrinkHistoryValue,
  type DrinkReceipt,
} from "@/lib/drink-day";
import {
  DEFAULT_QUICK_AMOUNTS,
  emitRefresh,
  formatTimeLabel,
  normalizeQuickAmounts,
  onRefresh,
} from "@/lib/mobile";
import {
  describeNextAt,
  describeNextReminder,
  findNextReminder,
  quietResumeAt,
  type ReminderSchedule,
} from "@/lib/reminder-schedule";
import { WEEKDAY_LONG_KEYS } from "@/lib/i18n";
import { isPauseActive } from "@/lib/pause";
import { trackDrinkRecorded, trackOnce } from "@/lib/analytics";
import { playConfirmSound } from "@/utils/sound";
import { DRINK_RECORDED_EVENT } from "@/utils/notification";

/**
 * 桌面小组件小窗（窗口 label: desktop_widget，340×132，无边框透明，置顶显示）。
 *
 * 数据读取与提醒页同一条链路：config store + drink history store。
 * 跨窗口刷新靠 `store://change`：主窗口 / 托盘 / 全屏提醒记水与设置页改配置都只是
 * 写 store，只有通知栏记水和同步合并会额外发 Tauri 事件，光靠事件会漏。
 * 自己记水走同一条 record_drink 命令（带幂等 requestId）。
 */

interface ThemeColors {
  background: string;
  primary: string;
  muted: string;
  ringTrack: string;
  ringProgress: string;
  pills: Array<[string, string]>;
}

/** 托盘计时器的真实状态（`get_desktop_timer_state`）。 */
interface DesktopTimerState {
  counting: boolean;
  nextAt: number;
  suppressed: boolean;
  remoteAt: number;
}

// 与 Android 4x2 小组件同源的配色（values / values-night 两套）。
const LIGHT: ThemeColors = {
  background: "linear-gradient(135deg, #F6F4FF 0%, #E3F3FF 100%)",
  primary: "#26215C",
  muted: "#3E4470",
  ringTrack: "#CECBF6",
  ringProgress: "#378ADD",
  pills: [
    ["#E1F5EE", "#0F6E56"],
    ["#E6F1FB", "#185FA5"],
    ["#FAECE7", "#993C1D"],
  ],
};

const DARK: ThemeColors = {
  background: "linear-gradient(135deg, #2B2858 0%, #25355C 100%)",
  primary: "#E7EBFF",
  muted: "#B9C2E3",
  ringTrack: "#3A3F6E",
  ringProgress: "#378ADD",
  pills: [
    ["#085041", "#9FE1CB"],
    ["#0C447C", "#B5D4F4"],
    ["#712B13", "#F5C4B3"],
  ],
};

const RING_SIZE = 74;
const RING_RADIUS = 30;
const RING_STROKE = 7;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export default function WidgetPage() {
  const { t, locale } = useI18n();
  const { resolvedTheme } = useTheme();
  const [ready, setReady] = useState(false);
  const [goal, setGoal] = useState(0);
  const [total, setTotal] = useState(0);
  // 小窗没有同步会话：对端今天的合计从主窗口写下的缓存里读。
  const [remoteAmount, setRemoteAmount] = useState(0);
  const [quickAmounts, setQuickAmounts] = useState<number[]>([
    ...DEFAULT_QUICK_AMOUNTS,
  ]);
  const [schedule, setSchedule] = useState<ReminderSchedule | null>(null);
  // 「预计下一杯」是相对时间，跟着 now 走；30 秒兜底刷新一次分钟位。
  const [now, setNow] = useState(() => new Date());
  // 托盘计时器的真实状态：倒计时中就用它锚定的结束时间，和托盘保持同一时刻；
  // 同步抑制时改用另一台设备承诺的时间。
  const [timer, setTimer] = useState<DesktopTimerState>({
    counting: false,
    nextAt: 0,
    suppressed: false,
    remoteAt: 0,
  });

  // 只读托盘计时器的锚定时间点，比重读两个 store 轻，30 秒巡检也走它。
  const loadTimerState = useCallback(async () => {
    try {
      const state = await invoke<DesktopTimerState>("get_desktop_timer_state");
      setTimer(state);
    } catch {
      // 拿不到就当本地没在倒计时，退回排期推算，别把小窗留白。
      setTimer({ counting: false, nextAt: 0, suppressed: false, remoteAt: 0 });
    }
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [configStore, historyStore] = await Promise.all([
        loadStore(STORE_NAME.config, { autoSave: false }),
        loadStore(STORE_NAME.drink_history, { autoSave: false }),
      ]);
      const [alert, general, todayValue] = await Promise.all([
        configStore.get<{
          gold?: string | number;
          gap?: string | number;
          weekdays?: number[];
          timeStart?: string;
          timeEnd?: string;
          quickAmounts?: unknown;
        }>("alert"),
        configStore.get<{
          isPaused?: boolean;
          pausedUntil?: number;
          quietEnabled?: boolean;
          quietStart?: string;
          quietEnd?: string;
        }>("general"),
        historyStore.get<DrinkHistoryValue>(getTodayDate()),
      ]);

      const nextGoal = Number(alert?.gold) || 0;
      // 跨端配对后小窗也显示两端合计：本地总量 + 缓存里的对端水量。
      const remote = await readTodayCache(getTodayDate());
      const localTotal = normalizeDrinkDay(todayValue, nextGoal).total;
      setGoal(nextGoal);
      setTotal(localTotal);
      setRemoteAmount(remote);
      setQuickAmounts((previous) => {
        const amounts = normalizeQuickAmounts(alert?.quickAmounts).slice(0, 3);
        return previous.length === amounts.length &&
          previous.every((value, index) => value === amounts[index])
          ? previous
          : amounts;
      });
      setSchedule({
        gap: alert?.gap ?? 20,
        weekdays: alert?.weekdays ?? null,
        timeStart: alert?.timeStart ?? "09:00",
        timeEnd: alert?.timeEnd ?? "18:00",
        quietEnabled: general?.quietEnabled === true,
        quietStart: general?.quietStart ?? "22:00",
        quietEnd: general?.quietEnd ?? "08:00",
        isPaused: isPauseActive({
          isPaused: general?.isPaused === true,
          pausedUntil: general?.pausedUntil,
        }),
        goal: nextGoal,
        todayTotal: localTotal + remote,
      });
      setReady(true);
    } catch (error) {
      console.error("小组件读取数据失败:", error);
    }
    // 计时器状态单独取：同步层不可用、命令缺失都不能影响小窗展示。
    void loadTimerState();
  }, [loadTimerState]);

  const reload = useCallback(() => {
    void loadData();
  }, [loadData]);

  // 跨天重读：小窗常驻桌面，组件不会在零点重新挂载。
  useDayChange(reload);

  // 小窗不是普通网页：屏蔽 WebView 默认右键菜单（「重新加载」等）。
  useEffect(() => {
    const blockContextMenu = (event: MouseEvent) => event.preventDefault();
    document.addEventListener("contextmenu", blockContextMenu);
    return () => document.removeEventListener("contextmenu", blockContextMenu);
  }, []);

  // 小组件窗口曝光：与 4 个移动 tab 共用 screen_view 口径，screen_name 做维度。
  // 用 trackOnce 合并同一次会话里窗口反复刷新的曝光，避免 30 秒巡检放大计数。
  useEffect(() => {
    trackOnce("desktop_widget_view", "screen_view", {
      screen_name: "desktop_widget",
      is_switch: false,
    });
  }, []);

  useEffect(() => {
    void loadData();
    const unlistenDrinkRecorded = listen(DRINK_RECORDED_EVENT, () => {
      void loadData();
    });
    const unlistenRefresh = listen("shui:refresh", () => {
      void loadData();
    });
    const unlistenRefreshLocal = onRefresh(reload);
    const unlistenSyncState = listen("shui:sync-state-changed", () => {
      void loadData();
    });
    // 主窗口 / 托盘 / 全屏提醒记水只在本窗口派发 DOM 事件，设置页改目标、间隔、
    // 快捷水量、暂停也只是写 store，都到不了小窗。store 的写入会全局广播
    // `store://change`（Rust 侧写饮水记录同样会发），按文件过滤后重读即可覆盖这些路径。
    const unlistenStoreChange = listen<{
      key?: unknown;
      path?: unknown;
    }>("store://change", (event) => {
      const path = event.payload?.path;
      if (typeof path !== "string") return;
      if (
        path.endsWith(STORE_NAME.config) ||
        path.endsWith(STORE_NAME.drink_history) ||
        path.endsWith(STORE_NAME.crossDevice)
      ) {
        void loadData();
      }
    });
    // 分钟位推进顺带复查计时器状态：进出提醒时段、暂停等不一定写 store，
    // 不复查会让「预计下一杯」停在已经失效的时间点上。
    const tick = window.setInterval(() => {
      setNow(new Date());
      void loadTimerState();
    }, 30_000);
    return () => {
      unlistenDrinkRecorded.then((unlisten) => unlisten());
      unlistenRefresh.then((unlisten) => unlisten());
      unlistenSyncState.then((unlisten) => unlisten());
      unlistenStoreChange.then((unlisten) => unlisten());
      unlistenRefreshLocal();
      window.clearInterval(tick);
    };
  }, [loadData, loadTimerState]);

  const colors = resolvedTheme === "dark" ? DARK : LIGHT;
  const combinedTotal = total + remoteAmount;
  const percent =
    goal > 0 ? Math.min(100, Math.round((combinedTotal / goal) * 100)) : 0;
  // 倒计时中直接用托盘锚定的结束时间，两处显示同一时刻；其余状态（暂停、达标、
  // 非工作日、时段外）托盘没有倒计时，按排期推算下一次。
  // 勿扰生效时段内，正常排期文案换成「勿扰至 xx:xx」；暂停 / 达标 /
  // 对端接管各有更优先的文案，在 describeNextText 里保持原样。
  const quietResume = schedule ? quietResumeAt(schedule, now) : null;
  const quietLabel = quietResume
    ? formatTimeLabel(quietResume.toISOString(), "", locale) || null
    : null;
  const nextText = timer.suppressed
    ? widgetRemoteText(timer.remoteAt, t, locale)
    : timer.counting && timer.nextAt > 0
      ? describeNextText(describeNextAt(timer.nextAt, now.getTime()), t)
      : schedule
        ? describeNextText(
            describeNextReminder(findNextReminder(schedule), now),
            t,
            quietLabel
          )
        : null;

  const handleRecord = async (amount: number) => {
    try {
      const receipt = await invoke<DrinkReceipt>("record_drink", {
        amount,
        requestId: crypto.randomUUID(),
      });
      if (receipt.added) {
        setTotal(receipt.total);
        trackDrinkRecorded(receipt, amount, "widget");
        // 同窗口兜底广播；其他窗口由 Rust 的 shui:drink-recorded 触发刷新。
        emitRefresh();
        void playConfirmSound();
      }
    } catch (error) {
      console.error("小组件记水失败:", error);
    }
  };

  // 数据未就绪前保持透明首帧，避免小窗闪白。
  if (!ready) {
    return null;
  }

  return (
    <main
      data-tauri-drag-region
      onContextMenu={(event) => event.preventDefault()}
      style={{
        width: 340,
        height: 132,
        background: colors.background,
        borderRadius: 16,
        padding: "12px 18px",
        display: "flex",
        gap: 16,
        alignItems: "center",
        boxSizing: "border-box",
        overflow: "hidden",
        userSelect: "none",
      }}
    >
      <div
        data-tauri-drag-region
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            fontSize: 12,
            lineHeight: "16px",
            color: colors.muted,
            marginBottom: 2,
          }}
          data-tauri-drag-region
        >
          {t("widget.title")}
        </div>
        <div
          style={{
            fontSize: 30,
            fontWeight: 500,
            lineHeight: "32px",
            color: colors.primary,
          }}
          data-tauri-drag-region
        >
          {combinedTotal}
          <span style={{ fontSize: 14, fontWeight: 400, marginLeft: 3 }}>
            ml
          </span>
        </div>
        {/* 长文案（英文 / 周几 + 时间）只占一行，超出用省略号，避免撑高溢出小窗。 */}
        <div
          style={{
            fontSize: 12,
            lineHeight: "16px",
            color: colors.muted,
            marginTop: 4,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {nextText ?? ""}
        </div>
        <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
          {quickAmounts.map((amount, index) => {
            const pill = colors.pills[index % colors.pills.length];
            return (
              <button
                key={amount}
                onClick={() => void handleRecord(amount)}
                style={{
                  border: "none",
                  borderRadius: 999,
                  padding: "3px 10px",
                  fontSize: 12,
                  lineHeight: "16px",
                  fontWeight: 500,
                  background: pill[0],
                  color: pill[1],
                  cursor: "pointer",
                }}
                aria-label={t("mobile.today.record.aria", { amount })}
              >
                +{amount}
              </button>
            );
          })}
        </div>
      </div>
      <button
        type="button"
        className="widget-open"
        onClick={() => void invoke("open_desktop_widget_main")}
        title={t("widget.openApp")}
        aria-label={`${t("widget.openApp")} ${percent}%`}
      >
        <svg
          width={RING_SIZE}
          height={RING_SIZE}
          viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
          role="img"
          aria-label={`${percent}%`}
        >
          <circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            stroke={colors.ringTrack}
            strokeWidth={RING_STROKE}
          />
          <circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            stroke={colors.ringProgress}
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={`${(percent / 100) * RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
            transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
          />
          <text
            x={RING_SIZE / 2}
            y={RING_SIZE / 2 + 7}
            textAnchor="middle"
            fontSize={17}
            fontWeight={500}
            fill={colors.primary}
          >
            {percent}%
          </text>
        </svg>
      </button>
    </main>
  );
}

function getTodayDate() {
  const today = new Date();
  return `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, "0")}${String(today.getDate()).padStart(2, "0")}`;
}

type NextReminderText = ReturnType<typeof describeNextReminder>;

type TFunc = ReturnType<typeof useI18n>["t"];

/** 由手机负责时的短句：手机写下的 nextReminderAt 按本机时区渲染。 */
function widgetRemoteText(at: number, t: TFunc, locale: string): string {
  const label =
    at > 0 ? formatTimeLabel(new Date(at).toISOString(), "", locale) : "";
  return label
    ? t("mobile.today.next.byPhone", { time: label })
    : t("mobile.today.next.byPhoneNoTime");
}

/** 与移动端今日页同一套文案 key，小组件空间有限时走短句。 */
function describeNextText(
  description: NextReminderText,
  t: TFunc,
  quietLabel: string | null = null
): string {
  // 勿扰时段内把「正常排期」文案换成恢复说明；小组件空间有限，用
  // 「勿扰至 {time}」短句。暂停 / 达标 / 接管的文案优先级更高，不动。
  if (quietLabel) {
    switch (description.kind) {
      case "imminent":
      case "today":
      case "later":
        return t("quiet.until", { time: quietLabel });
    }
  }
  switch (description.kind) {
    case "paused":
      return t("mobile.today.next.paused");
    case "goalReached":
      return t("widget.goalReached");
    case "none":
      return t("mobile.today.next.none");
    case "imminent":
      return t("mobile.today.next.imminent");
    case "today":
      return t("mobile.today.next.today", { time: description.time });
    case "later":
      return description.weekday === null
        ? t("mobile.today.next.tomorrow", { time: description.time })
        : t("mobile.today.next.weekday", {
            weekday: t(WEEKDAY_LONG_KEYS[description.weekday]),
            time: description.time,
          });
  }
}
