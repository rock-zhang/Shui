"use client";

import { useCallback, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useSlideIn } from "@/hooks/use-slide-in";
import { useI18n } from "@/lib/i18n";

/**
 * 「我的」页里的全屏子页容器。
 *
 * 桌面端是「侧边栏一项一页」，移动端原先把这些页面全摊在一屏里（外观、账号、
 * 备份、隐私、关于、反馈共 8 块，要滚五屏）——设置项和功能入口混在同一层，
 * Pro 也夹在中间没人看得见。现在移动端照抄桌面的模型：一屏入口，点进去是
 * 独立子页，两端共用同一批卡片组件。
 *
 * 转场交给 useSlideIn：整屏从右侧推入，不做透明度动画。修复前用的是
 * `slide-in-from-right-4 + fade-in`，位移只有 16px 又带淡入，底层页面
 * 会透出来 200ms，看起来就是「返回时闪一下」。
 *
 * 关闭时不再由父级 setTimeout 卸载，而是等 transitionend 自然收尾；
 * 返回键的哨兵也改挂到 `mounted` 上，让 history.back() 发生在动画结束之后，
 * 避免回退引起的重绘打断位移。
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
  const { mounted, style, handleTransitionEnd } = useSlideIn(open);

  const requestClose = useCallback(() => {
    onBack();
  }, [onBack]);

  // 用 mounted 而不是 open：open 变 false 后仍要等位移动画播完，
  // 这期间保留返回键哨兵，动画结束后一并回收。
  useBackToClose(mounted, requestClose);

  if (!mounted) return null;

  return (
    <div
      // 盖住 tab bar 与顶栏；子页自己滚动，底层 tab 保持挂载以保留状态。
      className="fixed inset-0 z-50 flex flex-col bg-background shadow-[0_0_48px_rgba(0,0,0,0.12)]"
      style={style}
      onTransitionEnd={handleTransitionEnd}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <header className="shrink-0 border-b border-border/60 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={requestClose}
            className="inline-flex min-h-10 items-center gap-0.5 rounded-lg pl-1 pr-2 text-sm font-medium text-foreground transition-colors hover:bg-muted/60 active:bg-muted"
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
