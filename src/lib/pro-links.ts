/**
 * Pro 相关的外部地址。
 *
 * Pro 只在 Google Play 手机端买断；桌面端不收费，登录同一 Google 账号
 * 即按 uid 解锁。这里只负责把用户送到商店或下载页。
 */

/** Google Play 上的公版应用：免费下载，Pro 在应用内原地解锁。 */
export const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.shui.app";

/** 旧名保留：Pro 已在公版应用内原地解锁，与 PLAY_STORE_URL 同一地址。 */
export const PRO_STORE_URL = PLAY_STORE_URL;

/**
 * App Store 上的 iOS 版本。
 *
 * 数字 ID（Adam ID）取自 App Store Connect → App 信息 → Apple ID。
 * 已上架：iOS 端展示 App Store 入口，同时用于检查更新
 * （iOS 没有应用内更新 API，只能查 App Store 最新版本）；
 * 留空只在尚未上架时使用，避免打开一个不存在的页面。
 */
export const APP_STORE_ID = "6846720190";

export const APP_STORE_URL = APP_STORE_ID
  ? `https://apps.apple.com/app/id${APP_STORE_ID}`
  : "";

/**
 * 官网首页。
 *
 * 官网现在只列 Pro 桌面端包（按平台自选），不再提供免费桌面包；
 * 免费桌面版走 GitHub Releases。手机端引导下载桌面版时直接打开官网首页。
 */
export const DOWNLOAD_URL = "https://getshui.com/";

/**
 * Pro 桌面包兜底地址。
 *
 * 能读到当前平台/架构时用 resolveProDesktopUrl() 直接打开对应安装包；
 * 读不到（浏览器预览、手机端、未授予 os 权限）时退回官网首页。
 */
export const PRO_DESKTOP_URL = "https://getshui.com/";

/** 官网下载区 Pro 包的实际托管地址。 */
const PRO_DOWNLOAD_BASE =
  "https://pub-5b54de85e9c54b86b0dbf1d3f715cdff.r2.dev";

/** 平台 + 架构 → 官网文件名。改名或换版本时同步官网下载区。 */
const PRO_DESKTOP_FILES: Record<string, Record<string, string>> = {
  macos: {
    aarch64: "Shui-Pro-macOS-aarch64.dmg",
    x86_64: "Shui-Pro-macOS-x64.dmg",
  },
  windows: {
    x86_64: "Shui-Pro-Windows-x64-setup.exe",
    aarch64: "Shui-Pro-Windows-arm64-setup.exe",
    x86: "Shui-Pro-Windows-x86-setup.exe",
  },
  linux: {
    x86_64: "Shui-Pro-Linux-x86_64.deb",
    aarch64: "Shui-Pro-Linux-aarch64.deb",
  },
};

/**
 * 按宿主平台与 CPU 架构选 Pro 桌面包直链；无法匹配时回落到官网下载页。
 *
 * 纯函数：平台/架构的读取放在调用方，便于在浏览器预览和单测里覆盖。
 */
export function resolveProDesktopUrl(platform: string, arch: string): string {
  const file = PRO_DESKTOP_FILES[platform]?.[arch];
  return file ? `${PRO_DOWNLOAD_BASE}/${file}` : PRO_DESKTOP_URL;
}
