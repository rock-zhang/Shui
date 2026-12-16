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
  deleteCloudAccount as deleteFirebaseAccount,
  ensureCloudUid,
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

/** 可用的第三方登录方式：iOS 走 Apple（审核 4.8），其余平台按能力探测。 */
export type SignInProvider = "google" | "apple";

/** 上次成功使用过的登录方式，下次把它排在第一位。 */
const LAST_PROVIDER_KEY = "shui:lastSignInProvider";

function readLastProvider(): SignInProvider | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(LAST_PROVIDER_KEY);
    return value === "apple" || value === "google" ? value : null;
  } catch {
    return null;
  }
}

function writeLastProvider(provider: SignInProvider): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LAST_PROVIDER_KEY, provider);
  } catch {
    // 存储不可用时只影响下次的排序，不影响登录。
  }
}

interface Snapshot {
  identity: CloudIdentity | null;
  ready: boolean;
  /** 身份迟迟没落定（通常是断网时 Firebase 初始化卡住），已按「不可用」降级渲染。 */
  slow: boolean;
  /** 本机可用的第三方登录方式（桌面可能同时有 Google 与 Apple）。 */
  providers: SignInProvider[];
  /** `providers` 的第一项，供只有单按钮的界面直接使用。 */
  provider: SignInProvider | null;
  /** `providers` 是否已有结论。未确定时不能当成空数组渲染「不支持登录」。 */
  signInChecked: boolean;
  busy: boolean;
  /** 正在进行的登录方式，用于只让对应按钮显示「处理中」。 */
  pendingProvider: SignInProvider | null;
  failed: boolean;
  /** 失败的是哪一次登录，决定提示文案用 Apple 还是 Google。 */
  failedProvider: SignInProvider | null;
  /** 失败原因（Firebase error code + id_token aud），供界面上给出可诊断的提示。 */
  errorDetail: string | null;
}

const INITIAL: Snapshot = {
  identity: null,
  ready: false,
  slow: false,
  providers: [],
  provider: null,
  signInChecked: false,
  busy: false,
  pendingProvider: null,
  failed: false,
  failedProvider: null,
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

/**
 * 拿到商店/系统凭据后，换 Firebase 账号必须有上限。
 *
 * WKWebView 里 Firebase Auth 的持久化层偶发不回调（例如 IndexedDB 打开后
 * 事务不返回），此时按钮会永远停在「处理中…」且没有任何错误码——用户只能
 * 杀进程重来。超时后当作登录失败上报，界面上至少能重试。
 */
const EXCHANGE_TIMEOUT_MS = 30000;

function withTimeout<T>(task: Promise<T>, ms: number, code: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(code)), ms);
    task.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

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
let deleting = false;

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
  // 桌面端可能同时具备 Google 与 Apple：默认 Google 在前，但把用户上次用过
  // 的方式提到第一位，减少重复登录时的寻找成本。
  void (async () => {
    const [google, apple] = await Promise.all([
      googleSignInAvailable(),
      appleSignInAvailable(),
    ]);
    if (cancelled) return;
    const available: SignInProvider[] = [];
    if (google) available.push("google");
    if (apple) available.push("apple");
    const last = readLastProvider();
    const ordered =
      last && available.includes(last)
        ? [last, ...available.filter((item) => item !== last)]
        : available;
    publish({
      providers: ordered,
      provider: ordered[0] ?? null,
      signInChecked: true,
    });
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
 *
 * `provider` 省略时用当前首选（界面上只有单按钮的老调用点仍走默认）。
 */
export async function ensureSignedIn(
  provider?: SignInProvider
): Promise<void> {
  const selected = provider ?? current.provider;
  if (!selected) throw new Error("cloud_no_provider");
  if (inflightSignIn) return inflightSignIn;
  const task = (async () => {
    // 先记下用户的选择：即使这次失败，下次也把他常用的方式排在前面。
    writeLastProvider(selected);
    publish({
      busy: true,
      pendingProvider: selected,
      failed: false,
      failedProvider: null,
      errorDetail: null,
    });
    try {
      if (selected === "apple") {
        const credential = await requestAppleIdToken();
        await withTimeout(
          signInWithAppleIdToken(credential.idToken, credential.rawNonce),
          EXCHANGE_TIMEOUT_MS,
          "auth_exchange_timeout"
        );
      } else {
        const idToken = await requestGoogleIdToken();
        await withTimeout(
          signInWithGoogleIdToken(idToken),
          EXCHANGE_TIMEOUT_MS,
          "auth_exchange_timeout"
        );
      }
    } catch (error) {
      if (!isCancellation(error)) {
        const code =
          (error as { code?: string } | null)?.code ??
          (error instanceof Error ? error.message : String(error));
        publish({
          failed: true,
          failedProvider: selected,
          errorDetail:
            selected === "apple"
              ? `${code} | apple`
              : `${code} | aud=${googleLastAudience() || "-"} | cid=${googleWebClientId() || "-"}`,
        });
      }
      throw error;
    } finally {
      publish({ busy: false, pendingProvider: null });
    }
  })();
  inflightSignIn = task.finally(() => {
    inflightSignIn = null;
  });
  return inflightSignIn;
}

/** UI 用的登录：错误落到 store 的 `failed` 上，不往调用方抛。 */
export async function signInWithProvider(
  provider?: SignInProvider
): Promise<void> {
  try {
    await ensureSignedIn(provider);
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

/**
 * 永久删除账号。失败向上抛（UI 用 cloudErrorKey 映射文案）。
 *
 * 与退出登录的差别：删除后本地账号缓存必须清掉，否则下次冷启动还会按
 * 「已登录」渲染一个已经不存在的 uid；WX 同时要重建匿名身份，让提醒 /
 * 跨端链路继续可用（匿名身份不含个人信息，属于 App 正常运行的底座）。
 */
export async function deleteAccount(): Promise<void> {
  if (deleting) return;
  deleting = true;
  publish({ busy: true });
  try {
    if (inflightSignIn) await inflightSignIn.catch(() => {});
    await deleteFirebaseAccount();
    clearCachedAccount();
    await ensureCloudUid();
  } finally {
    deleting = false;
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
  /** 本机可用的第三方登录方式，顺序即界面顺序（上次用过的排第一）。 */
  providers: SignInProvider[];
  /** `providers` 第一项，供只有单按钮的界面直接使用。 */
  provider: SignInProvider | null;
  /** 是否具备任一第三方登录能力。 */
  signInAvailable: boolean;
  /** `providers` 是否已有结论。false 时才该显示「当前平台不支持登录」。 */
  signInChecked: boolean;
  /** Firebase 是否配置齐全；没配就完全没有账号体系，UI 不该出现入口。 */
  configured: boolean;
  busy: boolean;
  /** 正在登录的方式，用于只让对应按钮显示「处理中」。 */
  pendingProvider: SignInProvider | null;
  /** 第三方登录失败。用户主动取消授权不算失败。 */
  failed: boolean;
  /** 失败的是哪一种登录，决定提示文案。 */
  failedProvider: SignInProvider | null;
  /** 失败时的可诊断信息（Firebase error code + aud + client id）。 */
  errorDetail: string | null;
  signIn: (provider?: SignInProvider) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

export function useCloudAccount(): CloudAccountState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const { identity } = snapshot;

  return {
    identity,
    account: identity && !identity.anonymous ? identity : null,
    ready: snapshot.ready,
    slow: snapshot.slow,
    providers: snapshot.providers,
    provider: snapshot.provider,
    signInAvailable: snapshot.providers.length > 0,
    signInChecked: snapshot.signInChecked,
    configured: isCloudConfigured(),
    busy: snapshot.busy,
    pendingProvider: snapshot.pendingProvider,
    failed: snapshot.failed,
    failedProvider: snapshot.failedProvider,
    errorDetail: snapshot.errorDetail,
    signIn: signInWithProvider,
    signOut: signOutOfProvider,
    deleteAccount,
  };
}
