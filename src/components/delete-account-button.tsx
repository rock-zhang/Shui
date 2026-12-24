"use client";

/**
 * 永久删除账号按钮（自包含确认弹窗）。
 *
 * Apple App Review 5.1.1(v)：支持建号的 App 必须在 App 内提供删除账号的
 * 入口，且要足够醒目、不能被藏在帮助文档里。移动端把它放在「我的 → 数据备份」
 * 底部（两跳内可达、与云端数据同处），桌面端仍在账号侧栏；都不与退出登录
 * 并排，避免首屏出现破坏性操作。
 *
 * 删除是不可逆的破坏性操作，确认弹窗比退出登录更严格：
 *  - 三条后果说明（数据 / 本机保留项 / 不可撤销）；
 *  - 必须勾选「我理解此操作不可撤销」才能启用删除按钮；
 *  - 提交中禁止关闭，避免留下无主的进行中操作。
 *
 * 错误就地展示：requires-recent-login 时提示重新登录后再删（Firebase 的
 * 近期登录校验），其余走共享的 cloudErrorKey 映射。
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useCloudAccount } from "@/hooks/use-cloud-account";
import { usePlatform } from "@/hooks/use-platform";
import { cloudErrorKey } from "@/lib/cloud/error";

export function DeleteAccountButton({
  variant = "link",
  className,
}: {
  variant?: "link" | "ghost" | "outline";
  className?: string;
}) {
  const { t } = useI18n();
  const { account, deleteAccount, busy } = useCloudAccount();
  const { isMobile } = usePlatform();
  // 桌面端走 Web 授权、删号时不再重新拉起 Apple 面板，因此提示只对移动端
  // 的 Apple 账号展示；桌面上该提示会与真实行为不符。
  const showAppleNote = isMobile && Boolean(account?.providerIds?.includes("apple.com"));
  const [open, setOpen] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const disabled = busy || submitting || !acknowledged;
  const close = () => {
    if (!submitting) {
      setOpen(false);
      setAcknowledged(false);
      setErrorKey(null);
    }
  };
  useBackToClose(open, close);

  // 匿名身份没有可删的账号，入口一律不渲染（调用方不必再各自判断）。
  if (!account || account.anonymous) return null;

  async function confirm() {
    setSubmitting(true);
    setErrorKey(null);
    try {
      await deleteAccount();
      setOpen(false);
      setAcknowledged(false);
    } catch (failure) {
      setErrorKey(cloudErrorKey(failure));
    } finally {
      setSubmitting(false);
    }
  }

  const touchClass = isMobile ? "min-h-11" : undefined;

  return (
    <>
      <Button
        variant={variant}
        size="sm"
        className={className}
        disabled={busy}
        onClick={() => setOpen(true)}
      >
        {t("account.delete.button")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!submitting) {
            setOpen(next);
            if (!next) {
              setAcknowledged(false);
              setErrorKey(null);
            }
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("account.delete.title")}</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 leading-6">
                <p>{t("account.delete.body1")}</p>
                <p>{t("account.delete.body2")}</p>
                <p className="font-medium text-foreground">
                  {t("account.delete.body3")}
                </p>
                {showAppleNote && (
                  <p className="text-xs leading-5 text-muted-foreground">
                    {t("account.delete.appleNote")}
                  </p>
                )}
              </div>
            </DialogDescription>
          </DialogHeader>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm leading-5">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 accent-destructive"
              checked={acknowledged}
              disabled={submitting}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />
            <span>{t("account.delete.desc")}</span>
          </label>

          {errorKey && (
            <p role="alert" className="text-xs leading-5 text-destructive">
              {t(errorKey)}
            </p>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              className={touchClass}
              disabled={submitting}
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
                t("account.delete.confirm")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
