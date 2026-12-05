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

/**
 * 平台席位：值是本机 deviceId，空串表示空席。
 * 用 deviceId 而不是 uid：同一账号登录两台设备时 uid 相同，按 uid 占席无法区分。
 */
export interface CrossDeviceSlots {
  desktop: string;
  mobile: string;
}

export interface CrossDeviceRoom {
  roomId: string;
  inviteCode: string;
  /** 有房间读写权限的账号 uid（去重）。同一账号的两台设备只占一项。 */
  members: string[];
  timezone: string;
  slots: CrossDeviceSlots;
  /** deviceId → uid 的归属表；设备列表与移除都以它为准。 */
  owners: Record<string, string>;
  /**
   * 当前负责提醒的设备 deviceId。免费层不参与提醒裁决，但落盘快照与 Pro 层
   * 共用同一份记录，缺这个字段会让 Pro 接管瞬间显示成「无人负责」。
   */
  primaryDevice: string;
  /**
   * 房间档位。免费创建为 free；买断用户的 Pro 层接管时把房间升为 pro，
   * 免费层只透传不修改，保证落盘快照在两层之间可以互相复用。
   */
  tier: "free" | "pro";
}

/** 已配对 = 两个席位都有人；不能用 members.length 判断（同账号只占 1 个 uid）。 */
export function isCrossDevicePaired(
  room: { slots: CrossDeviceSlots } | null | undefined
): boolean {
  return Boolean(room && room.slots.desktop && room.slots.mobile);
}

/** 一台设备的只读展示态。 */
export interface CrossDeviceDevice {
  /** 本机持久生成的设备标识，设备列表与移除操作的主键。 */
  deviceId: string;
  /** 该设备的登录账号；同一账号的两台设备此项相同。 */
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
