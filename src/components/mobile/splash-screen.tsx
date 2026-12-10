"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** 与 globals.css 的 `.shui-splash` 过渡时长保持一致。 */
const FADE_MS = 420;
/** 动画末帧（落标）约在 2.1s，停留到 2.2s 再淡出，不打断最后一拍。 */
const HOLD_MS = 2200;
/** 减弱动态效果时不播过程，给一个短停留让画面可读。 */
const HOLD_REDUCED_MS = 700;

/**
 * 移动端开屏：青瓷盏注水，最后落 Shui 字标。
 *
 * 只在 WebView 冷启动渲染一次——React 树在前后台切换时不会重挂，
 * 所以从后台回到前台不会再播。点按任意位置可提前跳过。
 *
 * 直接渲染在页面根部（不走 Portal）：它必须出现在静态导出的 HTML 里，
 * WebView 一解析完 HTML 就有纸色底与笔盏，不用等 React hydrate 而先白一屏。
 * 位置在 body 下、是 .mobile-root 的兄弟节点，position: fixed 相对视口，
 * 不会被移动端容器的 padding 与裁剪影响。
 */
export function MobileSplash({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const finished = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    setLeaving(true);
    window.setTimeout(() => onDoneRef.current(), FADE_MS);
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(finish, reduced ? HOLD_REDUCED_MS : HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [finish]);

  return (
    <div
      className="shui-splash"
      data-leaving={leaving ? "true" : "false"}
      aria-hidden="true"
      onPointerDown={finish}
    >
      <svg
        viewBox="0 0 252 504"
        preserveAspectRatio="xMidYMid meet"
        role="presentation"
      >
        <defs>
          <clipPath id="splashInner">
            <path d="M45 286 C49 324 68 353 99 372 L107 377 Q111 381 119 381 L129 381 Q137 381 141 377 L149 372 C180 353 199 324 203 286 Z" />
          </clipPath>
          <linearGradient id="splashPorcelain" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="splash-stop-a" />
            <stop offset="0.55" className="splash-stop-b" />
            <stop offset="1" className="splash-stop-c" />
          </linearGradient>
          <linearGradient id="splashWater" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="splash-wa" />
            <stop offset="0.45" className="splash-wb" />
            <stop offset="1" className="splash-wc" />
          </linearGradient>
          <radialGradient id="splashShadow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" className="splash-sh" />
            <stop
              offset="1"
              style={{ stopColor: "var(--sp-shadow)", stopOpacity: 0 }}
            />
          </radialGradient>
        </defs>

        {/* 执壶：梨形壶身 + 宝珠钮 + 三弯流 + 曲柄，先按正放在局部坐标画好，
            再整体 translate/rotate 到位；倾倒动画由外层 .splash-pot 叠加小角度。 */}
        <g className="splash-pot">
          <g transform="translate(198 148) rotate(-25)">
            <path className="splash-pot-foot" d="M-13 41 L13 41 L10.5 46 L-10.5 46 Z" />
            <path
              className="splash-pot-body"
              strokeWidth="3"
              strokeLinejoin="round"
              d="M-9 -46 C-14 -46 -16 -43 -14 -38 C-12 -33 -21 -31 -29 -26 C-39 -20 -43 -8 -42 4 C-41 17 -35 28 -27 34 C-21 38 -17 41 -14 41 L14 41 C17 41 21 38 27 34 C35 28 41 17 42 4 C43 -8 39 -20 29 -26 C21 -31 12 -33 14 -38 C16 -43 14 -46 9 -46 Z"
            />
            {/* 瓜棱出筋：三道随腹部曲率的浅棱，不加满，避免手机小尺寸下发糊 */}
            <g className="splash-pot-rib" strokeWidth="0.9">
              <path d="M-19 -28 C-22 -14 -22 8 -19 30" />
              <path d="M0 -29 C0 -14 0 10 0 36" />
              <path d="M19 -28 C22 -14 22 8 19 30" />
            </g>
            <path
              className="splash-pot-line"
              strokeWidth="6.2"
              strokeLinecap="round"
              d="M14 -40 C41 -44 53 -26 46 -6 C41 8 39 18 33 30"
            />
            <path
              className="splash-pot-gloss"
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.5"
              d="M16 -38 C36 -41 45 -27 41 -12"
            />
            <path
              className="splash-pot-spout"
              strokeWidth="2.6"
              strokeLinejoin="round"
              d="M-30 -26 C-42 -26 -55 -18 -64 -6 L-60 2 C-51 -7 -41 -13 -28 -14 Z"
            />
            <ellipse
              className="splash-pot-mouth"
              cx="-62"
              cy="-2"
              rx="2.1"
              ry="4.2"
              transform="rotate(24 -62 -2)"
            />
            <path
              className="splash-pot-lid"
              strokeWidth="2.4"
              strokeLinejoin="round"
              d="M-11 -46 C-11 -56 11 -56 11 -46 Z"
            />
            <circle className="splash-pot-lid" cx="0" cy="-58.6" r="3.6" strokeWidth="2.2" />
            <path
              className="splash-pot-gloss"
              strokeWidth="4.4"
              strokeLinecap="round"
              opacity="0.5"
              d="M-34 4 C-36 -4 -35 -14 -31 -21"
            />
            <path
              className="splash-pot-gloss"
              strokeWidth="3.2"
              strokeLinecap="round"
              opacity="0.35"
              d="M-26 -24 C-20 -29 -13 -32 -7 -33"
            />
            <path
              className="splash-pot-gloss"
              strokeWidth="1.8"
              strokeLinecap="round"
              opacity="0.4"
              d="M24 -28 C29 -18 30 -6 28 2"
            />
          </g>
        </g>

        <g className="splash-vessel">
          <ellipse className="splash-shadow" cx="124" cy="392" rx="78" ry="13" />
          <path
            className="splash-porcelain"
            strokeWidth="3.2"
            strokeLinejoin="round"
            d="M40 282 C45 326 66 362 100 381 L108 386 Q113 390 121 390 L127 390 Q135 390 140 386 L148 381 C182 362 203 326 208 282 Z"
          />
          <path
            className="splash-rim"
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.9"
            d="M42 282 C70 277 178 277 206 282"
          />
          <path
            className="splash-gloss"
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
            opacity="0.5"
            d="M60 306 C66 344 84 366 106 380"
          />
          <path
            className="splash-gloss"
            fill="none"
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity="0.65"
            d="M52 296 C58 334 76 358 98 374"
          />
          <path
            className="splash-foot"
            d="M104 389 L144 389 L143 396 Q124 400 105 396 Z"
          />
        </g>

        <path
          className="splash-pour splash-stream"
          fill="none"
          strokeWidth="4.2"
          strokeLinecap="round"
          d="M138 172 C134 210 129 250 126 289"
        />
        <path
          className="splash-pour splash-stream-light"
          fill="none"
          strokeWidth="1.3"
          strokeLinecap="round"
          opacity="0.55"
          d="M137.2 174 C133.3 210 128.3 249 125.3 289"
        />

        {/* 裁剪必须在静止的外层：若把 clip 和水位动画放在同一层，
            部分 WebView 会把裁剪区域一起平移，水会溢出盏口。 */}
        <g clipPath="url(#splashInner)">
          <g className="splash-fill">
            <g className="splash-sway">
              <path
                className="splash-water-fill"
                d="M30 0 q 21 -4.5 42 0 t 42 0 t 42 0 t 42 0 L 218 560 L 30 560 Z"
              />
            </g>
          </g>
        </g>

        <ellipse
          className="splash-ripple splash-ripple-run"
          cx="128"
          cy="288"
          rx="40"
          ry="7"
          fill="none"
          strokeWidth="1.5"
        />
        <ellipse
          className="splash-ripple splash-ripple-run splash-ripple-late"
          cx="128"
          cy="288"
          rx="40"
          ry="7"
          fill="none"
          strokeWidth="1.1"
        />
        <circle className="splash-drop splash-drop-run" cx="136" cy="170" r="1.9" />

        <text
          className="splash-brand splash-brand-run"
          x="128.6"
          y="440"
          textAnchor="middle"
          fontFamily="-apple-system, 'Helvetica Neue', 'Segoe UI', sans-serif"
          fontSize="15"
          fontWeight="300"
          letterSpacing="5.2"
        >
          Shui
        </text>
      </svg>
    </div>
  );
}
