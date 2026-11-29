"use client";

import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { usePlatform } from "./use-platform";

/**
 * 把原生侧真实的状态栏高度写进 CSS 变量 `--app-inset-top`。
 *
 * edge-to-edge 下 Android WebView 的 `env(safe-area-inset-top)` 只反映屏幕
 * 挖孔深度，拿不到状态栏高度：没有刘海/挖孔的设备（典型是模拟器）恒为 0，
 * 顶栏就会压到状态栏文字下面。原生侧用 WindowInsets 取真实值，CSS 再与
 * env() 取最大值，两种设备都能正确避让。
 */
export function useSafeAreaInset() {
  const { isAndroid } = usePlatform();

  useEffect(() => {
    if (!isAndroid) return;

    let cancelled = false;
    const apply = () => {
      invoke<number>("get_status_bar_inset")
        .then((top) => {
          if (cancelled || typeof top !== "number") return;
          document.documentElement.style.setProperty(
            "--app-inset-top",
            `${Math.max(0, top)}px`
          );
        })
        .catch(() => {
          // 桌面浏览器预览没有这个原生命令，静默忽略。
        });
    };

    apply();
    // 从系统设置页 / 分享面板返回、或 WebView 被重建时再取一次。
    const onVisible = () => {
      if (document.visibilityState === "visible") apply();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isAndroid]);
}
