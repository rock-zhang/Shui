"use client";

import { useEffect, useRef } from "react";
import { usePlatform } from "./use-platform";

/**
 * Android 系统返回键的浮层拦截。
 *
 * 原生侧（wry 的 WryActivity）对返回键的处理是：WebView 有历史记录就
 * goBack()（前端表现为 popstate），没有就直接结束 Activity 回桌面。
 * 本项目是 SPA，历史栈平时为空，所以弹窗开着时按返回键会直接退到桌面。
 *
 * 解法是「哨兵条目」：每个打开着的浮层往历史栈压一条同文档的
 * pushState 记录，并把当时的层号写进 history.state。返回键触发 popstate 时
 * 读当前条目的层号，把比它更深的浮层全部关掉。
 *
 * 这里刻意不在 popstate 里重压哨兵：旧实现在关掉栈顶后立刻补一条，
 * 嵌套浮层（子页里再开语言抽屉）时补压与组件卸载的先后顺序会把栈弄乱，
 * 表现为「连按两次返回直接退桌面」。层号方案让每条历史记录与每个浮层
 * 一一对应，返回几次就关几层，不依赖压栈时机。
 *
 * 组件主动关闭浮层（点按钮、上层卸载）时，把它占用的哨兵回收掉，
 * 保证「没有浮层时返回键仍然退 App」。
 *
 * 只在 Android 注册（桌面/iOS 没有系统返回键，压哨兵只会污染历史栈）。
 */

type CloseFn = () => void;

type Entry = { close: CloseFn };

/** 打开着的浮层，后进先出——返回键永远关最上面的那个。 */
const stack: Entry[] = [];
/** 当前条目的哨兵层数，与 history.state.__shuiBackGuard 保持同步。 */
let guardDepth = 0;
/** 已发出、还没等到 popstate 的 history.back() 次数（用于回收哨兵）。 */
let pendingBacks = 0;

function readGuardDepth(): number {
  const state = history.state as { __shuiBackGuard?: unknown } | null;
  const value = state?.__shuiBackGuard;
  return typeof value === "number" && value > 0 ? value : 0;
}

function registerBackClose(close: CloseFn): () => void {
  const entry: Entry = { close };
  stack.push(entry);
  guardDepth = stack.length;
  history.pushState({ __shuiBackGuard: guardDepth }, "");

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const index = stack.indexOf(entry);
    // -1：返回键那条路径已经把它弹掉了，对应的历史条目也已被消费。
    if (index === -1) return;
    stack.splice(index, 1);
    // 组件主动关闭：把自己那条哨兵退掉。同一帧可能有多个浮层一起卸载，
    // 按差量补齐，避免历史栈里留下没人认领的条目。
    while (guardDepth > stack.length) {
      guardDepth -= 1;
      pendingBacks += 1;
      history.back();
    }
  };
}

if (typeof window !== "undefined") {
  // WebView 重建（改权限、极端情况下的 Activity 重启）会重新执行本模块，
  // 但历史栈还在。把当前条目标记为「没有浮层」，避免旧层号让返回键失灵。
  guardDepth = readGuardDepth();
  if (guardDepth > 0) {
    guardDepth = 0;
    history.replaceState(null, "");
  }

  window.addEventListener("popstate", () => {
    guardDepth = readGuardDepth();
    // 自己回收哨兵触发的 popstate 不是用户按的返回键。
    if (pendingBacks > 0) {
      pendingBacks -= 1;
      return;
    }
    // 用户返回：关掉比当前历史深度更深的浮层（正常一次只关一层）。
    while (stack.length > guardDepth) {
      stack.pop()?.close();
    }
  });
}

/**
 * 浮层打开期间，Android 返回键改为触发 close 而不是退出 App。
 * 用法：useBackToClose(detailsOpen, () => setDetailsOpen(false))。
 */
export function useBackToClose(open: boolean, close: CloseFn) {
  const { isAndroid } = usePlatform();
  // close 常是内联箭头函数，存 ref 保证它变化时不会反复注销/注册
  //（那会让哨兵在历史栈里来回弹压）。
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);

  useEffect(() => {
    if (!isAndroid || !open) return;
    return registerBackClose(() => closeRef.current());
  }, [isAndroid, open]);
}
