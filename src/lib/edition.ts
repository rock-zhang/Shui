/**
 * 版本席位的唯一入口。
 *
 * 公开仓（GitHub）构建免费版，`NEXT_PUBLIC_EDITION` 缺省即 free；
 * 私有 pro 仓在构建时注入 `NEXT_PUBLIC_EDITION=pro`。
 *
 * 注意：这里只控制安装包内是否挂载 Pro 代码，**不能当作付费闸门**。
 * 桌面端不收费，登录后通过同一 uid 读取 Play 买断权益。
 */
export type Edition = "free" | "pro";

export function resolveEdition(value: string | undefined): Edition {
  return value === "pro" ? "pro" : "free";
}

export const EDITION: Edition = resolveEdition(process.env.NEXT_PUBLIC_EDITION);

export const isProEdition = EDITION === "pro";
