"use client";

import { useEffect, type RefObject } from "react";

/** 可聚焦元素：与原生的 Tab 顺序一致，跳过隐藏与禁用项。 */
const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/**
 * 全屏子页的焦点陷阱。
 *
 * Radix 的 Dialog 自带焦点陷阱，但「设置子页 / Pro 介绍 / 反馈」是我们自己
 * portal 出来的全屏层：打开后 Tab 会跑到被盖住的 tab 页上，VoiceOver 也会
 * 顺着读背景内容——读屏用户完全不知道当前在哪一层。
 *
 * 这里补三件事：打开时把焦点移进容器（优先第一个可聚焦元素，也就是返回按钮）、
 * Tab / Shift+Tab 在容器内循环、关闭时把焦点还给触发它的元素。
 */
export function useFocusTrap<T extends HTMLElement>(
  ref: RefObject<T | null>,
  active: boolean
) {
  useEffect(() => {
    const node = ref.current;
    if (!active || !node) return;
    const previous = document.activeElement as HTMLElement | null;
    const first = node.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? node).focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      // offsetParent 为 null 表示 display:none（未展开的分组），不该进循环。
      const items = Array.from(
        node.querySelectorAll<HTMLElement>(FOCUSABLE)
      ).filter((item) => item.offsetParent !== null || item === document.activeElement);
      if (items.length === 0) return;
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      const target = event.target as HTMLElement | null;
      const inside = target ? node.contains(target) : false;
      if (event.shiftKey && (!inside || target === firstItem)) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && (!inside || target === lastItem)) {
        event.preventDefault();
        firstItem.focus();
      }
    };

    node.addEventListener("keydown", onKeyDown);
    return () => {
      node.removeEventListener("keydown", onKeyDown);
      previous?.focus?.({ preventScroll: true });
    };
  }, [ref, active]);
}
