export const STORE_NAME = {
  reminder_history: "reminder_history_store.json",
  config: "config_store.json",
  drink_history: "drink_history_store.json",
  // 多端同步的配对信息（房间快照）：落盘后重启才能自动恢复同步。
  sync: "sync_store.json",
  // 对端今日水量的轻量缓存：桌面小窗、菜单栏进度环在独立窗口里读取。
  crossDevice: "cross_device_today_store.json",
  // Play 买断权益缓存：离线时也能保持已购状态。
  entitlement: "entitlement_store.json",
  // 云备份开关与上次备份时间：本机元数据，不参与云快照。
  cloud: "cloud_backup_store.json",
};

/**
 * Firebase Auth 的持久化 key 包含 app 名：换个名字就会生成新的匿名 uid，
 * 买断权益、跨端房间和云备份都会对不上。跨端、权益、Pro 同步必须共用这个名字。
 */
export const FIREBASE_APP_NAME = "shui-sync";

export const PLATFORM_OS = {
  LINUX: "linux",
  MACOS: "macos",
  IOS: "ios",
  FREEBSD: "freebsd",
  DRAGONFLY: "dragonfly",
  NETBSD: "netbsd",
  OPENBSD: "openbsd",
  SOLARIS: "solaris",
  ANDROID: "android",
  WINDOWS: "windows",
};
