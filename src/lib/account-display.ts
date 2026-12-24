/**
 * 账号展示口径的唯一定义：昵称优先、邮箱兜底。
 *
 * Firebase 的 uid 对用户毫无意义，任何界面都不该直接展示它；
 * Google 登录有现成的昵称/头像，Apple 只有首次授权时自存的本地昵称。
 * 展示不出用户可读信息时退回空串，由调用方决定占位文案。
 */
export interface AccountDisplaySource {
  displayName?: string | null;
  email?: string | null;
}

/** 展示用的主文案：昵称优先，没有昵称退回邮箱。 */
export function accountDisplayName(
  account: AccountDisplaySource | null | undefined
): string {
  const name = account?.displayName?.trim();
  if (name) return name;
  const email = account?.email?.trim();
  if (email) return email;
  return "";
}

/** 头像占位的首字母：取主文案的第一个字符（含中文等非 ASCII）。 */
export function accountInitial(
  account: AccountDisplaySource | null | undefined
): string {
  const label = accountDisplayName(account);
  return (label[0] ?? "?").toUpperCase();
}
