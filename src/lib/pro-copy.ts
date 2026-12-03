/**
 * Pro 介绍页与手机端 Pro 面板共用的对比表行定义。
 *
 * 行序以「跨端接力提醒」这个主打卖点开头：谁负责提醒 → 临时接管 →
 * 记录放在哪 → 会不会重复算 → 进度 → 换设备怎么办。桌面页把它们渲染成
 * 三列表格，手机端渲染成逐行堆叠的卡片，因此行 key 必须两端一致。
 */
import type { MessageKey } from "@/lib/i18n";

export const PRO_COMPARE_ROWS = [
  "ring",
  "takeover",
  "time",
  "record",
  "dedupe",
  "progress",
  "settings",
  "offline",
  "history",
  "heatmap",
  "export",
] as const;

export type ProCompareRow = (typeof PRO_COMPARE_ROWS)[number];

export function proCompareKey(
  row: ProCompareRow,
  column: "label" | "free" | "pro"
): MessageKey {
  return `pro.compare.row.${row}.${column}` as MessageKey;
}
