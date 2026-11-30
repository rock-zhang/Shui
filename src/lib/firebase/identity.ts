/**
 * 免费版 Firebase 身份入口。
 *
 * 免费功能只需要一个匿名 uid 和一个 Firestore 连接（今日同步的房间与
 * 在线状态）。账号升级、Google 登录、云备份属于 Pro 能力，只存在于私有仓，
 * 不在公开包内保留任何实现或入口。
 */
import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  type Auth,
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
 */
export async function ensureCloudUid(): Promise<string | null> {
  const instance = cloudAuth();
  if (!instance) return null;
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
