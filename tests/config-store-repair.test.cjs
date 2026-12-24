const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const loadModule = require('./load-typescript.cjs');

const ROOT = path.resolve(__dirname, '..');
const repair = loadModule(path.join(ROOT, 'src/lib/config-store-repair.ts'));

/**
 * 旧版 Pro 同步层把 plugin-store 的 values()（只返回值、没有键名）当 map 用，
 * 造成两种破坏：store 里多出 "0"/"1"/… 数字键；alert/general 被重写成
 * 只剩共享字段。修复逻辑见 src/lib/config-store-repair.ts。
 */

/** 一份被污染过的 store：数字键是历史副本，alert/general 被抹掉了一部分。 */
function pollutedStore() {
  return {
    language: 'zh-CN',
    alert: { gap: '30', gold: '2500', weekdays: [0, 1, 6, 3, 5, 4] },
    general: { isCountDown: true, isFullScreen: true },
    '0': {},
    '1': {
      gap: '10',
      gold: '3500',
      quickAmounts: [60, 110, 210, 310],
      timeStart: '09:00',
      timeEnd: '23:30',
      whitelist_apps: ['Keynote讲演'],
    },
    '2': 'system',
    '3': { gap: '10', gold: '3500', timeStart: '09:00', timeEnd: '23:30' },
  };
}

test('repair removes the numeric keys the sync layer wrote back', () => {
  const plan = repair.planConfigStoreRepair(pollutedStore());
  assert.deepEqual(plan.removedKeys.sort(), ['0', '1', '2', '3']);
  const remaining = Object.keys(plan.store).filter((key) => /^\d+$/.test(key));
  assert.deepEqual(remaining, []);
  assert.equal(plan.changed, true);
});

test('repair restores alert fields the remote apply wiped', () => {
  const plan = repair.planConfigStoreRepair(pollutedStore());
  assert.ok(plan.restoredAlert.includes('timeStart'));
  assert.ok(plan.restoredAlert.includes('timeEnd'));
  assert.ok(plan.restoredAlert.includes('quickAmounts'));
  assert.ok(plan.restoredAlert.includes('whitelist_apps'));
  assert.equal(plan.store.alert.timeStart, '09:00');
  assert.deepEqual(plan.store.alert.quickAmounts, [60, 110, 210, 310]);
  assert.deepEqual(plan.store.alert.whitelist_apps, ['Keynote讲演']);
});

test('repair never overwrites a value the user currently has', () => {
  const plan = repair.planConfigStoreRepair(pollutedStore());
  assert.equal(plan.store.alert.gap, '30');
  assert.equal(plan.store.alert.gold, '2500');
  assert.deepEqual(plan.store.alert.weekdays, [0, 1, 6, 3, 5, 4]);
  // 历史副本里的 gap/gold 与当前值不同，绝不能被回灌。
  assert.equal('gap' in plan.restoredAlert, false);
  assert.equal('gold' in plan.restoredAlert, false);
});

test('repair restores general fields but skips transient state', () => {
  const store = {
    alert: { gap: '30' },
    general: { isCountDown: true },
    '7': {
      isCountDown: true,
      isFullScreen: false,
      isSound: true,
      isPaused: true,
      pausedUntil: 1893456000000,
      isDesktopWidget: true,
    },
  };
  const plan = repair.planConfigStoreRepair(store);
  assert.equal(plan.store.general.isFullScreen, false);
  assert.equal(plan.store.general.isSound, true);
  assert.equal(plan.store.general.isDesktopWidget, true);
  // 暂停是「当下状态」不是偏好，缺失时用默认值更合适。
  assert.equal('isPaused' in plan.store.general, false);
  assert.equal('pausedUntil' in plan.store.general, false);
  assert.equal(plan.restoredGeneral.includes('isPaused'), false);
});

test('repair picks the value most historical copies agree on', () => {
  const store = {
    alert: { gap: '30' },
    '1': { gap: '10', timeEnd: '18:00' },
    '2': { gap: '10', timeEnd: '22:30' },
    '3': { gap: '10', timeEnd: '18:00' },
    '4': { gap: '10', timeEnd: '22:30' },
    '5': { gap: '10', timeEnd: '18:00' },
  };
  const plan = repair.planConfigStoreRepair(store);
  assert.equal(plan.store.alert.timeEnd, '18:00');
});

test('repair breaks a tie with the most complete copy', () => {
  const store = {
    alert: { gap: '30' },
    '1': { gap: '10', timeEnd: '22:30' },
    '2': { gap: '10', timeEnd: '18:00', timeStart: '09:00', quickAmounts: [200] },
  };
  const plan = repair.planConfigStoreRepair(store);
  // 票数都是 1，取字段更全的那份。
  assert.equal(plan.store.alert.timeEnd, '18:00');
});

test('repair leaves a healthy store untouched', () => {
  const healthy = {
    language: 'zh-CN',
    alert: { gap: '30', gold: '2500', weekdays: [0, 1], timeStart: '09:00', timeEnd: '22:00' },
    general: { isCountDown: true, isFullScreen: true, isSound: true },
  };
  const plan = repair.planConfigStoreRepair(healthy);
  assert.equal(plan.changed, false);
  assert.deepEqual(plan.removedKeys, []);
  assert.deepEqual(plan.restoredAlert, []);
  assert.deepEqual(plan.restoredGeneral, []);
  assert.deepEqual(plan.store, healthy);
});

test('repair does not invent an alert section that never existed', () => {
  const plan = repair.planConfigStoreRepair({ language: 'zh-CN' });
  assert.equal('alert' in plan.store, false);
  assert.equal('general' in plan.store, false);
  assert.equal(plan.changed, false);
});

test('repair ignores empty numeric values as history', () => {
  const plan = repair.planConfigStoreRepair({
    alert: { gap: '30' },
    '0': {},
    '1': {},
  });
  assert.deepEqual(plan.removedKeys.sort(), ['0', '1']);
  assert.deepEqual(plan.restoredAlert, []);
});
