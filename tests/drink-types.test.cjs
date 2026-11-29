const { test } = require('node:test');
const assert = require('node:assert/strict');

const api = require('./load-typescript.cjs')('src/lib/drink-types.ts');

test('drink type list has no duplicates and keeps water first', () => {
  assert.equal(new Set(api.DRINK_TYPES).size, api.DRINK_TYPES.length);
  assert.equal(api.DRINK_TYPES[0], 'water');
});

test('grouped picker covers every drink type exactly once', () => {
  const grouped = api.DRINK_TYPE_GROUPS.flatMap((group) => group.types).sort();
  assert.deepEqual(grouped, [...api.DRINK_TYPES].sort());
});

test('unknown or missing drink types fall back to water', () => {
  assert.equal(api.normalizeDrinkType('coffee'), 'coffee');
  assert.equal(api.normalizeDrinkType('unknown'), 'water');
  assert.equal(api.normalizeDrinkType(''), 'water');
  assert.equal(api.normalizeDrinkType(undefined), 'water');
  assert.equal(api.normalizeDrinkType(null), 'water');
});
