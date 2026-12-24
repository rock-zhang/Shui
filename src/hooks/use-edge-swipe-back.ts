"use client";

/**
 * iOS 边缘右滑返回（交互式 pop）。
 *
 * 系统 App 的返回手势从屏幕左边缘起手，页面 1:1 跟手：手指拖多少页面走多少，
 * 越过约 1/3 屏宽（或快速甩出）就返回上一页，否则回弹。这才是 iOS 的手感。
 *
 * 关键实现：跟手位移直接写 DOM（`targetRef.current.style.transform`），不经过
 * React state。早期版本每次 `pointermove` 都 `setOffset`，整棵子页（卡片/图表/
 * 列表）每帧重渲染一次，真机掉到 ~20fps，页面慢半拍、看起来「不跟手」。改成直接
 * 写节点后拖动期间零重渲染，位移在同一个事件回调里生效，和系统的
 * `interactivePopGestureRecognizer` 一样贴手。
 *
 * 这里只接管「从左边缘 24px 内起手、且以横向移动为主」的指针，竖向滑动仍交给
 * 页面滚动，所以不影响列表。只在 iOS 启用，Android 与桌面保持原有交互。
 */
import { useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import {
  SLIDE_MS,
  prefersReducedMotion,
  PARALLAX_DIM_ATTR,
  PARALLAX_DIM_OPACITY,
} from "@/hooks/use-slide-in";

/** 起手判定区：离左边缘 24px 内才算返回手势。 */
const EDGE_HIT_PX = 24;
/** 超过这个位移才认定是横滑；在此之前按点击处理。 */
const START_SLOP_PX = 8;
/** 松手时已拖过屏宽的这个比例即返回。 */
const CLOSE_RATIO = 0.3;
/** 快速甩出的速度阈值（px/ms）。 */
const FLICK_VELOCITY = 0.5;
/** 与 globals.css 的 --ease-ios 同一条曲线。 */
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

interface Gesture {
  startX: number;
  startY: number;
  width: number;
  lastX: number;
  lastT: number;
  velocity: number;
  /** 最近一次跟手位移（已加阻尼），松手判定用它而不是渲染 state。 */
  latest: number;
  captured: boolean;
}

export interface EdgeSwipeHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
}

export function useEdgeSwipeBack({
  enabled,
  onClose,
  targetRef,
}: {
  enabled: boolean;
  onClose: () => void;
  /** 推入页的根节点：直接在它上面写 transform，绕开 React 重渲染。 */
  targetRef: RefObject<HTMLElement | null>;
}): { handlers: EdgeSwipeHandlers } {
  const gesture = useRef<Gesture | null>(null);
  // 关闭回调常是内联箭头函数，用 ref 取最新值，避免手势中途换函数。
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const duration = prefersReducedMotion() ? 0 : SLIDE_MS;

  /**
   * iOS 压暗遮罩：拖动期间每帧都要写它的 opacity，缓存节点避免重复
   * querySelector；节点被卸载（切平台等）时通过 isConnected 重查。
   * 非 iOS 没有这层，resolveDim 返回 null，setDim 直接空转。
   */
  const dimEl = useRef<HTMLElement | null>(null);
  const resolveDim = () => {
    const el = dimEl.current;
    if (el && el.isConnected) return el;
    dimEl.current = document.querySelector<HTMLElement>(`[${PARALLAX_DIM_ATTR}]`);
    return dimEl.current;
  };
  const setDim = (opacity: number, animate: boolean) => {
    const dim = resolveDim();
    if (!dim) return;
    dim.style.transition = animate ? `opacity ${duration}ms ${EASE}` : "none";
    dim.style.opacity = opacity.toFixed(3);
  };

  /**
   * 把位移写进节点。`animate=false` 时关掉过渡，跟手才不会慢半拍；
   * `animate=true` 用于松手回弹，从当前位置过渡到 0。
   */
  const apply = (px: number, animate: boolean) => {
    const el = targetRef.current;
    if (!el) return;
    el.style.transition = animate ? `transform ${duration}ms ${EASE}` : "none";
    el.style.transform = `translateX(${px}px)`;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || event.button !== 0) return;
    if (event.clientX > EDGE_HIT_PX) return;
    gesture.current = {
      startX: event.clientX,
      startY: event.clientY,
      width: window.innerWidth,
      lastX: event.clientX,
      lastT: performance.now(),
      velocity: 0,
      latest: 0,
      captured: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = gesture.current;
    if (!state) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;

    if (!state.captured) {
      if (Math.abs(dx) < START_SLOP_PX && Math.abs(dy) < START_SLOP_PX) return;
      // 竖向意图更强：交还给滚动，本次手势作废。
      if (Math.abs(dy) > Math.abs(dx)) {
        gesture.current = null;
        return;
      }
      // 确认是横滑后再捕获指针：提前捕获会把返回按钮的点击一并吞掉。
      event.currentTarget.setPointerCapture(event.pointerId);
      state.captured = true;
    }

    const now = performance.now();
    state.velocity =
      (event.clientX - state.lastX) / Math.max(now - state.lastT, 1);
    state.lastX = event.clientX;
    state.lastT = now;
    // 前半程 1:1 跟手，超过 60% 后加阻尼，避免拖出屏幕外还在动。
    const clamped = Math.max(0, Math.min(dx, state.width));
    const next =
      clamped > state.width * 0.6
        ? state.width * 0.6 + (clamped - state.width * 0.6) * 0.4
        : clamped;
    state.latest = next;
    apply(next, false);
    // 遮罩跟手淡出：拖得越远、底层露出越多，压暗越弱，和 iOS 交互转场一致。
    const ratio = Math.min(1, Math.max(0, next / state.width));
    setDim(PARALLAX_DIM_OPACITY * (1 - ratio), false);
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLElement>) => {
    const state = gesture.current;
    if (!state) return;
    if (
      state.captured &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const passed =
      state.latest > state.width * CLOSE_RATIO ||
      (state.velocity > FLICK_VELOCITY && state.latest > START_SLOP_PX);
    gesture.current = null;
    if (passed) {
      // 松手即返回：先把过渡曲线恢复（拖动期间是 none），再触发关闭。
      // 下一次渲染里 useSlideIn 会把 transform 设到 100%，从当前跟手位置
      // 直接滑出，不会先跳回原位再滑出。
      // 遮罩同步淡出到 0：mobile-app 开合效果的目标值也是 0，不会打架。
      setDim(0, true);
      const el = targetRef.current;
      if (el) el.style.transition = `transform ${duration}ms ${EASE}`;
      closeRef.current();
    } else {
      // 没过阈值：从当前跟手位置回弹到 0，遮罩也淡回满压暗。
      setDim(PARALLAX_DIM_OPACITY, true);
      apply(0, true);
    }
  };

  const onPointerCancel = () => {
    gesture.current = null;
    setDim(PARALLAX_DIM_OPACITY, true);
    apply(0, true);
  };

  /**
   * 在横向拖动期间用非被动 touchmove 监听 `preventDefault`。
   *
   * 只在根节点上写 `touch-action: pan-y` 不够：iOS WKWebView 的滚动视图仍会
   * 在手势中途插手（页面可纵向滚动时，手指稍微带一点纵向分量就会被判成滚动），
   * 触发 pointercancel —— 表现就是「划到一半被取消、弹回原位」。非被动监听里
   * 拦掉默认滚动后，原生滚动不会启动，pointermove 会持续流到手势结束；同时
   * 也避免了文本选择手势在反馈页输入框上抢走触摸。
   *
   * 不能依赖 React 的 onTouchMove：React 在根容器上注册的 touchmove 是被动
   * 监听，调 preventDefault 无效。这里每次渲染后挂到当前子页根节点（子页
   * 关闭时 ref 为空，effect 自然空跑；退场期间仍保留）。
   */
  useEffect(() => {
    if (!enabled) return;
    const el = targetRef.current;
    if (!el) return;
    const onTouchMove = (event: TouchEvent) => {
      const state = gesture.current;
      if (!state) return;
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - state.startX;
      const dy = touch.clientY - state.startY;
      // 竖向意图：交还给页面滚动，不要拦。
      if (!state.captured) {
        if (Math.abs(dx) < 4 || Math.abs(dy) > Math.abs(dx)) return;
      }
      if (event.cancelable) event.preventDefault();
    };
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => el.removeEventListener("touchmove", onTouchMove);
  });

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel,
    },
  };
}
