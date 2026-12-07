/**
 * 统一的 Firebase 身份入口。
 *
 * 跨端、Pro 同步、买断权益、云备份都从这里拿 app / auth / firestore，
 * 保证同一个安装只产生一个匿名 uid。`FIREBASE_APP_NAME` 一旦改动，
 * Firebase Auth 的持久化 key 会变，旧账号与权益都会找不到主人。
 *
 * 账号是可选的：默认匿名；`linkCloudAccount` 把匿名 uid 升级为邮箱账号，
 * uid 不变，因此不需要迁移 entitlements 或云文档。
 */
import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  getAuth,
  isSignInWithEmailLink,
  linkWithCredential,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailLink,
  signOut,
  type ActionCodeSettings,
  type Auth,
  type AuthCredential,
} from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { FIREBASE_APP_NAME } from "@/lib/constants";

interface CloudFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export interface CloudIdentity {
  uid: string;
  email: string | null;
  anonymous: boolean;
}

/** 必须写成静态的 `process.env.NEXT_PUBLIC_*`，Next 才会在编译期内联。 */
function cloudConfig(): CloudFirebaseConfig {
  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
  };
}

export function isCloudConfigured(): boolean {
  const config = cloudConfig();
  return Boolean(config.apiKey && config.projectId && config.appId);
}

/** Firebase 官方建议把邮箱暂存在本地，完成链接登录时还要用它。 */
const EMAIL_FOR_SIGN_IN_KEY = "shui:emailForSignIn";
/** 深链打开后本地邮箱缺失时，先把链接存下来等用户补填邮箱。 */
const PENDING_EMAIL_LINK_KEY = "shui:pendingEmailLink";
const ANDROID_PACKAGE_NAME = "com.shui.app";

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let pendingSignIn: Promise<string | null> | null = null;

export function cloudApp(): FirebaseApp | null {
  if (app) return app;
  if (!isCloudConfigured()) return null;
  app =
    getApps().find((candidate) => candidate.name === FIREBASE_APP_NAME) ??
    initializeApp(cloudConfig(), FIREBASE_APP_NAME);
  return app;
}

export function cloudAuth(): Auth | null {
  if (auth) return auth;
  const instance = cloudApp();
  if (!instance) return null;
  auth = getAuth(instance);
  return auth;
}

export function cloudFirestore(): Firestore | null {
  if (db) return db;
  const instance = cloudApp();
  if (!instance) return null;
  db = getFirestore(instance);
  return db;
}

/**
 * 保证有 uid：已有登录用户直接返回；没有就匿名登录。
 * 并发调用共用一个 Promise，避免同时 signInAnonymously 建出两个账号。
 *
 * 必须先 `authStateReady()`：Firebase 从 IndexedDB 恢复持久化身份是异步的，
 * 初始化完成前 `currentUser` 恒为 null。此时若直接调 `signInAnonymously`，
 * SDK 内部会等恢复完成后看到「当前用户不是匿名」（即已登录账号），
 * 于是走 signUp 新建一个匿名账号覆盖掉它 —— 表现为杀掉 App 重开后登录态丢失、
 * uid 变更（云备份与权益一起失联）。冷启动首屏的 `resolveEntitlement()`
 * 就会走到这里，所以这个竞态在真机上是必现的。
 */
export async function ensureCloudUid(): Promise<string | null> {
  const instance = cloudAuth();
  if (!instance) return null;
  await instance.authStateReady();
  if (instance.currentUser) return instance.currentUser.uid;
  if (!pendingSignIn) {
    pendingSignIn = signInAnonymously(instance)
      .then((credential) => credential.user.uid)
      .finally(() => {
        pendingSignIn = null;
      });
  }
  return pendingSignIn;
}

export function currentCloudIdentity(): CloudIdentity | null {
  const user = cloudAuth()?.currentUser;
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    anonymous: user.isAnonymous,
  };
}

/**
 * 监听身份变化。Firebase 恢复持久化用户是异步的，调用方必须等这个回调，
 * 不能在挂载时直接读 currentUser 判断「未登录」。
 */
export function watchCloudIdentity(
  listener: (identity: CloudIdentity | null) => void
): () => void {
  const instance = cloudAuth();
  if (!instance) {
    listener(null);
    return () => {};
  }
  return onAuthStateChanged(instance, (user) => {
    listener(
      user
        ? { uid: user.uid, email: user.email, anonymous: user.isAnonymous }
        : null
    );
  });
}

/** 匿名 uid → 邮箱账号，uid 不变；邮箱已被占用时抛 auth/email-already-in-use。 */
export async function linkCloudAccount(
  email: string,
  password: string
): Promise<void> {
  const instance = cloudAuth();
  if (!instance) throw new Error("cloud_not_configured");
  await ensureCloudUid();
  const user = instance.currentUser;
  if (!user) throw new Error("cloud_no_user");
  if (!user.isAnonymous) throw new Error("cloud_already_linked");
  await linkWithCredential(
    user,
    EmailAuthProvider.credential(email.trim(), password)
  );
}

/** 已注册账号登录。会替换当前匿名身份，uid 变为账号原有 uid。 */
export async function signInCloudAccount(
  email: string,
  password: string
): Promise<void> {
  const instance = cloudAuth();
  if (!instance) throw new Error("cloud_not_configured");
  await signInWithCredential(
    instance,
    EmailAuthProvider.credential(email.trim(), password)
  );
}

/** 退出账号后立即回到新的匿名身份，保证跨端 / 权益链路仍然可用。 */
export async function signOutCloudAccount(): Promise<void> {
  const instance = cloudAuth();
  if (!instance) return;
  await signOut(instance);
  await ensureCloudUid();
}

function authErrorCode(error: unknown): string {
  return error && typeof error === "object"
    ? String((error as { code?: unknown }).code ?? "")
    : "";
}

/**
 * 匿名账号绑定时，凭据可能已经属于另一个 Firebase 用户。
 * 这时不能丢 uid，只能回退到「登录到既有账号」。
 */
function isCredentialAlreadyInUse(error: unknown): boolean {
  const code = authErrorCode(error);
  return (
    code === "auth/credential-already-in-use" ||
    code === "auth/email-already-in-use" ||
    code === "auth/provider-already-linked" ||
    code === "auth/account-exists-with-different-credential"
  );
}

/**
 * 用第三方凭据登录，且尽量保住当前 uid。
 *
 * 匿名用户先 `link`：买断权益与云备份都挂在 uid 上，直接 `signIn` 会把它们
 * 留在旧账号里。凭据已属于另一个 Firebase 用户时 link 必然失败，此时退回
 * 登录到那个既有账号——这也是「先把匿名身份升级成账号」的唯一合理路径。
 */
async function linkOrSignIn(
  instance: Auth,
  credential: AuthCredential,
  tag: string
): Promise<void> {
  // 恢复完成前 currentUser 为 null，会被误判成「没有匿名身份」而跳过 link。
  await instance.authStateReady();
  const user = instance.currentUser;
  if (user?.isAnonymous) {
    try {
      await linkWithCredential(user, credential);
      return;
    } catch (error) {
      if (!isCredentialAlreadyInUse(error)) {
        // 打码：只输出错误码，不输出 token。
        console.error(`[${tag}] link failed code=${authErrorCode(error)}`);
        throw error;
      }
    }
  }
  try {
    await signInWithCredential(instance, credential);
  } catch (error) {
    console.error(`[${tag}] signIn failed code=${authErrorCode(error)}`);
    throw error;
  }
}

/**
 * Google 一键登录。
 *
 * 匿名用户必须先 link，才能保留买断权益与云备份依赖的 uid；如果这个
 * Google 账号早就绑过 Firestore 用户，link 会失败，此时登录回原账号即可。
 */
export async function signInWithGoogleIdToken(idToken: string): Promise<void> {
  const instance = cloudAuth();
  if (!instance) throw new Error("cloud_not_configured");
  await linkOrSignIn(instance, GoogleAuthProvider.credential(idToken), "google");
}

/**
 * Sign in with Apple。
 *
 * `rawNonce` 是原生发起授权时的未哈希 nonce——Apple 把它的 SHA256 写进了
 * identityToken，Firebase 用原值校验，缺了会报 invalid-credential。
 */
export async function signInWithAppleIdToken(
  idToken: string,
  rawNonce: string
): Promise<void> {
  const instance = cloudAuth();
  if (!instance) throw new Error("cloud_not_configured");
  const provider = new OAuthProvider("apple.com");
  await linkOrSignIn(
    instance,
    provider.credential({ idToken, rawNonce }),
    "apple"
  );
}

/** 邮箱魔法链接需要公网落地页；未配置时调用方应隐藏入口。 */
export function isEmailLinkConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_AUTH_EMAIL_LINK_URL);
}

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 隐私模式 / 存储配额满时只影响魔法链接，不影响密码登录。
  }
}

function removeStorage(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // 同上。
  }
}

/**
 * 落地页可能把原始 Firebase 链接放进 `?link=`，避免浏览器改写 scheme 后
 * 丢掉参数。两种形态都还原成 Firebase 认可的 https 链接。
 */
function emailLinkTarget(url: string): string {
  try {
    const parsed = new URL(url);
    const wrapped = parsed.searchParams.get("link");
    if (wrapped && wrapped.includes("oobCode=")) return wrapped;
  } catch {
    // 非法 URL 原样交给 Firebase 判断。
  }
  return url;
}

/** 发送免密码登录链接；邮箱暂存到本地，供回跳时完成校验。 */
export async function sendCloudSignInLink(email: string): Promise<void> {
  const instance = cloudAuth();
  if (!instance) throw new Error("cloud_not_configured");
  const address = email.trim();
  if (!address) throw new Error("email_required");
  const settings: ActionCodeSettings = {
    url: process.env.NEXT_PUBLIC_AUTH_EMAIL_LINK_URL ?? "",
    handleCodeInApp: true,
    android: { packageName: ANDROID_PACKAGE_NAME, installApp: true },
  };
  await sendSignInLinkToEmail(instance, address, settings);
  writeStorage(EMAIL_FOR_SIGN_IN_KEY, address);
}

export function isCloudSignInLink(url: string): boolean {
  const instance = cloudAuth();
  if (!instance || !url) return false;
  try {
    return isSignInWithEmailLink(instance, emailLinkTarget(url));
  } catch {
    return false;
  }
}

/**
 * 用魔法链接登录。匿名用户同样先 link，保持 uid；邮箱已被占用时回退登录。
 */
export async function completeCloudSignInLink(
  url: string,
  fallbackEmail?: string
): Promise<void> {
  const instance = cloudAuth();
  if (!instance) throw new Error("cloud_not_configured");
  await instance.authStateReady();
  const email = (fallbackEmail?.trim() || readStorage(EMAIL_FOR_SIGN_IN_KEY) || "").trim();
  if (!email) throw new Error("email_required");
  const target = emailLinkTarget(url);
  const user = instance.currentUser;
  if (user?.isAnonymous) {
    try {
      await linkWithCredential(
        user,
        EmailAuthProvider.credentialWithLink(email, target)
      );
      removeStorage(EMAIL_FOR_SIGN_IN_KEY);
      removeStorage(PENDING_EMAIL_LINK_KEY);
      return;
    } catch (error) {
      if (!isCredentialAlreadyInUse(error)) throw error;
    }
  }
  await signInWithEmailLink(instance, email, target);
  removeStorage(EMAIL_FOR_SIGN_IN_KEY);
  removeStorage(PENDING_EMAIL_LINK_KEY);
}

export function savePendingEmailLink(url: string): void {
  writeStorage(PENDING_EMAIL_LINK_KEY, url);
}

export function readPendingEmailLink(): string | null {
  return readStorage(PENDING_EMAIL_LINK_KEY);
}

export function clearPendingEmailLink(): void {
  removeStorage(PENDING_EMAIL_LINK_KEY);
}

/**
 * Android 深链由原生暂存，冷启动 / 热启动都从这里取；其它平台返回 null。
 * 纯浏览器预览时兼容地址栏直接就是 shui:// 的情况。
 */
export async function takePendingAuthLink(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  if (window.location.href.startsWith("shui://auth/")) {
    return window.location.href;
  }
  try {
    const { detectPlatform } = await import("@/lib/mobile");
    if (detectPlatform() !== "android") return null;
    const { invoke } = await import("@tauri-apps/api/core");
    const url = await invoke<string | null>("consume_pending_auth_link");
    return url || null;
  } catch {
    return null;
  }
}
