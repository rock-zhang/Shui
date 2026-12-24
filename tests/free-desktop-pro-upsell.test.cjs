/**
 * 开源（免费）桌面包的 Pro 桌面包提醒回归：
 *
 * Pro 仓免费档由 SyncGateCard 注入升级 footer；开源仓没有那段代码，
 * 配对后的用户只能看到 freeNote 小字，不知道存在 Pro 桌面包。
 * 共享免费卡必须内建同款提醒：桌面 variant + 非 Pro 包才渲染，
 * 已买断直接下载（openProDesktop），未买断进 /setting/pro/ 走购买引导。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

const DICTS = [
  'de-DE.ts', 'en-US.ts', 'es-ES.ts', 'fr-FR.ts', 'ja-JP.ts',
  'ko-KR.ts', 'pt-BR.ts', 'zh-CN.ts', 'zh-TW.ts',
];

test('免费卡内建开源桌面包的 Pro 提醒组件', () => {
  const card = read('src/cross-device/card.tsx');
  assert.match(card, /function FreeDesktopProUpsell\(\)/);
  // 触发条件：桌面 variant + 非 Pro 包 + 没有 SyncGate 注入的升级 footer。
  assert.match(card, /variant === "desktop" && !isProEdition/);
  // 未买断 → Pro 页购买引导；已买断 → 直接下载 Pro 桌面包。
  assert.match(card, /href="\/setting\/pro\/\?from=sync_card_footer"/);
  assert.match(card, /openProDesktop\("sync_card_footer"\)/);
  // 已买断判定复用现有 nudge 前置条件（免费包 + 已登录 + 服务端确认买断）。
  assert.match(card, /useProDesktopNudge\(\)/);
  // Pro 仓传入 upgradeSlot 时不能重复渲染内建提醒。
  assert.match(card, /upgradeSlot \? \(/);
});

test('提醒卡复用既有 i18n key，9 种语言全部存在', () => {
  const keys = [
    'pro.feature.devices.title',
    'pro.relay.teaser',
    'crossDevice.freeChip',
    'crossDevice.chipRecords',
    'crossDevice.chipHistory',
    'crossDevice.chipConfig',
    'crossDevice.chipRelay',
    'pro.desktopBuild.cta',
    'pro.upgrade',
  ];
  for (const dict of DICTS) {
    const source = read(`src/lib/i18n/dictionaries/${dict}`);
    for (const key of keys) {
      assert.ok(source.includes(`"${key}"`), `${dict} 缺 ${key}`);
    }
  }
});

test('下载入口走 openProDesktop（按平台直链 + 统一埋点灭红点）', () => {
  const helper = read('src/components/pro-desktop-build.tsx');
  assert.match(helper, /export function openProDesktop/);
  assert.match(helper, /resolveProDesktopUrl\(platform\(\), arch\(\)\)/);
});
