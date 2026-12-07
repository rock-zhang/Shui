/**
 * 版本席位与发布渠道的唯一入口。
 *
 * 公开仓（GitHub）构建免费版，`NEXT_PUBLIC_EDITION` 缺省即 free；
 * 私有 pro 仓在构建时注入 `NEXT_PUBLIC_EDITION=pro`。
 *
 * 这里必须区分三件互不相等的事，混在一起会写出互相矛盾的界面：
 *
 *   1. `hasProCode`  —— 这个安装包里有没有 Pro 代码。
 *   2. `proChannel`  —— 这个包从哪来（Play / 侧载 / 桌面 / 网页）。
 *   3. `canPurchase` —— 用户能不能在**当前这个包**里完成购买。
 *
 * 反例（修复前真实存在）：桌面 Pro 包 hasProCode=true 但没有 Billing，
 * 于是「有 Pro 代码」被当成「能买」，页面里既留下商店跳转又挂不上购买卡，
 * 变成一张只能看不能点的死页。三个标志分开之后这类判断才有唯一答案。
 *
 * 注意：这里只控制安装包内是否挂载 Pro 代码与购买入口，**不能当作付费闸门**。
 * 桌面端不收费，登录后通过同一 uid 读取 Play 买断权益。
 */
import { detectPlatform, isSideloadBuild } from "@/lib/mobile";

export type Edition = "free" | "pro";

export function resolveEdition(value: string | undefined): Edition {
  return value === "pro" ? "pro" : "free";
}

export const EDITION: Edition = resolveEdition(process.env.NEXT_PUBLIC_EDITION);

/** 包里是否挂了 Pro 实现（同步、统计面板、购买卡）。 */
export const isProEdition = EDITION === "pro";

/** 语义别名：读代码时比 `isProEdition` 更不容易误解。 */
export const hasProCode = isProEdition;

/**
 * 发布渠道。
 *
 * - `play`     Google Play 上的 com.shui.app，唯一能在 Android 完成内购的渠道。
 * - `appstore` App Store 上的 iOS 包，走 StoreKit。
 * - `sideload` 侧载包（免费 FOSS 或私有仓自签 Pro APK），没有 Billing。
 * - `desktop`  macOS / Windows / Linux。
 * - `web`      纯浏览器（开发预览、官网），一律免费。
 */
export type ProChannel = "play" | "appstore" | "sideload" | "desktop" | "web";

/**
 * 运行时解析渠道。
 *
 * 前端只有一份 dist 同时供 Play / 侧载使用，所以渠道不能靠构建期常量，
 * 必须读运行时注入的 `__SHUI_SIDELOAD__`。SSR 阶段返回 web，调用方按
 * 「非 play 即不可购买」处理，不会误放出购买按钮。
 */
export function resolveProChannel(): ProChannel {
  if (typeof window === "undefined") return "web";

  const host = window as unknown as {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  };
  // 浏览器预览当作桌面语义，方便本地调 UI。
  if (!host.__TAURI_INTERNALS__ && !host.__TAURI__) return "web";

  let kind: string;
  try {
    kind = detectPlatform();
  } catch {
    kind = "web";
  }

  if (kind === "android") {
    // 免费包（无 Pro 代码）无论如何走侧载语义：没有 Billing、没有 Play 页。
    if (!hasProCode) return "sideload";
    return isSideloadBuild() ? "sideload" : "play";
  }
  // iOS 只有一个分发渠道，能买与否取决于包里有没有 Pro 代码（StoreKit 桥）。
  if (kind === "ios") return hasProCode ? "appstore" : "sideload";
  if (kind === "web") return "web";
  return "desktop";
}

/**
 * 当前包能否在应用内完成购买。
 *
 * Play 与 App Store 可以。桌面端不收费（登录同账号自动解锁），侧载包没有
 * Billing，网页没有支付通道。任何「显示购买按钮」的地方都必须先问这里，
 * 而不是问 `isProEdition`。
 */
export function canPurchasePro(): boolean {
  const channel = resolveProChannel();
  return channel === "play" || channel === "appstore";
}
