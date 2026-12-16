"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";

/**
 * 灵动岛 / 锁屏卡片杯量后的「注水」动画：落点就是今日页本身。
 *
 * 这一笔在原生 AppIntent 已经记账，浮层只是把结果演给人看，所以不再盖
 * 全屏遮罩、不放礼炮彩带：一股有体积的水柱从灵动岛方向倾入今日页大圆环，
 * 入水溅起几颗水滴；圆环内部液面随之上涨、弧线顺势增长，最后 +金额
 * 角标弹出收尾。
 *
 * 圆环位置运行时从 DOM 量出来（data-mobile-ring），浮层挂在 body 上、
 * pointer-events-none，页面全程可交互。开启「减弱动态效果」时只留金额角标。
 */
export const WATER_POUR_MS = 2400;

type PourGeometry = {
  /** 水柱 / 飞溅 / 角标共用的水平中心（视口坐标）。 */
  cx: number;
  /** 入水点（环内靠上一点）的视口 Y。 */
  endY: number;
  /** 水柱顶端（屏顶、灵动岛下方）的视口 Y。 */
  startY: number;
  /** 环顶，角标浮在它上方。 */
  ringTop: number;
};

/** 入水飞溅：6 颗水滴从入水点向外爆开（左/右各三，向上偏）。 */
const SPLASHES = [
  { dx: 38, dy: -26 },
  { dx: 50, dy: -4 },
  { dx: 42, dy: 20 },
  { dx: -38, dy: -26 },
  { dx: -50, dy: -4 },
  { dx: -42, dy: 20 },
];

export function WaterPourOverlay({
  amount,
  onDone,
}: {
  amount: number;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [geometry, setGeometry] = useState<PourGeometry | null>(null);
  // 回调不进依赖数组：父组件每次渲染都会新建闭包，重跑 effect 会把动画打断。
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const [reduced] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  useEffect(() => {
    // 等一帧让今日页完成切 Tab 后的布局，再量环的真实位置。
    const raf = requestAnimationFrame(() => {
      const rect = document
        .querySelector("[data-mobile-ring]")
        ?.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cx = rect ? rect.left + rect.width / 2 : vw / 2;
      const cy = rect ? rect.top + rect.height / 2 : vh * 0.42;
      const r = rect ? rect.width / 2 : 90;
      const startY = 14;
      // 倾入环内靠上 1/4 处，视觉上水是「倒进杯子里」。
      const endY = cy - r * 0.25;
      const ringTop = rect ? rect.top : cy - r;
      setGeometry({ cx, endY, startY, ringTop });
    });

    const timer = window.setTimeout(
      () => doneRef.current(),
      reduced ? 900 : WATER_POUR_MS
    );
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [reduced]);

  if (!geometry) return null;

  const streamHeight = Math.max(geometry.endY - geometry.startY, 80);

  return createPortal(
    <div
      className="water-pour-layer"
      aria-hidden="true"
      data-reduced={reduced || undefined}
    >
      {!reduced && (
        <>
          <div
            className="pour-stream"
            style={{
              left: geometry.cx,
              top: geometry.startY,
              width: 16,
              height: streamHeight,
            }}
          >
            <span className="col" />
            <span className="hl" />
            <span className="tip" />
          </div>
          <div
            className="pour-splash"
            style={{ left: geometry.cx, top: geometry.endY }}
          >
            {SPLASHES.map((s, i) => (
              <span
                key={i}
                className="pour-drop"
                style={
                  {
                    "--dx": `${s.dx}px`,
                    "--dy": `${s.dy}px`,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
        </>
      )}
      <span
        className="pour-amt"
        style={{
          left: geometry.cx,
          top: Math.max(geometry.ringTop - 30, 20),
        }}
      >
        +{amount} ml
      </span>
      <span className="sr-only">{t("mobile.today.record.done", { amount })}</span>
    </div>,
    document.body
  );
}
