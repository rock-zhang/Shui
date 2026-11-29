/**
 * 语言偏好的类型、解析与持久化。
 *
 * SUPPORTED_LOCALES 清单是唯一事实来源：新增语言时扩展清单与匹配表，
 * Locale 类型、校验、检测、语言选择器全部自动跟随，业务代码零改动。
 *
 * 偏好同时写两处：
 * - localStorage 镜像：静态导出首帧同步读取，避免先中文后英文的闪烁；
 * - Tauri config store 的 `language`：Rust / Kotlin 原生侧读取同一份偏好。
 */

/** 应用支持的语言清单，顺序即语言选择器的展示顺序。 */
export const SUPPORTED_LOCALES = [
  "zh-CN",
  "zh-TW",
  "en-US",
  "es-ES",
  "pt-BR",
  "ja-JP",
  "de-DE",
  "fr-FR",
  "ko-KR",
] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];
export type LanguagePreference = "system" | Locale;

/** 系统语言无法识别时的兜底语言（非中文环境一律落英文）。 */
export const DEFAULT_LOCALE: Locale = "en-US";

/**
 * 语言选择器里每种语言的展示名，统一用该语言的自我称呼（中文、English、
 * Español），不随界面语言翻译——用户要靠母语认出自己的语言。
 * 新增语言时在此加一行，语言选择器自动多出该选项。
 */
export const LOCALE_DISPLAY_NAMES: Record<Locale, string> = {
  "zh-CN": "中文",
  "zh-TW": "繁體中文",
  "en-US": "English",
  "es-ES": "Español",
  "pt-BR": "Português (Brasil)",
  "ja-JP": "日本語",
  "de-DE": "Deutsch",
  "fr-FR": "Français",
  "ko-KR": "한국어",
};

/**
 * BCP 47 前缀 → 应用语言匹配表，按声明顺序命中第一个。
 * zh 系必须先列繁体后列简体再列裸 zh：zh-TW / zh-Hant-TW / zh-HK 归繁中，
 * 裸 zh 与 zh-Hans、zh-SG 归简中兜底。
 */
const LOCALE_MATCHERS = [
  { prefix: "zh-hant", locale: "zh-TW" },
  { prefix: "zh-tw", locale: "zh-TW" },
  { prefix: "zh-hk", locale: "zh-TW" },
  { prefix: "zh-mo", locale: "zh-TW" },
  { prefix: "zh-cn", locale: "zh-CN" },
  { prefix: "zh-sg", locale: "zh-CN" },
  { prefix: "zh-my", locale: "zh-CN" },
  { prefix: "zh", locale: "zh-CN" },
  { prefix: "en", locale: "en-US" },
  { prefix: "es", locale: "es-ES" },
  { prefix: "pt", locale: "pt-BR" },
  { prefix: "ja", locale: "ja-JP" },
  { prefix: "de", locale: "de-DE" },
  { prefix: "fr", locale: "fr-FR" },
  { prefix: "ko", locale: "ko-KR" },
] as const satisfies readonly { prefix: string; locale: Locale }[];

/** localStorage 镜像键，区别于原生配置里的 `language`。 */
export const LANGUAGE_MIRROR_KEY = "shui-language";
export const LANGUAGE_STORE_KEY = "language";

export function isLocale(value: unknown): value is Locale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value as string);
}

export function isLanguagePreference(
  value: unknown
): value is LanguagePreference {
  return value === "system" || isLocale(value);
}

/** 单个语言标签匹配清单（"zh" / "zh-CN" / "zh-Hans" 均命中 zh 前缀）。 */
function matchLanguageTag(tag: string): Locale | null {
  for (const { prefix, locale } of LOCALE_MATCHERS) {
    if (tag === prefix || tag.startsWith(`${prefix}-`)) return locale;
  }
  return null;
}

/** 把 BCP 47 语言标签归一成应用支持的语言。 */
export function localeFromLanguageTag(tag: string | undefined | null): Locale {
  return matchLanguageTag((tag ?? "").toLowerCase()) ?? DEFAULT_LOCALE;
}

/** 系统语言按 navigator.languages 顺序逐个匹配清单，全部未命中落兜底。 */
export function detectSystemLocale(): Locale {
  // SSG 预渲染无 navigator：固定中文作为首帧基准，客户端 hydration 同基准，见 provider。
  if (typeof navigator === "undefined") return "zh-CN";
  const languages = navigator.languages;
  const candidates =
    languages && languages.length > 0
      ? languages
      : navigator.language
        ? [navigator.language]
        : [];
  for (const tag of candidates) {
    const matched = matchLanguageTag(tag.toLowerCase());
    if (matched) return matched;
  }
  return DEFAULT_LOCALE;
}

export function resolveLocale(
  preference: LanguagePreference,
  systemLocale: Locale = detectSystemLocale()
): Locale {
  return preference === "system" ? systemLocale : preference;
}

export function readStoredPreference(): LanguagePreference {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(LANGUAGE_MIRROR_KEY);
    return isLanguagePreference(raw) ? raw : "system";
  } catch {
    return "system";
  }
}

export function writeStoredPreference(preference: LanguagePreference): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LANGUAGE_MIRROR_KEY, preference);
  } catch {
    // 镜像失败只影响首帧，不影响本次运行。
  }
}
