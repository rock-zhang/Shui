const { test } = require('node:test');
const assert = require('node:assert/strict');
const loadModule = require('./load-typescript.cjs');

const api = loadModule('src/lib/pause.ts');
const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-12-01T10:00:00').getTime();

test('未暂停时无论 pausedUntil 是什么都不生效', () => {
  assert.equal(api.isPauseActive({ isPaused: false }, NOW), false);
  assert.equal(
    api.isPauseActive({ isPaused: false, pausedUntil: NOW + HOUR }, NOW),
    false
  );
});

test('pausedUntil=0 表示直到手动恢复', () => {
  assert.equal(api.isPauseActive({ isPaused: true, pausedUntil: 0 }, NOW), true);
  // 旧版本配置根本没有这个字段，也要按「无限期暂停」处理，不能当成已恢复。
  assert.equal(api.isPauseActive({ isPaused: true }, NOW), true);
});

test('限时暂停在到点前生效、到点后失效', () => {
  const fields = { isPaused: true, pausedUntil: NOW + HOUR };
  assert.equal(api.isPauseActive(fields, NOW), true);
  assert.equal(api.isPauseActive(fields, NOW + HOUR - 1), true);
  // 边界：正好到点就该恢复，否则用户会多等一个心跳。
  assert.equal(api.isPauseActive(fields, NOW + HOUR), false);
  assert.equal(api.isPauseActive(fields, NOW + 2 * HOUR), false);
});

test('endOfToday 落在本地次日 0 点', () => {
  const end = api.endOfToday(NOW);
  const date = new Date(end);
  assert.equal(date.getHours(), 0);
  assert.equal(date.getMinutes(), 0);
  assert.equal(date.getSeconds(), 0);
  assert.equal(date.getMilliseconds(), 0);
  assert.ok(end > NOW);
  assert.ok(end - NOW <= 24 * HOUR);
});

test('normalizePause 把过期的暂停折回未暂停', () => {
  const expired = { isPaused: true, pausedUntil: NOW - 1 };
  assert.deepEqual(api.normalizePause(expired, NOW), {
    isPaused: false,
    pausedUntil: 0,
  });

  // 仍在生效的限时暂停原样返回，引用不变（避免无意义的重渲染）。
  const active = { isPaused: true, pausedUntil: NOW + HOUR };
  assert.equal(api.normalizePause(active, NOW), active);

  // 未暂停却留着旧的 pausedUntil：清掉，否则下次开启会立刻过期。
  assert.deepEqual(
    api.normalizePause({ isPaused: false, pausedUntil: NOW + HOUR }, NOW),
    { isPaused: false, pausedUntil: 0 }
  );

  // 已归一化的对象不该反复产生新引用。
  const clean = { isPaused: false, pausedUntil: 0 };
  assert.equal(api.normalizePause(clean, NOW), clean);
});
