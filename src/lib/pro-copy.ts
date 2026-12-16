/**
 * Pro 介绍页与手机端 Pro 面板共用的对比表行定义。
 *
 * Pro 专属能力置顶（接力、临时接管、记录合并、历史合并、配置同步），其余按统计分组。
 * 免费版会合并今天的记录（含逐条明细），只有历史不合并；这一差别在表下注明，
 * 避免把免费能力误标成付费项。桌面页渲染成三列表格，手机端渲染成逐行卡片，
 * 行 key 必须两端一致。
 */
import type { MessageKey } from "@/lib/i18n";

export const PRO_COMPARE_ROWS = [
  "ring",
  "takeover",
  "records",
  "settings",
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
