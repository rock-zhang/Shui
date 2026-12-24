const { test } = require('node:test');
const assert = require('node:assert/strict');

const diag = require('./load-typescript.cjs')('src/lib/cloud/network-diagnosis.ts');

function withFetch(handler, fn) {
  const original = global.fetch;
  global.fetch = handler;
  return fn().finally(() => {
    global.fetch = original;
  });
}

test('联网正常但认证端点不可达时判定 blocked', async () => {
  await withFetch(
    async (url) => {
      if (String(url).includes('identitytoolkit.googleapis.com')) {
        throw new TypeError('Load failed');
      }
      return {};
    },
    async () => {
      assert.equal(await diag.diagnoseSignInNetwork(), 'blocked');
    }
  );
});

test('通用网站与认证端点都不通时判定 offline', async () => {
  await withFetch(
    async () => {
      throw new TypeError('offline');
    },
    async () => {
      assert.equal(await diag.diagnoseSignInNetwork(), 'offline');
    }
  );
});

test('认证端点可达时判定 reachable（即使通用探测失败）', async () => {
  await withFetch(
    async (url) => {
      if (String(url).includes('identitytoolkit.googleapis.com')) return {};
      throw new TypeError('blocked');
    },
    async () => {
      assert.equal(await diag.diagnoseSignInNetwork(), 'reachable');
    }
  );
});

test('两个通用探测有一个成功就视为有外网', async () => {
  const calls = [];
  await withFetch(
    async (url) => {
      calls.push(String(url));
      if (String(url).includes('apple.com')) return {};
      if (String(url).includes('baidu.com')) throw new TypeError('blocked');
      throw new TypeError('blocked');
    },
    async () => {
      assert.equal(await diag.diagnoseSignInNetwork(), 'blocked');
      assert.equal(calls.length, 3);
    }
  );
});
