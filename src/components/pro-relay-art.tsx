"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * 电脑 → 手机 → 电脑的提醒接力示意。
 *
 * 纯装饰：两段弧线分别表示「交给手机」和「交回电脑」，水滴走在上弧上，
 * 不承载业务状态。文字都在旁边的主视觉里，所以整图对读屏隐藏。
 */
export function ProRelayArt({ className }: { className?: string }) {
  const gradientId = useId();

  return (
    <svg
      viewBox="0 0 200 120"
      aria-hidden
      className={cn("w-full", className)}
      fill="none"
    >
      <style>{`
        @keyframes pro-relay-dash {
          to { stroke-dashoffset: -24; }
        }
        .pro-relay-flow {
          animation: pro-relay-dash 1.8s linear infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .pro-relay-flow { animation: none; }
        }
      `}</style>

      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0ea5e9" />
          <stop offset="100%" stopColor="#6366f1" />
        </linearGradient>
      </defs>

      {/* 电脑 */}
      <rect
        x="12"
        y="34"
        width="62"
        height="42"
        rx="7"
        className="fill-sky-500/5 stroke-sky-500/70"
        strokeWidth="2"
      />
      <rect
        x="19"
        y="41"
        width="48"
        height="28"
        rx="3"
        className="stroke-sky-500/25"
        strokeWidth="1.5"
      />
      <path
        d="M24 60h14M24 54h22"
        className="stroke-sky-500/40"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M4 78h78l-7 10H11z"
        className="fill-slate-200/70 stroke-slate-400 dark:fill-slate-700/60 dark:stroke-slate-500"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M43 46a6 6 0 0 1 6 6v2l1.5 2.5h-15L37 54v-2a6 6 0 0 1 6-6z"
        className="stroke-sky-500"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M42.5 58.5a1.6 1.6 0 0 0 3 0"
        className="stroke-sky-500"
        strokeWidth="1.6"
        strokeLinecap="round"
      />

      {/* 手机 */}
      <rect
        x="149"
        y="18"
        width="36"
        height="62"
        rx="8"
        className="fill-indigo-500/5 stroke-indigo-400/70 dark:stroke-indigo-400/60"
        strokeWidth="2"
      />
      <rect
        x="154"
        y="26"
        width="26"
        height="42"
        rx="3"
        className="stroke-indigo-400/25"
        strokeWidth="1.5"
      />
      <path
        d="M162 21.5h10"
        className="stroke-indigo-400/60"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M167 38a5.5 5.5 0 0 1 5.5 5.5v2l1.5 2.5h-14l1.5-2.5v-2A5.5 5.5 0 0 1 167 38z"
        className="stroke-indigo-500"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M166 51a1.6 1.6 0 0 0 3 0"
        className="stroke-indigo-500"
        strokeWidth="1.6"
        strokeLinecap="round"
      />

      {/* 交给手机：上弧 */}
      <path
        d="M77 47c23-18 47-18 68-4"
        className="pro-relay-flow stroke-sky-500"
        strokeWidth="2"
        strokeDasharray="5 5"
        strokeLinecap="round"
      />

      {/* 交回电脑：下弧，路径从右往左画，负向 dashoffset 让它朝电脑流动 */}
      <path
        d="M145 66c-23 15-47 15-67 2"
        className="pro-relay-flow stroke-indigo-400/70"
        strokeWidth="1.6"
        strokeDasharray="3 4"
        strokeLinecap="round"
      />

      {/* 水滴 */}
      <path
        d="M112 27c5 5.5 8 9.5 8 13a8 8 0 1 1-16 0c0-3.5 3-7.5 8-13z"
        fill={`url(#${gradientId})`}
      />
      <path
        d="M108.5 39.5a4.5 4.5 0 0 0 2.5 4"
        className="stroke-white/70"
        strokeWidth="1.6"
        strokeLinecap="round"
      />

      {/* 弧线上的信号点 */}
      <circle cx="86" cy="40" r="1.8" className="fill-sky-400/60" />
      <circle cx="130" cy="37" r="1.8" className="fill-sky-400/40" />
    </svg>
  );
}
