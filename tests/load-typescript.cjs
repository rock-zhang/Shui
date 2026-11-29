const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const cache = new Map();
/**
 * 加载 TS 模块供单测使用。
 *
 * `stubs` 用于替换外部依赖（`@tauri-apps/api/*`）与需要隔离的同项目模块，
 * 键名必须与源码里的 import 说明符完全一致（相对路径写作 `./analytics`）。
 */
module.exports = function loadModule(filename, stubs = {}) {
  filename = path.resolve(filename);
  // 带桩加载每次都新建实例：桩里通常持有该用例的调用记录与状态，
  // 命中缓存会把后续用例的调用写到第一个用例的数组里。
  const stubbed = Object.keys(stubs).length > 0;
  if (!stubbed && cache.has(filename)) return cache.get(filename);
  const api = {};
  if (!stubbed) cache.set(filename, api);
  const code = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
  }).outputText;
  new Function('exports', 'require', code)(api, id => {
    if (Object.prototype.hasOwnProperty.call(stubs, id)) return stubs[id];
    if (!id.startsWith('.')) throw new Error(`Unsupported test import: ${id}`);
    return loadModule(path.resolve(path.dirname(filename), `${id}.ts`), stubs);
  });
  return api;
};
