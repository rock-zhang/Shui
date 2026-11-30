/**
 * Firebase 客户端配置。
 *
 * 必须是静态的 `process.env.NEXT_PUBLIC_*`：Next 的编译期内联只识别
 * 静态成员访问，动态拼 key 在浏览器里会拿到 undefined。
 */
export interface CrossDeviceFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export function crossDeviceFirebaseConfig(): CrossDeviceFirebaseConfig {
  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
  };
}

export function isCrossDeviceConfigured(): boolean {
  const config = crossDeviceFirebaseConfig();
  return Boolean(config.apiKey && config.projectId && config.appId);
}
