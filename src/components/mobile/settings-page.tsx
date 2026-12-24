"use client";

import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft } from "lucide-react";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useEdgeSwipeBack } from "@/hooks/use-edge-swipe-back";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useSlideIn } from "@/hooks/use-slide-in";
import { usePlatform } from "@/hooks/use-platform";
import { useI18n } from "@/lib/i18n";
import { screenView } from "@/lib/analytics";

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
 * 返回键接管也改挂到 `mounted` 上，退场动画播完才注销，避免关闭途中
 * 再按一次返回被当成「没有浮层」而退出 App。
 */
export function MobileSettingsPage({
  open,
  title,
  description,
  backLabel,
  screen,
  onBack,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  /** 返回按钮文案 = 上一页标题；缺省用「返回」。 */
  backLabel?: string;
  /** 埋点用的页面名（screen_name 维度）；传入后在展开时上报一次 screen_view。 */
  screen?: string;
  onBack: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { isIOS } = usePlatform();
  const requestClose = useCallback(() => {
    onBack();
  }, [onBack]);

  // 同一个 ref：焦点陷阱锁住它，边缘返回手势也直接在它上面写 transform
  // （绕开 React state，避免每帧重渲染导致不跟手）。
  const pageRef = useRef<HTMLDivElement>(null);
  const { mounted, style, handleTransitionEnd } = useSlideIn(open);

  // 子页曝光：用 title 变化兜底去重，切 tab 回到本页再进入也算一次新曝光，
  // 但同一次展开里反复渲染不会重复上报。
  const lastViewed = useRef("");
  useEffect(() => {
    if (!mounted || !screen || lastViewed.current === screen) return;
    lastViewed.current = screen;
    screenView(screen);
  }, [mounted, screen]);

  // iOS：从左边缘右滑返回，位移直接写进 pageRef；Android 与桌面保持原样。
  const edgeSwipe = useEdgeSwipeBack({
    enabled: isIOS,
    onClose: requestClose,
    targetRef: pageRef,
  });

  // 焦点陷阱：读屏/VoiceOver 打开子页后只在当前层里走，不串到被盖住的 tab 页。
  useFocusTrap(pageRef, mounted);

  // 用 mounted 而不是 open：open 变 false 后仍要等位移动画播完，
  // 这期间保留返回键接管，动画结束后再注销。
  useBackToClose(mounted, requestClose);

  if (!mounted) return null;

  const page = (
    <div
      ref={pageRef}
      tabIndex={-1}
      // 盖住 tab bar 与顶栏；子页自己滚动，底层 tab 保持挂载以保留状态。
      // 安全区交给 .mobile-root 的 padding-top，header 里不能再补一次。
      className="mobile-root fixed inset-0 z-50 flex flex-col bg-background shadow-[0_0_48px_rgba(0,0,0,0.12)]"
      style={{
        ...style,
        // 边缘手势期间只屏蔽横向的浏览器手势，竖向滚动照旧。
        touchAction: isIOS ? "pan-y" : undefined,
      }}
      onTransitionEnd={handleTransitionEnd}
      {...edgeSwipe.handlers}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* 单行导航栏：左侧「‹ 上一页标题」，标题居中。系统设置页就是这个结构，
          两行堆叠（返回按钮一行 + 大标题一行）会多占 40px 且不像导航栏。 */}
      <header className="relative flex min-h-11 shrink-0 items-center justify-center border-b-[0.5px] border-border/60 px-14">
        <button
          type="button"
          onClick={requestClose}
          className="absolute left-1 inline-flex min-h-11 max-w-[45%] items-center gap-0.5 rounded-lg pl-1 pr-2 text-[15px] text-primary transition-opacity active:opacity-60"
        >
          <ChevronLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {backLabel ?? t("mobile.settings.back")}
          </span>
        </button>
        <h1 className="truncate text-[17px] font-semibold leading-tight tracking-tight">
          {title}
        </h1>
      </header>

      <div
        data-kb-avoid
        className="mobile-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3"
      >
        {description && (
          <p className="mb-3 px-1 text-[13px] leading-[18px] text-muted-foreground">
            {description}
          </p>
        )}
        {children}
      </div>
    </div>
  );

  // 必须挂到 body：子页由「我的」tab 渲染，而它处在一个带
  // `-webkit-overflow-scrolling: touch` 的滚动容器里。iOS WKWebView 会把这种
  // 容器内的 position: fixed 当成相对容器定位、还跟着内容滚动，子页只盖住中间
  // 一截，顶栏与 tab bar 全露着。挂到 body 后 fixed 才真正相对视口。
  return typeof document === "undefined"
    ? page
    : createPortal(page, document.body);
}
