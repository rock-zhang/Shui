const test = require("node:test");
const assert = require("node:assert/strict");
const loadModule = require("./load-typescript.cjs");

const links = loadModule("src/lib/pro-links.ts");
const BASE = "https://pub-5b54de85e9c54b86b0dbf1d3f715cdff.r2.dev";

test("macOS 按架构选对 dmg", () => {
  assert.equal(
    links.resolveProDesktopUrl("macos", "aarch64"),
    `${BASE}/Shui-Pro-macOS-aarch64.dmg`
  );
  assert.equal(
    links.resolveProDesktopUrl("macos", "x86_64"),
    `${BASE}/Shui-Pro-macOS-x64.dmg`
  );
});

test("Windows 三种架构都能选对安装包", () => {
  assert.equal(
    links.resolveProDesktopUrl("windows", "x86_64"),
    `${BASE}/Shui-Pro-Windows-x64-setup.exe`
  );
  assert.equal(
    links.resolveProDesktopUrl("windows", "aarch64"),
    `${BASE}/Shui-Pro-Windows-arm64-setup.exe`
  );
  assert.equal(
    links.resolveProDesktopUrl("windows", "x86"),
    `${BASE}/Shui-Pro-Windows-x86-setup.exe`
  );
});

test("Linux 两种架构都能选对 deb", () => {
  assert.equal(
    links.resolveProDesktopUrl("linux", "x86_64"),
    `${BASE}/Shui-Pro-Linux-x86_64.deb`
  );
  assert.equal(
    links.resolveProDesktopUrl("linux", "aarch64"),
    `${BASE}/Shui-Pro-Linux-aarch64.deb`
  );
});

test("手机平台或未知组合回落到官网下载页", () => {
  assert.equal(
    links.resolveProDesktopUrl("android", "aarch64"),
    "https://getshui.com/#download"
  );
  assert.equal(
    links.resolveProDesktopUrl("ios", "arm"),
    "https://getshui.com/#download"
  );
  assert.equal(
    links.resolveProDesktopUrl("macos", "arm"),
    "https://getshui.com/#download"
  );
  assert.equal(
    links.resolveProDesktopUrl("linux", "mips"),
    "https://getshui.com/#download"
  );
});

test("官网落地页常量保持不变", () => {
  assert.equal(links.DOWNLOAD_URL, "https://getshui.com/#download");
  assert.equal(links.PRO_DESKTOP_URL, "https://getshui.com/#download");
  assert.match(
    links.PLAY_STORE_URL,
    /play\.google\.com\/store\/apps\/details\?id=com\.shui\.app/
  );
});
