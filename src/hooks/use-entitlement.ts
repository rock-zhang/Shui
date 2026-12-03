"use client";

import { useCallback, useEffect, useState } from "react";
import { proModule } from "@/pro";
import { setAnalyticsProStatus } from "@/lib/analytics";
import {
  freeEntitlement,
  hasFeature,
  type Entitlement,
  type ProFeature,
} from "@/lib/entitlement";

/**
 * 共享页面读取 Pro 权益的唯一 hook。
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

export function useEntitlement() {
  const [entitlement, setEntitlement] = useState<Entitlement>(() =>
    freeEntitlement()
  );
  const [loading, setLoading] = useState(true);
  /** 超时仍未拿到真实权益。此时 `entitlement` 还是 free，但不代表用户没买。 */
  const [uncertain, setUncertain] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setUncertain(false);

    // 兜底：网络请求挂死时也要收掉 loading，否则状态条永久空白。
    const timeout = window.setTimeout(() => {
      if (cancelled) return;
      setUncertain(true);
      setLoading(false);
    }, LOADING_TIMEOUT_MS);

    void proModule
      .getEntitlement()
      .then((next) => {
        if (!cancelled) {
          setEntitlement(next);
          setUncertain(false);
        }
      })
      .catch(() => {
        if (!cancelled) setEntitlement(freeEntitlement());
      })
      .finally(() => {
        if (cancelled) return;
        window.clearTimeout(timeout);
        setLoading(false);
      });

    const unsubscribe = proModule.subscribeEntitlement((next) => {
      if (cancelled) return;
      // 订阅常常比首读更快（本地缓存直接回填），拿到就解除占位，
      // 不必等满 8 秒超时。
      setEntitlement(next);
      setUncertain(false);
      setLoading(false);
    });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      unsubscribe();
    };
  }, [revision]);

  // 权益解析后同步到埋点，后续事件即可按「是否已购」拆分。
  useEffect(() => {
    if (!loading) setAnalyticsProStatus(entitlement.pro);
  }, [entitlement.pro, loading]);

  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  const allowed = useCallback(
    (feature: ProFeature) => hasFeature(entitlement, feature),
    [entitlement]
  );

  return { entitlement, loading, uncertain, refresh, hasFeature: allowed };
}
