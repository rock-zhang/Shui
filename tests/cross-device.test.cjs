const test = require("node:test");
const assert = require("node:assert/strict");
const loadModule = require("./load-typescript.cjs");

const time = loadModule("src/cross-device/time.ts");

test("配对码会去掉分隔符并统一大写", () => {
  assert.equal(time.normalizeInviteCode("abcd-2345"), "ABCD2345");
  assert.equal(time.normalizeInviteCode(" AB CD 23 45 "), "ABCD2345");
});

test("配对码只接受字母表内的 8 位字符", () => {
  assert.equal(time.isInviteCodeValid("ABCD2345"), true);
  assert.equal(time.isInviteCodeValid("abcd-2345"), true);
  assert.equal(time.isInviteCodeValid("ABCD234"), false);
  assert.equal(time.isInviteCodeValid("ABCDI234"), false);
  assert.equal(time.isInviteCodeValid("ABCD0234"), false);
});

test("新建房间号与配对码都是 8 位且可被校验", () => {
  const roomId = time.newRoomId();
  const code = time.newInviteCode();
  assert.equal(roomId.length, 8);
  assert.equal(code.length, 8);
  assert.equal(time.isInviteCodeValid(code), true);
});

test("日期 key 跟随房间时区而不是本机时区", () => {
  // 2026-01-01 00:30 +08:00，对应 UTC 2025-12-31 16:30。
  const millis = Date.UTC(2025, 11, 31, 16, 30);
  assert.equal(time.dateKeyInZone(millis, "Asia/Shanghai"), "20260101");
  assert.equal(time.dateKeyInZone(millis, "America/Los_Angeles"), "20251231");
  assert.equal(time.dateKeyInZone(Number.NaN, "Asia/Shanghai"), null);
});

test("serverTimestamp 与数字时间戳都能归一为毫秒", () => {
  assert.equal(time.toMillis(123), 123);
  assert.equal(time.toMillis({ toMillis: () => 456 }), 456);
  assert.equal(time.toMillis(null), 0);
  assert.equal(time.toMillis("oops"), 0);
});
