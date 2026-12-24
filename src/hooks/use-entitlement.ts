"use client";

import { useCallback, useSyncExternalStore } from "react";
import { proModule } from "@/pro";
import { setAnalyticsProStatus, setAnalyticsUid } from "@/lib/analytics";
import {
  currentCloudIdentity,
  watchCloudIdentity,
  type CloudIdentity,
} from "@/lib/firebase/identity";
import {
  freeEntitlement,
  hasFeature,
  type Entitlement,
  type ProFeature,
} from "@/lib/entitlement";

/**
 * 共享页面读取 Pro 权益的唯一 hook。
 *
 * 权益必须是**全局唯一状态**：侧边栏底部的账号行、Pro 页、数据页、同步卡
 * 会同时挂载。若每个组件各自 `getEntitlement()` 并各自订阅，长生命周期的那份
 * （侧边栏从启动就挂着）可能停在启动时「还没恢复登录」的 free 快照上，而之后
 * 新挂载的页面重新解析拿到了已购状态——表现为「Pro 页显示已解锁，左下角仍显示
 * 未解锁」。这里改成模块级 store + 单次订阅，所有调用方读同一份快照。
 *
 * 首帧先给 free（避免 SSR / 冷启动闪 Pro），拿到真实权益后再刷新。
 * 订阅由 Pro 模块负责：桌面 Pro 构建直接返回 build，Android 走
 * Firestore `entitlements/{uid}`。
 */
/**
 * 首屏权益读取的最长等待。
 *
 * 无网络（未开 VPN）时 `getDocFromServer` 不会被浏览器拒绝，而是一直挂着重试；
 * `getDoc` 在没有任何缓存时同样不返回。于是 `loading` 永远为 true，界面就停在
 * 一个 38px 的空白占位上——用户看到的是「Pro 模块没了」。
 *
 * 到点不能退化成「未解锁」：本地缓存读不到（uid 变了 / 清过数据）+ 服务器不可达
 * 时，已购用户会被自己的付费能力拒之门外。超时只标记 `uncertain`，
 * 由 UI 继续按「确认中」占位，等 `subscribeEntitlement` 回填。
 */
const LOADING_TIMEOUT_MS = 8000;

interface EntitlementSnapshot {
  entitlement: Entitlement;
  loading: boolean;
  uncertain: boolean;
  /**
   * 是否拿到过一次真实权益（本机缓存 / 服务端 / 订阅回填都算）。
   *
   * 身份切换或重新校验时 `loading` 会再次变 true，但此时快照里是上一份
   * 真实结果；已经 resolved 的调用方应该继续渲染旧快照，而不是整块消失。
   */
  resolved: boolean;
}

const INITIAL: EntitlementSnapshot = {
  entitlement: freeEntitlement(),
  loading: true,
  uncertain: false,
  resolved: false,
};

let snapshot: EntitlementSnapshot = INITIAL;
const listeners = new Set<() => void>();
/** 停止当前解析 + 订阅；没有消费者时置空。 */
let stopStore: (() => void) | null = null;

function publish(patch: Partial<EntitlementSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  if (!snapshot.loading) setAnalyticsProStatus(snapshot.entitlement.pro);
  const identity = currentCloudIdentity();
  setAnalyticsUid(identity && !identity.anonymous ? identity.uid : null);
  for (const listener of listeners) listener();
}

/** 身份用「uid + 是否匿名」区分：匿名账号绑定 Google 后 uid 不变，必须也算切换。 */
function identityKey(identity: CloudIdentity | null): string {
  return identity ? `${identity.uid}:${identity.anonymous}` : "none";
}

function startStore(): void {
  if (stopStore || typeof window === "undefined") return;

  let active = true;
  let timeout: number | null = null;

  const clearPendingTimeout = () => {
    if (timeout === null) return;
    window.clearTimeout(timeout);
    timeout = null;
  };

  // 重新向 Pro 模块要一次权益（首次 / 身份切换 / 手动重试）。
  const resolve = () => {
    publish({ loading: true, uncertain: false });
    clearPendingTimeout();
    // 兜底：网络请求挂死时也要收掉 loading，否则状态条永久空白。
    timeout = window.setTimeout(() => {
      if (!active) return;
      timeout = null;
      publish({ uncertain: true, loading: false });
    }, LOADING_TIMEOUT_MS);

    void proModule
      .getEntitlement()
      .then((next) => {
        if (active) {
          publish({ entitlement: next, uncertain: false, resolved: true });
        }
      })
      .catch(() => {
        // 读不到不算「已确认」，保持 resolved=false，下次挂载仍先占位。
        if (active) publish({ entitlement: freeEntitlement() });
      })
      .finally(() => {
        if (!active) return;
        clearPendingTimeout();
        publish({ loading: false });
      });
  };

  const unsubscribeEntitlement = proModule.subscribeEntitlement((next) => {
    if (!active) return;
    // 订阅常常比首读更快（本地缓存直接回填），拿到就解除占位，
    // 不必等满 8 秒超时。
    clearPendingTimeout();
    publish({ entitlement: next, uncertain: false, loading: false, resolved: true });
  });

  // 登录 / 退出 / 换号（含匿名绑定 Google，uid 不变）后重新解析，
  // 避免长期存活的调用方一直停留在上一个身份的结果上。
  let lastIdentity = identityKey(currentCloudIdentity());
  const unsubscribeIdentity = watchCloudIdentity((identity) => {
    if (!active) return;
    const next = identityKey(identity);
    if (next === lastIdentity) return;
    lastIdentity = next;
    // 权益是按身份算的：换号后旧结果不再可信，先退回占位，别把上一个账号
    // 的「免费 / 已购」当成当前账号展示。
    publish({ resolved: false });
    resolve();
  });

  resolve();

  stopStore = () => {
    active = false;
    clearPendingTimeout();
    unsubscribeEntitlement();
    unsubscribeIdentity();
    stopStore = null;
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  startStore();
  return () => {
    listeners.delete(listener);
    // 最后一个消费者离场才断开；重新挂载时 startStore() 会再解析一次。
    if (listeners.size === 0) stopStore?.();
  };
}

const getSnapshot = () => snapshot;
const getServerSnapshot = () => INITIAL;

export function useEntitlement() {
  const { entitlement, loading, uncertain, resolved } = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );

  const refresh = useCallback(() => {
    // 没有消费者时不必主动拉起一轮解析。
    if (listeners.size === 0) return;
    stopStore?.();
    startStore();
  }, []);

  const allowed = useCallback(
    (feature: ProFeature) => hasFeature(entitlement, feature),
    [entitlement]
  );

  return { entitlement, loading, uncertain, resolved, refresh, hasFeature: allowed };
}
