/**
 * 付费功能接缝（公开仓 stub）。
 *
 * 公开仓只保留这个文件，导出空实现；私有 pro 仓替换本文件并在构建时设置
 * `NEXT_PUBLIC_EDITION=pro`。所有付费 UI 都必须从这里挂载，避免公开代码里
 * 出现付费实现，也避免两边改同一批组件造成同步冲突。
 *
 * 硬性约束：公开仓中 `src/pro/` 下只允许存在本文件，其余付费文件一律放私有仓。
 */
import type { ComponentType } from "react";

export interface ProModule {
  /** 「我 / 设置」页里的付费功能入口；免费版为 null。 */
  readonly SettingsSection: ComponentType | null;
}

/** 免费版实现：不渲染任何付费内容。 */
export const proModule: ProModule = {
  SettingsSection: null,
};
