"use client";

import { useEffect, useState } from "react";
import { proModule } from "@/pro";

/**
 * Google Play 返回的真实价格，用于「解锁 Pro」按钮文案。
 *
 * 拿不到就返回 null：桌面端不收费、Play 未就绪或商品未配置时，
 * 调用方回退到不带价格的文案，绝不硬编码金额冒充地区定价。
 */
export function useBillingPrice(): string | null {
  const [price, setPrice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void proModule.getBillingPrice().then((value) => {
      if (!cancelled) setPrice(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return price;
}
