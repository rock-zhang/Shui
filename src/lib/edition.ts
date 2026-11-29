/**
 * 版本席位的唯一入口。
 *
 * 公开仓（GitHub）构建免费版，`NEXT_PUBLIC_EDITION` 缺省即 free；
 * 私有 pro 仓在构建时注入 `NEXT_PUBLIC_EDITION=pro`。
 *
 * 注意：这里只控制 UI 是否展示付费入口，**不能当作付费闸门**。
 * APK 可被逆向，真正的权益判定必须由服务端校验订阅/账号后下发。
 */
export type Edition = "free" | "pro";

export function resolveEdition(value: string | undefined): Edition {
  return value === "pro" ? "pro" : "free";
}

export const EDITION: Edition = resolveEdition(process.env.NEXT_PUBLIC_EDITION);

export const isProEdition = EDITION === "pro";
