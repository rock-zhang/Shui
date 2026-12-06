"use client";

import { useEffect, useRef, useState } from "react";
import { Cloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useCloudAccount } from "@/hooks/use-cloud-account";
import {
  deleteCloudBackup,
  readCloudBackupState,
  restoreCloudBackup,
  uploadCloudBackup,
  type CloudBackupState,
} from "@/lib/cloud/backup";
import {
  markCloudBackupDone,
  readCloudBackupEnabled,
  readCloudBackupLastAt,
  setCloudBackupEnabled,
  startCloudAutoBackup,
} from "@/lib/cloud/auto-backup";

type Notice = { key: MessageKey; params?: Record<string, string | number> };
type PendingAction = "restore" | "delete" | "signOut";

function cloudErrorKey(error: unknown): MessageKey {
  const message = error instanceof Error ? error.message : "";
  if (message === "cloud_backup_empty") return "settings.data.cloud.empty";
  if (message === "cloud_backup_too_large") return "settings.data.cloud.tooLarge";
  if (message === "cloud_backup_missing") return "settings.data.cloud.noCloud";
  if (message === "cloud_account_required") return "settings.data.cloud.needAccount";
  if (message === "email_required") return "settings.data.cloud.error.emailLink";
  if (message.startsWith("google_")) return "settings.data.cloud.error.google";

  const code =
    error && typeof error === "object"
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  switch (code) {
    case "auth/email-already-in-use":
    case "auth/credential-already-in-use":
      return "settings.data.cloud.error.emailInUse";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "settings.data.cloud.error.invalidCredentials";
    case "auth/weak-password":
      return "settings.data.cloud.error.weakPassword";
    case "auth/invalid-email":
      return "settings.data.cloud.error.invalidEmail";
    case "auth/invalid-action-code":
    case "auth/expired-action-code":
      return "settings.data.cloud.error.emailLink";
    case "auth/network-request-failed":
      return "settings.data.cloud.error.network";
    case "auth/requires-recent-login":
      return "settings.data.cloud.error.recentLogin";
    default:
      return "settings.data.cloud.error.generic";
  }
}

/** 诊断用：把 Firestore 的真实错误码拼成一行短文本。 */
function describeFailure(error: unknown, scope: string): string {
  const code =
    error && typeof error === "object"
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  return `${scope}:${code || "-"} ${message}`.slice(0, 180);
}

export function CloudBackupCard({  variant = "desktop",
}: {
  /** 移动端用卡片级圆角与触摸高度，和「我的」页其它卡片保持一致。 */
  variant?: "desktop" | "mobile";
} = {}) {
  const { t, locale } = useI18n();
  const isMobile = variant === "mobile";
  const locked = useRef(false);
  // 账号状态与侧边栏、Pro 页共用同一份 store：这里登录，侧边栏立刻显示邮箱；
  // 侧边栏登录中，这里的按钮也一起置灰，避免重复拉起授权窗口。
  const accountApi = useCloudAccount();
  const account = accountApi.account;
  const [working, setWorking] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [lastAt, setLastAt] = useState(0);
  const [cloud, setCloud] = useState<CloudBackupState | null>(null);
  const [cloudLoaded, setCloudLoaded] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  /** 诊断用：云端操作的真实错误码。排查完可移除。 */
  const [opDetail, setOpDetail] = useState<string | null>(null);

  // 云端操作的忙碌态 + 登录忙碌态，两者任一为真都该禁用按钮。
  const busy = working || accountApi.busy;

  // 恢复 / 删除 / 退出登录都是确认类操作，统一走弹窗。Dialog 被 Portal 到
  // body 外，系统返回键不会走 Radix 的 Esc 处理，会直接退出 WebView，
  // 这里显式接管：返回键只关弹窗。
  useBackToClose(pending !== null, () => {
    if (!busy) setPending(null);
  });

  /** 确认弹窗的文案：标题沿用动作名，描述用对应的确认句。 */
  const pendingCopy =
    pending === "restore"
      ? {
          title: "settings.data.cloud.restore" as MessageKey,
          description: "settings.data.cloud.restoreConfirm" as MessageKey,
        }
      : pending === "delete"
        ? {
            title: "settings.data.cloud.delete" as MessageKey,
            description: "settings.data.cloud.deleteConfirm" as MessageKey,
          }
        : pending === "signOut"
          ? {
              title: "settings.data.cloud.signOut" as MessageKey,
              description: "settings.data.cloud.signOutConfirm" as MessageKey,
            }
          : null;

  useEffect(() => {
    if (!account) {
      setCloud(null);
      setCloudLoaded(false);
      setEnabled(false);
      setLastAt(0);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const [enabledValue, last, state] = await Promise.all([
          readCloudBackupEnabled(),
          readCloudBackupLastAt(),
          readCloudBackupState(),
        ]);
        if (cancelled) return;
        setEnabled(enabledValue);
        setLastAt(last);
        setCloud(state);
        setCloudLoaded(true);
      } catch (failure) {
        if (!cancelled) {
          setCloudLoaded(true);
          setOpDetail(describeFailure(failure, "read"));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [account]);

  async function run(operation: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setWorking(true);
    setErrorKey(null);
    setNotice(null);
    setPending(null);
    try {
      await operation();
    } catch (failure) {
      setErrorKey(cloudErrorKey(failure));
      setOpDetail(describeFailure(failure, "op"));
    } finally {
      locked.current = false;
      setWorking(false);
    }
  }

  const toggleAuto = async (next: boolean) => {
    setEnabled(next);
    try {
      await setCloudBackupEnabled(next);
      if (next) startCloudAutoBackup();
    } catch {
      setEnabled(!next);
      setErrorKey("settings.data.cloud.error.generic");
    }
  };

  const backupNow = () =>
    run(async () => {
      const result = await uploadCloudBackup();
      setLastAt(result.updatedAt);
      setCloud(result);
      setCloudLoaded(true);
      await markCloudBackupDone(result.updatedAt);
      setNotice({ key: "settings.data.cloud.backedUp" });
    });

  const restore = () =>
    run(async () => {
      const receipt = await restoreCloudBackup();
      const state = await readCloudBackupState().catch(() => null);
      if (state) {
        setCloud(state);
        setLastAt(state.updatedAt);
      }
      if (
        receipt.importedDays === 0 &&
        receipt.reminderDays === 0 &&
        receipt.configKeys === 0
      ) {
        setNotice({ key: "settings.data.cloud.restoreNoChange" });
      } else {
        setNotice({
          key: "settings.data.cloud.restoreDone",
          params: { days: receipt.importedDays },
        });
      }
    });

  const remove = () =>
    run(async () => {
      await deleteCloudBackup();
      setCloud(null);
      setCloudLoaded(true);
      setNotice({ key: "settings.data.cloud.deleted" });
    });

  // 退出后身份变空，上面那段 effect 会清掉 enabled / lastAt / cloud，
  // 所以这里只需要发起退出，不用重复清理状态。
  const signOut = () => run(() => accountApi.signOut());

  const runPending = () => {
    if (pending === "restore") void restore();
    else if (pending === "delete") void remove();
    else if (pending === "signOut") void signOut();
  };

  const sectionClass = isMobile
    ? "mb-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
    : "rounded-lg border p-4";

  // 没配 Firebase 的构建（自建 FOSS 包）不该把整块内容吞掉：
  // 用户至少要知道「云端备份为什么不可用」，本地备份仍可继续使用。
  if (!accountApi.configured) {
    return (
      <section className={sectionClass}>
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium">
          <Cloud className="h-4 w-4" />
          {t("settings.data.cloud.title")}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          {t("settings.data.cloud.unavailable")}
        </p>
      </section>
    );
  }

  // 身份恢复中先给一个占位，避免整块内容突然出现/消失。
  if (!accountApi.ready) {
    return (
      <section className={sectionClass}>
        <p className="text-xs leading-5 text-muted-foreground">
          {t("settings.data.cloud.working")}
        </p>
      </section>
    );
  }

  // 登录失败的错误来自共享 store（侧边栏登录失败也会在这里显示），
  // 卡片自己的云端操作错误优先级更高。
  const failureKey: MessageKey | null =
    errorKey ?? (accountApi.failed ? "settings.data.cloud.error.google" : null);

  return (
    <section className={sectionClass}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium">
        <Cloud className="h-4 w-4" />
        {t("settings.data.cloud.title")}
        {/* 云备份后续会归入 Pro，先把预期写明，避免以后突然收费。 */}
        <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium leading-4 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300">
          {t("settings.data.cloud.limitedFree")}
        </span>
      </div>
      <p className="mb-3 text-xs leading-5 text-muted-foreground">
        {t("settings.data.cloud.description")}
      </p>

      {!account ? (
        <>
          <p className="mb-3 text-xs leading-5 text-muted-foreground">
            {t("settings.data.cloud.anonymous")}
          </p>

          {accountApi.googleChecked && !accountApi.googleAvailable && (
            <p className="text-xs leading-5 text-muted-foreground">
              {t("account.unavailable")}
            </p>
          )}

          {accountApi.googleAvailable && (
            <Button
              size="sm"
              className={isMobile ? "min-h-10 w-full" : "w-full"}
              disabled={busy}
              onClick={() => void accountApi.signIn()}
            >
              {busy
                ? t("settings.data.cloud.working")
                : t("settings.data.cloud.continueWithGoogle")}
            </Button>
          )}
        </>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 p-3">
            <p className="break-all text-sm">
              {t("settings.data.cloud.signedInAs", { email: account.email ?? "" })}
            </p>
            <span className="text-xs text-muted-foreground">
              {lastAt
                ? t("settings.data.cloud.lastBackup", {
                    date: new Date(lastAt).toLocaleString(locale),
                  })
                : t("settings.data.cloud.never")}
            </span>
          </div>

          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm">{t("settings.data.cloud.autoBackup")}</p>
              <p className="text-xs text-muted-foreground">
                {t("settings.data.cloud.autoBackupHint")}
              </p>
            </div>
            <Switch
              checked={enabled}
              disabled={busy}
              onCheckedChange={(next) => void toggleAuto(next)}
            />
          </div>

          <div className="mb-3 rounded-md bg-muted/50 p-3 text-xs leading-5 text-muted-foreground">
            {cloud ? (
              <>
                <p>
                  {t("settings.data.cloud.summary", {
                    days: cloud.summary.days,
                    entries: cloud.summary.entries,
                    amount: cloud.summary.amount,
                  })}
                </p>
                <p>
                  {t("settings.data.cloud.summaryExtra", {
                    reminderDays: cloud.summary.reminderDays,
                    configKeys: cloud.summary.configKeys,
                  })}
                </p>
              </>
            ) : (
              <p>
                {cloudLoaded
                  ? t("settings.data.cloud.noCloud")
                  : t("settings.data.cloud.working")}
              </p>
            )}
          </div>

          {/* 移动端按层级排：主操作整宽，「恢复 / 删除」两列，退出登录单独一行。
              旧版四个按钮 flex-wrap 挤在一起，长短不一、换行随机，很难看。 */}
          <div className={isMobile ? "space-y-2" : "flex flex-wrap gap-2"}>
            <Button
              size="sm"
              className={isMobile ? "min-h-11 w-full" : undefined}
              disabled={busy}
              onClick={backupNow}
            >
              {busy
                ? t("settings.data.cloud.working")
                : t("settings.data.cloud.backupNow")}
            </Button>
            <div className={isMobile ? "grid grid-cols-2 gap-2" : "contents"}>
              <Button
                size="sm"
                variant="outline"
                className={
                  isMobile
                    ? "h-auto min-h-10 whitespace-normal px-2 py-2 text-center leading-tight"
                    : undefined
                }
                disabled={busy || !cloud || cloud.summary.days === 0}
                onClick={() => setPending("restore")}
              >
                {t("settings.data.cloud.restore")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className={
                  isMobile
                    ? "h-auto min-h-10 whitespace-normal px-2 py-2 text-center leading-tight"
                    : undefined
                }
                disabled={busy || !cloud}
                onClick={() => setPending("delete")}
              >
                {t("settings.data.cloud.delete")}
              </Button>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className={isMobile ? "min-h-10 w-full text-muted-foreground" : undefined}
              disabled={busy}
              onClick={() => setPending("signOut")}
            >
              {t("settings.data.cloud.signOut")}
            </Button>
          </div>
        </>
      )}

      {/* 确认类操作统一用弹窗：遮罩、焦点隔离与系统返回键都好处理，
          也避免内联确认条把卡片撑高、和下面的统计信息混在一起。 */}
      <Dialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!busy && !open) setPending(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pendingCopy && t(pendingCopy.title)}</DialogTitle>
            <DialogDescription>
              {pendingCopy && t(pendingCopy.description)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              className={isMobile ? "min-h-11" : undefined}
              disabled={busy}
              onClick={() => setPending(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant={pending === "restore" ? "default" : "destructive"}
              className={isMobile ? "min-h-11" : undefined}
              disabled={busy}
              onClick={runPending}
            >
              {busy
                ? t("settings.data.cloud.working")
                : pendingCopy && t(pendingCopy.title)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {notice && (
        <p role="status" className="mt-3 text-sm leading-5">
          {t(notice.key, notice.params)}
        </p>
      )}
      {failureKey && (
        <p role="alert" className="mt-3 text-sm leading-5 text-destructive">
          {t(failureKey)}
        </p>
      )}
      {/* 诊断信息：Firebase 的 error code + id_token 的 aud。排查完可移除。 */}
      {failureKey && (accountApi.errorDetail || opDetail) && (
        <p className="mt-1 break-all font-mono text-[10px] leading-4 text-muted-foreground">
          {accountApi.errorDetail ?? opDetail}
        </p>
      )}
    </section>
  );
}
