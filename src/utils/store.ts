import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";

export async function getGeneralConfig() {
  const store = await load(STORE_NAME.config, { autoSave: false });
  const [generalSetting] = await Promise.all([
    store.get<{
      isAutoStart: boolean;
      isCountDown: boolean;
      isFullScreen: boolean;
      /** "all"：所有显示器都铺全屏；"primary"：只铺主显示器。 */
      fullScreenScope?: string;
      isSound?: boolean;
      isDesktopWidget?: boolean;
      isDesktopWidgetAlwaysOnTop?: boolean;
      isTrayProgress?: boolean;
    }>("general"),
  ]);

  // 旧版本升级上来的用户，没有 isFullScreen 配置，默认开启全屏
  const isFullScreen = generalSetting?.isFullScreen === false ? false : true;

  return {
    ...generalSetting,
    isFullScreen,
    // 旧版本没有这个字段：默认所有屏都铺，与 Rust 侧口径一致。
    fullScreenScope:
      generalSetting?.fullScreenScope === "primary" ? "primary" : "all",
  };
}
