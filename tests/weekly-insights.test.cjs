const { test } = require('node:test');
const assert = require('node:assert/strict');

const { buildWeeklyInsight } = require('./load-typescript.cjs')(
  'src/lib/weekly-insights.ts'
);

function isoAt(dayKey, hour, minute = 0) {
  const year = Number(dayKey.slice(0, 4));
  const month = Number(dayKey.slice(4, 6)) - 1;
  const day = Number(dayKey.slice(6, 8));
  return new Date(year, month, day, hour, minute, 0, 0).toISOString();
}

/** 生成 14 个连续日期的 key，最后一个是 2026-12-16（周三）。 */
const DAY_KEYS = Array.from({ length: 14 }, (_, index) => {
  const date = new Date(2026, 11, 16);
  date.setDate(date.getDate() - (13 - index));
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
});

function day(dayKey, { total = 0, goal = 2000, entries = [], reminders = null } = {}) {
  return { key: dayKey, total, goal, entries, reminders };
}

function hourCounts(completed, confirmed) {
  return {
    completed,
    confirmed,
    skipped: completed - confirmed,
    timedOut: 0,
  };
}

function defaultInput(overrides = {}) {
  return {
    days: DAY_KEYS.map((key) => day(key)),
    currentGap: 60,
    currentGoal: 2000,
    ...overrides,
  };
}

test('counts completed days over the last 7 full days and compares with the prior 7', () => {
  const days = DAY_KEYS.map((key, index) => {
    const inPrevWeek = index < 7;
    const completed = inPrevWeek ? index < 3 : index - 7 < 4;
    return day(key, { total: completed ? 2000 : 1200 });
  });
  const insight = buildWeeklyInsight(defaultInput({ days }));
  assert.equal(insight.hasEnoughData, true);
  assert.equal(insight.completedThisWeek, 4);
  assert.equal(insight.completedPrevWeek, 3);
  assert.equal(insight.delta, 1);
});

test('a day below the goal saved in its own record does not count as completed', () => {
  const days = DAY_KEYS.map((key, index) =>
    day(key, { total: 1800, goal: index === 13 ? 1500 : 2000 })
  );
  const insight = buildWeeklyInsight(defaultInput({ days }));
  assert.equal(insight.completedThisWeek, 1);
});

test('finds the weakest 2-hour slot from reminder hours and suggests the next lower gap', () => {
  const days = DAY_KEYS.map((key, index) =>
    index === 13
      ? day(key, {
          total: 1500,
          reminders: {
            completed: 12,
            confirmed: 10,
            hours: {
              '09': hourCounts(4, 4),
              '14': hourCounts(3, 1),
              '16': hourCounts(5, 5),
            },
          },
        })
      : day(key, { total: 1500 })
  );
  const insight = buildWeeklyInsight(defaultInput({ days, currentGap: 60 }));
  assert.equal(insight.hasHourlyData, true);
  assert.deepEqual(insight.weakestSlot, {
    startHour: 14,
    endHour: 16,
    reminders: 3,
    confirmed: 1,
    rate: 1 / 3,
  });
  assert.deepEqual(insight.suggestion, { kind: 'gap', from: 60, to: 45 });
});

test('merges adjacent hours into one 2-hour slot and ignores slots under three reminders', () => {
  const days = DAY_KEYS.map((key, index) =>
    index === 13
      ? day(key, {
          total: 1500,
          reminders: {
            hours: {
              '14': hourCounts(2, 1),
              '15': hourCounts(1, 0),
              '20': hourCounts(2, 0),
            },
          },
        })
      : day(key, { total: 1500 })
  );
  const insight = buildWeeklyInsight(defaultInput({ days }));
  assert.equal(insight.weakestSlot.startHour, 14);
  assert.equal(insight.weakestSlot.reminders, 3);
  assert.equal(insight.weakestSlot.confirmed, 1);
});

test('does not name a weak slot when every slot tracks the overall confirm rate', () => {
  const days = DAY_KEYS.map((key, index) =>
    index === 13
      ? day(key, {
          total: 1500,
          reminders: {
            hours: {
              '09': hourCounts(4, 3),
              '14': hourCounts(4, 3),
            },
          },
        })
      : day(key, { total: 1500 })
  );
  const insight = buildWeeklyInsight(defaultInput({ days }));
  assert.equal(insight.weakestSlot, null);
  assert.equal(insight.suggestion, null);
});

test('gap suggestion snaps to a valid reminder option', () => {
  const makeDays = () =>
    DAY_KEYS.map((key, index) =>
      index === 13
        ? day(key, {
            total: 1500,
            reminders: { hours: { '14': hourCounts(3, 1), '10': hourCounts(9, 9) } },
          })
        : day(key, { total: 1500 })
    );
  for (const [currentGap, expectedTo] of [[60, 45], [45, 30], [30, 20], [20, 10]]) {
    const insight = buildWeeklyInsight(
      defaultInput({ days: makeDays(), currentGap })
    );
    assert.deepEqual(insight.suggestion, {
      kind: 'gap',
      from: currentGap,
      to: expectedTo,
    });
  }
  const lowest = buildWeeklyInsight(
    defaultInput({ days: makeDays(), currentGap: 10 })
  );
  assert.equal(lowest.suggestion, null);
});

test('suggests the next goal option when at least six of seven days are completed', () => {
  const days = DAY_KEYS.map((key, index) =>
    day(key, { total: index >= 8 ? 2000 : 1000 })
  );
  const insight = buildWeeklyInsight(
    defaultInput({ days, currentGoal: 2000 })
  );
  assert.equal(insight.completedThisWeek, 6);
  assert.deepEqual(insight.suggestion, { kind: 'goal', from: 2000, to: 2100 });
});

test('gives no goal suggestion when the goal is already the highest option', () => {
  const days = DAY_KEYS.map((key, index) =>
    day(key, { total: index >= 8 ? 3000 : 1000, goal: 3000 })
  );
  const insight = buildWeeklyInsight(
    defaultInput({ days, currentGoal: 3000 })
  );
  assert.equal(insight.suggestion, null);
});

test('returns an empty result until three days have records', () => {
  const days = DAY_KEYS.map((key, index) =>
    day(key, { total: index >= 12 ? 1500 : 0 })
  );
  const insight = buildWeeklyInsight(defaultInput({ days }));
  assert.equal(insight.hasEnoughData, false);
  assert.equal(insight.recordedDays, 2);
  assert.equal(insight.weakestSlot, null);
  assert.equal(insight.morningSharePct, null);
  assert.equal(insight.suggestion, null);
});

test('computes the share of water before 11:00 from entry timestamps', () => {
  const key = DAY_KEYS[13];
  const days = DAY_KEYS.map((dayKey, index) =>
    index >= 8
      ? day(dayKey, {
          total: 1000,
          entries: [
            { timestamp: isoAt(key, 9), amount: 300 },
            { timestamp: isoAt(key, 10, 30), amount: 200 },
            { timestamp: isoAt(key, 15), amount: 500 },
          ],
        })
      : day(dayKey)
  );
  const insight = buildWeeklyInsight(defaultInput({ days }));
  assert.equal(insight.morningSharePct, 50);
});

test('legacy reminder days without hourly buckets still yield completed-day insight', () => {
  const days = DAY_KEYS.map((key, index) =>
    day(key, {
      total: index >= 10 ? 2100 : 900,
      reminders: { completed: 5, confirmed: 4, skipped: 1 },
    })
  );
  const insight = buildWeeklyInsight(defaultInput({ days }));
  assert.equal(insight.hasEnoughData, true);
  assert.equal(insight.completedThisWeek, 4);
  assert.equal(insight.hasHourlyData, false);
  assert.equal(insight.weakestSlot, null);
});

test('names the weekday with the lowest completion when it is clearly below the rest', () => {
  const days = DAY_KEYS.map((key, index) => {
    const weekday = new Date(
      Number(key.slice(0, 4)),
      Number(key.slice(4, 6)) - 1,
      Number(key.slice(6, 8))
    ).getDay();
    return day(key, { total: weekday === 3 ? 500 : 1800, goal: 2000 });
  });
  const insight = buildWeeklyInsight(defaultInput({ days }));
  assert.deepEqual(insight.weakestWeekday, {
    weekday: 3,
    samples: 2,
    avgRatio: 0.25,
  });
});

test('does not name a weekday with only one sample or when every day is equally low', () => {
  const sparse = DAY_KEYS.map((key, index) =>
    day(key, { total: index === 4 ? 0 : 1800, goal: 2000 })
  );
  assert.equal(buildWeeklyInsight(defaultInput({ days: sparse })).weakestWeekday, null);

  const flat = DAY_KEYS.map((key) => day(key, { total: 600, goal: 2000 }));
  assert.equal(buildWeeklyInsight(defaultInput({ days: flat })).weakestWeekday, null);
});

test('flags a streak of low-confirm days ending yesterday', () => {
  const days = DAY_KEYS.map((key, index) => {
    if (index === 13) {
      return day(key, {
        total: 1200,
        reminders: { completed: 5, confirmed: 1, skipped: 4 },
      });
    }
    if (index === 12) {
      return day(key, {
        total: 1200,
        reminders: { completed: 5, confirmed: 2, skipped: 3 },
      });
    }
    if (index === 11) {
      return day(key, {
        total: 1200,
        reminders: { completed: 10, confirmed: 9, skipped: 1 },
      });
    }
    return day(key, { total: 1500 });
  });
  const insight = buildWeeklyInsight(defaultInput({ days }));
  assert.deepEqual(insight.lowConfirmStreak, {
    days: 2,
    reminders: 10,
    confirmed: 3,
  });
});

test('does not flag a streak when a day has too few reminders or a good confirm rate', () => {
  const sparse = DAY_KEYS.map((key, index) =>
    index === 13
      ? day(key, { total: 1200, reminders: { completed: 2, confirmed: 0 } })
      : day(key, { total: 1500 })
  );
  assert.equal(buildWeeklyInsight(defaultInput({ days: sparse })).lowConfirmStreak, null);

  const broken = DAY_KEYS.map((key, index) =>
    index === 13
      ? day(key, { total: 1200, reminders: { completed: 5, confirmed: 4 } })
      : index === 12
        ? day(key, { total: 1200, reminders: { completed: 5, confirmed: 1 } })
        : day(key, { total: 1500 })
  );
  assert.equal(buildWeeklyInsight(defaultInput({ days: broken })).lowConfirmStreak, null);
});

test('suggests lowering the goal when most days stay well below it', () => {
  const days = DAY_KEYS.map((key) => day(key, { total: 800, goal: 2000 }));
  const insight = buildWeeklyInsight(
    defaultInput({ days, currentGoal: 2000 })
  );
  assert.equal(insight.averageCompletionPct, 40);
  assert.equal(insight.goalTooHigh, true);
  assert.deepEqual(insight.suggestion, { kind: 'goal', from: 2000, to: 1900 });
});

test('does not lower the goal when it is already the lowest option or data is thin', () => {
  const flat = DAY_KEYS.map((key) => day(key, { total: 800, goal: 1000 }));
  const lowest = buildWeeklyInsight(
    defaultInput({ days: flat, currentGoal: 1000 })
  );
  assert.equal(lowest.goalTooHigh, false);
  assert.equal(lowest.suggestion, null);

  const thin = DAY_KEYS.map((key, index) =>
    day(key, { total: index >= 11 ? 800 : 0, goal: 2000 })
  );
  const thinInsight = buildWeeklyInsight(
    defaultInput({ days: thin, currentGoal: 2000 })
  );
  assert.equal(thinInsight.goalTooHigh, false);
  assert.equal(thinInsight.suggestion, null);
});

test('counts days that came within 20 percent of the goal without reaching it', () => {
  const days = DAY_KEYS.map((key, index) => {
    if (index >= 11) return day(key, { total: 1800, goal: 2000 });
    if (index === 10) return day(key, { total: 2000, goal: 2000 });
    return day(key, { total: 900, goal: 2000 });
  });
  const insight = buildWeeklyInsight(defaultInput({ days }));
  assert.equal(insight.nearMissDays, 3);
});
