"use client";

/**
 * 「我的」→「本地备份」子页：自动加密备份 + 导出 + 导入。
 *
 * 内容从 me-tab 原样搬过来，唯一的变化是外面多了一层子页壳（标题在壳上），
 * 所以这里不再自带 MobileSection 标题，只保留卡片外观。
 */
import { useEffect, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Input } from "@/components/ui/input";
import {
  backupError,
  confirmDrinkImport,
  exportDrinkBackup,
  formatBackupDate,
  importGate,
  previewDrinkImport,
  previewEncryptedImport,
  type ImportPreview,
} from "@/lib/data-backup";
import { track } from "@/lib/analytics";
import { haptic } from "@/lib/haptics";
import { emitRefresh } from "@/lib/mobile";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { AutoBackupCard } from "./auto-backup-card";
import { isAutoBackupSupported } from "@/lib/auto-backup";
import { MobileRow } from "./ui";

type Notice = { key: MessageKey; params?: Record<string, string | number> };

export function MeLocalBackup() {
  const { t, locale } = useI18n();
  const [mounted, setMounted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState("");
  // 选中的是加密备份时，先收起预览、就地要口令。
  const [needsPassphrase, setNeedsPassphrase] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const locked = useRef(false);

  useEffect(() => setMounted(true), []);

  async function run(operation: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    setNotice(null);
    try {
      await operation();
    } catch (failure) {
      const gate = importGate(failure);
      setError(
        gate === "android-only"
          ? t("settings.data.import.encryptedDesktop")
          : gate === "wrong-passphrase"
            ? t("autoBackup.restore.wrongPassphrase")
            : backupError(failure, t("settings.data.error"), locale)
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const chooseFile = () =>
    run(async () => {
      setPreview(null);
      setNeedsPassphrase(false);
      setPassphrase("");
      try {
        const selected = await previewDrinkImport();
        setPreview(selected);
        if (selected) {
          track("backup_import_preview", {
            days: selected.days,
            new_days: selected.newDays,
            skipped_days: selected.skippedDays,
          });
        } else {
          setNotice({ key: "settings.data.import.canceled" });
        }
      } catch (failure) {
        // 加密备份不是错误，只是还缺一个口令。
        if (importGate(failure) === "passphrase") {
          setNeedsPassphrase(true);
          return;
        }
        throw failure;
      }
    });

  const decryptPicked = () =>
    run(async () => {
      const selected = await previewEncryptedImport(passphrase);
      setNeedsPassphrase(false);
      setPassphrase("");
      setPreview(selected);
      track("backup_import_preview", {
        days: selected.days,
        new_days: selected.newDays,
        skipped_days: selected.skippedDays,
        encrypted: true,
      });
    });

  const confirm = () =>
    run(async () => {
      if (!preview) return;
      const receipt = await confirmDrinkImport(preview.token);
      track("backup_import_confirm", {
        imported_days: receipt.importedDays,
        imported_amount: receipt.importedAmount,
        skipped_days: receipt.skippedDays,
        already_imported: receipt.alreadyImported,
      });
      setPreview(null);
      setNotice({
        key: receipt.alreadyImported
          ? "settings.data.import.alreadyReceived"
          : "settings.data.import.received",
        params: {
          days: receipt.importedDays,
          amount: receipt.importedAmount,
          skipped: receipt.skippedDays,
        },
      });
      // Tabs stay mounted; broadcast so Today / Data pick up the imported days.
      haptic("success");
      emitRefresh();
    });

  return (
    <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
      {mounted && isAutoBackupSupported() && (
        <div className="mb-3">
          <AutoBackupCard onImported={emitRefresh} />
        </div>
      )}
      <MobileRow
        title={t("mobile.me.export.title")}
        description={t("mobile.me.export.description")}
        control={
          <Button
            variant="outline"
            size="sm"
            className="min-h-10"
            disabled={busy}
            onClick={() =>
              run(async () => {
                let path: string | null = null;
                try {
                  path = await exportDrinkBackup();
                } catch (failure) {
                  track("backup_export", { result: "failed" });
                  throw failure;
                }
                track("backup_export", { result: path ? "success" : "canceled" });
                // 导出走到分享面板就算成功；用户最终存到哪我们不可知，不提示失败。
                if (path) haptic("success");
                setNotice({
                  key: path
                    ? "settings.data.backup.saved"
                    : "settings.data.backup.canceled",
                });
              })
            }
          >
            <Download className="mr-1 h-3.5 w-3.5" />
            {t("mobile.me.export.action")}
          </Button>
        }
      />
      <MobileRow
        title={t("mobile.me.import.title")}
        description={t("mobile.me.import.description")}
        control={
          <Button
            variant="outline"
            size="sm"
            className="min-h-10"
            disabled={busy}
            onClick={chooseFile}
          >
            <Upload className="mr-1 h-3.5 w-3.5" />
            {t("mobile.me.import.choose")}
          </Button>
        }
      />

      {needsPassphrase && (
        <div className="mt-3 rounded-xl bg-muted/50 p-3">
          <p className="text-sm font-medium">
            {t("settings.data.import.passphrase.title")}
          </p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {t("settings.data.import.passphrase.description")}
          </p>
          <Input
            type="password"
            autoComplete="current-password"
            className="mt-2 h-10 text-base"
            placeholder={t("autoBackup.restore.passphrasePlaceholder")}
            aria-label={t("autoBackup.restore.passphrasePlaceholder")}
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
          />
          <div className="mt-2 flex gap-2">
            <Button
              className="min-h-11 flex-1"
              disabled={busy || passphrase.length === 0}
              onClick={decryptPicked}
            >
              {busy && <Spinner />}
              {busy
                ? t("settings.data.busy")
                : t("settings.data.import.passphrase.confirm")}
            </Button>
            <Button
              variant="ghost"
              className="min-h-11"
              disabled={busy}
              onClick={() => {
                setNeedsPassphrase(false);
                setPassphrase("");
                setNotice({ key: "settings.data.import.canceledNotice" });
              }}
            >
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      )}

      {preview && (
        <div className="mt-3 rounded-xl bg-muted/50 p-3">
          <p className="break-all text-sm font-medium">{preview.fileName}</p>
          <p className="mb-3 mt-1 text-xs text-muted-foreground">
            {t("settings.data.import.range", {
              from: formatBackupDate(preview.firstDate),
              to: formatBackupDate(preview.lastDate),
            })}
          </p>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-[11px] text-muted-foreground">
                {t("settings.data.import.backupRecords")}
              </dt>
              <dd>
                {t("mobile.me.import.count", {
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
          <div className="mt-3 flex gap-2">
            <Button
              className="min-h-11 flex-1"
              disabled={busy || preview.newDays === 0}
              onClick={confirm}
            >
              {busy && <Spinner />}
              {busy
                ? t("mobile.me.import.importing")
                : t("mobile.me.import.confirm")}
            </Button>
            <Button
              variant="ghost"
              className="min-h-11"
              disabled={busy}
              onClick={() => {
                track("backup_import_cancel");
                setPreview(null);
                setNotice({ key: "settings.data.import.canceledNotice" });
              }}
            >
              {t("common.cancel")}
            </Button>
          </div>
          {preview.newDays === 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t("settings.data.import.allExist")}
            </p>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className="mt-3 text-xs leading-5">
          {t(notice.key, notice.params)}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-3 break-words text-xs leading-5 text-destructive"
        >
          {error}
        </p>
      )}
    </section>
  );
}
