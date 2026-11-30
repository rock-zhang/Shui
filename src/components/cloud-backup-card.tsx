"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Cloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useI18n, type MessageKey } from "@/lib/i18n";
import {
  isCloudConfigured,
  signInWithGoogleIdToken,
  signOutCloudAccount,
  watchCloudIdentity,
  type CloudIdentity,
} from "@/lib/firebase/identity";
import {
  googleSignInAvailable,
  requestGoogleIdToken,
} from "@/lib/firebase/google";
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

export function CloudBackupCard() {
  const { t, locale } = useI18n();
  const locked = useRef(false);
  const [ready, setReady] = useState(false);
  const [identity, setIdentity] = useState<CloudIdentity | null>(null);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [lastAt, setLastAt] = useState(0);
  const [cloud, setCloud] = useState<CloudBackupState | null>(null);
  const [cloudLoaded, setCloudLoaded] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);

  const account = identity && !identity.anonymous ? identity : null;

  useEffect(() => {
    const unsubscribe = watchCloudIdentity((next) => {
      setIdentity(next);
      setReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void googleSignInAvailable().then((available) => {
      if (!cancelled) setGoogleAvailable(available);
    });
    return () => {
      cancelled = true;
    };
  }, []);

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
      } catch {
        if (!cancelled) setCloudLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [account]);

  async function run(operation: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setErrorKey(null);
    setNotice(null);
    setPending(null);
    try {
      await operation();
    } catch (failure) {
      setErrorKey(cloudErrorKey(failure));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const googleSignIn = async () => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setErrorKey(null);
    setNotice(null);
    try {
      const idToken = await requestGoogleIdToken();
      await signInWithGoogleIdToken(idToken);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      // 用户主动关掉账号选择器不提示错误。
      if (message !== "google_cancelled") {
        setErrorKey("settings.data.cloud.error.google");
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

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

  const signOut = () =>
    run(async () => {
      await signOutCloudAccount();
      setCloud(null);
      setEnabled(false);
      setLastAt(0);
    });

  if (!isCloudConfigured() || !ready) return null;

  return (
    <section className="mt-4 rounded-lg border p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-medium">
        <Cloud className="h-4 w-4" />
        {t("settings.data.cloud.title")}
      </div>
      <p className="mb-3 text-xs leading-5 text-muted-foreground">
        {t("settings.data.cloud.description")}
      </p>

      {!account ? (
        <>
          <p className="mb-3 text-xs leading-5 text-muted-foreground">
            {t("settings.data.cloud.anonymous")}
          </p>

          {googleAvailable && (
            <Button
              size="sm"
              className="w-full"
              disabled={busy}
              onClick={() => void googleSignIn()}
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

          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={backupNow}>
              {busy
                ? t("settings.data.cloud.working")
                : t("settings.data.cloud.backupNow")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !cloud || cloud.summary.days === 0}
              onClick={() => setPending("restore")}
            >
              {t("settings.data.cloud.restore")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !cloud}
              onClick={() => setPending("delete")}
            >
              {t("settings.data.cloud.delete")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setPending("signOut")}
            >
              {t("settings.data.cloud.signOut")}
            </Button>
          </div>

          {pending && (
            <div className="mt-3 rounded-md border border-dashed p-3">
              <p className="mb-2 text-xs leading-5">
                {t(
                  pending === "restore"
                    ? "settings.data.cloud.restoreConfirm"
                    : pending === "delete"
                      ? "settings.data.cloud.deleteConfirm"
                      : "settings.data.cloud.signOutConfirm"
                )}
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    if (pending === "restore") void restore();
                    else if (pending === "delete") void remove();
                    else void signOut();
                  }}
                >
                  {t(
                    pending === "restore"
                      ? "settings.data.cloud.restore"
                      : pending === "delete"
                        ? "settings.data.cloud.delete"
                        : "settings.data.cloud.signOut"
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setPending(null)}
                >
                  {t("common.cancel")}
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {notice && (
        <p role="status" className="mt-3 text-sm leading-5">
          {t(notice.key, notice.params)}
        </p>
      )}
      {errorKey && (
        <p role="alert" className="mt-3 text-sm leading-5 text-destructive">
          {t(errorKey)}
        </p>
      )}
    </section>
  );
}
