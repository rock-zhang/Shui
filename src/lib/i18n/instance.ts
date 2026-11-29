/**
 * i18next 单例。
 *
 * 资源全量内联打包（词典共一千余行、约几十 KB），无需按语言懒加载。
 * 语言不由实例的当前状态决定：t() 每次调用显式传 lng，语言完全由 React
 * 状态驱动，静态导出的 SSR 与客户端 hydration 因此天然一致。
 *
 * 插值语法与旧版手写 formatMessage 对齐：{name} 单大括号、不做 HTML 转义
 * （词典全部是自有文案，不含用户输入）。缺 key 时返回 key 本身。
 */
import i18next from "i18next";
import { resources } from "./messages";

const instance = i18next.createInstance();

void instance.init({
  resources,
  // 首帧固定中文，与 provider 的 hydration 基准一致；实际语言由 t() 的 lng 覆盖。
  lng: "zh-CN",
  fallbackLng: "en-US",
  // 词典是扁平 key（如 "common.cancel"），禁用 "." 分层与命名空间拆分。
  keySeparator: false,
  nsSeparator: false,
  interpolation: { prefix: "{", suffix: "}", escapeValue: false },
  parseMissingKeyHandler: (key) => key,
});

export default instance;
