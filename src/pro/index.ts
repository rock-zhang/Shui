/**
 * 付费功能接缝（公开仓 stub）。
 *
 * 公开仓只保留这个文件，导出空实现；私有 pro 仓替换本文件并在构建时设置
 * `NEXT_PUBLIC_EDITION=pro`。所有付费 UI 都必须从这里挂载，避免公开代码里
 * 出现付费实现，也避免两边改同一批组件造成同步冲突。
 *
 * 硬性约束：本仓 `src/pro/` 下只允许存在本文件，其余付费文件一律不得进入本仓。
 */
import type { ProModule } from "@/lib/pro-contract";

/** 免费版实现：不渲染同步卡片，也不产生任何同步网络请求。 */
export const proModule: ProModule = {
  SyncCard: null,

  async restoreSync() {
    // 免费版没有同步实现。
  },

  subscribe() {
    return () => {};
  },

  nowMs() {
    return Date.now();
  },
};
