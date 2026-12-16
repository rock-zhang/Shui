"use client";

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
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
    // 只有「点通知主体」会拉起 App 并留下这个标记——锁屏 / 灵动岛的杯量按钮
    // 现在不再拉起 App，点完就地更新卡片。这里照旧让位：用户点完通知就想看到
    // 结果，再压 2.2 秒的水壶动画会让人以为「App 半天没起来」。
    invoke<number | null>("peek_pending_reminder")
      .then((amount) => {
        if (typeof amount === "number" && amount > 0) setSplashOpen(false);
      })
      .catch(() => {
        // 桌面端 / Android 没有这个命令，照常播开屏。
      });
  }, []);

  return (
    <>
      {shell === "mobile" ? (
        // 开屏还盖在上面时不要播礼炮：动画会整段躲在开屏底下，用户什么都看不到。
        <MobileApp key="app" splashReady={!splashOpen} />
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
