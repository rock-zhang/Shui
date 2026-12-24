const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  GOAL_MIN,
  GOAL_MAX,
  GOAL_STEP,
  GOAL_OPTIONS,
  MIN_SUGGEST_DAYS,
  MIN_COMPLETED_DAYS,
  SUGGEST_FACTOR,
  snapGoal,
  goalSelectOptions,
  stepGoalValue,
  buildGoalSuggestion,
} = require('./load-typescript.cjs')('src/lib/goal-suggestion.ts');

function days(totals, goal = 2000) {
  return totals.map((total) => ({ total, goal }));
}

test('档位常量是 100ml 一档、1000–3000 共 21 档', () => {
  assert.equal(GOAL_MIN, 1000);
  assert.equal(GOAL_MAX, 3000);
  assert.equal(GOAL_STEP, 100);
  assert.equal(GOAL_OPTIONS.length, 21);
  assert.equal(GOAL_OPTIONS[0], 1000);
  assert.equal(GOAL_OPTIONS[20], 3000);
  assert.equal(GOAL_OPTIONS[7], 1700);
});

test('snapGoal 吸附到最近档并夹在范围内', () => {
  assert.equal(snapGoal(2048), 2000);
  assert.equal(snapGoal(2050), 2100);
  assert.equal(snapGoal(2149), 2100);
  assert.equal(snapGoal(2150), 2200);
  assert.equal(snapGoal(500), 1000);
  assert.equal(snapGoal(9999), 3000);
  assert.equal(snapGoal(NaN), 1000);
});

test('样本不足 3 天不出建议（冷启动保护）', () => {
  assert.equal(buildGoalSuggestion(days([1800, 2000]), 1500), null);
  assert.equal(buildGoalSuggestion(days([0, 0, 0, 0, 2000, 2000]), 1500), null);
});

test('按记录天中位数 × 1.05 给建议并按 100 取整', () => {
  // 目标 3000 让 5 天都未达标，走 all 分支
  const result = buildGoalSuggestion(days([1900, 1950, 2000, 2050, 2100], 3000), 1500);
  assert.deepEqual(result, {
    value: 2100,
    basis: 'all',
    sampleDays: 5,
    median: 2000,
  });
});

test('达标天 ≥3 时改用达标天中位数', () => {
  // 当前目标 1500，5 天里 3 天达标且都在 1750 左右
  const result = buildGoalSuggestion(
    [
      { total: 1750, goal: 1500 },
      { total: 1800, goal: 1500 },
      { total: 1700, goal: 1500 },
      { total: 900, goal: 1500 },
      { total: 950, goal: 1500 },
    ],
    1500
  );
  assert.equal(result.basis, 'completed');
  assert.equal(result.sampleDays, 3);
  assert.equal(result.median, 1750);
  assert.equal(result.value, 1800);
});

test('达标天不足 3 时即使有断水日也用全部记录天', () => {
  const result = buildGoalSuggestion(
    [
      { total: 2000, goal: 1500 },
      { total: 1900, goal: 1500 },
      { total: 600, goal: 1500 },
      { total: 700, goal: 1500 },
    ],
    1500
  );
  assert.equal(result.basis, 'all');
  assert.equal(result.sampleDays, 4);
  assert.equal(result.median, 1300);
  assert.equal(result.value, 1400);
});

test('建议值夹在 1000–3000', () => {
  assert.equal(buildGoalSuggestion(days([500, 600, 700]), 2000).value, 1000);
  assert.equal(
    buildGoalSuggestion(days([3900, 4000, 4100]), 2000).value,
    3000
  );
});

test('建议值与当前目标相同时不出建议（不打扰）', () => {
  // 中位数 1900 × 1.05 = 1995 → 2000
  assert.equal(
    buildGoalSuggestion(days([1800, 1900, 2000]), 2000),
    null
  );
});

test('阈值常量与经验系数固定，便于手算复核', () => {
  assert.equal(MIN_SUGGEST_DAYS, 3);
  assert.equal(MIN_COMPLETED_DAYS, 3);
  assert.equal(SUGGEST_FACTOR, 1.05);
});

test('桌面下拉保留同步来的非档位旧值，且不重复、不覆盖', () => {
  const normal = goalSelectOptions('2000');
  assert.equal(normal.length, 21);
  assert.equal(normal[0], '1000');
  assert.equal(normal[20], '3000');

  // 旧版本/其他端同步来的 3500、4000：追加并按数值排序
  const legacy = goalSelectOptions('3500');
  assert.equal(legacy.length, 22);
  assert.equal(legacy[21], '3500');
  assert.equal(legacy.includes('2000'), true);
  assert.equal(goalSelectOptions('4000').at(-1), '4000');

  // 非百位值也能显示，按数值插到对应位置
  const custom = goalSelectOptions('2050');
  assert.equal(custom.length, 22);
  assert.equal(custom[10], '2000');
  assert.equal(custom[11], '2050');
  assert.equal(custom[12], '2100');

  // 空值/异常值走默认列表；非数字字符串至少保留为兜底项
  assert.equal(goalSelectOptions('').length, 21);
  assert.equal(goalSelectOptions(null).length, 21);
  assert.equal(goalSelectOptions('abc')[21], 'abc');
});

test('步进器对越界旧值按 100ml 逐步走回区间，边界返回 null', () => {
  // 正常区间
  assert.equal(stepGoalValue(2000, 1), 2100);
  assert.equal(stepGoalValue(2000, -1), 1900);
  assert.equal(stepGoalValue(3000, 1), null);
  assert.equal(stepGoalValue(1000, -1), null);

  // 旧档位 3500：一次 − 只到 3400，不一下掉到 3000
  assert.equal(stepGoalValue(3500, -1), 3400);
  assert.equal(stepGoalValue(3100, -1), 3000);
  assert.equal(stepGoalValue(3500, 1), null);

  // 低于下限的旧值逐步升回
  assert.equal(stepGoalValue(900, 1), 1000);
  assert.equal(stepGoalValue(500, 1), 600);
  assert.equal(stepGoalValue(900, -1), null);
  assert.equal(stepGoalValue(NaN, 1), null);
});
