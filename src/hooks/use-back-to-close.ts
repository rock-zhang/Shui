"use client";

import { useEffect, useRef } from "react";
import { exit, onBackButtonPress } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { PLATFORM_OS } from "@/lib/constants";
import { detectPlatform } from "@/lib/mobile";
import { usePlatform } from "./use-platform";

/**
 * Android 系统返回键的统一接管。
 *
 * Tauri 2 的 TauriActivity 关掉了 wry 自带的返回处理（handleBackNavigation=false），
 * 返回键由 AppPlugin 接管：JS 没有注册 `back-button` 监听时，它按
 * `webView.canGoBack()` 决定 goBack 还是结束 Activity；一旦注册，就把每次
 * 返回交给 JS。
 *
 * 旧实现往 WebView 历史栈压哨兵 + 监听 popstate，在冷启动的第一个浮层
 * （新人引导）上不可靠：那时 Next.js App Router 还会改写 history.state，
 * canGoBack() 可能是 false，返回键直接结束了 Activity。改用官方事件后
 * 不再依赖 WebView 历史栈。
 *
 * 回调规则与系统一致：有浮层就关最上面那个；没有浮层才结束 App。
 */

type CloseFn = () => void;

/** 打开着的浮层，后进先出——返回键永远关最上面的那个。 */
const stack: CloseFn[] = [];

let installed = false;
let installing: Promise<void> | null = null;

function handleBack() {
  // 先弹出再关：关闭是异步渲染，连按两次返回时第二次不应重复关同一个浮层。
  const top = stack.pop();
  if (top) {
    top();
    return;
  }
  // 没有浮层：退出 App。
  //
  // Android 上不能用 exit()：它在 Tauri 2 里就是 Activity.finish()。用户按返回
  // 回到桌面后立刻点图标时，singleTask 会把启动路由给这个正在结束的旧实例，
  // 随后的 onDestroy 把刚拉起的界面一起关掉——表现为「启动一半被杀、要再点
  // 一次」。改为 moveTaskToBack：Activity 留在栈里，图标点击走 onNewIntent
  // 恢复，竞态消失；闹钟走 AlarmManager，退后台不影响提醒。
  if (detectPlatform() === PLATFORM_OS.ANDROID) {
    void invoke<boolean>("minimize_app")
      .catch(() => {
        // 原生桥不可用时退回 exit()，至少不把返回键吞掉。
        return exit(0);
      })
      .catch(() => {
        if (window.history.length > 1) window.history.back();
      });
    return;
  }
  void exit(0).catch(() => {
    if (window.history.length > 1) window.history.back();
  });
}

/** 尽早安装。重复调用只注册一次，注册失败时允许下次重试。 */
export function installBackToClose(): void {
  if (installed || installing) return;
  installing = onBackButtonPress(handleBack)
    .then(() => {
      installed = true;
    })
    .catch(() => {
      // 旧版 Tauri 或不支持该事件的平台上保持原生行为。
      installing = null;
    });
}

/**
 * 浮层打开期间，Android 返回键改为触发 close 而不是退出 App。
 * 用法：useBackToClose(detailsOpen, () => setDetailsOpen(false))。
 */
export function useBackToClose(open: boolean, close: CloseFn) {
  const { isAndroid } = usePlatform();
  // close 常是内联箭头函数，存 ref 保证它变化时不会反复注销/注册。
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);

  useEffect(() => {
    if (!isAndroid) return;
    installBackToClose();
    if (!open) return;
    const entry: CloseFn = () => closeRef.current();
    stack.push(entry);
    return () => {
      const index = stack.indexOf(entry);
      if (index !== -1) stack.splice(index, 1);
    };
  }, [isAndroid, open]);
}
