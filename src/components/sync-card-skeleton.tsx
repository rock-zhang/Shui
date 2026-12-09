/**
 * 同步卡片的占位骨架。
 *
 * 同步卡片要等三件异步的事：入口 chunk 下载、内部卡片 chunk 下载、Pro 权益
 * 首读。缺一个就直接 return null 的话，子页内容区会空一块，看起来像「功能
 * 没了」。这里用固定高度的骨架把位置占住，内容就位后再替换，布局不跳。
 */
import { Skeleton } from "@/components/ui/skeleton";

export function SyncCardSkeleton() {
  return (
    <div className="rounded-xl border bg-card p-4">
      <Skeleton className="h-3 w-3/5" />
      <Skeleton className="mt-2 h-3 w-4/5" />
      <div className="mt-3 flex flex-col gap-2">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    </div>
  );
}
