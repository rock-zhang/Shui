/**
 * Tauri 安装包文件名 → updater latest.json 的 platforms key 映射。
 *
 * 免费仓（publish.yaml）与 Pro 仓（pro-release.yml）共用这一份逻辑：
 * 两条更新通道的清单都必须是 7 个主平台齐全，否则客户端 check() 会抛
 * TargetNotFound，前端表现为「检查更新失败」。
 *
 * 本模块不依赖任何外部包，CI 里无需 yarn install 就能跑。
 */

// 每个 matrix target 都应该产出一个主平台条目。缺任一个说明有 job 没传完
// 产物，宁可让 CI 失败，也不要把残缺的 latest.json 推上线。
// 临时热更新可设 UPDATER_ALLOW_MISSING_PLATFORMS=1 降级为警告。
export const REQUIRED_PLATFORMS = {
  "darwin-aarch64": "aarch64-apple-darwin",
  "darwin-x86_64": "x86_64-apple-darwin",
  "windows-x86_64": "x86_64-pc-windows-msvc",
  "windows-i686": "i686-pc-windows-msvc",
  "windows-aarch64": "aarch64-pc-windows-msvc",
  "linux-x86_64": "x86_64-unknown-linux-gnu",
  "linux-aarch64": "aarch64-unknown-linux-gnu",
};

// tauri-action 的 updaterJsonPreferNsis 默认 false，主 key 指向 msi
export const ARCH_ALIAS = {
  x64: "x86_64",
  x86: "i686",
  x86_64: "x86_64",
  arm64: "aarch64",
  amd64: "x86_64",
  aarch64: "aarch64",
};

/** Pro 产物命名里的平台标签 → updater 的平台前缀。 */
const PLATFORM_FAMILY = {
  macOS: "darwin",
  Windows: "windows",
  Linux: "linux",
};

/**
 * Pro 版显式命名 `Shui-Pro-[<版本>-]<macOS|Windows|Linux>-<arch><后缀>`。
 * 版本段现在不再进文件名（官网下载链接要固定），这里用可选分组兼容旧产物。
 * 免费版沿用 Tauri 原名（`Shui_0.2.32_x64-setup.exe` 之类），走下面的旧规则。
 */
export function classify(assetName) {
  const pro = assetName.match(
    /^Shui-Pro-(?:[^-]+-)?(macOS|Windows|Linux)-([a-z0-9_]+)(.*)$/,
  );
  if (pro) {
    const [, platformTag, archToken, rest] = pro;
    const arch = ARCH_ALIAS[archToken];
    const family = PLATFORM_FAMILY[platformTag];
    if (arch && family) {
      const fixed = [];
      let main = null;
      if (family === "darwin" && rest.endsWith(".app.tar.gz")) {
        fixed.push(`darwin-${arch}-app`);
        main = { key: `darwin-${arch}`, priority: 10 };
      } else if (family === "windows" && rest.endsWith("-setup.exe")) {
        fixed.push(`windows-${arch}-nsis`);
      } else if (family === "windows" && rest.endsWith(".msi")) {
        fixed.push(`windows-${arch}-msi`);
        main = { key: `windows-${arch}`, priority: 10 };
      } else if (family === "linux" && rest.endsWith(".AppImage")) {
        fixed.push(`linux-${arch}-appimage`);
        main = { key: `linux-${arch}`, priority: 30 };
      } else if (family === "linux" && rest.endsWith(".deb")) {
        fixed.push(`linux-${arch}-deb`);
        main = { key: `linux-${arch}`, priority: 20 };
      } else if (family === "linux" && rest.endsWith(".rpm")) {
        fixed.push(`linux-${arch}-rpm`);
        main = { key: `linux-${arch}`, priority: 10 };
      }
      if (fixed.length > 0) return { fixed, main };
    }
    // 平台已显式给出（如 .dmg、.aab），不再交给下面的宽松规则猜。
    if (family) return { fixed: [], main: null };
  }

  return classifyLegacy(assetName);
}

/** 免费版（Tauri 原名）的归类规则，保持原样。 */
function classifyLegacy(assetName) {
  const fixed = [];
  let main = null;

  // macOS: Shui_aarch64.app.tar.gz / Shui_x64.app.tar.gz
  const mac = assetName.match(/_([a-z0-9]+)\.app\.tar\.gz$/);
  if (mac) {
    const arch =
      mac[1] === "aarch64" ? "aarch64" : mac[1] === "x64" ? "x86_64" : null;
    if (arch) {
      fixed.push(`darwin-${arch}-app`);
      main = { key: `darwin-${arch}`, priority: 10 };
    }
    return { fixed, main };
  }

  // Windows NSIS: Shui_0.2.32_x64-setup.exe
  const nsis = assetName.match(/_([a-z0-9]+)-setup\.exe$/);
  if (nsis) {
    const arch = ARCH_ALIAS[nsis[1]];
    if (arch) fixed.push(`windows-${arch}-nsis`);
    return { fixed, main };
  }

  // Windows MSI: Shui_0.2.32_x64_en-US.msi
  const msi = assetName.match(/_([a-z0-9]+)_en-US\.msi$/);
  if (msi) {
    const arch = ARCH_ALIAS[msi[1]];
    if (arch) {
      fixed.push(`windows-${arch}-msi`);
      main = { key: `windows-${arch}`, priority: 10 };
    }
    return { fixed, main };
  }

  // Linux: AppImage / deb / rpm
  const linuxArch = /amd64|x86_64/.test(assetName)
    ? "x86_64"
    : /arm64|aarch64/.test(assetName)
      ? "aarch64"
      : null;
  if (linuxArch) {
    if (assetName.endsWith(".AppImage")) {
      fixed.push(`linux-${linuxArch}-appimage`);
      main = { key: `linux-${linuxArch}`, priority: 30 };
    } else if (assetName.endsWith(".deb")) {
      fixed.push(`linux-${linuxArch}-deb`);
      main = { key: `linux-${linuxArch}`, priority: 20 };
    } else if (assetName.endsWith(".rpm")) {
      fixed.push(`linux-${linuxArch}-rpm`);
      main = { key: `linux-${linuxArch}`, priority: 10 };
    }
  }

  return { fixed, main };
}

/** .sig 必须是 Tauri 生成的 minisign 签名，防止把空文件或占位符推上线。 */
export function validateSignature(signature, bundleName) {
  let decoded;
  try {
    decoded = Buffer.from(signature, "base64").toString("utf8");
  } catch {
    throw new Error(`${bundleName}.sig 不是合法的 base64`);
  }
  if (
    !decoded.startsWith("untrusted comment: signature from tauri secret key") ||
    !decoded.includes("trusted comment:")
  ) {
    throw new Error(`${bundleName}.sig 不是 Tauri 生成的 minisign 签名`);
  }
}
