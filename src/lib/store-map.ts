/**
 * 按键读取 plugin-store。
 *
 * plugin-store 的 `values()` 只返回**值**，不带键名（Rust 侧是 `Vec<JsonValue>`），
 * 拿它当 `Record<string, unknown>` 用，`store.alert` 之类的键永远取不到。
 * 要按键取值必须用 `entries()`（Rust 侧是 `Vec<(String, JsonValue)>`）。
 *
 * 这条坑踩过一次：Pro 同步层把 `values()` 当 map 用，导致
 * 共享配置恒为空对象，回写时还把 store 的值复制成 "0"/"1"/… 数字键。
 * 见 `src/lib/config-store-repair.ts` 的说明。
 */

/** plugin-store 中「按键读取」所需的最小接口。 */
export interface KeyedStore {
  entries<T>(): Promise<Array<[string, T]>>;
}

/**
 * 把 store 的键值对收成普通对象。
 *
 * 刻意不提供 `values()` 版本：`values()` 的返回值没有键，
 * 任何「按名字取字段」的用法都是错的，不如让它编译不过。
 */
export async function readStoreMap(
  store: KeyedStore
): Promise<Record<string, unknown>> {
  const entries = await store.entries<unknown>();
  const map: Record<string, unknown> = {};
  for (const [key, value] of entries) {
    map[key] = value;
  }
  return map;
}
