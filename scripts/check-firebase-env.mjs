#!/usr/bin/env node
/**
 * 打包前校验 NEXT_PUBLIC_FIREBASE_* 构建期配置。
 *
 * NEXT_PUBLIC_* 会被 next build 内联进静态产物；CI 里 .env.local 不会入库，
 * 漏配时构建仍然成功，但装出来的包里同步卡片显示「尚未配置」。这个脚本就是那道门禁。
 *
 * 用法：
 *   node scripts/check-firebase-env.mjs             # 缺项/格式错 -> exit 1
 *   node scripts/check-firebase-env.mjs --warn-only # 只告警 -> exit 0
 *   SHUI_FIREBASE_ENV_FILE=/dev/null node scripts/check-firebase-env.mjs  # 模拟 CI
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const KEYS = [
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_APP_ID",
];

const warnOnly = process.argv.includes("--warn-only");
const envFile = resolve(
  process.cwd(),
  process.env.SHUI_FIREBASE_ENV_FILE ?? ".env.local"
);

/** 极简 .env 解析：只认 KEY=VALUE，不引入 dotenv 依赖。 */
function readDotEnv(path) {
  try {
    const text = readFileSync(path, "utf8");
    const result = {};
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const at = trimmed.indexOf("=");
      if (at <= 0) continue;
      const key = trimmed.slice(0, at).trim();
      let value = trimmed.slice(at + 1).trim();
      if (
        value.length >= 2 &&
        ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'")))
      ) {
        value = value.slice(1, -1);
      }
      result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

const fileValues = readDotEnv(envFile);
const values = Object.fromEntries(
  KEYS.map((key) => [key, process.env[key] || fileValues[key] || ""])
);

const problems = [];
for (const key of KEYS) {
  if (!values[key]) problems.push(`${key} 缺失`);
}

const apiKey = values.NEXT_PUBLIC_FIREBASE_API_KEY;
if (apiKey && !(apiKey.startsWith("AIza") && apiKey.length === 39)) {
  problems.push("API_KEY 格式不对（应为 AIza 开头、共 39 位）");
}

const appId = values.NEXT_PUBLIC_FIREBASE_APP_ID;
if (appId && !/^1:\d+:web:[0-9a-f]+$/i.test(appId)) {
  problems.push("APP_ID 格式不对（应为 1:<数字>:web:<hex>）");
}

const authDomain = values.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
const projectId = values.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
if (authDomain && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(authDomain)) {
  problems.push("AUTH_DOMAIN 必须是域名（如 shui-6d906.firebaseapp.com）");
}
if (authDomain && projectId && authDomain === projectId) {
  problems.push("AUTH_DOMAIN 被写成了 projectId，应使用 Web 应用配置里的域名");
}
if (projectId && !/^[a-z0-9-]{6,30}$/.test(projectId)) {
  problems.push("PROJECT_ID 格式不对（6–30 位小写字母、数字或连字符）");
}

if (problems.length) {
  const title = warnOnly ? "⚠️  Firebase 构建配置不完整" : "❌ Firebase 构建配置不完整";
  console.error(title);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error(
    `  检查来源：环境变量 + ${envFile}\n` +
      "  本地请填 .env.local；CI 请在仓库 Variables 中配置同名 4 项。"
  );
  process.exit(warnOnly ? 0 : 1);
}

console.log(`✅ Firebase 构建配置就绪（projectId=${projectId}）`);
