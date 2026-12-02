"use client";

/**
 * 全屏二级页的进出场状态机。
 *
 * 为什么不用 tailwindcss-animate：它的 `slide-in-from-right-4` 只有 16px
 * 位移，配上 `fade-in` 之后整层从透明变实，底层页面在 200ms 里透出来——
 * 用户感知到的不是「推进来」，而是「画面闪了一下」。系统设置页的手感是
 * 整屏从右侧滑入、底层完全被遮住、不做透明度变化。这里按后者实现。
 *
 * 状态有三个，缺一不可：
 *   mounted  元素在不在 DOM 里。关闭后要等过渡结束才卸载，否则没有退场。
 *   entered  目标位移。先挂载在 translateX(100%)，下一帧再置 true，
 *            否则浏览器会把「挂载」和「位移」合并成一帧，过渡不生效。
 *
 * 另外有个容易踩的坑：调用方通常会在 `open=false` 的那一刻清掉数据源，
 * 如果元素同时被卸载，用户看到的是「内容先没了，页面再消失」。所以
 * 卸载必须由过渡结束（或兜底定时器）驱动，不能由 `open` 直接驱动。
 */
import { useEffect, useState } from "react";
import type { CSSProperties, TransitionEvent } from "react";

/** 系统设置页的推入时长；再长会觉得拖沓。 */
export const SLIDE_MS = 280;

export function useSlideIn(open: boolean, durationMs: number = SLIDE_MS) {
  const [mounted, setMounted] = useState(open);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }

    setMounted(true);
    // 双 rAF：第一帧让浏览器先以 translateX(100%) 完成布局，第二帧再改
    // 目标值，过渡才会真正播放。单 rAF 在低端机上偶发被合并掉。
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [open]);

  useEffect(() => {
    if (open || !mounted) return;
    // transitionend 在低端机 / 后台切换时可能丢失，兜底卸载防止永久残留。
    const timer = window.setTimeout(() => setMounted(false), durationMs + 80);
    return () => window.clearTimeout(timer);
  }, [open, mounted, durationMs]);

  /** 过渡自然结束：只在退场时卸载，进场时什么都不做。 */
  const handleTransitionEnd = (event: TransitionEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (!open) setMounted(false);
  };

  const style: CSSProperties = {
    transform: entered ? "translateX(0)" : "translateX(100%)",
    transition: `transform ${durationMs}ms cubic-bezier(0.32, 0.72, 0, 1)`,
    // 提前提升为合成层，避免第一帧位移时掉帧。
    willChange: "transform",
  };

  return { mounted, entered, style, handleTransitionEnd };
}

/**
 * 底层内容在子页推入时的视差样式。
 *
 * 和 useSlideIn 用同一条曲线、同一个双 rAF 起拍，保证「底层左移变暗」与
 * 「子页从右推入」是同一帧开始。变暗用 filter 而不是叠一层半透明遮罩：
 * 后者要跟着内容高度走，滚动时会露出没盖住的边。
 *
 * 只做横向位移，不做缩放：顶栏、内容、tab bar 是三个独立元素，各自
 * scale 会让相邻两层之间露出背景缝；只平移则接缝始终对齐。
 *
 * 位移状态由 mobile-app 持有，三层共用同一份 style —— 各自跑一份 rAF
 * 会在低端机上错开一帧，看起来像分层抖动。
 */
export function useParallax(active: boolean, durationMs: number = SLIDE_MS) {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (!active) {
      setEntered(false);
      return;
    }
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [active]);

  const style: CSSProperties = {
    transform: entered ? "translateX(-14%)" : "translateX(0)",
    filter: entered ? "brightness(0.92)" : "brightness(1)",
    transition: `transform ${durationMs}ms cubic-bezier(0.32, 0.72, 0, 1), filter ${durationMs}ms ease`,
    willChange: "transform, filter",
  };

  return style;
}
