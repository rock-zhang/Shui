"use client";

/**
 * 共享区的只读权益 hook —— 两仓都能用，不经过 `proModule`。
 *
 * `useEntitlement` 走 `proModule.getEntitlement()`，公开仓的 stub 恒返回
 * free，于是免费桌面版永远不知道「手机上的买断属于我」。这里直接用共享的
 * `cloudFirestore()` 按当前登录 uid 读 `entitlements/{uid}`：该文档由服务端
 * 校验订单后写入，客户端只有读权限（firestore.rules 保证），不存在客户端
 * 伪造权益的可能。判定仍以服务端文档为唯一依据，符合付费边界。
 *
 * 只认非匿名 uid：桌面端不按本机匿名身份判断买断，与私有仓 entitlement 的
 * desktop 分支语义一致。未登录 / 读不到一律按免费处理，避免误伤。
 *
 * 与 `useEntitlement` 并存：Pro 版的购买卡、同步闸门、统计继续用后者；
 * 免费版的升级引导与侧边栏入口用这里，两者读的是同一份服务端文档。
 */
import { useCallback, useSyncExternalStore } from "react";
import { doc, onSnapshot, type Unsubscribe } from "firebase/firestore";
import {
  cloudFirestore,
  currentCloudIdentity,
  watchCloudIdentity,
  type CloudIdentity,
} from "@/lib/firebase/identity";
import {
  freeEntitlement,
  normalizeEntitlement,
  type Entitlement,
} from "@/lib/entitlement";
import { setAnalyticsProStatus, setAnalyticsUid } from "@/lib/analytics";

/** 与 use-entitlement 同款兜底：读不到不算「没买」，只标记确认不了。 */
const LOADING_TIMEOUT_MS = 8000;

interface Snapshot {
  entitlement: Entitlement;
  loading: boolean;
  uncertain: boolean;
}

const INITIAL: Snapshot = {
  entitlement: freeEntitlement(),
  loading: true,
  uncertain: false,
};

let snapshot = INITIAL;
const listeners = new Set<() => void>();
let stopStore: (() => void) | null = null;

function publish(patch: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...patch };
  if (!snapshot.loading) setAnalyticsProStatus(snapshot.entitlement.pro);
  const identity = currentCloudIdentity();
  setAnalyticsUid(identity && !identity.anonymous ? identity.uid : null);
  for (const listener of listeners) listener();
}

/** 身份用 uid + 是否匿名区分：匿名绑定 Google 后 uid 不变，也算一次切换。 */
function identityKey(identity: CloudIdentity | null): string {
  return identity ? `${identity.uid}:${identity.anonymous}` : "none";
}

function startStore(): void {
  if (stopStore || typeof window === "undefined") return;

  let active = true;
  let unsubscribeDoc: Unsubscribe | null = null;
  let timeout: number | null = null;

  const clearPendingTimeout = () => {
    if (timeout === null) return;
    window.clearTimeout(timeout);
    timeout = null;
  };

  // 身份变了就退掉旧 uid 的监听，并把上一份权益清零——否则退出登录后
  // 侧边栏会短暂挂着上一个账号的「已解锁」。
  const watchUid = (identity: CloudIdentity | null) => {
    unsubscribeDoc?.();
    unsubscribeDoc = null;
    clearPendingTimeout();
    publish({
      entitlement: freeEntitlement(),
      loading: false,
      uncertain: false,
    });

    const uid = identity && !identity.anonymous ? identity.uid : null;
    const db = cloudFirestore();
    if (!uid || !db) return;

    publish({ loading: true, uncertain: false });
    timeout = window.setTimeout(() => {
      if (!active) return;
      timeout = null;
      publish({ uncertain: true, loading: false });
    }, LOADING_TIMEOUT_MS);

    unsubscribeDoc = onSnapshot(
      doc(db, "entitlements", uid),
      (snap) => {
        if (!active) return;
        clearPendingTimeout();
        if (!snap.exists()) {
          publish({
            entitlement: freeEntitlement(),
            loading: false,
            uncertain: false,
          });
          return;
        }
        publish({
          entitlement: normalizeEntitlement(snap.data()),
          loading: false,
          uncertain: false,
        });
      },
      () => {
        if (!active) return;
        clearPendingTimeout();
        // 读失败不等于没买：标记 uncertain，别把已购用户误标成免费。
        publish({ uncertain: true, loading: false });
      }
    );
  };

  let last = identityKey(currentCloudIdentity());
  const unwatchIdentity = watchCloudIdentity((identity) => {
    if (!active) return;
    const next = identityKey(identity);
    if (next === last) return;
    last = next;
    watchUid(identity);
  });

  watchUid(currentCloudIdentity());

  stopStore = () => {
    active = false;
    clearPendingTimeout();
    unsubscribeDoc?.();
    unwatchIdentity();
    stopStore = null;
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  startStore();
  return () => {
    listeners.delete(listener);
    // 最后一个消费者离场才断开；重新挂载时保留上一份快照，避免闪一下免费。
    if (listeners.size === 0) stopStore?.();
  };
}

const getSnapshot = () => snapshot;
const getServerSnapshot = () => INITIAL;

export function useCloudEntitlement() {
  const { entitlement, loading, uncertain } = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );
  const refresh = useCallback(() => {
    if (listeners.size === 0) return;
    stopStore?.();
    startStore();
  }, []);
  return { entitlement, loading, uncertain, refresh };
}
