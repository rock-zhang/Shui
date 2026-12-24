/**
 * 登录失败后的网络环境判定。
 *
 * Firebase Auth 的登录请求都发往 Google 的 identitytoolkit.googleapis.com。
 * 该域名在部分地区无法直连时，SDK 只会抛 `auth/network-request-failed`，
 * 和「完全没网」是同一个错误码。这里在失败后并发探测：
 *  - 通用网站：判断设备是否还有外网（Apple / 百度各一个，避免单点被墙误判）；
 *  - 认证端点：判断 Firebase Auth 能否到达。
 *
 * 通用网可达但认证端点不可达时，才提示用户切换网络环境 / 开启网络加速工具。
 * 探测使用 `no-cors`：跨域读不到内容没关系，只要网络层拿到响应就说明连通。
 */

export type SignInNetworkStatus = "reachable" | "offline" | "blocked";

const INTERNET_PROBE_URLS = [
  "https://www.apple.com/library/test/success.html",
  "https://www.baidu.com/favicon.ico",
];
const AUTH_PROBE_URL = "https://identitytoolkit.googleapis.com/";
const PROBE_TIMEOUT_MS = 3500;

async function probe(url: string): Promise<boolean> {
  if (typeof fetch !== "function") return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    await fetch(url, {
      mode: "no-cors",
      cache: "no-store",
      credentials: "omit",
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 并发探测通用外网与 Firebase Auth 端点。
 *  - 认证端点能到：`reachable`（按原有登录失败处理，不改文案）
 *  - 认证端点不到、通用网能到：`blocked`（有网但登录服务不可达）
 *  - 两边都不到：`offline`（设备断网）
 */
export async function diagnoseSignInNetwork(): Promise<SignInNetworkStatus> {
  const [internet, auth] = await Promise.all([
    Promise.all(INTERNET_PROBE_URLS.map(probe)).then((results) =>
      results.some(Boolean)
    ),
    probe(AUTH_PROBE_URL),
  ]);
  if (auth) return "reachable";
  return internet ? "blocked" : "offline";
}
