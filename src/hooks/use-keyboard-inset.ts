"use client";

/**
 * iOS 键盘避让。
 *
 * WKWebView 在键盘弹出时不会改变布局视口（`window.innerHeight` 不变），只缩小
 * `visualViewport`，所以 `100dvh` 的容器、`fixed` 底部面板都不知道键盘占了
 * 下半屏——输入框在底部时会被直接盖住。这里把「被键盘占掉的高度」写进 CSS
 * 变量 `--kb-inset`，由 CSS 给滚动容器补底部留白、把底部 sheet 抬起来。
 *
 * 只在 iOS 生效：Android WebView 默认 `adjustResize` 会自己缩小布局视口，
 * 再叠加一次会多出一大段空白。
 */
import { useEffect } from "react";
import { detectPlatform } from "@/lib/mobile";
import { haptic } from "@/lib/haptics";

export function useKeyboardInset() {
  useEffect(() => {
    if (detectPlatform() !== "ios") return;
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    // 键盘起落各给一次轻触感：输入框弹起/收起是明确的「这一步开始了/结束了」，
    // 系统键盘本身没有震动，补上后更接近原生输入控件的确认感。
    let lastInset = 0;

    const apply = () => {
      const inset = Math.max(
        0,
        Math.round(window.innerHeight - viewport.height)
      );
      const wasOpen = lastInset > 40;
      const isOpen = inset > 40;
      if (isOpen !== wasOpen) haptic("light");
      lastInset = inset;
      root.style.setProperty("--kb-inset", `${inset}px`);
      // 键盘起落时把焦点输入框带进可视区：fixed 容器里的表单不会自动滚。
      if (inset > 40) {
        const active = document.activeElement;
        if (
          active instanceof HTMLElement &&
          (active.tagName === "INPUT" || active.tagName === "TEXTAREA")
        ) {
          requestAnimationFrame(() => {
            active.scrollIntoView({ block: "center", behavior: "smooth" });
          });
        }
      }
    };

    apply();
    viewport.addEventListener("resize", apply);
    viewport.addEventListener("scroll", apply);
    return () => {
      viewport.removeEventListener("resize", apply);
      viewport.removeEventListener("scroll", apply);
      root.style.removeProperty("--kb-inset");
    };
  }, []);
}
