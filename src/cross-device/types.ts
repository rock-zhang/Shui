/**
 * 免费版「今日同步」的数据契约。
 *
 * 只覆盖免费能力：配对、presence、今日饮水进度。
 * 历史合并、配置同步、提醒接管属于 Pro，不在这里出现。
 */
export type CrossDeviceRole = "desktop" | "mobile";

export type CrossDeviceStatus =
  | "disabled"
  | "connecting"
  | "waiting"
  | "connected"
  | "offline"
  | "error";

export interface CrossDeviceSlots {
  desktop: string;
  mobile: string;
}

export interface CrossDeviceRoom {
  roomId: string;
  inviteCode: string;
  members: string[];
  timezone: string;
  slots: CrossDeviceSlots;
  /**
   * 房间档位。免费创建为 free；买断用户的 Pro 层接管时把房间升为 pro，
   * 免费层只透传不修改，保证落盘快照在两层之间可以互相复用。
   */
  tier: "free" | "pro";
}

/** 一台设备的只读展示态。 */
export interface CrossDeviceDevice {
  uid: string;
  role: CrossDeviceRole | null;
  platform: string;
  isSelf: boolean;
  online: boolean;
  lastSeen: number;
}

/** 云端 drink 文档里的一条记录，字段与私有 Pro 实现保持一致。 */
export interface CrossDeviceEntry {
  amount: number;
  timestamp: string;
  requestId: string;
  type: string;
  tzOffset?: number | null;
}

/** 云端 drink/{dateKey} 的完整内容。 */
export interface CrossDeviceRemoteDay {
  dateKey: string;
  entries: CrossDeviceEntry[];
  revokedRequestIds: string[];
  goal: number;
  legacyTotal: number;
}

/** 今日合计：本地 + 对端，按 requestId 去重后的结果。 */
export interface CrossDeviceToday {
  dateKey: string;
  total: number;
  goal: number;
  localAmount: number;
  remoteAmount: number;
  /** 对端独有的记录（已与本地去重、已剔除撤销），供各端明细列表补行展示。 */
  entries: CrossDeviceEntry[];
}

export interface CrossDeviceState {
  status: CrossDeviceStatus;
  room: CrossDeviceRoom | null;
  devices: CrossDeviceDevice[];
  today: CrossDeviceToday | null;
  syncing: boolean;
  lastSyncedAt: number | null;
  error: string | null;
}

export const INITIAL_CROSS_DEVICE_STATE: CrossDeviceState = {
  status: "disabled",
  room: null,
  devices: [],
  today: null,
  syncing: false,
  lastSyncedAt: null,
  error: null,
};

/** 与 Pro 共用同一阈值：3 次 15 分钟心跳没有回执就认为离线。 */
export const CROSS_DEVICE_STALE_MS = 45 * 60 * 1000;
