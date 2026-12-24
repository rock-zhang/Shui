"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CloudUpload,
  FolderOpen,
  KeyRound,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { haptic } from "@/lib/haptics";
import { track } from "@/lib/analytics";
import {
  confirmDrinkImport,
  formatBackupDate,
  type ImportPreview,
} from "@/lib/data-backup";
import {
  disableAutoBackup,
  enableAutoBackup,
  getAutoBackupStatus,
  listAutoBackups,
  pickAutoBackupFolder,
  previewAutoBackup,
  runAutoBackup,
  type AutoBackupFile,
  type AutoBackupStatus,
} from "@/lib/auto-backup";

const MIN_PASSPHRASE = 8;

/** 按字符数而不是 UTF-16 单元计数，和 Rust / Kotlin 的口径保持一致。 */
const passphraseLength = (value: string) => [...value].length;

function errorMessage(error: unknown, t: (key: MessageKey) => string): string {
  const code =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";
  if (code.includes("wrong_passphrase")) return t("autoBackup.restore.wrongPassphrase");
  if (code.includes("passphrase_too_short") || code.includes("auto_backup_passphrase_short")) {
    return t("autoBackup.passphrase.tooShort");
  }
  if (code.includes("passphrase_mismatch")) return t("autoBackup.passphrase.mismatch");
  if (
    code.includes("folder_") ||
    code.includes("backup_write_failed") ||
    code.includes("backup_unreadable")
  ) {
    return t("autoBackup.folderUnavailable");
  }
  return t("settings.data.error");
}

/** `shui-auto-20261130-101500.shui` → `2026-11-30 10:15`。 */
function backupLabel(name: string): string {
  const match = /^shui-auto-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\d{2}\.shui$/.exec(name);
  return match
    ? `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}`
    : name;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type View = "idle" | "enable" | "restore" | "preview";

export function AutoBackupCard({ onImported }: { onImported?: () => void }) {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<AutoBackupStatus | null>(null);
  const [view, setView] = useState<View>("idle");
  const [passphrase, setPassphrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [files, setFiles] = useState<AutoBackupFile[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  /** 关闭自动备份是破坏性操作（加密口令与备份记录会一并清掉），走弹窗确认。 */
  const [disableOpen, setDisableOpen] = useState(false);

  // Dialog 被 Portal 到 body 外，系统返回键不会走 Radix 的 Esc 处理，
  // 会直接退出 WebView；这里显式接管，返回键只关弹窗。
  useBackToClose(disableOpen, () => {
    if (!busy) setDisableOpen(false);
  });

  const refresh = useCallback(async () => {
    try {
      setStatus(await getAutoBackupStatus());
    } catch {
      // 插件未就绪时保持上一次状态，不影响其它设置。
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 自动备份在回前台时由外层触发；这里同步刷新卡片上的「上次备份」时间。
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  function reset() {
    setView("idle");
    setPassphrase("");
    setConfirmation("");
    setFiles(null);
    setSelected(null);
    setPreview(null);
    setError("");
  }

  async function run(
    action: "enable" | "backup_now" | "change_folder" | "disable" | "restore_preview" | "restore_confirm" | "restore_open",
    operation: () => Promise<void>
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
      track("auto_backup_action", { action, result: "success" });
    } catch (failure) {
      track("auto_backup_action", { action, result: "failed" });
      setError(errorMessage(failure, t));
    } finally {
      setBusy(false);
    }
  }

  const enable = () =>
    run("enable", async () => {
      if (passphraseLength(passphrase) < MIN_PASSPHRASE) {
        throw "passphrase_too_short";
      }
      if (passphrase !== confirmation) {
        throw "passphrase_mismatch";
      }
      const next = await enableAutoBackup(passphrase);
      setStatus(next);
      reset();
      // 新用户还没有记录时不会生成文件，此时只显示「已开启」，不谎报已备份。
      if (next.lastBackupAt) {
        haptic("success");
        setNotice(t("settings.data.backup.saved"));
      }
    });

  const backupNow = () =>
    run("backup_now", async () => {
      const next = await runAutoBackup(true);
      setStatus(next);
      // 备份是「有结果的操作」：震一下比一行成功文案更容易被感知。
      if (next.lastBackupAt) {
        haptic("success");
        setNotice(t("settings.data.backup.saved"));
      }
    });

  const changeFolder = () =>
    run("change_folder", async () => {
      const picked = await pickAutoBackupFolder();
      setStatus(picked);
      // 换目录后立刻写一份，避免新目录空着等下一次自动备份。
      if (picked.enabled) {
        const after = await runAutoBackup(true);
        setStatus(after);
        if (after.lastBackupAt) {
          haptic("success");
          setNotice(t("settings.data.backup.saved"));
        }
      }
    });

  const disable = () =>
    run("disable", async () => {
      setStatus(await disableAutoBackup());
      reset();
      setNotice("");
    });

  const openRestore = () =>
    run("restore_open", async () => {
      setSelected(null);
      setPassphrase("");
      setFiles(null);
      // 重装后本机没有保存过文件夹：先让用户选中之前同步备份的目录，再列文件。
      let current = status ?? (await getAutoBackupStatus());
      if (!current.folderAvailable) {
        current = await pickAutoBackupFolder();
      }
      setFiles(await listAutoBackups());
      setStatus(current);
      setView("restore");
    });

  const previewRestore = () =>
    run("restore_preview", async () => {
      if (!selected) return;
      if (passphraseLength(passphrase) < MIN_PASSPHRASE) {
        throw "passphrase_too_short";
      }
      setPreview(await previewAutoBackup(selected, passphrase));
      setView("preview");
    });

  const confirmRestore = () =>
    run("restore_confirm", async () => {
      if (!preview) return;
      const receipt = await confirmDrinkImport(preview.token);
      setNotice(
        t(
          receipt.alreadyImported
            ? "settings.data.import.alreadyReceived"
            : "settings.data.import.received",
          {
            days: receipt.importedDays,
            amount: receipt.importedAmount,
            skipped: receipt.skippedDays,
          }
        )
      );
      reset();
      await refresh();
      // 恢复成功同样是有结果的操作：给一次成功触感，避免只在一张卡片里
      // 静默换成一行小字。
      haptic("success");
      // 与普通 JSON 导入一致：通知其它 Tab 重新读取记录。
      onImported?.();
    });

  const lastBackup = status?.lastBackupAt
    ? new Date(status.lastBackupAt).toLocaleString(locale, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : t("autoBackup.never");

  return (
    <div className="rounded-xl border bg-card p-3">
      <div className="flex items-start gap-2.5">
        <div className="rounded-full bg-primary/10 p-1.5 text-primary">
          <ShieldCheck className="h-4 w-4" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4 className="text-sm font-medium">{t("autoBackup.title")}</h4>
            <span className="rounded-full border border-primary/30 px-1.5 py-0.5 text-[10px] font-medium text-primary">
              Pro
            </span>
            {/* 与云备份一致：Pro 能力现阶段免费，先把预期写明。 */}
            <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium leading-4 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300">
              {t("autoBackup.limitedFree")}
            </span>
            {status?.enabled && (
              <span className="text-[11px] text-primary">{t("autoBackup.enabled")}</span>
            )}
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {t("autoBackup.description")}
          </p>
        </div>
      </div>

      {status?.enabled && (
        <div className="mt-3 space-y-2 rounded-lg bg-muted/40 p-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="text-muted-foreground">{t("autoBackup.folder")}</span>
            <span className="min-w-0 flex-1 truncate">
              {status.folderName || t("autoBackup.folderUnavailable")}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={changeFolder}
              className="shrink-0 text-primary underline-offset-4 hover:underline disabled:opacity-50"
            >
              {t("autoBackup.changeFolder")}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("autoBackup.lastBackup")}</span>
            <span>{lastBackup}</span>
          </div>
          {!status.folderAvailable && (
            <p className="flex items-start gap-1.5 text-destructive">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {t("autoBackup.folderUnavailable")}
            </p>
          )}
          {status.lastError && (
            <p className="break-words text-destructive">
              {errorMessage(status.lastError, t)}
            </p>
          )}
        </div>
      )}

      {view === "idle" && (
        <div className="mt-3 flex flex-wrap gap-2">
          {!status?.enabled ? (
            <>
              <Button size="sm" className="min-h-10" disabled={busy} onClick={() => setView("enable")}>
                <CloudUpload className="mr-1 h-3.5 w-3.5" />
                {t("autoBackup.enable")}
              </Button>
              <Button size="sm" variant="outline" className="min-h-10" disabled={busy} onClick={openRestore}>
                <RotateCcw className="mr-1 h-3.5 w-3.5" />
                {t("autoBackup.restore")}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" className="min-h-10" disabled={busy} onClick={backupNow}>
                <CloudUpload className="mr-1 h-3.5 w-3.5" />
                {busy ? t("settings.data.busy") : t("autoBackup.backupNow")}
              </Button>
              <Button size="sm" variant="outline" className="min-h-10" disabled={busy} onClick={openRestore}>
                <RotateCcw className="mr-1 h-3.5 w-3.5" />
                {t("autoBackup.restore")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="min-h-10"
                disabled={busy}
                onClick={() => setDisableOpen(true)}
              >
                {t("autoBackup.disable")}
              </Button>
            </>
          )}
        </div>
      )}

      {view === "enable" && (
        <div className="mt-3 space-y-2">
          <p className="text-xs font-medium">{t("autoBackup.passphrase.title")}</p>
          <p className="text-xs leading-5 text-muted-foreground">
            {t("autoBackup.passphrase.description")}
          </p>
          <Input
            type="password"
            autoComplete="new-password"
            className="h-10 text-base"
            placeholder={t("autoBackup.passphrase.placeholder")}
            aria-label={t("autoBackup.passphrase.placeholder")}
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
          />
          <Input
            type="password"
            autoComplete="new-password"
            className="h-10 text-base"
            placeholder={t("autoBackup.passphrase.confirmPlaceholder")}
            aria-label={t("autoBackup.passphrase.confirmPlaceholder")}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
          <p className="flex items-start gap-1.5 text-[11px] leading-5 text-muted-foreground">
            <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {t("autoBackup.passphrase.warning")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="min-h-10" disabled={busy} onClick={enable}>
              {busy ? t("settings.data.busy") : t("autoBackup.passphrase.confirm")}
            </Button>
            <Button size="sm" variant="ghost" className="min-h-10" disabled={busy} onClick={reset}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      )}

      {view === "restore" && (
        <div className="mt-3 space-y-2">
          <p className="text-xs font-medium">{t("autoBackup.restore.title")}</p>
          <p className="text-xs leading-5 text-muted-foreground">
            {t("autoBackup.restore.description")}
          </p>
          {files === null ? (
            <p className="text-xs text-muted-foreground">{t("settings.data.busy")}</p>
          ) : files.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("autoBackup.restore.empty")}</p>
          ) : (
            <div className="max-h-56 space-y-1 overflow-y-auto">
              {files.map((file) => (
                <button
                  key={file.name}
                  type="button"
                  onClick={() => setSelected(file.name)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs ${
                    selected === file.name ? "border-primary bg-primary/5" : "border-border"
                  }`}
                >
                  <span className="min-w-0 truncate">{backupLabel(file.name)}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {formatSize(file.size)}
                  </span>
                </button>
              ))}
            </div>
          )}
          <Input
            type="password"
            autoComplete="current-password"
            className="h-10 text-base"
            placeholder={t("autoBackup.restore.passphrasePlaceholder")}
            aria-label={t("autoBackup.restore.passphrasePlaceholder")}
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              className="min-h-10"
              disabled={busy || !selected || files?.length === 0}
              onClick={previewRestore}
            >
              {busy ? t("settings.data.busy") : t("autoBackup.restore.preview")}
            </Button>
            <Button size="sm" variant="ghost" className="min-h-10" disabled={busy} onClick={reset}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      )}

      {view === "preview" && preview && (
        <div className="mt-3 space-y-2 rounded-lg bg-muted/50 p-2.5">
          <p className="break-all text-xs font-medium">{preview.fileName}</p>
          <p className="text-[11px] text-muted-foreground">
            {t("settings.data.import.range", {
              from: formatBackupDate(preview.firstDate),
              to: formatBackupDate(preview.lastDate),
            })}
          </p>
          <dl className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <dt className="text-[11px] text-muted-foreground">
                {t("settings.data.import.backupRecords")}
              </dt>
              <dd>
                {t("settings.data.import.backupRecordsValue", {
                  days: preview.days,
                  entries: preview.detailedEntries,
                })}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">
                {t("settings.data.import.expectedNew")}
              </dt>
              <dd>
                {t("settings.data.import.expectedNewValue", {
                  days: preview.newDays,
                  amount: preview.newAmount,
                })}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">
                {t("settings.data.import.existingDates")}
              </dt>
              <dd>
                {t("settings.data.import.existingDatesValue", {
                  days: preview.skippedDays,
                })}
              </dd>
            </div>
          </dl>
          <p className="text-[11px] leading-5 text-muted-foreground">
            {t("settings.data.import.confirmNote")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              className="min-h-10"
              disabled={busy || preview.newDays === 0}
              onClick={confirmRestore}
            >
              {busy ? t("settings.data.import.importing") : t("settings.data.import.confirm")}
            </Button>
            <Button size="sm" variant="ghost" className="min-h-10" disabled={busy} onClick={reset}>
              {t("common.cancel")}
            </Button>
          </div>
          {preview.newDays === 0 && (
            <p className="text-[11px] text-muted-foreground">
              {t("settings.data.import.allExist")}
            </p>
          )}
        </div>
      )}

      {busy && view === "idle" && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {t("settings.data.busy")}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-2 text-xs leading-5 text-primary">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 break-words text-xs leading-5 text-destructive">
          {error}
        </p>
      )}

      <Dialog
        open={disableOpen}
        onOpenChange={(open) => {
          if (!busy && !open) setDisableOpen(false);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("autoBackup.disable")}</DialogTitle>
            <DialogDescription>{t("autoBackup.disableConfirm")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() => setDisableOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              className="min-h-11"
              disabled={busy}
              onClick={() => {
                setDisableOpen(false);
                disable();
              }}
            >
              {busy ? t("settings.data.busy") : t("autoBackup.disable")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
