import { cn } from "@/lib/utils";

/**
 * 设置页内的分组标题。桌面端设置项多，平铺同等权重的卡片会让用户
 * 每次都要从头扫；按用途分区后每组只留少数几项。
 */
export function SectionHeading({
  children,
  first,
  className,
}: {
  children: React.ReactNode;
  first?: boolean;
  className?: string;
}) {
  return (
    <h4
      className={cn(
        "mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase",
        !first && "mt-7",
        className
      )}
    >
      {children}
    </h4>
  );
}
