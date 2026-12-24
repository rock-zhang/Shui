/**
 * 账号展示口径回归：昵称优先、邮箱兜底、绝不展示 uid。
 *
 * 背景：登录后所有界面原先只渲染 account.email，Google/Apple 的昵称
 * 与头像被丢掉；Apple 的姓名只在首次授权时给一次，必须客户端自存。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

test('身份快照携带昵称与头像，Apple 姓名首次授权后自存', () => {
  const identity = read('src/lib/firebase/identity.ts');
  assert.match(identity, /displayName:\s*string\s*\|\s*null/);
  assert.match(identity, /photoURL:\s*string\s*\|\s*null/);
  assert.match(identity, /identityFromUser/, '两处组装必须收敛到同一个 helper');
  assert.match(
    identity,
    /writeAppleName/,
    'Apple 登录成功后必须按 uid 持久化首次授权的姓名'
  );
  // 组装快照时要从 providerData 兜底取昵称/头像（Google 存在 linked profile 里）。
  assert.match(identity, /info\?\.displayName/);
  assert.match(identity, /info\?\.photoURL/);
});

test('展示口径统一走 accountDisplayName（昵称优先、邮箱兜底）', () => {
  const helper = read('src/lib/account-display.ts');
  const nameFirst = helper.indexOf('displayName');
  const emailFallback = helper.indexOf('email');
  assert.ok(nameFirst >= 0 && emailFallback > nameFirst, '昵称必须排在邮箱之前');

  for (const file of [
    'src/components/sidebar-account.tsx',
    'src/components/mobile/me-identity-card.tsx',
    'src/app/setting/pro/page.tsx',
    'src/components/cloud-backup-card.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /accountDisplayName/, `${file} 应使用共享展示口径`);
    assert.ok(
      !/account\.email/.test(source),
      `${file} 不应再直接渲染 account.email`
    );
  }
});

test('头像优先用 photoURL，加载失败回退首字母', () => {
  const avatar = read('src/components/ui/account-avatar.tsx');
  assert.match(avatar, /account\?\.photoURL/);
  assert.match(avatar, /onError/, '头像加载失败要回退，不能留白块');
  assert.match(avatar, /accountInitial/);
});
