"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** 退场动画时长；到点后再真正卸载，避免子页瞬间消失。 */
const CLOSE_MS = 160;

/**
 * 「我的」页里的全屏子页容器。
 *
 * 桌面端是「侧边栏一项一页」，移动端原先把这些页面全摊在一屏里（外观、账号、
 * 备份、隐私、关于、反馈共 8 块，要滚五屏）——设置项和功能入口混在同一层，
 * Pro 也夹在中间没人看得见。现在移动端照抄桌面的模型：一屏入口，点进去是
 * 独立子页，两端共用同一批卡片组件。
 *
 * 进出都带一次横向滑动：子页从右侧推入、返回时滑出，和系统设置页的手感一致。
 * 返回键交给 useBackToClose：Android 的系统返回键会关掉子页而不是退出 App。
 */
export function MobileSettingsPage({
  open,
  title,
  description,
  onBack,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  onBack: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);

  // 重新打开时清掉上一轮的退场标记。
  useEffect(() => {
    if (open) {
      closingRef.current = false;
      setClosing(false);
    }
  }, [open]);

  // 返回键与左上角按钮共用：先播退场动画，再交给父级卸载。
  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(onBack, CLOSE_MS);
  }, [onBack]);

  useBackToClose(open, requestClose);

  if (!open) return null;

  return (
    <div
      // 盖住 tab bar 与顶栏；子页自己滚动，底层 tab 保持挂载以保留状态。
      className={cn(
        "fixed inset-0 z-50 flex flex-col bg-background",
        closing
          ? "animate-out fade-out slide-out-to-right-4 duration-150"
          : "animate-in fade-in slide-in-from-right-4 duration-200"
      )}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <header className="shrink-0 border-b border-border/60 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={requestClose}
            className={cn(
              "inline-flex min-h-10 items-center gap-0.5 rounded-lg pl-1 pr-2",
              "text-sm font-medium text-foreground transition-colors",
              "hover:bg-muted/60 active:bg-muted"
            )}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            {t("mobile.settings.back")}
          </button>
        </div>
        <div className="px-2 pt-1">
          <h1 className="text-xl font-semibold leading-tight tracking-tight">
            {title}
          </h1>
          {description && (
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {description}
            </p>
          )}
        </div>
      </header>

      <div className="mobile-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3">
        {children}
      </div>
    </div>
  );
}
