/**
 * 词典聚合层。词典本体在 dictionaries/ 下按语言拆分：
 * - zh-CN.ts 是 MessageKey 的权威来源，新增文案先加中文
 * - 其他语言词典用 satisfies Record<MessageKey, string> 对齐，缺键编译报错
 * - 新增语言：加 dictionaries/{locale}.ts，在 resources 里注册一行即可
 */
import { zhCN, type MessageKey } from "./dictionaries/zh-CN";
import { enUS } from "./dictionaries/en-US";
import { esES } from "./dictionaries/es-ES";
import { ptBR } from "./dictionaries/pt-BR";
import { jaJP } from "./dictionaries/ja-JP";
import { deDE } from "./dictionaries/de-DE";
import { zhTW } from "./dictionaries/zh-TW";
import { frFR } from "./dictionaries/fr-FR";
import { koKR } from "./dictionaries/ko-KR";

export type { MessageKey };

/** i18next resources：{ 语言: { 命名空间: 词典 } }，实例配置见 instance.ts。 */
export const resources = {
  "zh-CN": { translation: zhCN },
  "zh-TW": { translation: zhTW },
  "en-US": { translation: enUS },
  "es-ES": { translation: esES },
  "pt-BR": { translation: ptBR },
  "ja-JP": { translation: jaJP },
  "de-DE": { translation: deDE },
  "fr-FR": { translation: frFR },
  "ko-KR": { translation: koKR },
} as const;

/** 星期 key 的类型安全映射，避免动态拼接字符串绕过 MessageKey 约束。 */
export const WEEKDAY_SHORT_KEYS = [
  "weekday.short.0",
  "weekday.short.1",
  "weekday.short.2",
  "weekday.short.3",
  "weekday.short.4",
  "weekday.short.5",
  "weekday.short.6",
] as const satisfies readonly MessageKey[];

export const WEEKDAY_LONG_KEYS = [
  "weekday.long.0",
  "weekday.long.1",
  "weekday.long.2",
  "weekday.long.3",
  "weekday.long.4",
  "weekday.long.5",
  "weekday.long.6",
] as const satisfies readonly MessageKey[];
