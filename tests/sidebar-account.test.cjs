/**
 * 侧边栏底部账号卡的落地页回归：
 *
 * 已登录后点击账号卡看的是「我是谁、Pro 解锁没、怎么换账号」，应落到
 * 独立的「账户与 Pro」页（/setting/pro/），而不是「数据与备份」页
 * （/setting/data/ 只承载云备份与导入导出；旧链接是加入 Pro 页前的遗留）。
 * 已解锁用户在该页也要能退出登录，不能把账号管理只留在备份页。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

test('侧边栏账号卡跳账户与 Pro 页，不再跳数据与备份页', () => {
  const account = read('src/components/sidebar-account.tsx');
  assert.match(account, /href="\/setting\/pro\/\?from=sidebar"/);
  assert.ok(!account.includes('href="/setting/data/"'), '账号卡不能落到备份页');
});

test('免费包的账户与 Pro 页按云端权益判断解锁状态', () => {
  const page = read('src/app/setting/pro/page.tsx');
  assert.match(page, /import \{ useCloudEntitlement \} from "@\/hooks\/use-cloud-entitlement"/);
  assert.match(page, /function usePageEntitlement\(/);
  assert.match(page, /if \(isProEdition\)[\s\S]*?pro\.entitlement[\s\S]*?cloud\.entitlement/);
  const calls = page.match(/usePageEntitlement\(\)/g) || [];
  assert.ok(calls.length >= 2, 'Pro 页顶部与 ProAccountStatus 共用同一权益来源');
});

test('Pro 页已解锁状态提供带确认的退出登录', () => {
  const page = read('src/app/setting/pro/page.tsx');
  assert.match(page, /import \{ SignOutButton \} from "@\/components\/sign-out-button"/);
  const unlockedBlock = page.slice(page.indexOf('{account && unlocked && ('));
  assert.ok(unlockedBlock.includes('<SignOutButton'), '已解锁分支要有退出登录入口');
  assert.ok(unlockedBlock.indexOf('SignOutButton') < unlockedBlock.indexOf('/>'),
    '退出登录按钮渲染在已解锁分支内');
});
