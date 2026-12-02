"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRef, useState } from "react";
import { ChevronRight, Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { track } from "@/lib/analytics";
import { ProStatusLine } from "@/components/pro-status";
import { proModule } from "@/pro";
import {
  backupError, confirmDrinkImport, exportDrinkBackup, formatBackupDate,
  importGate, previewDrinkImport, type ImportPreview,
} from "@/lib/data-backup";

/** Firebase 只在真正进入数据页并渲染这一块时才加载。 */
const CloudBackupCard = dynamic(
  () => import("@/components/cloud-backup-card").then((mod) => mod.CloudBackupCard),
  { ssr: false }
);

/** 多端同步独立成页；两个仓都挂了卡片（免费仓挂今日同步），入口照常保留。 */
const SyncCard = proModule.SyncCard;

type Notice = { key: MessageKey; params?: Record<string, string | number> };

export default function DataPage() {
  const { t, locale } = useI18n();
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState<unknown>(null);

  /**
   * 加密备份（.shui）在桌面端解不开：派生密钥要 Android 侧参与。
   * 这里不给通用的「操作失败」，直接说清去哪儿恢复。
   */
  function errorText(failure: unknown) {
    const gate = importGate(failure);
    if (gate === "wrong-passphrase") return t("autoBackup.restore.wrongPassphrase");
    if (gate) return t("settings.data.import.encryptedDesktop");
    return backupError(failure, t("settings.data.error"), locale);
  }

  async function run(operation: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try { await operation(); }
    catch (failure) { setError(failure); }
    finally { locked.current = false; setBusy(false); }
  }

  const chooseFile = () => run(async () => {
    setPreview(null);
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
  });

  const confirm = () => run(async () => {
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
  });

  return <div>
    <h3 className="mb-1 text-lg font-medium">{t("settings.data.title")}</h3>
    <p className="mb-4 text-xs leading-5 text-muted-foreground">{t("settings.data.description")}</p>

    {/* 账号与同步：数据存在账号里或设备之间，前提是先登录或先配对。 */}
    <section className="mb-4">
      <h4 className="mb-1 text-sm font-medium">{t("settings.data.account.title")}</h4>
      <p className="mb-3 text-xs leading-5 text-muted-foreground">{t("settings.data.account.description")}</p>
      <ProStatusLine />
      <CloudBackupCard />
      {SyncCard && (
        <Link
          href="/setting/sync/"
          className="mt-3 flex items-center gap-3 rounded-lg border p-4 transition-colors hover:bg-muted/50"
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{t("sync.title")}</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{t("sync.description")}</p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      )}
    </section>

    {/* 本地备份：不登录也能用，产物是一个能自己拿走的文件。 */}
    <section>
      <h4 className="mb-1 text-sm font-medium">{t("settings.data.local.title")}</h4>
      <p className="mb-3 text-xs leading-5 text-muted-foreground">{t("settings.data.local.description")}</p>

      <div className="rounded-lg border p-4">
        <h4 className="mb-2 text-sm font-medium">{t("settings.data.backup.title")}</h4>
        <p className="mb-3 text-xs leading-5 text-muted-foreground">{t("settings.data.backup.description")}</p>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => run(async () => {
          const path = await exportDrinkBackup();
          track("backup_export", { result: path ? "success" : "canceled" });
          setNotice({
            key: path ? "settings.data.backup.saved" : "settings.data.backup.canceled",
          });
        })}><Download className="h-4 w-4" />{t("settings.data.backup.export")}</Button>

        <div className="mt-4 border-t pt-4">
          <h4 className="mb-2 text-sm font-medium">{t("settings.data.import.title")}</h4>
          <p className="mb-3 text-xs leading-5 text-muted-foreground">{t("settings.data.import.description")}</p>
          <Button variant="outline" size="sm" disabled={busy} onClick={chooseFile}><Upload className="h-4 w-4" />{t("settings.data.import.choose")}</Button>
          {preview && <div className="mt-4 rounded-md bg-muted/50 p-3" aria-label={t("settings.data.import.previewLabel")}>
            <p className="mb-2 break-all text-sm font-medium">{preview.fileName}</p>
            <p className="mb-3 text-xs text-muted-foreground">{t("settings.data.import.range", {
              from: formatBackupDate(preview.firstDate),
              to: formatBackupDate(preview.lastDate),
            })}</p>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">{t("settings.data.import.backupRecords")}</dt><dd>{t("settings.data.import.backupRecordsValue", { days: preview.days, entries: preview.detailedEntries })}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t("settings.data.import.expectedNew")}</dt><dd>{t("settings.data.import.expectedNewValue", { days: preview.newDays, amount: preview.newAmount })}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t("settings.data.import.existingDates")}</dt><dd>{t("settings.data.import.existingDatesValue", { days: preview.skippedDays })}</dd></div>
            </dl>
            <p className="my-3 text-xs leading-5 text-muted-foreground">{t("settings.data.import.confirmNote")}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy || preview.newDays === 0} onClick={confirm}>{busy ? t("settings.data.import.importing") : t("settings.data.import.confirm")}</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => { track("backup_import_cancel"); setPreview(null); setError(""); setNotice({ key: "settings.data.import.canceledNotice" }); }}>{t("common.cancel")}</Button>
            </div>
            {preview.newDays === 0 && <p className="mt-2 text-xs text-muted-foreground">{t("settings.data.import.allExist")}</p>}
          </div>}
        </div>
      </div>
    </section>
    {busy && !preview && <p role="status" className="mt-3 text-sm text-muted-foreground">{t("settings.data.busy")}</p>}
    {notice && <p role="status" className="mt-3 text-sm leading-5">{t(notice.key, notice.params)}</p>}
    {error !== null && <p role="alert" className="mt-3 break-words text-sm leading-5 text-destructive">{errorText(error)}</p>}
  </div>;
}
