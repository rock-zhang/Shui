/**
 * Pro 相关的外部地址。
 *
 * Pro 只在 Google Play 手机端买断；桌面端不收费，登录同一 Google 账号
 * 即按 uid 解锁。这里只负责把用户送到商店或下载页。
 */

/** Google Play 上的 Pro 独立应用；免费版包名是 com.shui.app.foss。 */
export const PRO_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.shui.app";

/** 官网下载页：同时提供桌面版与开源 Android 包，免费用户走这里。 */
export const DOWNLOAD_URL = "https://getshui.com/#download";

/**
 * 桌面 Pro 下载页。
 * TODO(Pro 分发): dmg 上传到官网 apk 目录后，替换为具体文件地址。
 */
export const PRO_DESKTOP_URL = "https://getshui.com/#download";
