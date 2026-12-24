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

/* ------------------------------------------------------------------ */
/* 登录强提醒链路：开源桌面包登录已购账号后必须立刻强提醒一次           */
/* ------------------------------------------------------------------ */

const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("登录成功派发 shui:signed-in 事件（本会话亲手登录，冷启动恢复不发）", () => {
  const hook = read("src/hooks/use-cloud-account.ts");
  assert.match(hook, /dispatchEvent\(new Event\("shui:signed-in"\)\)/);
  assert.match(hook, /冷启动恢复持久化身份不发这个事件/);
  // 事件必须在凭据交换成功之后派发（try 块内、catch 之前）。
  const tryBlock = hook.slice(hook.indexOf("if (selected === \"apple\")"), hook.indexOf("} catch (error)"));
  assert.ok(tryBlock.includes('shui:signed-in'), "事件要挂在登录成功路径上");
});

test("登录强提醒不受「稍后」状态与 Pro 页面抑制影响", () => {
  const build = read("src/components/pro-desktop-build.tsx");
  // 监听登录事件并置位 armed。
  assert.match(build, /addEventListener\(SIGNED_IN_EVENT/);
  // 权益确认买断后消费 armed → 会话级 loginPrompt。
  assert.match(build, /loginPromptArmed = false;\s*\n\s*publish\(\{ loginPrompt: true \}\)/);
  // showDialog 把 loginPrompt 与三态并联。
  assert.match(build, /loginPrompt \|\| shouldShowProNudgeDialog\(currentState\)/);
  // 弹窗组件在 /setting/pro 上只对 loginPrompt 放行。
  const dialog = build.slice(build.indexOf("export function ProDesktopUpgradeDialog"));
  assert.match(dialog, /startsWith\("\/setting\/pro"\) && !loginPrompt/);
  // 关弹窗 / 点下载都会清掉会话级提醒，不留悬空状态。
  assert.match(build, /function markProNudgeSeen[\s\S]*?publish\(\{ loginPrompt: false \}\)/);
  assert.match(build, /function dismissProNudge[\s\S]*?publish\(\{ loginPrompt: false \}\)/);
});
