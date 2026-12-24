/**
 * 付费功能与免费代码之间的公开契约。
 *
 * 免费仓（GitHub）只提供 `src/pro/index.ts` 的空实现；私有仓（Gitee）
 * 提供真实 `proModule`。两边共享的页面只能依赖这里的类型和接口，
 * 不得直接 import `src/pro/` 下的任何实现文件，否则免费仓会编译失败。
 */
import type { ComponentType } from "react";
import type { Entitlement } from "@/lib/entitlement";

export type ProDeviceRole = "desktop" | "mobile";

export type ProSyncStatus =
  | "disabled"
  | "connecting"
  | "waiting"
  | "synced"
  | "offline"
  | "error";

/** 房间成员的展示态；由同步层拼好后只读下发。 */
export interface ProSyncDevice {
  /** 设备标识：同一账号的两台设备 uid 相同，设备列表与移除都以它为主键。 */
  deviceId: string;
  uid: string;
  /** 对端还没上报过 presence 时为 null。 */
  role: ProDeviceRole | null;
  /** macos / windows / ios / android 等；未知时为空串。 */
  platform: string;
  isSelf: boolean;
  isPrimary: boolean;
  available: boolean;
  /** active / locked / paused / unreachable 等，仅用于展示。 */
  reason: string;
  lastSeen: number;
}

export interface ProSyncRoom {
  roomId: string;
  members: string[];
  /** 席位（值是 deviceId）；两个席位都占了才算配对成功。 */
  slots?: { desktop: string; mobile: string };
}

/** 已配对 = 两个席位都有人；同账号两台设备只占 1 个 uid，不能用人数判断。 */
export function proRoomPaired(room: ProSyncRoom | null | undefined): boolean {
  const slots = room?.slots;
  return Boolean(slots && slots.desktop && slots.mobile);
}

/**
 * 共享页面真正会读到的同步状态子集。
 * 私有仓的完整 `SyncState` 结构上兼容本接口，可直接传给监听器。
 */
export interface ProSyncState {
  status: ProSyncStatus;
  room: ProSyncRoom | null;
  /** 两个席位都占了才算配对成功。 */
  paired: boolean;
  isPrimary: boolean;
  devices: ProSyncDevice[];
  /** 最近一次被房间设置覆盖的时刻；null 表示没被覆盖过。 */
  configAppliedAt: number | null;
  /** 配对后还没确认合并的预览；null 表示没有待确认的加入。 */
  pendingMerge: unknown | null;
  /** 下一次提醒的绝对时刻；无人负责或未知时为 null。 */
  nextReminderAt: number | null;
}

export interface ProSyncCardProps {
  variant?: "desktop" | "mobile";
  /** 桌面端已有页面级标题时关闭，避免标题重复。 */
  showTitle?: boolean;
  /** 移动端没有 /setting/pro 路由，由调用方打开 Pro 介绍面板。 */
  onUpgrade?: () => void;
}

/** 统计页传给 Pro 面板的一天；与 DrinkDaySummary 结构兼容。 */
export interface ProStatsDay {
  key: string;
  date: Date;
  total: number;
  goal: number;
  completed: boolean;
}

export interface StatsPanelProps {
  /** 最近 365 天，按时间从旧到新。 */
  days: ProStatsDay[];
  goal: number;
  /** 当前选中的周期：7 / 30 / 365。 */
  period: number;
}

export interface PurchaseCardProps {
  variant?: "desktop" | "mobile";
}

export interface ProModule {
  /** 真实同步卡片；免费版为 null（由调用方渲染升级 Pro 提示）。 */
  readonly SyncCard: ComponentType<ProSyncCardProps> | null;
  /** 冷启动恢复已配对房间；免费版为空实现。 */
  restoreSync(role: ProDeviceRole): Promise<void>;
  /** 订阅同步状态；返回退订函数。免费版直接返回空退订。 */
  subscribe(listener: (state: ProSyncState) => void): () => void;
  /** 校正后的当前时间；同步层未加载时退化为本机时间。 */
  nowMs(): number;
  /** 当前权益；免费版永远返回 free。 */
  getEntitlement(): Promise<Entitlement>;
  /** 订阅权益变化；返回退订函数。 */
  subscribeEntitlement(listener: (entitlement: Entitlement) => void): () => void;
  /** Google Play 商品价格；免费版、非 Android 或商品未配置时返回 null。 */
  getBillingPrice(): Promise<string | null>;
  /** 年度统计、热力图与导出；免费版为 null。 */
  readonly StatsPanel: ComponentType<StatsPanelProps> | null;
  /** 购买/恢复买断；免费版为 null。 */
  readonly PurchaseCard: ComponentType<PurchaseCardProps> | null;
  /** 启动菜单栏进度环（内部自行判断权益）；返回停止函数。 */
  startTrayRing(): () => void;
}

/**
 * 对端心跳失联阈值：3 次 15 分钟心跳。托盘与今日页据此判断
 * 「对端承诺的提醒」是否还值得展示。
 */
export const PRO_STALE_AFTER_MS = 45 * 60 * 1000;

/**
 * 对端「不可达」阈值：1 次心跳（15 分钟）+ 3 分钟余量。
 *
 * 提醒归属必须用它而不是失联阈值：桌面 App 一旦被杀，它的存在会一直
 * 冻结在最后一次心跳上，房间里的 primaryDevice 也永远指着它。两端
 * 都要等 45 分钟过期才敢接手，中间这 45 分钟桌面不响、手机停表、服务端
 * 也不推给任何人——整个提醒链彻底静默。
 * 18 分钟足够覆盖一次心跳丢失与短时网络抖动，又不至于让桌面崩溃后
 * 长时间无人提醒。
 */
export const PRO_UNREACHABLE_AFTER_MS = 18 * 60 * 1000;

export const EMPTY_PRO_SYNC_STATE: ProSyncState = {
  status: "disabled",
  room: null,
  paired: false,
  isPrimary: false,
  devices: [],
  configAppliedAt: null,
  pendingMerge: null,
  nextReminderAt: null,
};

/**
 * 平台标识 → 设备称呼。专有名词不进 i18n，托盘与同步卡片共用一份，
 * 避免两处各写一套（改一处忘另一处就会出现「macOS」和「电脑」混用）。
 */
const PLATFORM_LABELS: Record<string, string> = {
  macos: "macOS",
  windows: "Windows",
  linux: "Linux",
  ios: "iPhone",
  android: "Android",
};

/** 认不出的平台返回 null，调用方按角色（手机 / 电脑）兜底。 */
export function platformLabel(platform: string): string | null {
  return PLATFORM_LABELS[platform] ?? null;
}
