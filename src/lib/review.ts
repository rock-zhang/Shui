import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { track } from "./analytics";
import { isSideloadBuild } from "./mobile";

/**
 * 应用内评分（Play In-App Review）的触发侧。
 *
 * 分工：资格判定（连续达标、冷却、次数）全在 Rust `review.rs`，这里只负责
 * 「什么时候问」以及「问完收尾」。原因有两个：
 *
 * 1. 门槛用到的数据（连续达标天数、达标天数）本来就只在原生侧，前端再算一遍
 *    必然出现两套口径。
 * 2. 记状态必须落 store，不能落 localStorage——清 WebView 缓存会抹掉冷却期。
 *
 * 时机刻意选在「启动/回前台后的空闲时刻」，不是达标那一刻：那时
 * `GoalCelebration` 正在整屏播放，评分卡会跟庆祝动效抢屏；而 Play 也明确要求
 * 不要在用户刚完成操作时打断当前任务。
 */

export interface ReviewDecision {
  shouldPrompt: boolean;
  /** 判定原因码（ok / streak / depth / cooldown / exhausted），仅用于排查。 */
  reason: string;
  streak: number;
  askCount: number;
  /**
   * 本次生效的连续达标门槛：默认 2，可被 `config_store` 的 `reviewMinStreak` 覆盖，
   * 系统通知被彻底关掉的设备再自动 +2。排查「为什么没弹」时先看这个。
   */
  minStreak: number;
}

/**
 * 落地后等多久再问。
 *
 * 前面这几秒里首屏要渲染、可能有通知三步引导浮层、也可能刚从通知点进来要弹全屏
 * 提醒。等到这些都落定，才轮得到评分。
 */
const PROMPT_DELAY_MS = 8_000;

/** 进程内最多尝试一次；冷却与次数上限的兜底在 Rust 侧，这里只是省掉重复 IPC。 */
let attempted = false;

/** 仅供测试复位。 */
export function __resetReviewAttempt(): void {
  attempted = false;
}

/** 「差一天」埋点每个 App 版本只记一次，靠这个 key 记住已记过的版本号。 */
const BLOCKED_VERSION_KEY = "shui:review-blocked-version";

/**
 * 门槛没过时，只在「差最后一天」这个临界点记一条，每个版本一次。
 *
 * 全量打 reason 没有意义（每次启动都会重复），但完全不记等于线上永远回答不了
 * 「为什么一个都没弹」——差一天的人数恰恰是调门槛最需要的依据。
 */
async function trackBlockedOnce(decision: ReviewDecision): Promise<void> {
  if (decision.reason !== "streak") return;
  if (decision.streak + 1 !== decision.minStreak) return;

  let version = "";
  try {
    version = await getVersion();
    if (window.localStorage.getItem(BLOCKED_VERSION_KEY) === version) return;
  } catch {
    // 拿不到版本号 / 存不了：照打，宁可重复一次也不丢数据。
  }

  track("in_app_review_blocked", {
    reason: decision.reason,
    streak: decision.streak,
    min_streak: decision.minStreak,
  });

  if (version) {
    try {
      window.localStorage.setItem(BLOCKED_VERSION_KEY, version);
    } catch {
      // 存储不可用就下次再记，不影响功能。
    }
  }
}

/**
 * 挂载评分触发监听：启动时、以及每次回到前台时各排一次定时器。
 *
 * `isBusy` 由调用方提供当前是否有整屏浮层（全屏提醒），命中就放弃本次，
 * 交给下一次回前台再试。
 *
 * 返回清理函数。
 */
export function mountInAppReview(isBusy: () => boolean): () => void {
  // 浏览器预览与侧载包（非 Play 渠道）没有评分 API，直接不挂。
  if (isSideloadBuild()) return () => {};

  let timer: number | undefined;

  const attempt = async () => {
    if (attempted) return;
    attempted = true;
    // 失败时区分是「判定命令挂了」还是「Play 不可用」，否则两种问题混在一条事件里。
    let stage: "decision" | "request" = "decision";
    try {
      const decision = await invoke<ReviewDecision>("get_review_decision");
      stage = "request";
      if (!decision.shouldPrompt) {
        void trackBlockedOnce(decision);
        return;
      }

      // 等浮层落定再确认一次：等待期间用户可能进了全屏提醒，或者切走了 App
      // （Activity 不在前台时 Play 一定拒绝请求）。
      if (document.visibilityState !== "visible" || isBusy()) {
        attempted = false;
        track("in_app_review_deferred", { streak: decision.streak });
        return;
      }

      await invoke("request_in_app_review");
      track("in_app_review_requested", {
        streak: decision.streak,
        ask_count: decision.askCount + 1,
        min_streak: decision.minStreak,
      });
    } catch (error) {
      // 非 Play 安装、Play 服务缺失、配额已满：一律静默降级，绝不给用户看报错。
      track("in_app_review_unavailable", {
        stage,
        message: String(error).slice(0, 120),
      });
    }
  };

  const schedule = () => {
    if (attempted || timer !== undefined) return;
    if (document.visibilityState !== "visible") return;
    timer = window.setTimeout(() => {
      timer = undefined;
      void attempt();
    }, PROMPT_DELAY_MS);
  };

  const onVisible = () => {
    if (document.visibilityState === "visible") schedule();
    else if (timer !== undefined) {
      // 已经切到后台：定时器继续跑没有意义，而且此时请求必被拒。
      window.clearTimeout(timer);
      timer = undefined;
    }
  };

  schedule();
  document.addEventListener("visibilitychange", onVisible);

  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    if (timer !== undefined) window.clearTimeout(timer);
  };
}
