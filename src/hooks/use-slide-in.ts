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

/** 系统设置页的推入时长；再长会觉得拖沓。与 globals.css 的 --dur-ui 同值。 */
export const SLIDE_MS = 300;

/**
 * iOS 子页压暗遮罩的最大不透明度（黑色）。
 *
 * 接近系统导航转场的压暗强度：底层明显「退到后台」，但仍清晰可读。
 * 比早先 brightness(0.92) 的观感略重，但那是自然阴影而非扁平灰。
 */
export const PARALLAX_DIM_OPACITY = 0.22;

/** 压暗遮罩节点的 data 属性，useEdgeSwipeBack 拖动时按此选择器直写 opacity。 */
export const PARALLAX_DIM_ATTR = "data-mobile-parallax-dim";

/**
 * 系统「减弱动态效果」。
 *
 * iOS 设置里的 Reduce Motion 在 WKWebView 里就是 `prefers-reduced-motion`。
 * CSS 动画能被媒体查询压掉，这里两条是 JS 写在 style 上的内联过渡，需要单独判断：
 * 打开后整屏推入改成直接切换，底部视差也不位移（只保留变暗，维持层级感）。
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useSlideIn(open: boolean, durationMs: number = SLIDE_MS) {
  const [mounted, setMounted] = useState(open);
  const [entered, setEntered] = useState(false);
  const duration = prefersReducedMotion() ? 0 : durationMs;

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
    const timer = window.setTimeout(() => setMounted(false), duration + 80);
    return () => window.clearTimeout(timer);
  }, [open, mounted, duration]);

  /** 过渡自然结束：只在退场时卸载，进场时什么都不做。 */
  const handleTransitionEnd = (event: TransitionEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (!open) setMounted(false);
  };

  /**
   * 目标位移。
   *
   * 退场用 `open` 而不是 `entered` 判断：边缘右滑返回时，松手当下就要从
   * 「跟手位置」直接过渡到 100%。跟手位移由 `useEdgeSwipeBack` 直接写进
   * 节点的 `style.transform`（拖动期间还会把 transition 关掉），这里只负责
   * 推入/滑出的起止值与曲线——松手关闭的那一帧 transform 从当前跟手位置
   * 变到 100%，不会先弹回原位再滑出。
   */
  const slide = open && entered ? "0" : "100%";
  const style: CSSProperties = {
    transform: `translateX(${slide})`,
    transition: `transform ${duration}ms cubic-bezier(0.32, 0.72, 0, 1)`,
    // 提前提升为合成层，避免第一帧位移时掉帧。
    willChange: "transform",
  };

  return { mounted, entered, style, handleTransitionEnd };
}

/**
 * 底层内容在子页推入时的视差样式。
 *
 * 和 useSlideIn 用同一条曲线、同一个双 rAF 起拍，保证「底层左移变暗」与
 * 「子页从右推入」是同一帧开始。
 *
 * 变暗分平台：
 *   iOS      不再用 filter，改由 mobile-app 里一层 fixed 黑色遮罩负责
 *            （MobileParallaxDim）。filter: brightness 会把纯白卡片乘成
 *            扁平浅灰，看起来像「失效」而非「退到后台」，且和 transform
 *            同层合成时在 WKWebView 里偶发整体发灰；黑色遮罩暗得像系统
 *            的阴影，fixed 满铺也不会跟着内容滚动露出没盖住的边。
 *   其它端   维持 filter: brightness(0.92)，观感与此前一致。
 *
 * 只做横向位移，不做缩放：顶栏、内容、tab bar 是三个独立元素，各自
 * scale 会让相邻两层之间露出背景缝；只平移则接缝始终对齐。
 *
 * 位移状态由 mobile-app 持有，三层共用同一份 style —— 各自跑一份 rAF
 * 会在低端机上错开一帧，看起来像分层抖动。
 */
export function useParallax(
  active: boolean,
  ios: boolean,
  durationMs: number = SLIDE_MS
) {
  const [entered, setEntered] = useState(false);
  const duration = prefersReducedMotion() ? 0 : durationMs;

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
    // 减弱动态下不位移，只把底层压暗：层级关系还在，但不产生视觉移动。
    transform: entered && duration > 0 ? "translateX(-14%)" : "translateX(0)",
    // iOS：压暗交给独立的黑色遮罩（MobileParallaxDim），这里只位移。
    // 其它端保留 brightness filter，观感不变。
    ...(ios ? {} : { filter: entered ? "brightness(0.92)" : "brightness(1)" }),
    transition: `transform ${duration}ms cubic-bezier(0.32, 0.72, 0, 1)${
      ios ? "" : `, filter ${duration}ms ease`
    }`,
    willChange: ios ? "transform" : "transform, filter",
  };

  return style;
}
