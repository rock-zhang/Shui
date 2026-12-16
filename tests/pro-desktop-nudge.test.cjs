const test = require("node:test");
const assert = require("node:assert/strict");
const loadModule = require("./load-typescript.cjs");

const nudge = loadModule("src/lib/pro-desktop-nudge.ts");

test("三态按 uid 存，键名天然隔离账号", () => {
  assert.equal(nudge.proNudgeKey("uid-a"), "shui:pro-desktop-nudge:uid-a");
  assert.equal(nudge.proNudgeKey("uid-b"), "shui:pro-desktop-nudge:uid-b");
  assert.notEqual(nudge.proNudgeKey("uid-a"), nudge.proNudgeKey("uid-b"));
});

test("缺失或非法值回落到 unseen，保证强提醒不被吞掉", () => {
  assert.equal(nudge.parseProNudgeState(null), "unseen");
  assert.equal(nudge.parseProNudgeState(undefined), "unseen");
  assert.equal(nudge.parseProNudgeState(""), "unseen");
  assert.equal(nudge.parseProNudgeState("corrupted"), "unseen");
  assert.equal(nudge.parseProNudgeState("unseen"), "unseen");
});

test("合法三态按原值解析", () => {
  assert.equal(nudge.parseProNudgeState("later"), "later");
  assert.equal(nudge.parseProNudgeState("seen"), "seen");
});

test("unseen 与 later 都亮红点，只有 seen 灭", () => {
  assert.equal(nudge.shouldShowProNudgeDot("unseen"), true);
  assert.equal(nudge.shouldShowProNudgeDot("later"), true);
  assert.equal(nudge.shouldShowProNudgeDot("seen"), false);
});

test("模态只在 unseen 弹，点了稍后就不再弹", () => {
  assert.equal(nudge.shouldShowProNudgeDialog("unseen"), true);
  assert.equal(nudge.shouldShowProNudgeDialog("later"), false);
  assert.equal(nudge.shouldShowProNudgeDialog("seen"), false);
});
