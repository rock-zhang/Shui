"use client";

/**
 * 免费版同步卡片：配对 + 今日合计。
 *
 * 免费只做「今天」：不合并历史、不同步设置、不接管提醒。
 * 这些差异用卡片底部的说明讲清楚；Pro 包会把升级入口作为 footer 塞进来，
 * 避免再单独摆一张推销卡。
 */
import {
  useEffect,
  useRef,
  useSyncExternalStore,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { Download, MonitorSmartphone } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { track, trackFunnel } from "@/lib/analytics";
import { useI18n } from "@/lib/i18n";
import { DOWNLOAD_URL, PRO_STORE_URL } from "@/lib/pro-links";
import {
  createCrossDevice,
  joinCrossDevice,
  refreshCrossDeviceCode,
  removeCrossDeviceDevice,
  unbindCrossDevice,
} from "./actions";
import { getCrossDeviceState, subscribeCrossDevice } from "./state";
import { isCrossDeviceConfigured } from "./firebase-config";
import type { CrossDeviceDevice, CrossDeviceRole } from "./types";

type Busy = "create" | "join" | "refresh" | "unbind" | null;

function toErrorKey(error: unknown): string {
  const code =
    error && typeof error === "object"
      ? (error as { code?: unknown }).code
      : undefined;
  const raw =
    typeof code === "string" && code
      ? code
      : error instanceof Error
        ? error.message
        : String(error ?? "GENERIC");
  if (
    raw === "INVALID_CODE" ||
    raw === "ROOM_FULL" ||
    raw === "ROLE_TAKEN" ||
    raw === "NOT_CONFIGURED"
  ) {
    return raw;
  }
  if (raw.startsWith("auth/")) return "AUTH";
  if (raw === "unavailable" || raw === "deadline-exceeded") return "NETWORK";
  if (raw === "permission-denied") return "PERMISSION";
  return raw || "GENERIC";
}

export function CrossDeviceCard({
  variant = "desktop",
  showTitle = true,
  upgradeSlot,
}: {
  variant?: "desktop" | "mobile";
  showTitle?: boolean;
  /** Pro 包在卡片底部嵌入升级入口；免费包不传。 */
  upgradeSlot?: ReactNode;
}) {
  const { t } = useI18n();
  const state = useSyncExternalStore(
    subscribeCrossDevice,
    getCrossDeviceState,
    getCrossDeviceState
  );
  const isMobile = variant === "mobile";
  const configured = isCrossDeviceConfigured();
  const [busy, setBusy] = useState<Busy>(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [code, setCode] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmUnbind, setConfirmUnbind] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const viewedRef = useRef(false);

  // 等 restore 完成后再上报曝光，避免已有配对被记成「未配对」。
  useEffect(() => {
    const timer = setTimeout(() => {
      if (viewedRef.current) return;
      viewedRef.current = true;
      const current = getCrossDeviceState();
      track("cross_device_entry_view", {
        surface: variant,
        paired: Boolean(current.room),
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [variant]);

  const wrapper = isMobile
    ? "mb-3 rounded-xl border bg-card p-4 shadow-xs"
    : "rounded-lg border p-4 shadow-xs";

  const run = async (action: Exclude<Busy, null>, fn: () => Promise<void>) => {
    setBusy(action);
    setActionError(null);
    track("cross_device_cta_click", { surface: variant, action });
    try {
      await fn();
      if (action === "create" || action === "join") {
        track("cross_device_pair_result", { action, result: "success" });
      }
    } catch (error) {
      const key = toErrorKey(error);
      setActionError(key);
      if (action === "create" || action === "join") {
        track("cross_device_pair_result", {
          action,
          result: "fail",
          reason: key,
        });
      }
    } finally {
      setBusy(null);
    }
  };

  const openOtherDevice = () => {
    track("cross_device_cta_click", {
      surface: variant,
      action: isMobile ? "download_desktop" : "download_mobile",
    });
    // 桌面端装手机版固定进 Play 商店页；手机端装桌面版只能回官网下载。
    const target = isMobile ? DOWNLOAD_URL : PRO_STORE_URL;
    void openUrl(target).catch(() => {});
  };

  const errorMessage = (value: string | null): string | null => {
    if (!value) return null;
    switch (value) {
      case "INVALID_CODE":
        return t("sync.error.invalidCode");
      case "ROOM_FULL":
      case "ROLE_TAKEN":
        return t("sync.error.roomFull");
      case "NOT_CONFIGURED":
        return t("sync.error.notConfigured");
      case "PERMISSION":
        return t("sync.error.rulesOutdated");
      case "AUTH":
        return t("sync.error.authUnavailable");
      case "REMOVED":
        return t("sync.error.removedByPeer");
      case "NETWORK":
        return t("sync.error.generic");
      default:
        return t("sync.error.generic");
    }
  };

  const statusText = (() => {
    if (!state.room) return null;
    if (state.status === "waiting") return t("sync.state.waiting");
    if (state.status === "offline") return t("sync.state.offline");
    if (state.status === "error") return t("sync.state.error");
    return t("crossDevice.connected");
  })();

  const roleLabel = (role: CrossDeviceRole | null, fallback: string) => {
    if (role === "desktop") return t("crossDevice.desktop");
    if (role === "mobile") return t("crossDevice.mobile");
    return fallback || t("sync.title");
  };

  const deviceLine = (device: CrossDeviceDevice) => {
    const name = roleLabel(
      device.role,
      device.platform ? device.platform.toUpperCase() : ""
    );
    return device.isSelf ? `${name} · ${t("crossDevice.thisDevice")}` : name;
  };

  const today = state.today;
  // 两台设备今天都记过水，却各算各的——这是 Pro「自动去重」最强的购买动机。
  const bothLoggedToday = Boolean(
    today && today.localAmount > 0 && today.remoteAmount > 0
  );
  const dedupeHintShown = useRef(false);
  useEffect(() => {
    if (!bothLoggedToday || dedupeHintShown.current) return;
    dedupeHintShown.current = true;
    trackFunnel("pro_need_signal", {
      surface: "duplicate_hint",
      signal: "both_devices_logged",
    });
  }, [bothLoggedToday]);
  const shownError = errorMessage(actionError) ?? errorMessage(state.error);
  const percent =
    today && today.goal > 0
      ? Math.max(0, Math.min(100, Math.round((today.total / today.goal) * 100)))
      : 0;

  return (
    <div className={wrapper}>
      {showTitle ? (
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <MonitorSmartphone className="h-4 w-4" aria-hidden />
          </span>
          <h4 className="text-sm font-medium">{t("sync.title")}</h4>
          {statusText ? (
            <span className="ml-auto text-[11px] text-muted-foreground">
              {statusText}
            </span>
          ) : null}
        </div>
      ) : null}

      {!configured ? (
        <div className={showTitle ? "mt-2" : ""}>
          <p className="text-sm leading-5 text-muted-foreground">
            {t("sync.descriptionUnavailable")}
          </p>
          <button
            type="button"
            className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2"
            onClick={openOtherDevice}
          >
            <Download className="h-3 w-3" aria-hidden />
            {isMobile
              ? t("crossDevice.installDesktop")
              : t("crossDevice.installMobile")}
          </button>
        </div>
      ) : !state.room ? (
        <div className={showTitle ? "mt-2" : ""}>
          <p className="text-sm leading-5">{t("sync.description")}</p>
          <div className="mt-3 flex flex-col gap-2">
            <Button
              size="sm"
              className="min-h-10"
              disabled={busy !== null}
              onClick={() =>
                void run("create", async () => {
                  await createCrossDevice();
                })
              }
            >
              {t("sync.create")}
            </Button>
            {joinOpen ? (
              <div className="flex gap-2">
                <Input
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder={t("sync.codePlaceholder")}
                  className="h-10 font-mono tracking-widest"
                  maxLength={9}
                  inputMode="text"
                  autoCapitalize="characters"
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-10 shrink-0"
                  disabled={!code || busy !== null}
                  onClick={() =>
                    void run("join", async () => {
                      await joinCrossDevice(code);
                      setCode("");
                      setJoinOpen(false);
                    })
                  }
                >
                  {t("sync.join")}
                </Button>
              </div>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="min-h-10"
                disabled={busy !== null}
                onClick={() => setJoinOpen(true)}
              >
                {t("sync.join")}
              </Button>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2"
              onClick={openOtherDevice}
            >
              <Download className="h-3 w-3" aria-hidden />
              {isMobile
                ? t("crossDevice.installDesktop")
                : t("crossDevice.installMobile")}
            </button>
            {!isMobile ? (
              <Link
                href="/setting/pro/"
                className="text-xs text-muted-foreground underline underline-offset-2"
              >
                {t("pro.title")}
              </Link>
            ) : null}
          </div>
        </div>
      ) : state.room.members.length < 2 ? (
        <div className="mt-3">
          <div className="rounded-lg border bg-muted/30 p-3 text-center">
            <div className="text-xs text-muted-foreground">
              {t("sync.codeLabel")}
            </div>
            <div className="mt-1 font-mono text-xl tracking-[0.2em]">
              {state.room.inviteCode}
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {t("sync.waitingHint")}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="min-h-9"
              disabled={busy !== null}
              onClick={() =>
                void run("refresh", async () => {
                  await refreshCrossDeviceCode();
                })
              }
            >
              {t("sync.refreshCode")}
            </Button>
            {confirmUnbind ? (
              <>
                <Button
                  variant="destructive"
                  size="sm"
                  className="min-h-9"
                  disabled={busy !== null}
                  onClick={() =>
                    void run("unbind", async () => {
                      await unbindCrossDevice(true);
                    })
                  }
                >
                  {t("crossDevice.confirmUnbind")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-9"
                  onClick={() => setConfirmUnbind(false)}
                >
                  {t("common.cancel")}
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="min-h-9 text-muted-foreground"
                onClick={() => setConfirmUnbind(true)}
              >
                {t("sync.unbind")}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <div className="rounded-lg border p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {t("crossDevice.todayTotal")}
              </span>
              {today && today.goal > 0 ? (
                <span className="text-xs tabular-nums text-muted-foreground">
                  {today.goal} ml
                </span>
              ) : null}
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-2xl font-semibold tabular-nums">
                {today?.total ?? 0}
              </span>
              <span className="text-sm text-muted-foreground">ml</span>
            </div>
            {today && today.goal > 0 ? (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${percent}%` }}
                />
              </div>
            ) : null}
          </div>

          {bothLoggedToday ? (
            <div className="mt-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <p className="text-xs leading-5 text-muted-foreground">
                {t("crossDevice.dedupeHint")}
              </p>
              <Link
                href="/setting/pro/"
                onClick={() =>
                  trackFunnel("pro_cta_click", {
                    surface: "duplicate_hint",
                    channel: "play",
                  })
                }
                className="mt-1 inline-flex text-xs font-medium text-primary underline underline-offset-2"
              >
                {t("crossDevice.dedupeHintCta")}
              </Link>
            </div>
          ) : null}

          <ul className="mt-2 flex flex-col gap-1">
            {state.devices.map((device) => (
              <li
                key={device.uid}
                className="flex items-center gap-2 text-xs text-muted-foreground"
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    device.online ? "bg-primary" : "bg-muted-foreground/40"
                  }`}
                  aria-hidden
                />
                <span className="truncate text-foreground/80">
                  {deviceLine(device)}
                </span>
                {!device.online ? (
                  <span className="ml-auto shrink-0">
                    {t("sync.state.offline")}
                  </span>
                ) : (
                  <span className="ml-auto" />
                )}
                {!device.isSelf && removeTarget === device.uid ? (
                  <span className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      className="text-destructive"
                      disabled={busy !== null}
                      onClick={() =>
                        void run("unbind", async () => {
                          await removeCrossDeviceDevice(device.uid);
                          setRemoveTarget(null);
                        })
                      }
                    >
                      {t("crossDevice.confirmRemove")}
                    </button>
                    <button
                      type="button"
                      className="text-muted-foreground"
                      onClick={() => setRemoveTarget(null)}
                    >
                      {t("common.cancel")}
                    </button>
                  </span>
                ) : !device.isSelf ? (
                  <button
                    type="button"
                    className="shrink-0 text-muted-foreground underline underline-offset-2"
                    onClick={() => setRemoveTarget(device.uid)}
                  >
                    {t("crossDevice.remove")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>

          <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
            {t("crossDevice.freeNote")}
          </p>

          {confirmUnbind ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button
                variant="destructive"
                size="sm"
                className="min-h-9"
                disabled={busy !== null}
                onClick={() =>
                  void run("unbind", async () => {
                    await unbindCrossDevice(true);
                  })
                }
              >
                {t("crossDevice.confirmUnbind")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-9"
                onClick={() => setConfirmUnbind(false)}
              >
                {t("common.cancel")}
              </Button>
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="min-h-9 text-muted-foreground"
                onClick={() => setConfirmUnbind(true)}
              >
                {t("sync.unbind")}
              </Button>
              {isMobile ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2"
                  onClick={openOtherDevice}
                >
                  <Download className="h-3 w-3" aria-hidden />
                  {t("crossDevice.installDesktop")}
                </button>
              ) : (
                <Link
                  href="/setting/pro/"
                  className="text-xs text-muted-foreground underline underline-offset-2"
                >
                  {t("pro.title")}
                </Link>
              )}
            </div>
          )}
        </div>
      )}

      {shownError ? (
        <p className="mt-2 text-xs text-destructive">{shownError}</p>
      ) : null}

      {upgradeSlot ? (
        <div className="mt-3 border-t border-border/60 pt-3">{upgradeSlot}</div>
      ) : null}
    </div>
  );
}
