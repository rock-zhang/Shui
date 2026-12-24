"use client";

import { useEffect } from "react";
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";
import { readStoreMap } from "@/lib/store-map";
import { planConfigStoreRepair } from "@/lib/config-store-repair";

/**
 * 启动时修复被旧版 Pro 同步层写坏的 config_store.json。
 *
 * 挂在根布局（`src/app/layout.tsx`）上：桌面端走 `/setting/*`、移动端走 `/`，
 * 两边都经过根布局，所以一处挂载两端都覆盖。手机端的 store 只能靠 App 自己修，
 * 桌面端也不能让用户手动删配置文件。
 *
 * 修复内容见 `src/lib/config-store-repair.ts` 的说明：删数字键、
 * 补回被抹掉的 alert/general 字段。
 */
export function ConfigStoreRepair() {
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const store = await load(STORE_NAME.config, { autoSave: false });
        // 必须用 entries()：plugin-store 的 values() 只返回值、不带键名。
        const values = await readStoreMap(store);
        const plan = planConfigStoreRepair(values);
        // 干净的 store 不写盘：多余的 save 会触发 store://change，
        // 连带触发一次没必要的配置上传。
        if (!plan.changed || cancelled) return;
        for (const key of plan.removedKeys) {
          await store.delete(key);
        }
        if (plan.restoredAlert.length > 0) {
          await store.set("alert", plan.store.alert);
        }
        if (plan.restoredGeneral.length > 0) {
          await store.set("general", plan.store.general);
        }
        await store.save();
      } catch (error) {
        // 修复失败不该挡住启动：store 本来就能用，坏也只是数值回落默认。
        console.error("修复提醒配置存储失败", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
