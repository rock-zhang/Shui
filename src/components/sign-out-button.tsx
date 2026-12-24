"use client";

/**
 * 退出登录按钮（自包含确认弹窗）。
 *
 * 退出是账户级操作，入口分散在移动端身份卡、桌面备份页等多处。抽成共享
 * 组件：确认文案、忙碌态、错误映射全部统一，避免各处各写一套导致「同一
 * 个退出在 A 处有确认、B 处直接退」的漂移。
 *
 * 失败错误就地显示在弹窗里（不依赖父组件的错误展示位），保证无论放在哪
 * 都能给用户反馈。
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { Spinner } from "@/components/ui/spinner";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useCloudAccount } from "@/hooks/use-cloud-account";
import { usePlatform } from "@/hooks/use-platform";
import { cloudErrorKey } from "@/lib/cloud/error";

type ButtonVariant =
  | "default"
  | "destructive"
  | "outline"
  | "secondary"
  | "ghost"
  | "link";
type ButtonSize = "default" | "sm" | "lg" | "icon";

export function SignOutButton({
  variant = "ghost",
  size = "sm",
  className,
  label,
  disabled: disabledProp,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  /** 触发按钮文案，默认「退出登录」。 */
  label?: MessageKey;
  /** 外部额外禁用（如父组件正在进行其他操作时）。 */
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const { signOut, busy } = useCloudAccount();
  const { isMobile } = usePlatform();
  const [open, setOpen] = useState(false);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const disabled = busy || submitting || Boolean(disabledProp);
  // 提交中不允许关弹窗：避免用户连点返回/Esc 留下一个无主的进行中操作。
  const close = () => {
    if (!submitting) setOpen(false);
  };
  useBackToClose(open, close);

  async function confirm() {
    setSubmitting(true);
    setErrorKey(null);
    try {
      await signOut();
      setOpen(false);
    } catch (failure) {
      setErrorKey(cloudErrorKey(failure));
    } finally {
      setSubmitting(false);
    }
  }

  // 移动端弹窗按钮加大触摸高度，和备份卡保持一致。
  const touchClass = isMobile ? "min-h-11" : undefined;

  return (
    <>
      <Button
        variant={variant}
        size={size}
        className={className}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {t(label ?? "settings.data.cloud.signOut")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!submitting) setOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.data.cloud.signOut")}</DialogTitle>
            <DialogDescription>
              {t("settings.data.cloud.signOutConfirm")}
            </DialogDescription>
          </DialogHeader>
          {errorKey && (
            <p role="alert" className="text-xs leading-5 text-destructive">
              {t(errorKey)}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              className={touchClass}
              disabled={disabled}
              onClick={close}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              className={touchClass}
              disabled={disabled}
              onClick={() => void confirm()}
            >
              {submitting ? (
                <>
                  <Spinner />
                  {t("settings.data.cloud.working")}
                </>
              ) : (
                t("settings.data.cloud.signOut")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
