"use client";

/**
 * 账号头像：有 Google/Apple 头像就用图片，加载失败或没有头像时
 * 回退到首字母占位圆。颜色口径与各调用点的原占位样式保持一致。
 */
import { useState } from "react";
import { accountInitial } from "@/lib/account-display";
import { cn } from "@/lib/utils";

export function AccountAvatar({
  account,
  className,
}: {
  account: {
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
  } | null;
  /** 外形与字号：调用点按自身布局传入，如 "h-7 w-7 text-[11px]"。 */
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const photo = account?.photoURL;
  const showPhoto = Boolean(photo) && !broken;

  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 font-medium text-primary",
        className
      )}
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element -- 静态导出 + 任意远端头像，不值得为它配 next/image 域名白名单
        <img
          src={photo ?? ""}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        accountInitial(account)
      )}
    </span>
  );
}
