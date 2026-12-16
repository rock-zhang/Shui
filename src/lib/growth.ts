import { invoke } from "@tauri-apps/api/core";

/** 徽章计量方式，决定「需求文案」怎么拼（见 growth.tsx 的 badgeRequirement）。 */
export type GrowthBadgeKind = "streak" | "volume" | "cups" | "morning" | "periods";

export interface GrowthBadge {
  id: string;
  /** 徽章名统一英文，不进词典。 */
  name: string;
  kind: GrowthBadgeKind;
  target: number;
  progress: number;
  unlocked: boolean;
  /** `YYYY-MM-DD`；未解锁为 null。 */
  unlockedAt: string | null;
}

export interface GrowthProfile {
  badges: GrowthBadge[];
  unlockedBadges: number;
  totalBadges: number;
  totalLiters: number;
  activeDays: number;
  streakCurrent: number;
  streakBest: number;
  /** 有未看过的新徽章 id；首读（未 ack 基线）恒为空。 */
  newBadges: string[];
  /** 是否做过首次基线 ack；false 时前端静默补一次基线，不弹历史徽章。 */
  baselineSeen: boolean;
}

/**
 * 读取徽章墙数据。全部由账本派生，不落快照。
 *
 * 非 Tauri 环境（浏览器预览、静态导出首帧）返回 null，调用方直接不渲染徽章区，
 * 和 `getStreak` 一样处理。
 */
export async function getGrowthProfile(): Promise<GrowthProfile | null> {
  try {
    return await invoke<GrowthProfile>("get_growth_profile");
  } catch {
    return null;
  }
}

/**
 * 标记徽章已看过（只影响庆祝去重，第一次调用同时补上基线标记）。
 */
export async function ackGrowth(badges: string[]): Promise<void> {
  try {
    await invoke("ack_growth", { badges });
  } catch {
    // 浏览器预览或写入失败时静默：下次读取会再提醒一次，不影响任何数值。
  }
}

/** 徽章进度百分比（0~100）。 */
export function badgeProgress(badge: GrowthBadge): number {
  if (badge.unlocked) return 100;
  if (badge.target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((badge.progress / badge.target) * 100)));
}
