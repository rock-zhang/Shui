const test = require("node:test");
const assert = require("node:assert/strict");
const loadModule = require("./load-typescript.cjs");

const time = loadModule("src/cross-device/time.ts");
const aggregate = loadModule("src/cross-device/aggregate.ts");

function entry(requestId, amount) {
  return {
    requestId,
    amount,
    timestamp: "2026-01-01T00:00:00.000Z",
    type: "water",
  };
}

function remote(entries, revokedRequestIds = [], goal = 0) {
  return {
    dateKey: "20260101",
    entries,
    revokedRequestIds,
    goal,
    legacyTotal: 0,
  };
}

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

test("今日合计按 requestId 去重，并区分本地与对端", () => {
  const result = aggregate.combineToday(
    [entry("a", 200)],
    2000,
    [],
    remote([entry("a", 200), entry("b", 300)])
  );
  assert.deepEqual(result, {
    total: 500,
    localAmount: 200,
    remoteAmount: 300,
    goal: 2000,
    remoteEntries: [entry("b", 300)],
  });
});

test("云端撤销的记录不进入合计", () => {
  const result = aggregate.combineToday(
    [entry("a", 200)],
    0,
    [],
    remote([entry("a", 200), entry("b", 300)], ["b"])
  );
  assert.equal(result.total, 200);
  assert.equal(result.remoteAmount, 0);
});

test("本地刚撤销但还没上传时也不会复活", () => {
  const result = aggregate.combineToday(
    [],
    0,
    ["a"],
    remote([entry("a", 200)])
  );
  assert.equal(result.total, 0);
});

test("没有云端数据时使用本地记录，目标可回退到对端", () => {
  const localOnly = aggregate.combineToday([entry("a", 150)], 1800, [], null);
  assert.equal(localOnly.total, 150);
  assert.equal(localOnly.goal, 1800);

  const remoteGoal = aggregate.combineToday(
    [],
    0,
    [],
    remote([], [], 2200)
  );
  assert.equal(remoteGoal.goal, 2200);
});

function localDay(entries, total = null) {
  const sum = entries.reduce((acc, item) => acc + item.amount, 0);
  return { schemaVersion: 1, total: total ?? sum, goal: 2000, entries };
}

test("对端记录并进今日明细时打上远端标记并保持时间升序", () => {
  const local = localDay([
    { requestId: "a", amount: 200, timestamp: "2026-01-01T08:00:00.000Z", type: "water" },
  ]);
  const merged = aggregate.mergeRemoteEntries(
    local,
    [
      { requestId: "c", amount: 150, timestamp: "2026-01-01T09:00:00.000Z", type: "tea" },
      { requestId: "b", amount: 300, timestamp: "2026-01-01T07:00:00.000Z", type: "coffee" },
    ],
    []
  );
  assert.equal(merged.total, 650);
  assert.equal(merged.remoteAmount, 450);
  assert.deepEqual(
    merged.entries.map((item) => [item.requestId, item.remote === true]),
    [["b", true], ["a", false], ["c", true]]
  );
});

test("本地已有的 requestId 不会被对端重复计算", () => {
  const local = localDay([
    { requestId: "a", amount: 200, timestamp: "2026-01-01T08:00:00.000Z", type: "water" },
  ]);
  const merged = aggregate.mergeRemoteEntries(
    local,
    [{ requestId: "a", amount: 200, timestamp: "2026-01-01T08:00:00.000Z", type: "water" }],
    []
  );
  assert.equal(merged.total, 200);
  assert.equal(merged.remoteAmount, 0);
  assert.equal(merged.entries.length, 1);
});

test("本地刚撤销、云端还没更新时不会把该笔当成对端记录显示", () => {
  const local = localDay([]);
  const merged = aggregate.mergeRemoteEntries(
    local,
    [{ requestId: "a", amount: 200, timestamp: "2026-01-01T08:00:00.000Z", type: "water" }],
    ["a"]
  );
  assert.equal(merged.total, 0);
  assert.equal(merged.remoteAmount, 0);
  assert.deepEqual(merged.entries, []);
});

test("没有逐笔明细的历史水量仍然计入合计", () => {
  const local = localDay([], 800);
  const merged = aggregate.mergeRemoteEntries(
    local,
    [{ requestId: "b", amount: 300, timestamp: "2026-01-01T07:00:00.000Z", type: "water" }],
    []
  );
  assert.equal(merged.total, 1100);
  assert.equal(merged.remoteAmount, 300);
});
