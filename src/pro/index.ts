/**
 * 付费功能接缝（公开仓 stub）。
 *
 * 公开仓只保留这个文件，导出空实现；私有 pro 仓替换本文件并在构建时设置
 * `NEXT_PUBLIC_EDITION=pro`。所有付费 UI 都必须从这里挂载，避免公开代码里
 * 出现付费实现，也避免两边改同一批组件造成同步冲突。
 *
 * 硬性约束：本仓 `src/pro/` 下只允许存在本文件，其余付费文件一律不得进入本仓。
 */
import dynamic from "next/dynamic";
import type { ProModule } from "@/lib/pro-contract";

/**
 * 免费版挂载的「今日同步」卡片。
 *
 * 这不是付费实现：只同步今天的进度，历史合并、配置同步、提醒接管都由
 * 私有仓的 Pro 模块提供。Firebase 在卡片或 restore 真正需要时才加载。
 */
const SyncCard = dynamic(
  () => import("@/cross-device/card").then((module) => module.CrossDeviceCard),
  { ssr: false }
);

export const proModule: ProModule = {
  SyncCard,

  async restoreSync(role) {
    const { restoreCrossDevice } = await import("@/cross-device");
    await restoreCrossDevice(role);
  },

  subscribe() {
    return () => {};
  },

  nowMs() {
    return Date.now();
  },
};
