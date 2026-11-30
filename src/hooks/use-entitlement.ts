"use client";

import { useCallback, useEffect, useState } from "react";
import { proModule } from "@/pro";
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
export function useEntitlement() {
  const [entitlement, setEntitlement] = useState<Entitlement>(() =>
    freeEntitlement()
  );
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    void proModule
      .getEntitlement()
      .then((next) => {
        if (!cancelled) setEntitlement(next);
      })
      .catch(() => {
        if (!cancelled) setEntitlement(freeEntitlement());
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const unsubscribe = proModule.subscribeEntitlement((next) => {
      if (!cancelled) setEntitlement(next);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [revision]);

  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  const allowed = useCallback(
    (feature: ProFeature) => hasFeature(entitlement, feature),
    [entitlement]
  );

  return { entitlement, loading, refresh, hasFeature: allowed };
}
