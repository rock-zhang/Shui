"use client"

import * as React from "react"
import * as SheetPrimitive from "@radix-ui/react-dialog"
import { XIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { detectPlatform } from "@/lib/mobile"
import { useI18n } from "@/lib/i18n"

/** 底部 sheet 下拉关闭的判定：拖过这个距离（或快速甩出）就关闭。 */
const SHEET_CLOSE_DISTANCE = 120
const SHEET_CLOSE_VELOCITY = 0.5
/** 松手后滑出屏幕的时长，与系统的 dismiss 动画接近。 */
const SHEET_DISMISS_MS = 200

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
        className
      )}
      {...props}
    />
  )
}

function SheetContent({
  className,
  overlayClassName,
  children,
  side = "right",
  style,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "top" | "right" | "bottom" | "left"
  /** 面板需要盖在其它浮层（首启引导）之上时，遮罩要一起抬高，否则会漏亮。 */
  overlayClassName?: string
}) {
  const closeRef = React.useRef<HTMLButtonElement>(null)
  // 读屏用户靠这个按钮退出面板，文案必须跟随界面语言，不能写死英文。
  const { t } = useI18n()
  const gesture = React.useRef<{
    startY: number
    lastY: number
    lastT: number
    velocity: number
  } | null>(null)
  const [dragY, setDragY] = React.useState(0)
  const [dragging, setDragging] = React.useState(false)
  const [dismissing, setDismissing] = React.useState(false)

  /**
   * 关闭时 Radix 只卸载内容 DOM，SheetContent 组件本身不会卸载，上面的手势
   * 状态会一直留到下一次打开。下拉关闭置的 dismissing 若不复位，再次打开就
   * 只剩遮罩、面板还是 visibility:hidden。内容节点每次打开都会重新挂载，
   * 借稳定的 ref 回调在挂载时把状态清空。
   */
  const resetGesture = React.useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    setDragY(0)
    setDragging(false)
    setDismissing(false)
  }, [])

  /**
   * iOS 底部 sheet 下拉关闭。
   *
   * 只在 iOS 的 bottom sheet 上启用，桌面 / Android 完全不受影响（Android 审核版
   * 的交互不能变）。起手限定在顶部把手与标题区：正文是需要滚动的，从正文起手
   * 会和滚动抢手势。松手拖过阈值后先把面板滑出屏幕，再触发 Radix 的关闭，
   * 避免它自己的退场动画把面板从顶部重新拉回来闪一下。
   */
  const dragEnabled = side === "bottom"

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragEnabled || detectPlatform() !== "ios" || event.button !== 0) return
    const target = event.target as HTMLElement
    if (!target.closest('[data-slot="sheet-header"], [data-sheet-drag]')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    gesture.current = {
      startY: event.clientY,
      lastY: event.clientY,
      lastT: performance.now(),
      velocity: 0,
    }
    setDragging(true)
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = gesture.current
    if (!state) return
    const dy = Math.max(event.clientY - state.startY, 0)
    const now = performance.now()
    state.velocity = (event.clientY - state.lastY) / Math.max(now - state.lastT, 1)
    state.lastY = event.clientY
    state.lastT = now
    // 向下 1:1 跟手；向上不跟手（sheet 只能往下关）。
    setDragY(dy)
  }

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = gesture.current
    if (!state) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    gesture.current = null
    setDragging(false)
    // 用最后一次 move 的位置判定，避免用上一帧 render 的 state 值。
    const dy = Math.max(state.lastY - state.startY, 0)
    const passed =
      dy > SHEET_CLOSE_DISTANCE ||
      (state.velocity > SHEET_CLOSE_VELOCITY && dy > 24)
    if (!passed) {
      setDragY(0)
      return
    }
    // 先滑出屏幕，再触发 Radix 的关闭：它自己的退场动画从 0 开始，
    // 直接关会让面板从顶部重新拉回来闪一下。滑完再隐藏，避免动画重播可见。
    setDragY(event.currentTarget.offsetHeight)
    window.setTimeout(() => {
      setDismissing(true)
      closeRef.current?.click()
    }, SHEET_DISMISS_MS)
  }

  const onPointerCancel = () => {
    if (!gesture.current) return
    gesture.current = null
    setDragging(false)
    setDragY(0)
  }

  return (
    <SheetPortal>
      <SheetOverlay className={overlayClassName} />
      <SheetPrimitive.Content
        ref={resetGesture}
        data-slot="sheet-content"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={onPointerCancel}
        style={{
          transform: dragY ? `translateY(${dragY}px)` : undefined,
          // 只有在下拉相关状态下才接管 transition：否则会盖掉桌面侧边
          // sheet 自带的 `transition` 工具类。
          transition: dragging
            ? "none"
            : dragY || dismissing
              ? `transform ${SHEET_DISMISS_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`
              : undefined,
          visibility: dismissing ? "hidden" : undefined,
          ...style,
        }}
        className={cn(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out fixed z-50 flex flex-col gap-4 shadow-lg transition ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500",
          side === "right" &&
            "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm",
          side === "left" &&
            "data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm",
          side === "top" &&
            "data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b",
          side === "bottom" &&
            "data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom inset-x-0 bottom-0 h-auto border-t",
          className
        )}
        {...props}
      >
        {children}
        <SheetPrimitive.Close
          ref={closeRef}
          aria-label={t("common.close")}
          className="ring-offset-background data-[state=open]:bg-secondary absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden disabled:pointer-events-none"
        >
          <XIcon className="size-4" aria-hidden="true" />
          <span className="sr-only">{t("common.close")}</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-1.5 p-4", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn("text-foreground font-semibold", className)}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
