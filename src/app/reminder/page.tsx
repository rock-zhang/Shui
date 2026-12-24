"use client";
import { invoke } from "@tauri-apps/api/core";

import { useEffect, useRef, useState } from "react";
import { listen, TauriEvent } from "@tauri-apps/api/event";
import { Progress } from "@/components/ui/progress";
import { ArrowRight, Check } from "lucide-react";
import { load } from "@tauri-apps/plugin-store";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import "./index.css";
import { currentMonitor, getCurrentWindow } from "@tauri-apps/api/window";
import { STORE_NAME } from "@/lib/constants";
import { readTodayCache } from "@/cross-device/cache";
import { usePlatform } from "@/hooks/use-platform";
import { normalizeDrinkDay, type DrinkHistoryValue, type DrinkReceipt } from "@/lib/drink-day";
import { DEFAULT_QUICK_AMOUNTS, isDemoPreview, normalizeQuickAmounts } from "@/lib/mobile";
import { amountBucket, progressBucket, track, trackDrinkRecorded } from "@/lib/analytics";
import { getStreak } from "@/lib/streak";
import { GoalCelebration } from "@/components/goal-celebration";
import { useI18n, type MessageKey } from "@/lib/i18n";

/** 点完杯量后先播完就地反馈（水位上涨 + ✓），再淡出关窗，与安卓端一致。 */
const FEEDBACK_MS = 350;

/** 首次写入失败后等一小会儿再补一次的间隔；会话还在时多是一次性 IO 抖动。 */
const SAVE_RETRY_DELAY_MS = 400;

/** 达标整屏庆祝要展示的三层信息：总量、连续天数、明天是第几天。 */
type GoalCelebrationState = {
  total: number;
  streakDays: number;
  nextDay: number;
  /** 本次提醒会话，庆祝结束后用它关窗。 */
  session: string;
};

async function hideWindowAction(outcome: "confirmed" | "skipped" = "confirmed", expectedSession?: string) {
  // 会话结果只上报 reminder_outcome 一条主事件，outcome 参数区分
  // confirmed / skipped；不再额外发 fullscreen_skip，避免同一会话双算。
  track("reminder_outcome", { outcome, trigger: "desktop" });
  try {
    await invoke("hide_reminder_windows", { outcome, expectedSession: expectedSession ?? null });
  } catch (error) {
    // Esc 的注册与注销都由 Rust 侧管理，这里只记录关闭失败，避免页面异常阻塞。
    console.error("关闭提醒窗口失败:", error);
  }
}

// 添加音效播放函数
const playSound = () => {
  const audio = new Audio("/sounds/water-drop.mp3");
  audio.volume = 0.5; // 设置音量为 50%
  audio.play().catch((err) => console.log("音频播放失败:", err));
};

const sendNativeNotification = async (title: string, body: string) => {
  let permissionGranted = await isPermissionGranted();

  if (!permissionGranted) {
    const permission = await requestPermission();
    permissionGranted = permission === "granted";
  }

  // Once permission has been granted we can send the notification
  if (permissionGranted) {
    playSound(); // 添加音效

    sendNotification({ title, body });
  }
};

function getTodayDate() {
  const today = new Date();
  return `${today.getFullYear()}${String(today.getMonth() + 1).padStart(
    2,
    "0"
  )}${String(today.getDate()).padStart(2, "0")}`;
}

const REMINDER_TEXT_KEYS: MessageKey[] = [
  "desktop.reminder.tip1",
  "desktop.reminder.tip2",
  "desktop.reminder.tip3",
  "desktop.reminder.tip4",
  "desktop.reminder.tip5",
  "desktop.reminder.tip6",
  "desktop.reminder.tip7",
  "desktop.reminder.tip8",
  "desktop.reminder.tip9",
  "desktop.reminder.tip10",
  "desktop.reminder.tip11",
  "desktop.reminder.tip12",
  "desktop.reminder.tip13",
  "desktop.reminder.tip14",
  "desktop.reminder.tip15",
  "desktop.reminder.tip16",
];

export default function ReminderPage() {
  const { t } = useI18n();
  const [reminderTextKey, setReminderTextKey] = useState<MessageKey | null>(null);
  const shownLogged = useRef(false);
  /** 连按 Esc 时只上报一次 skipped，避免同一次关闭重复埋点。 */
  const lastEscAt = useRef(0);
  const [water, setWater] = useState({
    gold: 0,
    drink: 0,
  });
  const [countdown, setCountdown] = useState(30);
  // 快捷杯量在每次显示提醒时重新读取（与「饮水记录」页编辑的是同一份配置）。
  const [quickAmounts, setQuickAmounts] = useState<number[]>([
    ...DEFAULT_QUICK_AMOUNTS,
  ]);
  const [monitorName, setMonitorName] = useState("");
  const { isLinux, isWindows } = usePlatform();
  // Linux / Windows 的提醒窗口可聚焦，Esc 走窗口内 keydown，不占系统级热键。
  const usesLocalEscape = isLinux || isWindows;
  const saving = useRef(false);
  const [saveError, setSaveError] = useState<{
    key: MessageKey;
    /** 原生侧返回的具体错误，附在提示下方，便于定位到底是哪一步失败。 */
    detail?: string;
  } | null>(null);
  // 已记录的杯量：驱动被点按钮的「水位上涨 + ✓」就地反馈（与安卓端同一套动效）。
  const [drinkFeedback, setDrinkFeedback] = useState<{
    index: number;
    amount: number;
    token: number;
  } | null>(null);
  const feedbackToken = useRef(0);
  const [isClosing, setIsClosing] = useState(false);
  const [celebration, setCelebration] = useState<GoalCelebrationState | null>(null);
  // 按天存储饮水量
  const todayDate = getTodayDate();

  // 根据饮水量随机选择提醒文案
  useEffect(() => {
    setTimeout(
      () => {
        setReminderTextKey(
          REMINDER_TEXT_KEYS[Math.floor(Math.random() * REMINDER_TEXT_KEYS.length)]
        );
      },
      reminderTextKey ? 1000 : 0
    );
  }, [water.drink]);

  useEffect(() => {
    const countdownListener = listen("countdown", (event) => {
      const next = event.payload as number;
      // 新会话的倒计时从 30 重新开始：上一轮残留的保存失败提示要一起收掉，
      // 不能等 reminder-session-closed，否则上一轮的报错会挂在新一轮提醒上。
      if (next >= 30) setSaveError(null);
      setCountdown(next);
    });
    // 复用窗口：会话结束后重置，下一次 show() 才能重新上报曝光。
    // 提醒窗口是预创建/复用的，会话结束时不清掉就地反馈等临时状态，
    // 下次弹出会残留上一轮的「已记录 +xx ml」，看起来像一直没消失。
    const closedListener = listen("reminder-session-closed", () => {
      shownLogged.current = false;
      setDrinkFeedback(null);
      setSaveError(null);
      setCelebration(null);
      setIsClosing(false);
      saving.current = false;
    });

    currentMonitor().then((mo) => {
      setMonitorName(mo?.name || "");
    });

    return () => {
      countdownListener.then(unlisten => unlisten());
      closedListener.then(unlisten => unlisten());
    };
  }, []);

  useEffect(() => {
    // Linux / Windows 不注册系统级全局 Esc（XGrabKey / RegisterHotKey）：
    // 它会吞掉其他应用的按键且偶发漏注销。改由提醒窗口自身聚焦后的 keydown
    // 处理；窗口隐藏后收不到按键，不会干扰其他应用。
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      const now = Date.now();
      if (now - lastEscAt.current < 500) return;
      lastEscAt.current = now;
      void getCurrentWindow()
        .isVisible()
        .then((visible) => {
          if (visible) hideWindowAction("skipped");
        })
        .catch(() => {});
    };

    if (usesLocalEscape) {
      document.addEventListener("keydown", handleKeyDown);
    }

    return () => {
      if (usesLocalEscape) {
        document.removeEventListener("keydown", handleKeyDown);
      }
    };
  }, [usesLocalEscape]);

  useEffect(() => {
    if (!monitorName) return;
    listen(TauriEvent.WINDOW_MOVED, async () => {
      console.log("TauriEvent.WINDOW_MOVED", monitorName);
      const mo = await currentMonitor();
      if (mo?.name !== monitorName) {
        // 外接屏幕变化时，隐藏窗口
        const win = await getCurrentWindow();
        invoke("hide_reminder_window", { label: win.label });
      }
    });
  }, [monitorName]);

  useEffect(() => {
    const storeUpdate = async () => {
      // 桌面预览 / 商店截图没有 store：给一套与移动端 demo 快照一致的假数据，
      // 否则进度条与杯量永远是 0。走 preview 通道，不写真实 store。
      if (isDemoPreview()) {
        setQuickAmounts(normalizeQuickAmounts(undefined));
        setWater({ gold: 1500, drink: 1200 });
        return;
      }
      const config_store = await load(STORE_NAME.config, { autoSave: false });
      const drinkHistory = await load(STORE_NAME.drink_history, {
        autoSave: false,
      });
      const [goldSetting, drink = 0] = await Promise.all([
        config_store.get<{
          gold: number;
          quickAmounts?: unknown;
        }>("alert"),
        drinkHistory.get<DrinkHistoryValue>(todayDate),
      ]);
      // 跨端配对后提醒里的进度也要算上对端水量，与今日页、通知进度同一口径。
      const remote = await readTodayCache(todayDate);

      const amounts = normalizeQuickAmounts(goldSetting?.quickAmounts);
      setQuickAmounts((previous) =>
        previous.length === amounts.length &&
        previous.every((value, index) => value === amounts[index])
          ? previous
          : amounts
      );

      setWater({
        gold: Number(goldSetting?.gold) || 0,
        drink: normalizeDrinkDay(drink, Number(goldSetting?.gold) || 0).total + remote,
      });
      if (!shownLogged.current) {
        // 窗口是预创建/复用的：只有真正可见时才算一次曝光，避免启动预热时多报。
        const visible = await getCurrentWindow()
          .isVisible()
          .catch(() => false);
        if (!visible) return;
        shownLogged.current = true;
        const goal = Number(goldSetting?.gold) || 0;
        const total = normalizeDrinkDay(drink, goal).total;
        track("fullscreen_reminder_shown", {
          trigger: "desktop",
          progress_bucket: progressBucket(total, goal),
        });
      }
    };

    storeUpdate();
  }, [countdown]);

  /** 达标庆祝：先暂停原生倒计时，再读连续天数并铺满整屏。 */
  async function startGoalCelebration(updated: DrinkReceipt, session: string) {
    // 失败不阻塞庆祝：拿不到这条命令时最多是窗口被倒计时关掉。
    await invoke("hold_reminder_countdown").catch(() => {});
    const streak = await getStreak();
    setCelebration({
      total: updated.total,
      streakDays: streak?.current ?? 0,
      nextDay: streak ? streak.current + 1 : 0,
      session,
    });
  }

  /** 庆祝收尾：淡出并关闭提醒窗口，与「记完就关」保持同一套埋点。 */
  function finishCelebration() {
    const session = celebration?.session;
    setCelebration(null);
    setIsClosing(true);
    if (session) hideWindowAction("confirmed", session).catch(console.error);
  }

  /**
   * 写入这一杯；会话仍然有效时对瞬时失败自动补一次。
   *
   * requestId 由会话 id 决定，重试是幂等的：即便第一次其实已经落盘，
   * 第二次也只会拿到 added=false 的回执，不会多算一杯。
   */
  async function recordDrink(session: string, ml: number): Promise<DrinkReceipt> {
    try {
      return await invoke<DrinkReceipt>("record_reminder_drink", { amount: ml, session });
    } catch (error) {
      // 会话已结束 / 已被新一轮提醒替换时不再重试，重试也会被同一道校验拦下。
      const current = await invoke<string | null>("get_reminder_session").catch(() => null);
      if (current !== session) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, SAVE_RETRY_DELAY_MS));
      return await invoke<DrinkReceipt>("record_reminder_drink", { amount: ml, session });
    }
  }

  /**
   * 失败收尾：会话已经没了（或已被新一轮替换）说明这一轮提醒结束了，
   * 提示用户去饮水记录页补记；会话还在则说明是真的没写进去，
   * 把原生错误原样带出来，不再用一句兜底文案盖掉原因。
   */
  async function reportSaveFailure(session: string | null, error: unknown) {
    const current = await invoke<string | null>("get_reminder_session").catch(() => null);
    if (!current || current !== session) {
      setSaveError({ key: "desktop.reminder.sessionEnded" });
      // 会话已经结束时倒计时与 Esc 可能都已失效，主动收掉窗口，
      // 避免留下一个点「跳过」也关不掉的全屏僵尸窗口。
      // 若窗口已经属于新一轮会话，则保留它。
      if (current) return;
      const visible = await getCurrentWindow()
        .isVisible()
        .catch(() => false);
      if (visible) hideWindowAction("skipped");
      return;
    }
    setSaveError({
      key: "desktop.reminder.saveFailed",
      detail: error instanceof Error ? error.message : String(error ?? ""),
    });
  }

  const handleWaterSelection = async (ml: number, index: number) => {
    if (saving.current) return;
    saving.current = true;
    setSaveError(null);
    track("fullscreen_drink_click", { amount_bucket: amountBucket(ml), source: "fullscreen" });
    let session: string | null = null;
    try {
      // Refresh on click: a reused window can still hold the previous session
      // before the first countdown event of its next presentation arrives.
      session = await invoke<string | null>("get_reminder_session");
      if (!session) throw new Error(t("desktop.reminder.sessionEnded"));
      const wasReached = water.gold > 0 && water.drink >= water.gold;
      const updated = await recordDrink(session, ml);
      // receipt 只含本机水量，必须补回对端缓存，否则进度条会瞬间倒退。
      const remote = await readTodayCache(todayDate);
      setWater({ gold: updated.goal, drink: updated.total + remote });
      trackDrinkRecorded(updated, ml, "fullscreen");
      // 刚好喝到目标的这一笔：停倒计时 → 整屏庆祝 → 由 finishCelebration 关窗，
      // 必须先于「直接发通知并关窗」，否则用户在最后几秒达标时窗口会被抢走。
      if (updated.goalReached && updated.added && !wasReached) {
        await startGoalCelebration(updated, session);
        saving.current = false;
        return;
      }
      if (updated.goalReached) {
        sendNativeNotification(
          t("desktop.reminder.goalToast.title"),
          t("desktop.reminder.goalToast.body")
        ).catch(console.error);
      }
      // 先暂停原生倒计时，避免最后一秒「时间到」抢在反馈播完前关窗。
      await invoke("hold_reminder_countdown").catch(() => {});
      // 就地反馈：被点的按钮水位上涨 + ✓，进度条同时前进；播完再淡出。
      feedbackToken.current += 1;
      setDrinkFeedback({ index, amount: ml, token: feedbackToken.current });
      await new Promise((resolve) => window.setTimeout(resolve, FEEDBACK_MS));
      setIsClosing(true);
      window.setTimeout(() => {
        hideWindowAction("confirmed", session ?? undefined).catch(console.error);
        setIsClosing(false);
        saving.current = false;
      }, isLinux ? 100 : 300);
    } catch (error) {
      console.error("保存饮水记录失败:", error);
      await reportSaveFailure(session, error);
      saving.current = false;
    }
  };

  const progress = water.gold > 0 ? (water.drink / water.gold) * 100 : 0;

  return (
    <div
      onContextMenu={(e) => {
        if (process.env.NODE_ENV === "production") e.preventDefault();
      }}
      className={`reminder-page min-h-screen flex items-center justify-center relative transition-opacity duration-300 ${
        isClosing ? "opacity-0" : "opacity-100"
      }`}
    >
      <div className="absolute top-16 left-1/2 -translate-x-1/2 bg-white/30 backdrop-blur-sm px-4 py-2 rounded-full text-gray-700 text-base font-medium shadow-sm border border-white/20 transition-transform duration-300">
        {t("desktop.reminder.autoClose", { seconds: countdown })}
      </div>
      <div
        className={`bg-white/30 backdrop-blur-sm p-8 rounded-2xl shadow-lg max-w-lg w-full z-10 border border-white/20 transition-all duration-100 ${
          isClosing ? "scale-95 opacity-0" : "scale-100 opacity-100"
        }`}
      >
        <h2 className="text-2xl font-bold text-center mb-6 text-blue-600">
          {t("mobile.fullscreen.heading")}
        </h2>
        <p className="text-gray-600 text-center mb-8">
          {reminderTextKey ? t(reminderTextKey) : ""}
        </p>

        <div className="mb-8">
          <div className="flex justify-between text-sm text-gray-600 mb-2">
            <span>{t("desktop.reminder.drank", { amount: water.drink })}</span>
            <span>{t("desktop.reminder.goal", { amount: water.gold })}</span>
          </div>
          <Progress value={progress <= 100 ? progress : 100} className="h-2" />
        </div>

        <div className="grid grid-cols-2 gap-4">
          {quickAmounts.map((ml, index) => {
            // 被点的那一格播放「水位上涨 + ✓」；其余按钮保持原样，不整体变灰。
            const done = drinkFeedback?.index === index ? drinkFeedback : null;
            return (
              <button
                key={index}
                tabIndex={-1}
                onClick={() => handleWaterSelection(ml, index)}
                className="group relative flex items-center justify-center overflow-hidden p-6 rounded-xl transition-all duration-300 cursor-pointer bg-blue-50 hover:bg-blue-100 hover:scale-105 active:scale-95 text-blue-700"
              >
                {done && (
                  <span
                    key={`wave-${done.token}`}
                    aria-hidden="true"
                    className="drink-wave pointer-events-none absolute inset-0 bg-gradient-to-t from-sky-500/30 via-sky-400/15 to-transparent"
                  />
                )}
                {done ? (
                  <span
                    key={`done-${done.token}`}
                    className="drink-done-quick absolute inset-0 flex flex-col items-center justify-center"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
                      <Check className="h-5 w-5" strokeWidth={2.6} />
                    </span>
                    <span className="mt-0.5 text-[11px] font-medium text-emerald-600">
                      {t("mobile.today.record.done", { amount: ml })}
                    </span>
                  </span>
                ) : (
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-medium">{ml}</span>
                    <span className="text-lg text-blue-600/90">ml</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-6 text-center">
          {saveError && (
            <div role="alert" className="mb-2">
              <p className="text-red-600">{t(saveError.key)}</p>
              {saveError.detail && (
                <p className="mt-1 break-words text-xs text-red-500/80">{saveError.detail}</p>
              )}
            </div>
          )}
          <button
            onClick={() => hideWindowAction("skipped")}
            tabIndex={-1}
            className="text-gray-500 hover:text-gray-700 text-sm inline-flex items-center gap-1.5 transition-colors duration-300 cursor-pointer"
          >
            {t("mobile.fullscreen.skip")}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 达标整屏庆祝：盖住提醒页，点任意位置或 2.6 秒后自动关窗。 */}
      {celebration && (
        <GoalCelebration
          total={celebration.total}
          streakDays={celebration.streakDays}
          nextDay={celebration.nextDay}
          onClose={finishCelebration}
        />
      )}
    </div>
  );
}
