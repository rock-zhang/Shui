import { invoke } from "@tauri-apps/api/core";
import { detectPlatform } from "@/lib/mobile";

/**
 * 触感反馈的统一入口。
 *
 * iOS 没有 `navigator.vibrate`（Safari 从未实现），此前所有震动调用在 iPhone 上
 * 都是静默空转——用户点卡片、达标、长按都没有任何物理反馈。这里把两类反馈收在
 * 一个函数里：
 *
 *  - iOS：走原生 `haptic` 命令，按语义映射到 UIImpact / UINotification / UISelection；
 *  - 其它平台：沿用原来的 `navigator.vibrate`，Android 的震动时长与节奏完全不变。
 *
 * `androidPattern` 不传表示「只在 iOS 震」：用于新增的 iOS 专属交互（如切换 tab），
 * 不会给 Android 增加原本没有的震动。
 */
export type HapticStyle =
  | "light"
  | "medium"
  | "heavy"
  | "success"
  | "warning"
  | "selection";

export function haptic(
  style: HapticStyle = "light",
  androidPattern?: number | number[]
): void {
  if (detectPlatform() === "ios") {
    // 触感是纯反馈：原生桥不可用（浏览器预览 / 旧版本）时静默忽略。
    void invoke("haptic", { style }).catch(() => {});
    return;
  }
  if (androidPattern !== undefined) {
    navigator.vibrate?.(androidPattern);
  }
}
