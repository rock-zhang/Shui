#!/usr/bin/env node
/**
 * 公开 / 私有边界门禁。
 *
 * 本仓库是公开免费版，任何付费实现、签名材料、商店素材都不得进入 git 跟踪。
 * 该脚本同时被 GitHub Actions 和本地 pre-push hook 调用：
 *
 *   node scripts/check-public-boundary.mjs                # 检查 git 跟踪的文件
 *   node scripts/check-public-boundary.mjs --files-from-stdin
 *
 * 有违规时退出码为 1，并打印「文件 + 规则 + 正确做法」。
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const RULES = [
  {
    rule: "公开仓只允许 src/pro/index.ts 这个 stub，付费 UI 放私有 pro 仓",
    match: (file) => file.startsWith("src/pro/") && file !== "src/pro/index.ts",
  },
  {
    rule: "付费 Rust 代码不得出现在本仓",
    match: (file) => file.startsWith("src-tauri/crates/pro/"),
  },
  {
    rule: "付费 Rust 模块不得出现在本仓",
    match: (file) => file.startsWith("src-tauri/pro/"),
  },
  {
    rule: "*.pro.ts / *.pro.tsx / *.pro.rs 约定为私有实现文件",
    match: (file) => /\.pro\.(ts|tsx|js|jsx|rs)$/.test(file),
  },
  {
    rule: "签名材料（keystore / key.properties）永不入库",
    match: (file) => /(^|\/)(key\.properties|.*\.jks|.*\.keystore|.*\.p12)$/.test(file),
  },
  {
    rule: "keystore/ 目录与签名资料不得入库",
    match: (file) => file.startsWith("keystore/"),
  },
  {
    rule: "本地环境文件永不入库（只有 .env.example 可以）",
    match: (file) => {
      const base = file.split("/").pop() ?? "";
      return /^\.env(\..+)?$/.test(base) && base !== ".env.example";
    },
  },
  {
    rule: "pro 构建脚本不得入库",
    match: (file) => file === "scripts/build-play-pro.sh",
  },
  {
    rule: "GA4 凭据只在本地构建时使用",
    match: (file) => file === "src-tauri/ga4.local.json",
  },
  {
    rule: "Firebase 同步/部署配置不得入库",
    match: (file) =>
      /(^|\/)(\.firebaserc|firestore\.rules|firestore\.indexes\.json|firebase\.json)$/.test(
        file
      ),
  },
  {
    rule: "Play 商店素材与上架资料不得入库",
    match: (file) => file.startsWith("docs/play-store/"),
  },
];

const fromStdin = process.argv.includes("--files-from-stdin");
const files = fromStdin
  ? readFileSync(0, "utf8").split("\n").map((line) => line.trim()).filter(Boolean)
  : execFileSync("git", ["ls-files"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);

const violations = [];
for (const file of files) {
  for (const { rule, match } of RULES) {
    if (match(file)) {
      violations.push({ file, rule });
      break;
    }
  }
}

// 免费同步层（src/cross-device）不得反向依赖私有实现，否则公开构建会直接断链。
const freeSyncFiles = files.filter(
  (file) =>
    file.startsWith("src/cross-device/") && /\.(ts|tsx)$/.test(file)
);
for (const file of freeSyncFiles) {
  let content = "";
  try {
    content = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  if (/from\s+["'](@\/pro|\.\.\/pro|src\/pro)/.test(content)) {
    violations.push({
      file,
      rule: "src/cross-device 是免费层，不能 import 私有 pro 实现",
    });
  }
}

if (violations.length === 0) {
  console.log(`公开仓边界检查通过（${files.length} 个文件）。`);
  process.exit(0);
}

console.error("发现不允许进入公开仓的文件：\n");
for (const { file, rule } of violations) {
  console.error(`  - ${file}\n      ${rule}`);
}
console.error(
  "\n处理方式：把上述文件移到私有 pro 仓；若已提交，请从公开历史中移除并轮换相关密钥。"
);
process.exit(1);
