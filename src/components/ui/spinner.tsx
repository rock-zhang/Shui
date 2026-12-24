import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 等待接口响应时的按钮 loading 图标。
 *
 * 项目统一用 lucide 的 Loader2 + animate-spin（检查更新、同步卡等处已是
 * 这个惯例）。放在 <Button> 里不用传尺寸——button 的 [&_svg] 规则会把
 * 无尺寸 svg 统一成 size-4，并与文案自动留出间距；行内文字链等非按钮
 * 场景显式传 h-3 w-3 这类小尺寸。
 */
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("animate-spin", className)} aria-hidden="true" />;
}
