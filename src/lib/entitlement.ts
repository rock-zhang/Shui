/**
 * 付费权益的唯一读取入口。
 *
 * 两仓共享的类型与纯函数：公开仓只依赖这里判断「该不该显示 Pro 能力」，
 * 真正的购买/校验实现放在私有仓 `src/pro/`。
 *
 * 硬性约束：权益只有「免费」和「应用商店买断」两种来源——Android 是 Play、
 * iOS 是 App Store，桌面端通过同一个 uid 读取。`isProEdition` 只表示包内置了
 * Pro 代码，绝不作为权益来源。服务端写入 Firestore 是唯一授权路径。
 */

export type ProFeature = "sync.full" | "stats.heatmap" | "stats.export";

export type EntitlementSource = "free" | "play" | "apple";

export interface Entitlement {
  pro: boolean;
  source: EntitlementSource;
  features: ProFeature[];
  /** null 表示买断永久有效 */
  expiresAt: number | null;
  /** 服务端最近一次校验时间；免费为 0 */
  verifiedAt: number;
}

export const PRO_FEATURES: readonly ProFeature[] = [
  "sync.full",
  "stats.heatmap",
  "stats.export",
];

const FEATURE_SET = new Set<string>(PRO_FEATURES);

function isProFeature(value: unknown): value is ProFeature {
  return typeof value === "string" && FEATURE_SET.has(value);
}

/** 免费版：没有任何 Pro 能力。 */
export function freeEntitlement(): Entitlement {
  return {
    pro: false,
    source: "free",
    features: [],
    expiresAt: null,
    verifiedAt: 0,
  };
}

/**
 * 把服务端 / 缓存里的原始文档收敛成 Entitlement。
 *
 * Firestore 规则已保证只有服务端可写，但客户端仍要防御脏数据：
 * 未知 feature 直接丢弃，`pro` 只认布尔 true，过期时间只认未来时间。
 */
export function normalizeEntitlement(raw: unknown): Entitlement {
  if (!raw || typeof raw !== "object") return freeEntitlement();
  const data = raw as Record<string, unknown>;
  if (data.pro !== true) return freeEntitlement();

  const features = Array.isArray(data.features)
    ? data.features.filter(isProFeature)
    : [];
  const expiresAt =
    typeof data.expiresAt === "number" && Number.isFinite(data.expiresAt)
      ? data.expiresAt
      : null;
  const verifiedAt =
    typeof data.verifiedAt === "number" && Number.isFinite(data.verifiedAt)
      ? data.verifiedAt
      : 0;
  // 只有服务端写入的商店来源才算买断；未知来源一律降级为免费。
  const source: EntitlementSource =
    data.source === "play"
      ? "play"
      : data.source === "apple"
        ? "apple"
        : "free";

  return {
    pro: source !== "free" && features.length > 0,
    source,
    features,
    expiresAt,
    verifiedAt,
  };
}

/**
 * 当前是否处于「已解锁」状态。
 *
 * UI 判断权限文案必须用它，不要直接读 `entitlement.pro`：
 * `pro` 只说服务端写过买断，`expiresAt` 过期后功能已经不可用，
 * 直接读 `.pro` 会出现「界面显示已解锁、点进去用不了」。
 */
export function isProUnlocked(entitlement: Entitlement): boolean {
  if (!entitlement.pro) return false;
  return entitlement.expiresAt === null || entitlement.expiresAt > Date.now();
}

/** 某项能力当前是否可用（同时考虑 pro 开关与到期时间）。 */
export function hasFeature(
  entitlement: Entitlement,
  feature: ProFeature
): boolean {
  if (!isProUnlocked(entitlement)) return false;
  return entitlement.features.includes(feature);
}
