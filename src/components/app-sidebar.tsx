"use client";
import {
  AlarmClock,
  Settings,
  Info,
  Droplets,
  MonitorSmartphone,
  Sparkles,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ChartNoAxesCombined } from "lucide-react";
import { DatabaseBackup } from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { SidebarAccount } from "@/components/sidebar-account";
import { usePlatform } from "@/hooks/use-platform";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useUpdate } from "@/components/update-provider";
import { UpdateDot } from "@/components/ui/update-dot";

/**
 * 「账户与 Pro」入口，四种包都显示。
 *
 * 之前只在免费桌面版出现，理由是「Pro 版没有可买的东西」。但 Pro 桌面包
 * 同样需要一个地方查看权益状态、重新检查、换账号——把它藏掉之后，用户
 * 只能从「数据与备份」页里那条状态行绕进去，等于没有导航。
 */
const proEntries: Array<{
  titleKey: MessageKey;
  url: string;
  icon: typeof Settings;
  entry?: string;
}> = [
  {
    titleKey: "settings.nav.pro",
    url: "/setting/pro/",
    icon: Sparkles,
    entry: "sidebar_nav",
  },
];

const items: Array<{
  titleKey: MessageKey;
  url: string;
  icon: typeof Settings;
  entry?: string;
}> = [
  {
    titleKey: "settings.nav.general",
    url: "/setting/",
    icon: Settings,
  },
  {
    titleKey: "settings.nav.reminder",
    url: "/setting/reminder/",
    icon: AlarmClock,
  },
  // 跨端接力提醒是主打功能，入口必须一键可达。
  // /setting/sync 是独立页面，只留这一个导航入口，数据页不再重复挂。
  {
    titleKey: "settings.nav.sync",
    url: "/setting/sync/",
    icon: MonitorSmartphone,
  },
  // 记录 / 统计 / 备份是同一份数据的三种视图，必须连续排列，
  // 不能被「多端同步」「账户与 Pro」隔开。
  {
    titleKey: "settings.nav.history",
    url: "/setting/history/",
    icon: Droplets,
  },
  {
    titleKey: "settings.nav.statistics",
    url: "/setting/statistics/",
    icon: ChartNoAxesCombined,
  },
  {
    titleKey: "settings.nav.data",
    url: "/setting/data/",
    icon: DatabaseBackup,
  },
  // Pro 入口紧贴底部账号区，语义上相邻；「关于」收尾并承载更新红点。
  ...proEntries,
  {
    titleKey: "settings.nav.about",
    url: "/setting/about/",
    icon: Info,
  },
];

export function AppSidebar() {
  const { isMacOS } = usePlatform();
  // 服务端渲染拿不到宿主平台，首帧只能按「非 macOS」出 HTML；挂载后再补上
  // 顶部拖拽条的留白。直接按 isMacOS 渲染会让 class 与 SSR 对不上。
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dragInset = mounted && isMacOS;
  const { t } = useI18n();
  const { available, seen } = useUpdate();

  const pathname = usePathname();
  // 「关于」是桌面端唯一的更新入口，红点挂在它上面；进过关于页就灭。
  const showUpdateDot = available && !seen;

  return (
    <Sidebar
      collapsible="none"
      className={`border-r border-sidebar-border ${dragInset ? "pt-8" : "pt-6"}`}
    >
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => {
                const active = pathname === item.url;
                return (
                  <SidebarMenuItem key={item.url}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      aria-current={active ? "page" : undefined}
                    >
                      {/* macOS WKWebView 长按链接会进入拖拽，能把 tauri:// 内部地址
                          拖出去（Finder 里落成 .webloc）。菜单项只做导航，禁止拖拽。 */}
                      <Link
                        href={item.entry ? `${item.url}?from=${item.entry}` : item.url}
                        className="relative [-webkit-user-drag:none]"
                        draggable={false}
                        onDragStart={(event) => event.preventDefault()}
                      >
                        <item.icon />
                        <span>{t(item.titleKey)}</span>
                        {item.url === "/setting/about/" && showUpdateDot && (
                          <UpdateDot className="right-2 top-1/2 -translate-y-1/2" />
                        )}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      {/* 账号是全局状态（Pro 按 uid 解锁、云备份、多端同步都依赖它），
          所以固定在底部常驻，不塞进任何一页里。 */}
      <SidebarFooter>
        <SidebarAccount />
      </SidebarFooter>
    </Sidebar>
  );
}
