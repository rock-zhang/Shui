const test = require("node:test");
const assert = require("node:assert/strict");
const loadModule = require("./load-typescript.cjs");

const PROMPT_DELAY_MS = 8_000;

/** 把挂起的 Promise 链路跑完：mock 定时器只管 setTimeout，微任务靠 setImmediate 冲。 */
const flush = () => new Promise((resolve) => setImmediate(resolve));

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
}

/**
 * 准备浏览器环境与 Tauri 依赖桩。
 *
 * `review.ts` 只在运行时读 window/document，所以每个用例换一份全局即可，
 * 模块本身也能按用例重新加载（`attempted` 是模块级状态）。
 */
function setupEnv() {
  const tracks = [];
  const invokes = [];
  let decision = {
    shouldPrompt: false,
    reason: "streak",
    streak: 1,
    askCount: 0,
    minStreak: 2,
  };
  let requestError = null;
  let sideload = false;

  const windowStub = {
    localStorage: makeStorage(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
  };
  const listeners = new Set();
  const documentStub = {
    visibilityState: "visible",
    addEventListener: (type, fn) => {
      if (type === "visibilitychange") listeners.add(fn);
    },
    removeEventListener: (type, fn) => {
      if (type === "visibilitychange") listeners.delete(fn);
    },
  };

  global.window = windowStub;
  global.document = documentStub;

  const stubs = {
    "@tauri-apps/api/app": { getVersion: async () => "0.6.0" },
    "@tauri-apps/api/core": {
      invoke: async (command) => {
        invokes.push(command);
        if (command === "get_review_decision") return decision;
        if (command === "request_in_app_review") {
          if (requestError) throw new Error(requestError);
          return null;
        }
        throw new Error(`unexpected command: ${command}`);
      },
    },
    "./analytics": { track: (name, params) => tracks.push({ name, params }) },
    "./mobile": { isSideloadBuild: () => sideload },
  };

  return {
    tracks,
    invokes,
    document: documentStub,
    stubs,
    setDecision: (next) => {
      decision = next;
    },
    failRequest: (message) => {
      requestError = message;
    },
    setSideload: (value) => {
      sideload = value;
    },
    notifyVisible: () => listeners.forEach((fn) => fn()),
  };
}

const eventsOf = (tracks, name) => tracks.filter((event) => event.name === name);

test("差最后一天时上报一次 blocked，同版本不重复", async (t) => {
  const env = setupEnv();
  const review = loadModule("src/lib/review.ts", env.stubs);
  t.mock.timers.enable({ apis: ["setTimeout"] });

  const dispose = review.mountInAppReview(() => false);
  t.mock.timers.tick(PROMPT_DELAY_MS);
  await flush();

  const blocked = eventsOf(env.tracks, "in_app_review_blocked");
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].params.streak, 1);
  assert.equal(blocked[0].params.min_streak, 2);
  assert.equal(blocked[0].params.reason, "streak");
  assert.deepEqual(env.invokes, ["get_review_decision"]);
  dispose();

  // 同进程再挂一次：版本没变，不能重复上报。
  review.__resetReviewAttempt();
  const disposeAgain = review.mountInAppReview(() => false);
  t.mock.timers.tick(PROMPT_DELAY_MS);
  await flush();
  assert.equal(eventsOf(env.tracks, "in_app_review_blocked").length, 1);
  disposeAgain();
});

test("满足门槛时拉起评分并上报 requested", async (t) => {
  const env = setupEnv();
  env.setDecision({
    shouldPrompt: true,
    reason: "ok",
    streak: 3,
    askCount: 0,
    minStreak: 2,
  });
  const review = loadModule("src/lib/review.ts", env.stubs);
  t.mock.timers.enable({ apis: ["setTimeout"] });

  const dispose = review.mountInAppReview(() => false);
  t.mock.timers.tick(PROMPT_DELAY_MS);
  await flush();

  assert.deepEqual(env.invokes, ["get_review_decision", "request_in_app_review"]);
  const requested = eventsOf(env.tracks, "in_app_review_requested");
  assert.equal(requested.length, 1);
  assert.equal(requested[0].params.streak, 3);
  assert.equal(requested[0].params.ask_count, 1);
  assert.equal(requested[0].params.min_streak, 2);
  dispose();
});

test("浮层占用屏幕时推迟，回到前台后再试", async (t) => {
  const env = setupEnv();
  env.setDecision({
    shouldPrompt: true,
    reason: "ok",
    streak: 4,
    askCount: 1,
    minStreak: 2,
  });
  const review = loadModule("src/lib/review.ts", env.stubs);
  t.mock.timers.enable({ apis: ["setTimeout"] });

  let busy = true;
  const dispose = review.mountInAppReview(() => busy);
  t.mock.timers.tick(PROMPT_DELAY_MS);
  await flush();

  assert.equal(eventsOf(env.tracks, "in_app_review_deferred").length, 1);
  assert.deepEqual(env.invokes, ["get_review_decision"]);

  // 浮层关闭后回前台：还应该再排一次，并且这次真的请求。
  busy = false;
  env.notifyVisible();
  t.mock.timers.tick(PROMPT_DELAY_MS);
  await flush();

  assert.deepEqual(env.invokes, [
    "get_review_decision",
    "get_review_decision",
    "request_in_app_review",
  ]);
  assert.equal(eventsOf(env.tracks, "in_app_review_requested").length, 1);
  dispose();
});

test("请求失败按 request 阶段上报 unavailable", async (t) => {
  const env = setupEnv();
  env.setDecision({
    shouldPrompt: true,
    reason: "ok",
    streak: 5,
    askCount: 0,
    minStreak: 2,
  });
  env.failRequest("Play 服务不可用");
  const review = loadModule("src/lib/review.ts", env.stubs);
  t.mock.timers.enable({ apis: ["setTimeout"] });

  const dispose = review.mountInAppReview(() => false);
  t.mock.timers.tick(PROMPT_DELAY_MS);
  await flush();

  const unavailable = eventsOf(env.tracks, "in_app_review_unavailable");
  assert.equal(unavailable.length, 1);
  assert.equal(unavailable[0].params.stage, "request");
  assert.match(unavailable[0].params.message, /Play 服务不可用/);
  assert.equal(eventsOf(env.tracks, "in_app_review_requested").length, 0);
  dispose();
});

test("侧载包不挂载、不发任何命令", async (t) => {
  const env = setupEnv();
  env.setSideload(true);
  const review = loadModule("src/lib/review.ts", env.stubs);
  t.mock.timers.enable({ apis: ["setTimeout"] });

  const dispose = review.mountInAppReview(() => false);
  t.mock.timers.tick(PROMPT_DELAY_MS);
  await flush();

  assert.deepEqual(env.invokes, []);
  assert.deepEqual(env.tracks, []);
  dispose();
});
