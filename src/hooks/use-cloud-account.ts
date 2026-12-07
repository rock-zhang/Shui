"use client";

/**
 * 账号状态的唯一入口。
 *
 * 登录动作原先只存在于云备份卡片内部，Pro 解锁页和侧边栏只能「引用」它、
 * 不能「发起」它——于是桌面端登录要三层点击，Pro 页摆着「未解锁」却没有按钮。
 * 这里把身份、Google 可登录性、登录/退出收敛成一处，UI 只负责展示。
 *
 * 用模块级 store + useSyncExternalStore，而不是每个组件各自 useState：
 * 侧边栏、云备份卡、Pro 页三处同时挂载时，Firebase 的 auth 监听只应注册一次；
 * 更要紧的是 `busy` / `failed` 必须共享——从侧边栏登录时，云备份卡上的
 * 「使用 Google 继续」也该同时置灰，否则用户会点第二次。
 */
import { useSyncExternalStore } from "react";
import {
  isCloudConfigured,
  signInWithAppleIdToken,
  signInWithGoogleIdToken,
  signOutCloudAccount,
  watchCloudIdentity,
  type CloudIdentity,
} from "@/lib/firebase/identity";
import { appleSignInAvailable, requestAppleIdToken } from "@/lib/firebase/apple";
import {
  googleLastAudience,
  googleSignInAvailable,
  googleWebClientId,
  requestGoogleIdToken,
} from "@/lib/firebase/google";

/** 登录方式由平台决定：iOS 走 Apple（审核 4.8），其余走 Google。 */
export type SignInProvider = "google" | "apple";

interface Snapshot {
  identity: CloudIdentity | null;
  ready: boolean;
  /** 身份迟迟没落定（通常是断网时 Firebase 初始化卡住），已按「不可用」降级渲染。 */
  slow: boolean;
  /** 本机可用的第三方登录方式；null 表示没有任何可用入口。 */
  provider: SignInProvider | null;
  /** `provider` 是否已有结论。未确定时不能当成 null 渲染「不支持登录」。 */
  signInChecked: boolean;
  busy: boolean;
  failed: boolean;
  /** 失败原因（Firebase error code + id_token aud），供界面上给出可诊断的提示。 */
  errorDetail: string | null;
}

const INITIAL: Snapshot = {
  identity: null,
  ready: false,
  slow: false,
  provider: null,
  signInChecked: false,
  busy: false,
  failed: false,
  errorDetail: null,
};

/**
 * 上次确认过的真账号。Firebase 恢复持久化身份要走 SDK 初始化 + 异步回调，
 * 已登录用户再次打开 App 会先看到「处理中」；先用本地缓存按已登录渲染，
 * 回调到达后再用真实身份校准。只存展示所需字段，不存任何 token。
 */
const ACCOUNT_CACHE_KEY = "shui:cloud-account";

function readCachedAccount(): CloudIdentity | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACCOUNT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: unknown; email?: unknown };
    if (typeof parsed?.uid !== "string" || !parsed.uid) return null;
    return {
      uid: parsed.uid,
      email: typeof parsed.email === "string" ? parsed.email : null,
      anonymous: false,
    };
  } catch {
    return null;
  }
}

function writeCachedAccount(identity: CloudIdentity): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      ACCOUNT_CACHE_KEY,
      JSON.stringify({ uid: identity.uid, email: identity.email })
    );
  } catch {
    // 存储不可用时只影响下次冷启动的渲染速度，不影响登录本身。
  }
}

function clearCachedAccount(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACCOUNT_CACHE_KEY);
  } catch {
    // 同上。
  }
}

/** 断网时 Firebase 恢复持久化身份可能一直不回调，不能让顶部卡片永久空白。 */
const READY_TIMEOUT_MS = 3000;

/** 客户端首帧快照：有上次的真账号就直接按已登录渲染，避免闪「处理中」。 */
function restoredSnapshot(): Snapshot {
  const cached = readCachedAccount();
  return cached ? { ...INITIAL, identity: cached, ready: true } : INITIAL;
}

let current: Snapshot = restoredSnapshot();
const listeners = new Set<() => void>();
let teardown: (() => void) | null = null;
let readyTimer: ReturnType<typeof setTimeout> | null = null;
/** 登录/退出期间吞掉重复点击；放在 store 里才是全局互斥。 */
let inflightSignIn: Promise<void> | null = null;
let signingOut = false;

function publish(patch: Partial<Snapshot>) {
  current = { ...current, ...patch };
  for (const listener of listeners) listener();
}

function clearReadyTimer() {
  if (readyTimer === null) return;
  clearTimeout(readyTimer);
  readyTimer = null;
}

function start() {
  if (teardown) return;
  // 断网 / 代理不通时 Firebase 的首个回调可能永远不来，超时后按未登录渲染，
  // 用户至少能看到「网络不可用」，而不是一块空白卡片。
  // 先挂超时再订阅：订阅可能同步回调（没配 Firebase 时），回调里会清掉它。
  clearReadyTimer();
  readyTimer = setTimeout(() => {
    readyTimer = null;
    if (!current.ready) publish({ ready: true, slow: true });
  }, READY_TIMEOUT_MS);
  const unsubscribe = watchCloudIdentity((identity) => {
    clearReadyTimer();
    // 真账号写缓存供下次冷启动秒开；退出登录后会补匿名身份，这时清掉缓存。
    if (identity && !identity.anonymous) writeCachedAccount(identity);
    else if (identity) clearCachedAccount();
    publish({ identity, ready: true, slow: false });
  });
  let cancelled = false;
  // iOS 优先 Apple：审核 4.8 要求有第三方登录就必须提供，且转化率更高。
  void (async () => {
    const provider: SignInProvider | null = (await appleSignInAvailable())
      ? "apple"
      : (await googleSignInAvailable())
        ? "google"
        : null;
    if (!cancelled) publish({ provider, signInChecked: true });
  })().catch(() => {
    if (!cancelled) publish({ signInChecked: true });
  });
  teardown = () => {
    cancelled = true;
    clearReadyTimer();
    unsubscribe();
    teardown = null;
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
    // 最后一个消费者离场才断开监听；重新挂载时 start() 会再注册，
    // 且保留上一轮的 identity / ready，避免回退到「加载中」闪一下。
    if (listeners.size === 0) teardown?.();
  };
}

const getSnapshot = () => current;
const getServerSnapshot = () => INITIAL;

/** 用户关掉授权面板不是错误，不该在任何界面上红一行字。 */
function isCancellation(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message === "google_cancelled" || message === "apple_cancelled";
}

/**
 * 登录一次。失败直接抛出，由调用方决定怎么表达。
 *
 * 用「保存 Promise」而不是布尔锁：购买流程必须等这次登录真正结束才能继续，
 * 直接 return 会让它拿着匿名 uid 去买，买了就跟账号绑不上。
 */
export async function ensureSignedIn(): Promise<void> {
  if (inflightSignIn) return inflightSignIn;
  const task = (async () => {
    publish({ busy: true, failed: false, errorDetail: null });
    try {
      if (current.provider === "apple") {
        const credential = await requestAppleIdToken();
        await signInWithAppleIdToken(credential.idToken, credential.rawNonce);
      } else {
        const idToken = await requestGoogleIdToken();
        await signInWithGoogleIdToken(idToken);
      }
    } catch (error) {
      if (!isCancellation(error)) {
        const code =
          (error as { code?: string } | null)?.code ??
          (error instanceof Error ? error.message : String(error));
        publish({
          failed: true,
          errorDetail:
            current.provider === "apple"
              ? `${code} | apple`
              : `${code} | aud=${googleLastAudience() || "-"} | cid=${googleWebClientId() || "-"}`,
        });
      }
      throw error;
    } finally {
      publish({ busy: false });
    }
  })();
  inflightSignIn = task.finally(() => {
    inflightSignIn = null;
  });
  return inflightSignIn;
}

/** UI 用的登录：错误落到 store 的 `failed` 上，不往调用方抛。 */
export async function signInWithProvider(): Promise<void> {
  try {
    await ensureSignedIn();
  } catch {
    // 交由 failed 渲染；取消登录连 failed 都不置位。
  }
}

/**
 * 退出登录。失败向上抛，由调用方决定文案——卡片自己有错误映射表，
 * 侧边栏不展示退出错误，两者对同一个错误的处理并不相同。
 */
export async function signOutOfProvider(): Promise<void> {
  if (signingOut) return;
  signingOut = true;
  publish({ busy: true });
  try {
    // 登录还没结束就点退出，等它落地再退，避免两个认证动作互相覆盖。
    if (inflightSignIn) await inflightSignIn.catch(() => {});
    // 退出后会立刻补一个匿名身份，跨端与权益链路不断。
    await signOutCloudAccount();
  } finally {
    signingOut = false;
    publish({ busy: false });
  }
}

export interface CloudAccountState {
  /** 原始身份，可能是匿名账号。 */
  identity: CloudIdentity | null;
  /** 真账号；未登录或仍是匿名时是 null。 */
  account: CloudIdentity | null;
  /** 身份是否已确定。Firebase 恢复持久化用户是异步的，不能挂载时直接读 currentUser。 */
  ready: boolean;
  /** 等身份超时降级（断网）：UI 应提示网络不可用，而不是一直占位。 */
  slow: boolean;
  /** 本机可用的第三方登录方式（iOS=apple，其余=google）；null 表示不支持。 */
  provider: SignInProvider | null;
  /** 是否具备任一第三方登录能力。 */
  signInAvailable: boolean;
  /** `provider` 是否已有结论。false 时才该显示「当前平台不支持登录」。 */
  signInChecked: boolean;
  /** Firebase 是否配置齐全；没配就完全没有账号体系，UI 不该出现入口。 */
  configured: boolean;
  busy: boolean;
  /** 第三方登录失败。用户主动取消授权不算失败。 */
  failed: boolean;
  /** 失败时的可诊断信息（Firebase error code + aud + client id）。 */
  errorDetail: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

export function useCloudAccount(): CloudAccountState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const { identity } = snapshot;

  return {
    identity,
    account: identity && !identity.anonymous ? identity : null,
    ready: snapshot.ready,
    slow: snapshot.slow,
    provider: snapshot.provider,
    signInAvailable: snapshot.provider !== null,
    signInChecked: snapshot.signInChecked,
    configured: isCloudConfigured(),
    busy: snapshot.busy,
    failed: snapshot.failed,
    errorDetail: snapshot.errorDetail,
    signIn: signInWithProvider,
    signOut: signOutOfProvider,
  };
}
