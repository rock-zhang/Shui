"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@/components/ui/button";
import { track } from "@/lib/analytics";
import { useI18n } from "@/lib/i18n";

/** 「知道了」后永久关闭：是否已添加小组件由原生状态兜底，不会误关。 */
const DISMISS_KEY = "shui:widget-guide-dismissed";

/** 曝光埋点按「每天首次」去重的落点：存的是最后一次记录的本地日期。 */
const SHOWN_DATE_KEY = "shui:widget-guide-shown-date";

/** 预览环的几何常量：r=16 的圆周长，78% 处断开形成进度弧。 */
const RING_RADIUS = 16;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const RING_PROGRESS = 0.78;

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    // 存储被禁用时当作没关过，让原生 installed 状态自己兜底。
    return false;
  }
}

function localDateString(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * 「每天首次曝光」判断：同一天内多次进入今日页只记一次，
 * 跨天重新出现时再记。读取即写入，调用方无需再管去重。
 */
function shouldLogShownToday(): boolean {
  const today = localDateString();
  try {
    if (window.localStorage.getItem(SHOWN_DATE_KEY) === today) {
      return false;
    }
    window.localStorage.setItem(SHOWN_DATE_KEY, today);
  } catch {
    // 存储被禁用时按「未记录过」处理，最多多记几条曝光。
  }
  return true;
}

/**
 * 桌面小组件的迷你预览：配色逐项对齐原生 4x2 小组件
 * （values/colors.xml 的 widget_* 系列），深浅色各出一版。
 * 纯装饰（aria-hidden），数值写死不与真实数据联动。
 */
function WidgetPreview() {
  // 宽度写死并禁伸缩：系统字体放大时预览里的数字会跟着变大，
  // 96px 容不下「1250ml / 1600ml」就会换行、把示意图挤变形；
  // 112px 给常见的大字号留出余量，同时保证左侧文案再长也压不窄它。
  return (
    <div
      aria-hidden="true"
      className="w-[112px] flex-none overflow-hidden rounded-xl bg-gradient-to-br from-[#F6F4FF] to-[#E3F3FF] p-2 shadow-sm ring-1 ring-sky-500/25 dark:from-[#1B1E3D] dark:to-[#0B1026] dark:ring-sky-400/25"
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="min-w-0">
          <p className="text-[9px] font-semibold leading-none tabular-nums text-[#1E1B4B] dark:text-[#F8FAFC]">
            1250<span className="ml-0.5 text-[7px] font-medium text-[#3E4470] dark:text-[#D3DAF2]">ml</span>
          </p>
          <p className="mt-1 text-[8px] leading-none text-[#3E4470]/80 dark:text-[#D3DAF2]/80">/ 1600ml</p>
        </div>
        <span className="relative h-9 w-9 shrink-0">
          <svg viewBox="0 0 40 40" className="h-full w-full">
            <circle
              cx="20"
              cy="20"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="4.5"
              className="stroke-[#E9E5FF] dark:stroke-[#2E2A5A]"
            />
            <circle
              cx="20"
              cy="20"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={`${RING_CIRCUMFERENCE * RING_PROGRESS} ${RING_CIRCUMFERENCE}`}
              transform="rotate(-90 20 20)"
              className="stroke-sky-400"
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-[8px] font-bold tabular-nums text-[#1E1B4B] dark:text-[#F8FAFC]">
            78%
          </span>
        </span>
      </div>
      {/* 三颗快捷按钮：mint / sky / peach，同原生 widget_mint/sky/peach 配色 */}
      <div className="mt-2 flex gap-1">
        <span className="flex-1 rounded-md bg-[#D1FAE5] py-1 text-center text-[7px] font-semibold leading-none text-[#047857] dark:bg-[#064E3B] dark:text-[#A7F3D0]">
          +50
        </span>
        <span className="flex-1 rounded-md bg-[#DBEAFE] py-1 text-center text-[7px] font-semibold leading-none text-[#0369A1] dark:bg-[#0C4A6E] dark:text-[#BAE6FD]">
          +100
        </span>
        <span className="flex-1 rounded-md bg-[#FED7AA] py-1 text-center text-[7px] font-semibold leading-none text-[#B45309] dark:bg-[#7C2D12] dark:text-[#FED7AA]">
          +200
        </span>
      </div>
    </div>
  );
}

/**
 * 今日页的桌面小组件引导卡。
 *
 * Android 没有公开 API 能直接打开系统的小组件选择器，引导只能给路径：
 * 长按桌面 → 小组件 → 找到 Shui。卡片右侧直接画出小组件的样子，
 * 用户不用想象「加了我能得到什么」。显隐由原生 widgetStatus 兜底：
 * 用户加完小组件回到 App，卡片立即消失，跟有没有点过「知道了」无关。
 */
export function WidgetGuideNudge() {
  const { t } = useI18n();
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    setDismissed(readDismissed());
  }, []);

  const refresh = useCallback(async () => {
    try {
      const status = await invoke<{ installed: boolean }>("get_widget_status");
      setInstalled(status.installed);
    } catch {
      // 命令不存在（桌面端 / 旧版本）时按「已添加」处理：宁可少打扰。
      setInstalled(true);
    }
  }, []);

  // 首次挂载 + 每次回到前台时复查：用户很可能去桌面加了小组件再切回来。
  useEffect(() => {
    void refresh();
    const onForeground = () => void refresh();
    window.addEventListener("shui:foreground", onForeground);
    window.addEventListener("visibilitychange", onForeground);
    return () => {
      window.removeEventListener("shui:foreground", onForeground);
      window.removeEventListener("visibilitychange", onForeground);
    };
  }, [refresh]);

  const dismiss = useCallback(() => {
    track("widget_guide_action", { action: "dismiss" });
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // 只在本次会话内生效，下次由 installed 状态兜底。
    }
  }, []);

  const visible = installed === false && dismissed === false;

  const shownLogged = useRef(false);
  useEffect(() => {
    if (!visible || shownLogged.current) return;
    if (!shouldLogShownToday()) return;
    shownLogged.current = true;
    track("widget_guide_shown", {});
  }, [visible]);

  if (!visible) return null;

  return (
    <section
      aria-label={t("mobile.widgetGuide.aria")}
      className="mb-3 mt-1 overflow-hidden rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-sky-500/5 to-transparent p-3.5 dark:border-sky-400/25"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-5 text-sky-700 dark:text-sky-300">
            {t("mobile.widgetGuide.title")}
          </p>
          <p className="mt-1 text-xs leading-5 text-foreground/75 dark:text-foreground/70">
            {t("mobile.widgetGuide.body")}
          </p>
        </div>
        <WidgetPreview />
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <p className="min-w-0 flex-1 rounded-lg bg-background/70 px-2.5 py-1.5 text-[11px] leading-4 text-foreground/70 ring-1 ring-border/60 dark:bg-background/40 dark:text-foreground/65">
          {t("mobile.widgetGuide.steps")}
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="min-h-9 shrink-0 font-medium text-sky-700 hover:bg-sky-500/15 hover:text-sky-800 dark:text-sky-300 dark:hover:bg-sky-400/15 dark:hover:text-sky-200"
          onClick={dismiss}
        >
          {t("mobile.widgetGuide.dismiss")}
        </Button>
      </div>
    </section>
  );
}
