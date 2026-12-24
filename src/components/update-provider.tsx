"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { toast } from "sonner";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { detectPlatform, isSideloadBuild } from "@/lib/mobile";
import { APP_STORE_ID } from "@/lib/pro-links";

/** 侧载 Android 版本清单响应，与 Rust `sideload_check_update` 对齐。 */
export type SideloadCheck = {
  available: boolean;
  currentVersion: string;
  latest: {
    version: string;
    notes: string;
    apkUrl: string;
    sha256: string;
  } | null;
};

/** Play In-App Updates 查询结果，与 Kotlin `PlayUpdatePlugin.buildResult` 对齐。 */
type PlayCheck = {
  available: boolean;
  latestVersion?: string;
  availableVersionCode?: number;
  downloaded?: boolean;
  downloading?: boolean;
};

/** Play FLEXIBLE 更新流程的启动结果。 */
type PlayStartResult = {
  started?: boolean;
  canceled?: boolean;
  failed?: boolean;
  reason?: string;
};

/** App Store Lookup 结果，与 Rust `ios_check_update` 对齐。 */
type StoreCheck = {
  available: boolean;
  latestVersion: string | null;
};

/**
 * 更新渠道：
 * - desktop：tauri-plugin-updater 自更新；
 * - sideload：Android 侧载包，拉 GitHub Release 清单自更新；
 * - play：Android Play 包，走 Google 官方 In-App Updates（FLEXIBLE）；
 * - ios：App Store 包，只能查商店版本并引导跳转 App Store。
 */
type UpdateChannel = "desktop" | "sideload" | "play" | "ios";

/**
 * 冷启动时网络还没回来，先用上次结果点亮红点，避免「刚打开没提示、
 * 过几秒突然冒出来」的跳变。存的是「服务端最新版本号」而不是布尔值，
 * 这样覆盖安装后版本追平，恢复时比对当前版本就能自动归零。
 *
 * 同时记录渠道：Play 是 versionCode 推导出的版本，侧载/桌面/iOS 是版本
 * 字符串，不同渠道的缓存不能互相覆盖。
 */
const CACHE_KEY = "shui:update-state";

/** 启动后延迟首查：避开首屏渲染与启动期的资源争抢。 */
const FIRST_CHECK_DELAY_MS = 8_000;
/** 常驻轮询周期。6 小时足够——发版不是分钟级事件。 */
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** 回前台补查的最小间隔，避免频繁切前后台反复打接口。 */
const FOREGROUND_MIN_GAP_MS = 60 * 60 * 1000;

type CachedState = {
  channel: UpdateChannel | null;
  version: string | null;
  checkedAt: number;
  seen: boolean;
};

type CheckOutcome = {
  version: string | null;
  downloaded: boolean;
  downloading: boolean;
};

const EMPTY_OUTCOME: CheckOutcome = {
  version: null,
  downloaded: false,
  downloading: false,
};

/** 语义版本比较：a > b 返回 true。解析失败按 0 处理，不抛异常。 */
function versionGt(a: string, b: string): boolean {
  const parse = (value: string) =>
    value
      .trim()
      .replace(/^v/i, "")
      .split(/[.\-+]/)
      .map((part) => Number.parseInt(part, 10) || 0);
  const left = parse(a);
  const right = parse(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const x = left[i] ?? 0;
    const y = right[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

function readCache(): CachedState | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedState> | null;
    if (typeof parsed !== "object" || parsed === null) return null;
    const channel =
      parsed.channel === "desktop" ||
      parsed.channel === "sideload" ||
      parsed.channel === "play" ||
      parsed.channel === "ios"
        ? parsed.channel
        : null;
    return {
      channel,
      version: typeof parsed.version === "string" ? parsed.version : null,
      checkedAt: typeof parsed.checkedAt === "number" ? parsed.checkedAt : 0,
      seen: parsed.seen === true,
    };
  } catch {
    return null;
  }
}

function writeCache(next: CachedState) {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(next));
  } catch {
    // 隐私模式 / 存储写满：红点退化为单次会话内有效，不影响功能。
  }
}

/**
 * 当前包走哪条更新链路；null 表示不检查更新。
 *
 * - 桌面端：tauri-plugin-updater。
 * - Android 侧载包：Rust 在页面脚本前注入 `__SHUI_SIDELOAD__ = true`。
 * - Android Play 包：注入 false，走 Play In-App Updates。
 * - iOS：只有配置了 App Store ID 才查商店版本；未配置时没有可比对的
 *   目标版本，直接不启用，避免每次启动都打一个注定失败的接口。
 */
function detectUpdateChannel(): UpdateChannel | null {
  const host = detectPlatform();
  if (host === "ios") return APP_STORE_ID ? "ios" : null;
  if (host === "android") return isSideloadBuild() ? "sideload" : "play";
  return "desktop";
}

/** 已经本地化好的错误，catch 时直接展示，不再二次分类。 */
class UserFacingError extends Error {}

/**
 * 把原生 / 网络错误归一成四类，文案由词典渲染。
 *
 * 过去直接把 `error.message` 塞进 toast，中文界面会突然出现一段英文的
 * reqwest / updater 原文，英文界面也可能混进中文。原始错误仍打到 console，
 * 但用户只看到当前语言下能理解的说明。
 */
const UPDATE_ERROR_KEYS: Record<string, MessageKey> = {
  network: "updater.error.network",
  notFound: "updater.error.notFound",
  signature: "updater.error.signature",
  unknown: "updater.error.unknown",
};

function classifyUpdateError(error: unknown): MessageKey {
  const message = (
    error instanceof Error ? error.message : String(error)
  ).toLowerCase();
  if (/signature|minisign|verif|checksum|digest/.test(message)) {
    return UPDATE_ERROR_KEYS.signature;
  }
  if (/\b404\b|not found|no such file|targetnotfound/.test(message)) {
    return UPDATE_ERROR_KEYS.notFound;
  }
  if (
    /network|dns|connect|timeout|timed out|offline|unreachable|http|request failed/.test(
      message
    )
  ) {
    return UPDATE_ERROR_KEYS.network;
  }
  return UPDATE_ERROR_KEYS.unknown;
}

export type UpdateContextValue = {
  /** 是否有可用更新。 */
  available: boolean;
  latestVersion: string | null;
  /** 当前包能否自己下载安装（桌面 / Android 侧载 / Play 应用内更新）。 */
  selfUpdate: boolean;
  /** 当前包是否支持检查更新（iOS 未配置商店 ID 时为 false）。 */
  canCheck: boolean;
  /** 当前更新渠道，null 表示未启用检查。 */
  channel: UpdateChannel | null;
  /** 用户是否已经在「我」/关于页看过，用于决定 tab 红点是否显示。 */
  seen: boolean;
  checking: boolean;
  installing: boolean;
  /** 0-100。Android 侧载来自原生下载回调，桌面来自 updater 事件。 */
  progress: number;
  /** Play FLEXIBLE：更新已下载完成，点按钮调 completeUpdate 重启生效。 */
  readyToRestart: boolean;
  /** Play FLEXIBLE：后台正在下载更新。 */
  downloading: boolean;
  /** Play 服务不可用（侧载安装的 Play 包），保留「前往商店」兜底入口。 */
  storeFallback: boolean;
  /** 手动检查（无更新 / 失败会 toast）。 */
  checkNow: () => Promise<void>;
  /** 进入「我」tab 或关于页时调用，灭掉 tab 红点。 */
  markSeen: () => void;
  /** 下载并拉起安装。 */
  install: () => Promise<void>;
};

const UpdateContext = createContext<UpdateContextValue | null>(null);

/**
 * 全局更新状态。
 *
 * 为什么要在 Provider 里统一：tab 红点、关于页版本号、移动端「我」tab 的
 * 更新行是三个互不相邻的位置，各自 new 一个 hook 会各自发请求、各自维护
 * 状态，出现「红点亮着但按钮说已是最新」这种自相矛盾。
 *
 * 四条渠道共用同一套「是否有新版 / seen / 红点」状态，只是取数方式不同：
 * 桌面与侧载走自更新，Play 走官方 In-App Updates，iOS 查 App Store 版本
 * 后引导跳转商店。
 */
export function UpdateProvider({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [channel, setChannel] = useState<UpdateChannel | null>(null);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [seen, setSeen] = useState(true);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState(0);
  const [readyToRestart, setReadyToRestart] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [storeFallback, setStoreFallback] = useState(false);
  const lastCheckedAt = useRef(0);
  // 检查中不并发再来一次（定时器与回前台可能撞上）。
  const inFlight = useRef(false);
  /**
   * 检查结果同时写进 ref：`runCheck` 必须保持引用稳定，否则它一变，
   * 下面的定时器 effect 就会重建——首查延迟被无限推迟，永远查不到。
   */
  const latestVersionRef = useRef<string | null>(null);
  const seenRef = useRef(true);
  const channelRef = useRef<UpdateChannel | null>(null);
  const readyRef = useRef(false);

  useEffect(() => {
    const detected = detectUpdateChannel();
    channelRef.current = detected;
    setChannel(detected);
  }, []);

  /** 拉一次远端最新版本号；无更新返回 null。 */
  const fetchLatest = useCallback(async (): Promise<CheckOutcome> => {
    const current = channelRef.current;
    if (!current) return EMPTY_OUTCOME;

    if (current === "sideload") {
      const result = await invoke<SideloadCheck>("sideload_check_update");
      return {
        ...EMPTY_OUTCOME,
        version: result.available && result.latest ? result.latest.version : null,
      };
    }

    if (current === "play") {
      const result = await invoke<PlayCheck>("play_update_check");
      setStoreFallback(false);
      return {
        version: result.available ? result.latestVersion ?? "" : null,
        downloaded: result.downloaded === true,
        downloading: result.downloading === true,
      };
    }

    if (current === "ios") {
      const currentVersion = await getVersion();
      const result = await invoke<StoreCheck>("ios_check_update", {
        appStoreId: APP_STORE_ID,
        currentVersion,
      });
      return {
        ...EMPTY_OUTCOME,
        version:
          result.available && result.latestVersion ? result.latestVersion : null,
      };
    }

    const update = await check();
    return { ...EMPTY_OUTCOME, version: update?.version ?? null };
  }, []);

  /** 落一次检查结果：同步 state、ref 与缓存，避免三处漂移。 */
  const applyResult = useCallback((outcome: CheckOutcome, at: number) => {
    const version = outcome.version;
    const sameVersion = version !== null && latestVersionRef.current === version;
    // 同一个版本重复检查不要重置「已读」，否则每次轮询红点都重新冒出来。
    const nextSeen = version === null ? true : sameVersion ? seenRef.current : false;
    latestVersionRef.current = version;
    seenRef.current = nextSeen;
    readyRef.current = outcome.downloaded;
    setLatestVersion(version);
    setSeen(nextSeen);
    setReadyToRestart(outcome.downloaded);
    setDownloading(outcome.downloading);
    writeCache({
      channel: channelRef.current,
      version,
      checkedAt: at,
      seen: nextSeen,
    });
    return { sameVersion, nextSeen };
  }, []);

  /**
   * 执行一次检查。`manual` 为 false 时全程静默——定时检查失败不能弹 toast
   * 打断用户（离线、GitHub 抽风、Play 服务不可用都会走到这里）。
   */
  const runCheck = useCallback(
    async (manual: boolean) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setChecking(true);
      try {
        const outcome = await fetchLatest();
        const now = Date.now();
        lastCheckedAt.current = now;
        applyResult(outcome, now);
        if (manual) {
          if (outcome.version) {
            toast.success(
              t("settings.about.updateFound", { version: outcome.version })
            );
          } else {
            toast(t("updater.upToDate"));
          }
        }
      } catch (error) {
        // Play 服务不可用（侧载安装的 Play 包 / 无 Play 服务）：保留商店入口兜底。
        if (channelRef.current === "play") setStoreFallback(true);
        // 定时检查静默；手动才把真实原因露出来。
        if (manual) {
          console.error("检查更新失败:", error);
          toast.error(t("updater.checkFailed"), {
            description: t(classifyUpdateError(error)),
          });
        }
      } finally {
        inFlight.current = false;
        setChecking(false);
      }
    },
    [applyResult, fetchLatest, t]
  );

  // 冷启动：用缓存先点亮，再按当前版本校准，避免覆盖安装后误报。
  useEffect(() => {
    if (!channel) return;
    const cached = readCache();
    if (!cached) return;
    // 渠道变了（或旧版缓存没记渠道）不采信，避免 Play 与侧载的版本号串台。
    if (cached.channel && cached.channel !== channel) return;
    lastCheckedAt.current = cached.checkedAt;
    if (!cached.version) return;
    getVersion()
      .then((current) => {
        if (versionGt(cached.version as string, current)) {
          latestVersionRef.current = cached.version;
          seenRef.current = cached.seen;
          setLatestVersion(cached.version);
          setSeen(cached.seen);
        }
      })
      .catch(() => {
        // 浏览器预览拿不到原生版本号：直接采信缓存，便于调 UI。
        latestVersionRef.current = cached.version;
        seenRef.current = cached.seen;
        setLatestVersion(cached.version);
        setSeen(cached.seen);
      });
  }, [channel]);

  // 定时检查：延迟首查 + 常驻轮询。
  useEffect(() => {
    if (!channel) return;
    const first = window.setTimeout(
      () => void runCheck(false),
      FIRST_CHECK_DELAY_MS
    );
    const timer = window.setInterval(
      () => void runCheck(false),
      CHECK_INTERVAL_MS
    );
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [channel, runCheck]);

  // 回前台补查：手机上 App 可能挂后台好几天，定时器会被系统冻结/节流。
  // 已有待装更新时强制重查——用户很可能刚从安装界面回来，版本已经变了。
  useEffect(() => {
    if (!channel) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const stale = Date.now() - lastCheckedAt.current;
      if (latestVersionRef.current || stale > FOREGROUND_MIN_GAP_MS) {
        void runCheck(false);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [channel, runCheck]);

  // Android 侧载：原生下载线程派发 DOM 事件上报进度。
  useEffect(() => {
    if (channel !== "sideload") return;
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail;
      if (typeof detail === "number") {
        setProgress(Math.min(100, Math.max(0, Math.round(detail))));
      }
    };
    window.addEventListener("shui:update-progress", handler);
    return () => window.removeEventListener("shui:update-progress", handler);
  }, [channel]);

  // Android Play FLEXIBLE：原生下载状态变化派发 DOM 事件，下载完成后把按钮
  // 切到「重启完成更新」，用户不用退出重进就能看到。
  useEffect(() => {
    if (channel !== "play") return;
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ state?: string }>).detail;
      const state = detail?.state;
      if (!state) return;
      if (state === "downloaded") {
        readyRef.current = true;
        setReadyToRestart(true);
        setDownloading(false);
        return;
      }
      if (state === "pending" || state === "downloading" || state === "installing") {
        setDownloading(true);
        return;
      }
      if (state === "failed" || state === "canceled") {
        readyRef.current = false;
        setReadyToRestart(false);
        setDownloading(false);
      }
    };
    window.addEventListener("shui:play-update-status", handler);
    return () => window.removeEventListener("shui:play-update-status", handler);
  }, [channel]);

  const checkNow = useCallback(() => runCheck(true), [runCheck]);

  const markSeen = useCallback(() => {
    if (seenRef.current) return;
    seenRef.current = true;
    setSeen(true);
    writeCache({
      channel: channelRef.current,
      version: latestVersionRef.current,
      checkedAt: lastCheckedAt.current,
      seen: true,
    });
  }, []);

  /** Android 侧载：授权检查 → 下载校验 → 拉起系统安装器。 */
  const installAndroid = useCallback(async () => {
    const canInstall = await invoke<boolean>("sideload_can_install").catch(
      () => false
    );
    if (!canInstall) {
      await invoke("sideload_open_install_settings").catch(() => {});
      throw new UserFacingError(t("updater.needInstallPermission"));
    }
    // 重新取一次清单：缓存里的版本可能已过期，下载地址与摘要以最新为准。
    const result = await invoke<SideloadCheck>("sideload_check_update");
    if (!result.available || !result.latest) {
      throw new UserFacingError(t("updater.noUpdate"));
    }
    const path = await invoke<string>("sideload_download_update", {
      info: result.latest,
    });
    await invoke("sideload_install_apk", { path });
  }, [t]);

  const install = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setInstalling(true);
    setProgress(0);
    try {
      const current = channelRef.current;
      if (current === "sideload") {
        await installAndroid();
        return;
      }

      if (current === "play") {
        // 已下载完成：直接让 Play 重启并切换版本。
        if (readyRef.current) {
          await invoke("play_update_complete");
          return;
        }
        const result = await invoke<PlayStartResult>("play_update_start");
        // 用户拒绝更新：静默回到原界面，不弹错误。
        if (result.canceled) return;
        if (!result.started) {
          throw new UserFacingError(t("updater.error.unknown"));
        }
        setDownloading(true);
        toast.success(t("updater.play.backgroundDownload"));
        // 立即回查一次：小包可能已经下载完成，直接切到「重启完成更新」。
        window.setTimeout(() => void runCheck(false), 800);
        return;
      }

      if (current !== "desktop") {
        throw new UserFacingError(t("updater.error.unknown"));
      }

      const update = await check();
      if (!update) throw new UserFacingError(t("updater.noUpdate"));

      let downloaded = 0;
      let contentLength = 0;
      await update.downloadAndInstall((event) => {
        switch (event.event) {
          case "Started":
            contentLength = (event.data.contentLength as number) ?? 0;
            break;
          case "Progress":
            downloaded += event.data.chunkLength;
            if (contentLength > 0) {
              setProgress(
                Math.min(100, Math.round((downloaded / contentLength) * 100))
              );
            }
            break;
          case "Finished":
            setProgress(100);
            break;
        }
      });
      await relaunch();
    } catch (error) {
      console.error("更新安装失败:", error);
      const description =
        error instanceof UserFacingError
          ? error.message
          : t(classifyUpdateError(error));
      toast.error(t("updater.installFailed"), { description });
      setProgress(0);
    } finally {
      inFlight.current = false;
      setInstalling(false);
    }
  }, [installAndroid, runCheck, t]);

  const value: UpdateContextValue = {
    available: latestVersion !== null,
    latestVersion,
    selfUpdate:
      channel === "desktop" || channel === "sideload" || channel === "play",
    canCheck: channel !== null,
    channel,
    seen,
    checking,
    installing,
    progress,
    readyToRestart,
    downloading,
    storeFallback,
    checkNow,
    markSeen,
    install,
  };

  return (
    <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>
  );
}

/**
 * 读取全局更新状态。
 *
 * Provider 之外调用返回一个安全的空状态，而不是抛错——这样单独渲染某个
 * 组件（测试、局部预览）不会整个白屏。
 */
export function useUpdate(): UpdateContextValue {
  const context = useContext(UpdateContext);
  if (context) return context;
  return {
    available: false,
    latestVersion: null,
    selfUpdate: false,
    canCheck: false,
    channel: null,
    seen: true,
    checking: false,
    installing: false,
    progress: 0,
    readyToRestart: false,
    downloading: false,
    storeFallback: false,
    checkNow: async () => {},
    markSeen: () => {},
    install: async () => {},
  };
}
