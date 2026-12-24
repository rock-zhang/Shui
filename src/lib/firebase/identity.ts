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
  browserLocalPersistence,
  getAuth,
  initializeAuth,
  isSignInWithEmailLink,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendSignInLinkToEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailLink,
  signOut,
  type ActionCodeSettings,
  type Auth,
  type AuthCredential,
  type User,
} from "firebase/auth";
import {
  deleteDoc,
  doc,
  getFirestore,
  type Firestore,
} from "firebase/firestore";
import { FIREBASE_APP_NAME } from "@/lib/constants";
import { detectPlatform } from "@/lib/mobile";
import {
  requestAppleIdToken,
  revokeAppleAuthorization,
  type AppleCredential,
} from "@/lib/firebase/apple";

interface CloudFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export interface CloudIdentity {
  uid: string;
  email: string | null;
  /** 昵称：Google 由 Firebase 直接给出；Apple 需客户端在首次授权时自存（见下）。 */
  displayName: string | null;
  /** 头像：仅 Google 提供；Apple 没有头像，恒为 null。 */
  photoURL: string | null;
  anonymous: boolean;
  /** 已绑定的登录方式（`google.com` / `apple.com`），用于区分账号来源。 */
  providerIds?: string[];
}

/**
 * Apple 的姓名只在**首次授权**（勾选「共享姓名」）时通过授权面板给一次，
 * Firebase 的 Apple provider 不会把它写进用户资料——idToken 里根本没有姓名。
 * 所以拿到后必须按 uid 存在本地，之后每次组装身份时读回来。
 */
const APPLE_NAME_PREFIX = "shui:apple-name:";

function appleNameKey(uid: string): string {
  return `${APPLE_NAME_PREFIX}${uid}`;
}

function readAppleName(uid: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(appleNameKey(uid)) || null;
  } catch {
    return null;
  }
}

function writeAppleName(uid: string, name: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(appleNameKey(uid), name);
  } catch {
    // 存储不可用只影响昵称展示，不影响登录。
  }
}

/**
 * 组装统一的身份快照。displayName / photoURL 优先读 Firebase 用户资料
 * （Google 登录会填充），Apple 账号回落到首次授权时自存的本地姓名。
 */
function identityFromUser(user: User): CloudIdentity {
  const linkedName = user.providerData.find(
    (info) => info?.displayName
  )?.displayName;
  const linkedPhoto = user.providerData.find(
    (info) => info?.photoURL
  )?.photoURL;
  const displayName =
    user.displayName ??
    linkedName ??
    (user.providerData.some((info) => info?.providerId === "apple.com")
      ? readAppleName(user.uid)
      : null);
  return {
    uid: user.uid,
    email: user.email,
    displayName: displayName || null,
    photoURL: user.photoURL ?? linkedPhoto ?? null,
    anonymous: user.isAnonymous,
    providerIds: user.providerData
      .map((info) => info?.providerId ?? "")
      .filter(Boolean),
  };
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
  auth = createCloudAuth(instance);
  return auth;
}

/**
 * 建 Auth 实例。
 *
 * iOS 的 WKWebView 跑在 `tauri://localhost` 自定义 scheme 上：localStorage 读写
 * 正常，但 IndexedDB 的打开回调 / 事务在部分系统版本上永远不返回。Firebase
 * Auth 默认优先用 indexedDBLocalPersistence，于是 `authStateReady()` 与登录
 * 请求会一直挂着——表现就是「点了登录，按钮永远停在 Working…」，且拿不到任何
 * 错误码。iOS 固定改走 localStorage 持久化，绕开这条不回调的链路；
 * 其余平台保持默认（IndexedDB 更稳、容量更大）。
 */
function createCloudAuth(instance: FirebaseApp): Auth {
  if (detectPlatform() !== "ios") return getAuth(instance);
  try {
    return initializeAuth(instance, { persistence: browserLocalPersistence });
  } catch {
    // Pro 同步层等入口可能已经先调过 getAuth，沿用那个实例即可。
    return getAuth(instance);
  }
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
  return identityFromUser(user);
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
    listener(user ? identityFromUser(user) : null);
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

/** 当前账号是否由 Sign in with Apple 创建（看实际绑定，不看本次登录方式）。 */
function isAppleAccount(user: User): boolean {
  return user.providerData.some((info) => info?.providerId === "apple.com");
}

/**
 * 删号前撤销 Apple 侧授权（5.1.1(v)）。
 *
 * Apple 的 /auth/revoke 不认 identity token，只认 refresh/access token；客户端
 * 唯一能现拿的是一次性 authorizationCode（5 分钟），所以必须重新拉起授权面板。
 * Firebase 也要求删号前 recent login，这次重新授权正好一并满足。
 *
 * 全程 best-effort：Apple 规定即使撤销失败也必须完成删号，任何一步失败都只
 * 记日志、不向上抛——否则用户会被卡在一个删不掉的账号上。需要用户手动撤销
 * 的兜底（系统设置里移除授权）由 UI 文案承担。
 */
async function revokeAppleAuthorizationIfNeeded(user: User): Promise<void> {
  // 桌面端走 Web 授权：授权码在登录换 token 时就已被消耗，删号时拿不到新
  // code；5.1.1(v) 只约束 App Store 分发包，因此桌面跳过，由文案引导用户
  // 在 Apple ID 设置里手动移除。
  if (detectPlatform() !== "ios" || !isAppleAccount(user)) return;

  // 重新授权一次，同一份凭据里 code 用于撤销、idToken+nonce 用于刷新登录，
  // 不能弹两次面板。用户取消是正常路径，静默跳过。
  let credential: AppleCredential;
  try {
    credential = await requestAppleIdToken();
  } catch (error) {
    const code = error instanceof Error ? error.message : String(error);
    if (code !== "apple_cancelled") {
      console.error(`[deleteAccount] apple re-auth failed code=${code}`);
    }
    return;
  }
  const { authorizationCode } = credential;
  if (!authorizationCode) {
    console.warn("[deleteAccount] apple re-auth returned no authorizationCode");
    return;
  }

  // 删号要求近期登录过；用这次重新授权的 idToken reauthenticate，避免
  // user.delete() 抛 auth/requires-recent-login。失败不阻断，后面 delete 自己报。
  try {
    const provider = new OAuthProvider("apple.com");
    await reauthenticateWithCredential(
      user,
      provider.credential({
        idToken: credential.idToken,
        rawNonce: credential.rawNonce,
      })
    );
  } catch (error) {
    console.error("[deleteAccount] apple reauthenticate failed", error);
  }

  // 用删号前仍有效的 Firebase ID token 调 Worker 撤销。
  try {
    const idToken = await user.getIdToken();
    await revokeAppleAuthorization(authorizationCode, idToken);
  } catch (error) {
    console.error("[deleteAccount] apple revoke failed", error);
  }
}

/**
 * 永久删除云账号（Apple App Review 5.1.1(v) 硬性要求：支持建号就必须能在
 * App 内删除）。删除 Firebase Auth 用户后 uid 立即失效，因此必须**先**用它
 * 删掉自己名下的云数据，最后才删 Auth 账号本身——顺序反了就再也没有权限。
 *
 * 清理范围：
 *  - Sign in with Apple 的 token 撤销：删除前 best-effort 完成（见上方 helper）；
 *  - entitlements/{uid}：买断权益（规则放行本人删除），删掉等于放弃 Pro；
 *  - users/{uid}：云备份快照（规则已放行本人删除）；
 *  - Auth 账号本身。
 *
 * 不在本函数处理的（保持数据完整性 / 需要服务端权限）：
 *  - rooms/*：跨设备共享，删的是「账号」不是「房间」，其他成员还要继续同步；
 *    设备对本机的解绑由上层 sync 引擎的 deleteAccount 负责。
 *  - purchases/{hash}、transactions/{id}：退款对账凭据，服务端持有，客户端无权限。
 *
 * 删完不重建匿名身份：删除账号后用户应停留在「未登录」，由上层决定是否
 * 重新 initialize——否则会立刻生成一个新 uid，看起来像「删了又建」。
 */
export async function deleteCloudAccount(): Promise<void> {
  const instance = cloudAuth();
  if (!instance) throw new Error("cloud_not_configured");
  await instance.authStateReady();
  const user = instance.currentUser;
  if (!user) throw new Error("cloud_no_user");
  const uid = user.uid;

  // 必须在 user.delete() 之前：删号后 idToken 立即失效，再也调不动撤销端点。
  await revokeAppleAuthorizationIfNeeded(user);

  const db = cloudFirestore();
  if (db) {
    // 单条文档删除，逐条容错：某一条失败（例如文档本就不存在）不该卡住整
    // 个删除流程。真正必须成功的是最后的 Auth 删除——它决定了账号是否真删。
    for (const path of [`entitlements/${uid}`, `users/${uid}`]) {
      try {
        await deleteDoc(doc(db, path));
      } catch (error) {
        const code =
          error && typeof error === "object"
            ? String((error as { code?: unknown }).code ?? "")
            : "";
        // permission-denied / not-found 都视为「已无此数据」，继续删账号。
        if (code !== "permission-denied" && code !== "not-found") {
          console.error(`[deleteAccount] cleanup ${path} failed code=${code}`);
        }
      }
    }
  }

  // Firebase 要求「近期登录过」才能删账号，否则抛 auth/requires-recent-login。
  // 上层捕获后提示用户重新登录再删，不在底层吞掉。
  await user.delete();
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
 *
 * 注意：link 请求失败时，这份凭据可能已被服务端消费（Apple 尤其明显：
 * 同一 id_token 重放会报 `MISSING_OR_INVALID_NONCE: Duplicate credential`）。
 * 因此调用方必须传入 `refreshCredential`，重新走一次授权换一份新凭据再登录，
 * 不能直接拿旧凭据重试 signIn。
 */
async function linkOrSignIn(
  instance: Auth,
  credential: AuthCredential,
  tag: string,
  refreshCredential?: () => Promise<AuthCredential>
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
      if (refreshCredential) {
        credential = await refreshCredential();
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

function appleFirebaseCredential(idToken: string, rawNonce: string): AuthCredential {
  return new OAuthProvider("apple.com").credential({ idToken, rawNonce });
}

/**
 * Sign in with Apple。
 *
 * `rawNonce` 是原生发起授权时的未哈希 nonce——Apple 把它的 SHA256（小写
 * hex）写进了 identityToken，Firebase 用原值重算校验，缺了会报
 * invalid-credential。桌面与 iOS 的 nonce 口径一致，都是 lowercase hex；
 * 交给 Apple 的 hash 由 Rust / Swift 生成，这里只需把未哈希原值透传。
 *
 * `fullName` 是首次授权面板（用户勾选「共享姓名」）给的一次性姓名，Firebase
 * 不会保存，登录成功后必须立刻按 uid 自存（见 identityFromUser）。
 *
 * 这里**直接** `signInWithCredential`：Apple 身份不能同时属于两个 Firebase
 * 账号，先 link 匿名 uid 必然失败（credential-already-in-use），且失败时
 * id_token 已被消费，只能再授权一次——用户会被迫点两次。直接登录以已有
 * Apple 账号的数据为准；本机匿名 uid 上的云备份不迁移（买断权益本身就要求
 * 先登录，匿名 uid 上不会有）。
 */
export async function signInWithAppleIdToken(
  idToken: string,
  rawNonce: string,
  fullName?: string | null
): Promise<void> {
  const instance = cloudAuth();
  if (!instance) throw new Error("cloud_not_configured");
  try {
    await signInWithCredential(
      instance,
      appleFirebaseCredential(idToken, rawNonce)
    );
    const name = fullName?.trim();
    const uid = instance.currentUser?.uid;
    if (name && uid) writeAppleName(uid, name);
  } catch (error) {
    console.error(`[apple] signIn failed code=${authErrorCode(error)}`);
    throw error;
  }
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
