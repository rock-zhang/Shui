"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";
import { refreshNativeWidget } from "@/lib/mobile";
import {
  detectSystemLocale,
  isLanguagePreference,
  readStoredPreference,
  resolveLocale,
  writeStoredPreference,
  LANGUAGE_MIRROR_KEY,
  LANGUAGE_STORE_KEY,
  type LanguagePreference,
  type Locale,
} from "./locales";
import instance from "./instance";
import type { MessageKey } from "./messages";

type Params = Record<string, string | number>;

interface I18nValue {
  locale: Locale;
  preference: LanguagePreference;
  setPreference: (preference: LanguagePreference) => void;
  t: (key: MessageKey, params?: Params) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

/** 客户端用 layout effect，保证首屏绘制前就切到系统语言；服务端退回 effect。 */
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** 偏好写回 config store，供 Rust / Kotlin 原生侧读取；浏览器预览没有 store。 */
async function persistPreference(preference: LanguagePreference) {
  try {
    const store = await load(STORE_NAME.config, { autoSave: false });
    await store.set(LANGUAGE_STORE_KEY, preference);
    await store.save();
  } catch {
    // 非 Tauri 环境或存储失败时，localStorage 镜像仍然有效。
  }
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] =
    useState<LanguagePreference>("system");
  // 固定 zh-CN 作为首帧，服务端与 hydration 首渲染必须一致。
  const [systemLocale, setSystemLocale] = useState<Locale>("zh-CN");
  const touched = useRef(false);

  // 首帧统一用 system + zh-CN，避免静态导出的服务端 HTML 与客户端不一致；
  // layout effect 会在浏览器绘制前读镜像与系统语言，因此不会出现中文闪一下。
  useIsomorphicLayoutEffect(() => {
    setPreferenceState(readStoredPreference());
    setSystemLocale(detectSystemLocale());
  }, []);

  // 以 store 为准回填一次，并监听外部语言变化：
  // - storage：浏览器多标签页 / 共享 localStorage 的窗口之间同步；
  // - store://change：Tauri 多窗口（提醒窗口隐藏复用）之间同步；
  // - languagechange：系统语言在运行中变化时，system 模式跟随。
  // 监听在首次读取之前注册，避免挂载瞬间的写入被漏掉（缓解镜像丢失时的首帧滞后）。
  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    let unlistenStore: (() => void) | undefined;

    const readStore = async (): Promise<LanguagePreference | null> => {
      try {
        const store = await load(STORE_NAME.config, { autoSave: false });
        const stored = await store.get<unknown>(LANGUAGE_STORE_KEY);
        return isLanguagePreference(stored) ? stored : null;
      } catch {
        // 浏览器预览或首次启动没有 store。
        return null;
      }
    };

    const applyExternal = (next: LanguagePreference) => {
      if (cancelled) return;
      setPreferenceState(next);
      writeStoredPreference(next);
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key !== LANGUAGE_MIRROR_KEY) return;
      applyExternal(isLanguagePreference(event.newValue) ? event.newValue : "system");
    };
    window.addEventListener("storage", onStorage);

    const onLanguageChange = () => setSystemLocale(detectSystemLocale());
    window.addEventListener("languagechange", onLanguageChange);

    void listen("store://change", (event) => {
      const payload = event.payload as {
        key?: unknown;
        path?: unknown;
        value?: unknown;
      } | null;
      if (payload?.key !== LANGUAGE_STORE_KEY) return;
      // 只有 config store 的 `language` 才算语言偏好，其它 store 的同名键忽略。
      if (
        typeof payload.path !== "string" ||
        !payload.path.endsWith(STORE_NAME.config)
      ) {
        return;
      }
      // 直接用负载里的值，不在事件处理里回读 store：Rust 侧是持有 store 锁同步
      // 派发本事件的，回读会把计时线程和设置页一起堵死（见 localization::apply_preference）。
      if (isLanguagePreference(payload.value)) applyExternal(payload.value);
    })
      .then((unlisten) => {
        if (cancelled) unlisten();
        else unlistenStore = unlisten;
      })
      .catch(() => {
        // 浏览器预览没有 Tauri 事件总线。
      });

    void readStore().then((stored) => {
      if (cancelled || !stored || touched.current) return;
      setPreferenceState(stored);
      writeStoredPreference(stored);
    });

    return () => {
      cancelled = true;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("languagechange", onLanguageChange);
      unlistenStore?.();
    };
  }, []);

  const locale = useMemo(
    () => resolveLocale(preference, systemLocale),
    [preference, systemLocale]
  );

  useIsomorphicLayoutEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const setPreference = useCallback((next: LanguagePreference) => {
    touched.current = true;
    setPreferenceState(next);
    writeStoredPreference(next);
    // 原生界面（iOS 小组件 / 灵动岛）的文案跟随 App 内语言，由 Rust 随快照下发：
    // 偏好写进 store 之后再叫醒原生取舍一次，否则那块文案会停在旧语言上。
    void persistPreference(next).then(refreshNativeWidget);
  }, []);

  const t = useCallback(
    (key: MessageKey, params?: Params) =>
      instance.t(key as string, { lng: locale, ...(params ?? {}) }),
    [locale]
  );

  const value = useMemo<I18nValue>(
    () => ({ locale, preference, setPreference, t }),
    [locale, preference, setPreference, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) {
    throw new Error("useI18n must be used inside I18nProvider");
  }
  return value;
}
