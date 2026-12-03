const { test } = require('node:test');
const assert = require('node:assert/strict');

const entitlement = require('./load-typescript.cjs')('src/lib/entitlement.ts');

test('free entitlement has no pro features', () => {
  const free = entitlement.freeEntitlement();
  assert.equal(free.pro, false);
  assert.deepEqual(free.features, []);
  assert.equal(entitlement.hasFeature(free, 'stats.export'), false);
});

test('desktop widget and tray ring are not pro features', () => {
  const play = entitlement.normalizeEntitlement({
    pro: true,
    source: 'play',
    features: [...entitlement.PRO_FEATURES],
    expiresAt: null,
    verifiedAt: 123,
  });
  assert.equal(play.pro, true);
  assert.deepEqual(entitlement.PRO_FEATURES.sort(), [
    'stats.export',
    'stats.heatmap',
    'sync.full',
  ]);
});

test('desktop build alone never unlocks pro; only server-backed play does', () => {
  // 桌面端不收费：客户端构建来源一律降级为免费，只有服务端写入的 play 生效。
  const fakeBuild = entitlement.normalizeEntitlement({
    pro: true,
    source: 'build',
    features: [...entitlement.PRO_FEATURES],
    expiresAt: null,
    verifiedAt: 0,
  });
  assert.equal(fakeBuild.pro, false);
  assert.equal(fakeBuild.source, 'free');
  assert.equal(entitlement.hasFeature(fakeBuild, 'stats.export'), false);

  const play = entitlement.normalizeEntitlement({
    pro: true,
    source: 'play',
    features: [...entitlement.PRO_FEATURES],
    expiresAt: null,
    verifiedAt: 123,
  });
  assert.equal(play.pro, true);
  for (const feature of entitlement.PRO_FEATURES) {
    assert.equal(entitlement.hasFeature(play, feature), true, feature);
  }
});

test('unknown features and dirty documents degrade to free', () => {
  assert.equal(entitlement.normalizeEntitlement(null).pro, false);
  assert.equal(entitlement.normalizeEntitlement({ pro: 'yes' }).pro, false);
  assert.equal(entitlement.normalizeEntitlement({ pro: true }).pro, false);

  const normalized = entitlement.normalizeEntitlement({
    pro: true,
    source: 'play',
    features: ['stats.export', 'not.a.feature'],
    expiresAt: null,
    verifiedAt: 123,
  });
  assert.equal(normalized.pro, true);
  assert.deepEqual(normalized.features, ['stats.export']);
  assert.equal(normalized.source, 'play');
  assert.equal(normalized.verifiedAt, 123);
});

test('expired entitlements stop working even if pro is true', () => {
  const expired = entitlement.normalizeEntitlement({
    pro: true,
    source: 'play',
    features: ['stats.export'],
    expiresAt: Date.now() - 1000,
    verifiedAt: Date.now() - 5000,
  });
  assert.equal(entitlement.hasFeature(expired, 'stats.export'), false);
});

test('isProUnlocked mirrors the hasFeature expiry rule for UI', () => {
  const base = {
    pro: true,
    source: 'play',
    features: ['stats.export'],
    verifiedAt: 1,
  };
  // 买断：expiresAt 为 null 永久有效。
  assert.equal(entitlement.isProUnlocked({ ...base, expiresAt: null }), true);
  assert.equal(
    entitlement.isProUnlocked({ ...base, expiresAt: Date.now() + 60_000 }),
    true
  );
  // 过期后 UI 文案必须一起变，不能出现「显示已解锁、功能不可用」。
  assert.equal(
    entitlement.isProUnlocked({ ...base, expiresAt: Date.now() - 1000 }),
    false
  );
  // 免费权益永远不可用。
  assert.equal(entitlement.isProUnlocked(entitlement.freeEntitlement()), false);
});
