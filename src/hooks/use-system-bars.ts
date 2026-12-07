"use client";

import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTheme } from "next-themes";
import { usePlatform } from "./use-platform";

/**
 * 系统状态栏 / 手势导航条与页面用同一底色。
 *
 * Android 由 XML 主题 + WindowInsets 控制，JSON 主题（values / values-night）
 * 只能跟随系统深浅色，而 App 内的 next-themes 可以独立选择，所以必须显式同步；
 * iOS 走窗口的 `overrideUserInterfaceStyle`，效果一样：状态栏图标与页面同明暗。
 */
export function useSystemBars() {
  const { resolvedTheme } = useTheme();
  const { isMobile } = usePlatform();

  useEffect(() => {
    if (!isMobile || !resolvedTheme) return;

    const dark = resolvedTheme === "dark";
    const apply = () => {
      invoke("set_system_bar_theme", { dark }).catch(() => {
        // 桌面浏览器预览没有这个原生命令，静默忽略。
      });
    };

    apply();
    // 从系统设置页 / 分享面板返回时，部分 ROM 会重绘系统栏，再刷一次。
    const onVisible = () => {
      if (document.visibilityState === "visible") apply();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [isMobile, resolvedTheme]);
}
