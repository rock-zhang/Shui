"use client";
import {
  AlarmClock,
  Settings,
  Info,
  Droplets,
  Sparkles,
} from "lucide-react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ChartNoAxesCombined } from "lucide-react";
import { cn } from "@/lib/utils";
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
import { isProEdition } from "@/lib/edition";
import { useUpdate } from "@/components/update-provider";
import { UpdateDot } from "@/components/ui/update-dot";

/**
 * 免费桌面版没有同步实现，这里放「升级 Pro」入口。
 *
 * Pro 版不再单列「同步」：多端同步和云备份同属「账号与同步」，
 * 统一从「数据与备份」页进。同一个功能在 nav 和页面里各占一个入口，
 * 用户会以为是两件事（这也是把云备份从「备份与导入」拆出来的同一条理由）。
 */
const proEntries: Array<{ titleKey: MessageKey; url: string; icon: typeof Settings }> =
  isProEdition
    ? []
    : [
        {
          titleKey: "settings.nav.pro",
          url: "/setting/pro/",
          icon: Sparkles,
        },
      ];

const items: Array<{ titleKey: MessageKey; url: string; icon: typeof Settings }> = [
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
  {
    titleKey: "settings.nav.history",
    url: "/setting/history/",
    icon: Droplets,
  },
  ...proEntries,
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
  {
    titleKey: "settings.nav.about",
    url: "/setting/about/",
    icon: Info,
  },
];

export function AppSidebar() {
  const { isMacOS } = usePlatform();
  const { t } = useI18n();
  const { available, seen } = useUpdate();

  const pathname = usePathname();
  // 「关于」是桌面端唯一的更新入口，红点挂在它上面；进过关于页就灭。
  const showUpdateDot = available && !seen;

  return (
    <Sidebar collapsible="none" className={`${isMacOS ? "pt-8" : "pt-0"}`}>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton
                    asChild
                    className={cn(
                      pathname === item.url &&
                        "bg-accent text-accent-foreground"
                    )}
                  >
                    <Link href={item.url} className="relative">
                      <item.icon />
                      <span>{t(item.titleKey)}</span>
                      {item.url === "/setting/about/" && showUpdateDot && (
                        <UpdateDot className="right-2 top-1/2 -translate-y-1/2" />
                      )}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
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
