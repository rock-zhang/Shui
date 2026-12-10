"use client";

import { useEffect, useState } from "react";
import { MobileApp } from "@/components/mobile/mobile-app";
import { MobileSplash } from "@/components/mobile/splash-screen";
import { detectPlatform } from "@/lib/mobile";

type Shell = "loading" | "mobile" | "desktop";

/**
 * Tauri mobile loads the root index.html, so the mobile shell lives here rather
 * than behind a redirect (which would flash a white page on a static export).
 * The desktop window still points at /setting/, so this stays a no-op for it.
 */
export default function Home() {
  const [shell, setShell] = useState<Shell>("loading");
  // 开屏只在本次 WebView 生命周期里播一次：React 树在前后台切换时不重挂。
  const [splashOpen, setSplashOpen] = useState(true);

  useEffect(() => {
    const kind = detectPlatform();
    setShell(kind === "android" || kind === "ios" ? "mobile" : "desktop");
  }, []);

  return (
    <>
      {shell === "mobile" ? (
        <MobileApp key="app" />
      ) : (
        // Neutral first frame: no desktop flash, no hydration mismatch.
        <div
          key="placeholder"
          className="h-dvh w-full bg-background"
          aria-hidden="true"
        />
      )}
      {/* 从首帧就盖住 WebView 的空白底：先按「loading」渲染，确认是桌面后再撤掉。
          key 固定，平台判定完成后同一个实例继续播，不会重头再来。 */}
      {shell !== "desktop" && splashOpen && (
        <MobileSplash key="splash" onDone={() => setSplashOpen(false)} />
      )}
    </>
  );
}
