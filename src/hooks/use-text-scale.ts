"use client";

import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { detectPlatform } from "@/lib/mobile";

/**
 * 系统字号倍率 → CSS 变量 `--text-scale`。
 *
 * WKWebView 不传递 Dynamic Type：用户在 iOS 设置里把「文字大小」调大后，
 * 页面里写死的 px 仍按原样渲染。这里向原生要一次 UIFontMetrics 的真实倍率，
 * 写进根元素，由 globals.css 的 `.m-text-*` 系列只缩放承载主要信息的排版。
 *
 * 上限 1.35：无障碍超大字号（AX5）能到 2.3 倍，直接套在 34px 大标题、44px
 * 控件和两列卡片上会把布局撑破；截断后仍明显大于默认，且不会出现截断省略。
 *
 * 只处理「进程还在、人从设置页回来」这一次：冷启动由挂载时的首读覆盖。
 */
const MAX_SCALE = 1.35;

export function useTextScale() {
  useEffect(() => {
    if (detectPlatform() !== "ios") return;
    let cancelled = false;

    const apply = async () => {
      try {
        const result = await invoke<{ scale?: number }>("text_scale");
        if (cancelled) return;
        const raw = typeof result?.scale === "number" ? result.scale : 1;
        const scale = Math.min(Math.max(raw, 1), MAX_SCALE);
        document.documentElement.style.setProperty(
          "--text-scale",
          scale.toFixed(3)
        );
      } catch {
        // 浏览器预览 / 原生桥未就绪：保持默认排版。
      }
    };

    void apply();
    const onVisible = () => {
      if (document.visibilityState === "visible") void apply();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      document.documentElement.style.removeProperty("--text-scale");
    };
  }, []);
}
