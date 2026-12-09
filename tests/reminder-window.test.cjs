// Kotlin ReminderScheduler.inReminderWindowNow 的逻辑镜像测试。
// 原生代码无法在 node 里直接跑，这里逐行镜像 parseTime / minutesOfDay /
// inWindow / inReminderWindowNow 的判定，锁住「8:58 不得发通知」这个回归。
const test = require('node:test');
const assert = require('node:assert/strict');

function parseTime(value) {
  const parts = String(value).split(':');
  const hour = Number.parseInt(parts[0], 10);
  const minute = Number.parseInt(parts[1] ?? '0', 10);
  if (!Number.isFinite(hour)) return 9 * 60;
  return clamp(hour, 0, 23) * 60 + clamp(Number.isFinite(minute) ? minute : 0, 0, 59);
}
function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
// end <= start 表示跨午夜：[start, 24h) ∪ [0, end]
function inWindow(value, start, end) {
  return end <= start ? value >= start || value <= end : value >= start && value <= end;
}
// 镜像 inReminderWindowNow；gap==1 测试档绕过。
function inReminderWindowNow({ timeStart = '09:00', timeEnd = '18:00', quietEnabled = false, quietStart = '22:00', quietEnd = '07:00', gap = 20 }, now) {
  if (gap === 1) return true;
  const minute = now.getHours() * 60 + now.getMinutes();
  if (!inWindow(minute, parseTime(timeStart), parseTime(timeEnd))) return false;
  if (quietEnabled && inWindow(minute, parseTime(quietStart), parseTime(quietEnd))) return false;
  return true;
}
const at = (h, m) => new Date(2026, 11, 9, h, m, 0);

test('回归：09:00 开始提醒时，08:58 的提前触发被拦下', () => {
  assert.equal(inReminderWindowNow({}, at(8, 58)), false);
  assert.equal(inReminderWindowNow({}, at(8, 59)), false);
});

test('时段起点与终点按闭区间放行', () => {
  assert.equal(inReminderWindowNow({}, at(9, 0)), true);
  assert.equal(inReminderWindowNow({}, at(18, 0)), true);
  assert.equal(inReminderWindowNow({}, at(9, 1)), true);
  assert.equal(inReminderWindowNow({}, at(17, 59)), true);
});

test('时段外全天都不发', () => {
  assert.equal(inReminderWindowNow({}, at(7, 0)), false);
  assert.equal(inReminderWindowNow({}, at(18, 1)), false);
  assert.equal(inReminderWindowNow({}, at(23, 30)), false);
});

test('勿扰时段在提醒时段内时也要拦', () => {
  const cfg = { quietEnabled: true, quietStart: '12:00', quietEnd: '13:00' };
  assert.equal(inReminderWindowNow(cfg, at(12, 0)), false);
  assert.equal(inReminderWindowNow(cfg, at(12, 30)), false);
  assert.equal(inReminderWindowNow(cfg, at(13, 0)), false);
  assert.equal(inReminderWindowNow(cfg, at(11, 59)), true);
  assert.equal(inReminderWindowNow(cfg, at(13, 1)), true);
});

test('跨午夜勿扰（22:00–07:00）判定正确', () => {
  const cfg = { quietEnabled: true, timeStart: '00:00', timeEnd: '23:59' };
  assert.equal(inReminderWindowNow(cfg, at(22, 0)), false);
  assert.equal(inReminderWindowNow(cfg, at(23, 30)), false);
  assert.equal(inReminderWindowNow(cfg, at(3, 0)), false);
  assert.equal(inReminderWindowNow(cfg, at(7, 1)), true);
  assert.equal(inReminderWindowNow(cfg, at(21, 59)), true);
});

test('gap==1 测试档完全绕过时段与勿扰', () => {
  assert.equal(inReminderWindowNow({ gap: 1, quietEnabled: true, quietStart: '00:00', quietEnd: '23:59' }, at(3, 0)), true);
});

test('parseTime 容错与 Kotlin 一致', () => {
  assert.equal(parseTime('09:00'), 540);
  assert.equal(parseTime('bad'), 540);
  assert.equal(parseTime('25:99'), 23 * 60 + 59);
});
