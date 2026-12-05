"use client";

import { useEffect, useState } from "react";
import { PLATFORM_OS } from "@/lib/constants";
import { detectPlatform, type PlatformKind } from "@/lib/mobile";

/**
 * 宿主平台检测。
 *
 * 首帧固定按 `web` 输出，挂载后再检测真实宿主：服务端（静态导出）拿不到
 * 平台，如果客户端首帧就直接给出 `macos`，SSR 与客户端渲染的 HTML 在
 * `disabled`、条件分支上会不一致，React 会报 hydration mismatch 并重生成整棵树。
 * 代价是桌面专属控件在首帧短暂禁用，一帧后恢复。
 */
export function usePlatform() {
  const [kind, setKind] = useState<PlatformKind>("web");

  useEffect(() => {
    setKind(detectPlatform());
  }, []);

  // On some webviews the native bridge is injected a tick after the first
  // render; retry once so macOS drag regions never get stuck disabled.
  useEffect(() => {
    if (kind !== "web") return;
    const retry = detectPlatform();
    if (retry !== "web") setKind(retry);
  }, [kind]);

  const isAndroid = kind === PLATFORM_OS.ANDROID;
  const isIOS = kind === PLATFORM_OS.IOS;
  const isMacOS = kind === PLATFORM_OS.MACOS;
  const isWindows = kind === PLATFORM_OS.WINDOWS;
  const isLinux = kind === PLATFORM_OS.LINUX;
  const isMobile = isAndroid || isIOS;

  return {
    kind,
    isAndroid,
    isIOS,
    isMacOS,
    isWindows,
    isLinux,
    isMobile,
    isDesktop: !isMobile,
    isTauri: kind !== "web",
  };
}
