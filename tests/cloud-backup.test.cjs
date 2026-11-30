const { test } = require('node:test');
const assert = require('node:assert/strict');

const cloud = require('./load-typescript.cjs')('src/lib/cloud/snapshot.ts');

const snapshot = (overrides = {}) => ({
  format: 'shui-cloud-backup',
  version: 1,
  exportedAt: '2026-11-30T12:00:00+08:00',
  drinkHistory: {},
  config: {},
  reminderHistory: {},
  summary: { days: 99, entries: 99, amount: 99, reminderDays: 99, configKeys: 99, firstDate: 'x', lastDate: 'y' },
  updatedAt: 123,
  ...overrides,
});

test('sanitize keeps only data fields and rejects foreign documents', () => {
  const clean = cloud.sanitizeCloudSnapshot(snapshot());
  assert.deepEqual(Object.keys(clean).sort(), [
    'config', 'drinkHistory', 'exportedAt', 'format', 'reminderHistory', 'version',
  ]);
  assert.equal(clean.summary, undefined);
  assert.equal(clean.updatedAt, undefined);
  assert.equal(cloud.sanitizeCloudSnapshot({ format: 'other', version: 1 }), null);
  assert.equal(cloud.sanitizeCloudSnapshot({ format: 'shui-cloud-backup', version: 2 }), null);
  assert.equal(cloud.sanitizeCloudSnapshot(null), null);
});

test('summary counts valid dates, entries, amount and config leaves', () => {
  const result = cloud.summarizeCloudSnapshot(snapshot({
    drinkHistory: {
      '20261129': 500,
      '20261130': {
        total: 900,
        entries: [{ amount: 400 }, { amount: 500 }],
      },
      'not-a-date': 1000,
    },
    config: { alert: { gap: '60', gold: '1500' }, general: { isSound: true }, language: 'zh-CN' },
    reminderHistory: { '20261130': { completed: 3 }, 'bad': {} },
  }));
  assert.deepEqual(result, {
    days: 2,
    entries: 2,
    amount: 1400,
    reminderDays: 1,
    configKeys: 4,
    firstDate: '20261129',
    lastDate: '20261130',
  });
});

test('dirty days degrade to zero instead of throwing', () => {
  const result = cloud.summarizeCloudSnapshot(snapshot({
    drinkHistory: { '20261130': { total: 'oops', entries: 'nope' } },
    config: { alert: 'bad', general: [], language: 7 },
    reminderHistory: 'bad',
  }));
  assert.equal(result.days, 1);
  assert.equal(result.entries, 0);
  assert.equal(result.amount, 0);
  assert.equal(result.configKeys, 0);
  assert.equal(result.reminderDays, 0);
});

test('oversized snapshots are rejected before upload', () => {
  const big = 'x'.repeat(cloud.CLOUD_MAX_BYTES + 1);
  assert.equal(cloud.cloudBackupTooLarge({ big }), true);
  assert.equal(cloud.cloudBackupTooLarge(snapshot()), false);
  assert.equal(cloud.cloudBackupSize({ a: 1 }) > 0, true);
});
