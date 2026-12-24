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
import { ChevronRight, Check, Download, Monitor, MonitorSmartphone, Smartphone } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { PlayStoreQr } from "@/components/play-store-qr";
import { WaterProgress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { track, trackFunnel, trackOnce } from "@/lib/analytics";
import { useI18n } from "@/lib/i18n";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { isProEdition, resolveProChannel } from "@/lib/edition";
import { openProDesktop, useProDesktopNudge } from "@/components/pro-desktop-build";
import { DOWNLOAD_URL, PLAY_STORE_URL } from "@/lib/pro-links";
import {
  createCrossDevice,
  joinCrossDevice,
  refreshCrossDeviceCode,
  removeCrossDeviceDevice,
  restoreCrossDevice,
  unbindCrossDevice,
} from "./actions";
import { getCrossDeviceState, subscribeCrossDevice } from "./state";
import { isCrossDeviceConfigured } from "./firebase-config";
import { isCrossDevicePaired, type CrossDeviceDevice, type CrossDeviceRole } from "./types";
import { deviceDisplayName, useRemoteDeviceLabel } from "./use-peer-device";

type Busy = "create" | "join" | "refresh" | "unbind" | "remove" | null;

/**
 * 开源（免费）桌面包的 Pro 桌面包提醒。
 *
 * Pro 仓的免费档有 SyncGateCard 注入的升级 footer；开源包没有那段代码，
 * 配对后的用户只能看到一句 freeNote 小字，根本不知道存在 Pro 桌面包。
 * 这里把同款提醒内建进共享卡：已买断（手机购买）→ 直接下载 Pro 桌面包；
 * 未买断 → 进 Pro 页走「手机购买、桌面免费解锁」的完整引导。
 * 仅在 桌面 variant + 非 Pro 包 时渲染，Pro 包与手机端不受影响。
 */
function FreeDesktopProUpsell() {
  const { t } = useI18n();
  const { eligible } = useProDesktopNudge();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 px-2 py-0.5 text-[10px] font-semibold leading-4 text-white">
          Pro
        </span>
        <p className="text-xs font-medium">{t("pro.feature.devices.title")}</p>
      </div>
      <p className="text-[11px] leading-4 text-muted-foreground">
        {t("pro.relay.teaser")}
      </p>
      <div className="flex flex-wrap gap-1">
        <span className="rounded-full border px-2 py-0.5 text-[10px] leading-4 text-muted-foreground">
          {t("crossDevice.freeChip")}
        </span>
        {(
          [
            "crossDevice.chipRecords",
            "crossDevice.chipHistory",
            "crossDevice.chipConfig",
            "crossDevice.chipRelay",
          ] as const
        ).map((key) => (
          <span
            key={key}
            className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium leading-4 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300"
          >
            {t(key)}
          </span>
        ))}
      </div>
      {eligible ? (
        <Button
          size="sm"
          className="h-8 self-start border-0 bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-xs shadow-sky-500/25 hover:opacity-95"
          onClick={() => openProDesktop("sync_card_footer")}
        >
          <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
          {t("pro.desktopBuild.cta")}
        </Button>
      ) : (
        <Button
          asChild
          size="sm"
          className="h-8 self-start border-0 bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-xs shadow-sky-500/25 hover:opacity-95"
        >
          <Link
            href="/setting/pro/?from=sync_card_footer"
            onClick={() =>
              trackFunnel("pro_cta_click", {
                surface: "sync_card_footer",
                channel: "desktop",
              })
            }
          >
            {t("pro.upgrade")}
          </Link>
        </Button>
      )}
    </div>
  );
}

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
  onUpgrade,
}: {
  variant?: "desktop" | "mobile";
  showTitle?: boolean;
  /** Pro 包在卡片底部嵌入升级入口；免费包不传。 */
  upgradeSlot?: ReactNode;
  /**
   * 移动端没有 `/setting/pro/` 这个独立页面（Pro 介绍是应用内弹层），
   * 移动端的升级引导必须走这个回调，不能再用路由跳转。
   */
  onUpgrade?: () => void;
}) {
  const { t } = useI18n();
  const state = useSyncExternalStore(
    subscribeCrossDevice,
    getCrossDeviceState,
    getCrossDeviceState
  );
  const isMobile = variant === "mobile";
  // 本机在免费同步里的席位角色：桌面占 desktop 席、手机占 mobile 席，
  // 配对时必须显式传给会话，写错席位会被 Firestore 规则当成「同类第二台」拒绝。
  const role: CrossDeviceRole = isMobile ? "mobile" : "desktop";
  const configured = isCrossDeviceConfigured();
  const [busy, setBusy] = useState<Busy>(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [code, setCode] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [unbindOpen, setUnbindOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  /** 同类席位已被旧设备占用：确认后才带着替换标记重新加入。 */
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);

  // Android 系统返回键关闭弹窗而不是退到桌面；其余平台 hook 内部直接跳过。
  useBackToClose(unbindOpen, () => setUnbindOpen(false));
  useBackToClose(qrOpen, () => setQrOpen(false));
  useBackToClose(replaceOpen, () => setReplaceOpen(false));
  useBackToClose(removeTarget !== null, () => setRemoveTarget(null));
  const viewedRef = useRef(false);

  // 进入同步卡片时再恢复一次：冷启动恢复可能早于本页挂载，也可能因断网失败。
  // 未配对时只读本地落盘，不会产生任何网络请求。
  useEffect(() => {
    void restoreCrossDevice(role);
  }, [role]);

  // 等 restore 完成后再上报曝光，避免已有配对被记成「未配对」。
  useEffect(() => {
    const timer = setTimeout(() => {
      if (viewedRef.current) return;
      viewedRef.current = true;
      const current = getCrossDeviceState();
      // 卡片会随 tab 切换反复挂载，曝光按会话去重，避免一次浏览被放大成十几次。
      trackOnce(`cross_device_entry_view:${variant}`, "cross_device_entry_view", {
        surface: variant,
        paired: Boolean(current.room),
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [variant]);

  // 已配对时下面每个区块（今日合计、设备列表）各自带边框，外面再套一层外框
  // 就是「框套框」；未配对 / 等待配对时整块交互只有一个容器，外框才需要保留。
  const paired = Boolean(state.room && isCrossDevicePaired(state.room));
  const wrapper = paired
    ? ""
    : isMobile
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

  /**
   * 加入同步。首次被拒且原因是同类席位已占时，不直接报死错，
   * 而是弹确认框让用户决定是否替换旧设备并重试。
   */
  const attemptJoin = async (replace: boolean) => {
    setBusy("join");
    setActionError(null);
    track("cross_device_cta_click", { surface: variant, action: "join" });
    try {
      await joinCrossDevice(code, role, { replace });
      setCode("");
      setJoinOpen(false);
      setReplaceOpen(false);
      track("cross_device_pair_result", { action: "join", result: "success" });
    } catch (error) {
      const key = toErrorKey(error);
      if (!replace && (key === "ROOM_FULL" || key === "ROLE_TAKEN")) {
        setReplaceOpen(true);
        track("cross_device_pair_result", {
          action: "join",
          result: "fail",
          reason: "ROLE_TAKEN",
        });
      } else {
        setActionError(key);
        track("cross_device_pair_result", {
          action: "join",
          result: "fail",
          reason: key,
        });
      }
    } finally {
      setBusy(null);
    }
  };

  const openOtherDevice = () => {
    // 手机端装桌面版：手机上扫这张码扫到的是自己，没意义，只能回官网下载页自选。
    if (isMobile) {
      track("cross_device_cta_click", {
        surface: variant,
        action: "download_desktop",
      });
      void openUrl(DOWNLOAD_URL).catch(() => {});
      return;
    }
    // 桌面端装手机版：桌面浏览器打开 Play 网页版时，「安装」推不到设备——
    // 它要求当前浏览器登录 Google 账号且账号绑定过安卓机，多数人到这一步就断了。
    // 改成先弹二维码，让用户的手机直接进 Play 应用内页面，一步装完；
    // 弹窗页脚再留「在浏览器打开」兜底。
    track("cross_device_cta_click", {
      surface: variant,
      action: "download_mobile",
    });
    setQrOpen(true);
  };

  // Pro 预告卡的排版抽出来：桌面渲染成链接、手机渲染成按钮，两边必须一致。
  const proTeaserBody = (
    <>
      <span className="flex items-center gap-2">
        <MonitorSmartphone
          className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400"
          aria-hidden
        />
        <span className="text-xs font-medium">{t("pro.title")}</span>
        <span className="rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 px-1.5 py-0.5 text-[9px] font-semibold leading-3 text-white">
          Pro
        </span>
        <ChevronRight
          className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground"
          aria-hidden
        />
      </span>
      <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">
        {t("crossDevice.relayHint")}
      </span>
      <span className="mt-1.5 flex flex-wrap gap-1">
        {(
          [
            "crossDevice.chipRecords",
            "crossDevice.chipHistory",
            "crossDevice.chipConfig",
            "crossDevice.chipRelay",
          ] as const
        ).map((key) => (
          <span
            key={key}
            className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium leading-4 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300"
          >
            {t(key)}
          </span>
        ))}
      </span>
    </>
  );

  const proTeaserClass =
    "mt-2 block w-full rounded-lg border border-sky-500/25 bg-sky-500/5 px-3 py-2 text-left transition-colors hover:bg-sky-500/10";

  const errorMessage = (value: string | null): string | null => {    if (!value) return null;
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

  // 对端设备名从共享层取：与下方设备列表、饮水明细、今日进度条共用同一套口径，
  // 避免各组件自己拼一份导致称呼漂移。
  const remoteDeviceLabel = useRemoteDeviceLabel();
  const deviceStatus = (device: CrossDeviceDevice) =>
    device.online ? t("sync.deviceActive") : t("sync.state.offline");
  const isPhoneDevice = (device: CrossDeviceDevice) =>
    device.role === "mobile" ||
    device.platform === "ios" ||
    device.platform === "android";

  // 移除会让对端立即掉线、要重新输码配对，属于破坏性操作：走弹窗二次确认，
  // 不再在行内展开「确认 / 取消」——手机上行内按钮太小，误触代价太大。
  const removeTargetDevice =
    state.devices.find((device) => device.deviceId === removeTarget) ?? null;
  const confirmRemove = () => {
    if (!removeTargetDevice) return;
    const targetDeviceId = removeTargetDevice.deviceId;
    void run("remove", async () => {
      try {
        await removeCrossDeviceDevice(targetDeviceId);
      } catch (error) {
        // 对端先移除了本机：会话已清掉残影，关闭弹窗让卡片展示「已被移出」。
        if (error instanceof Error && error.message === "REMOVED") {
          setRemoveTarget(null);
        }
        throw error;
      }
      setRemoveTarget(null);
    });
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
    trackOnce("pro_view:duplicate_hint", "pro_view", {
      surface: "duplicate_hint",
      reason: "both_devices_logged",
      channel: isMobile ? resolveProChannel() : "desktop",
    });
  }, [bothLoggedToday, isMobile]);
  // 已配对时卡片底部常驻 Pro 预告卡：补曝光，与点击配套算转化。
  const proTeaserShown = useRef(false);
  useEffect(() => {
    if (!paired || proTeaserShown.current) return;
    proTeaserShown.current = true;
    trackOnce("pro_view:sync_teaser", "pro_view", {
      surface: "sync_teaser",
      reason: "paired_teaser",
      channel: isMobile ? resolveProChannel() : "desktop",
    });
  }, [paired, isMobile]);
  const shownError = errorMessage(actionError) ?? errorMessage(state.error);
  const percent =
    today && today.goal > 0
      ? Math.max(0, Math.min(100, Math.round((today.total / today.goal) * 100)))
      : 0;
  const reached = Boolean(today && today.goal > 0 && today.total >= today.goal);
  // 只有对端也记过水时才拆段；否则保持单色渐变，避免出现「0 ml」的图例。
  const segments =
    today && today.goal > 0 && today.remoteAmount > 0
      ? [
          { value: (today.localAmount / today.goal) * 100, tone: "local" as const },
          { value: (today.remoteAmount / today.goal) * 100, tone: "remote" as const },
        ]
      : undefined;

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
            className="mt-2 flex w-full items-center gap-2.5 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-muted/40"
            onClick={openOtherDevice}
          >
            {isMobile ? (
              <Monitor
                className="h-4 w-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
            ) : (
              <Download
                className="h-4 w-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
            )}
            <span className="min-w-0 flex-1 text-xs font-medium">
              {isMobile
                ? t("crossDevice.installDesktop")
                : t("crossDevice.installMobile")}
            </span>
            <ChevronRight
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              aria-hidden
            />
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
                  await createCrossDevice(role);
                })
              }
            >
              {busy === "create" && <Spinner />}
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
                  onClick={() => void attemptJoin(false)}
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

          {isMobile ? (
            /* 手机上装的是桌面版，给一张和「已连接」区块同规格的入口卡，
               一句「免费 + 装完怎么连」比一行小字链接更容易点。 */
            <button
              type="button"
              className="mt-3 flex w-full items-start gap-2.5 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-muted/40"
              onClick={openOtherDevice}
            >
              <Monitor
                className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium">
                  {t("crossDevice.installDesktop")}
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                  {t("sync.desktopDownloadHint")}
                </span>
              </span>
              <ChevronRight
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                aria-hidden
              />
            </button>
          ) : (
            /* 桌面端未配对：装手机端的入口做成能力卡；Pro 的说明合并到下方
               那张可点击的预告卡里，不再单独占一格。 */
            <button
              type="button"
              className="mt-3 flex w-full items-start gap-2.5 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-muted/40"
              onClick={openOtherDevice}
            >
              <Smartphone
                className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium">
                  {t("crossDevice.installMobile")}
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                  {t("crossDevice.installMobileHint")}
                </span>
              </span>
              <ChevronRight
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                aria-hidden
              />
            </button>
          )}

          {/* Pro 预告卡：标题 + 能力标签合成一张可点击的卡。桌面端进介绍页；
              手机端没有这个路由，回落到应用内介绍弹层。 */}
          {isMobile && onUpgrade ? (
            <button
              type="button"
              className={proTeaserClass}
              onClick={onUpgrade}
            >
              {proTeaserBody}
            </button>
          ) : (
            <Link href="/setting/pro/?from=sync_teaser" className={proTeaserClass}>
              {proTeaserBody}
            </Link>
          )}
        </div>
      ) : !isCrossDevicePaired(state.room) ? (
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
            <Button
              variant="ghost"
              size="sm"
              className="min-h-9 text-muted-foreground"
              onClick={() => setUnbindOpen(true)}
            >
              {t("sync.unbind")}
            </Button>
          </div>
        </div>
      ) : (
        <div className={showTitle || (isMobile && !paired) ? "mt-3" : ""}>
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
              {reached && (
                <Check
                  className="h-4 w-4 self-center text-emerald-500"
                  aria-label={t("settings.history.goalReached")}
                />
              )}
            </div>
            {today && today.goal > 0 ? (
              <div className="mt-2">
                <WaterProgress
                  value={percent}
                  segments={segments}
                  aria-label={t("crossDevice.todayTotal")}
                />
                {segments && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-4 text-muted-foreground">
                    {today.localAmount > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <span
                          aria-hidden
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            background:
                              "linear-gradient(90deg, var(--water-local-from), var(--water-local-to))",
                          }}
                        />
                        {t("crossDevice.thisDevice")} {today.localAmount} ml
                      </span>
                    )}
                    {today.remoteAmount > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <span
                          aria-hidden
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            background:
                              "linear-gradient(90deg, var(--water-remote-from), var(--water-remote-to))",
                          }}
                        />
                        {remoteDeviceLabel} {today.remoteAmount} ml
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {bothLoggedToday ? (
            <div className="relative mt-2 overflow-hidden rounded-lg border border-border/70 bg-card py-3 pl-4 pr-3">
              <span
                className="absolute inset-y-0 left-0 w-[3px] bg-gradient-to-b from-sky-500 to-indigo-500"
                aria-hidden
              />
              <p className="text-xs leading-5 text-muted-foreground">
                {t("crossDevice.dedupeHint")}
              </p>
              {isMobile && onUpgrade ? (
                <button
                  type="button"
                  onClick={() => {
                    trackFunnel("pro_cta_click", {
                      surface: "duplicate_hint",
                      channel: "play",
                    });
                    onUpgrade();
                  }}
                  className="mt-1 inline-flex text-left text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                >
                  {t("crossDevice.dedupeHintCta")}
                </button>
              ) : (
                <Link
                  href="/setting/pro/?from=duplicate_hint"
                  onClick={() =>
                    trackFunnel("pro_cta_click", {
                      surface: "duplicate_hint",
                      channel: "play",
                    })
                  }
                  className="mt-1 inline-flex text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                >
                  {t("crossDevice.dedupeHintCta")}
                </Link>
              )}
            </div>
          ) : null}

          <div className="mt-2 rounded-lg border px-3">
            {state.devices.map((device, index) => (
              <div
                key={device.deviceId || device.uid}
                className={`flex items-center gap-2.5 py-2.5 ${
                  index > 0 ? "border-t border-border/60" : ""
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  {isPhoneDevice(device) ? (
                    <Smartphone className="h-3.5 w-3.5" aria-hidden />
                  ) : (
                    <Monitor className="h-3.5 w-3.5" aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium leading-tight">
                    {deviceDisplayName(device, t)}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] leading-tight text-muted-foreground">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        device.online
                          ? "bg-emerald-500"
                          : "bg-muted-foreground/40"
                      }`}
                      aria-hidden
                    />
                    <span className="truncate">
                      {device.isSelf
                        ? `${t("crossDevice.thisDevice")} · ${deviceStatus(device)}`
                        : deviceStatus(device)}
                    </span>
                  </p>
                </div>
                {!device.isSelf && device.deviceId ? (
                  <button
                    type="button"
                    className="shrink-0 text-[11px] text-muted-foreground underline underline-offset-2"
                    onClick={() => {
                      setActionError(null);
                      setRemoveTarget(device.deviceId);
                    }}
                  >
                    {t("crossDevice.remove")}
                  </button>
                ) : null}
              </div>
            ))}
          </div>

          {/* 配对成功但还没有手机端：给一条明确的安装入口，否则用户会以为
              只能在两台电脑之间用。 */}
          {!isMobile && !state.devices.some(isPhoneDevice) ? (
            <button
              type="button"
              className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2"
              onClick={openOtherDevice}
            >
              <Download className="h-3 w-3" aria-hidden />
              {t("crossDevice.installMobile")}
            </button>
          ) : null}

          {/* Pro 包里这段说明被合并进下方升级卡；开源桌面包由下方的
              Pro 桌面包提醒卡承担同一职责，freeNote 只给剩余形态兜底。 */}
          {!upgradeSlot && !(variant === "desktop" && !isProEdition) ? (
            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
              {t("crossDevice.freeNote")}
            </p>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="min-h-9 text-muted-foreground"
              onClick={() => setUnbindOpen(true)}
            >
              {t("sync.unbind")}
            </Button>
          </div>

          {/* 已连接时也保留装电脑版的入口：这张卡里其他设备只有手机时，
              用户需要知道还可以再连一台电脑。和未配对时同一套卡片样式。 */}
          {isMobile ? (
            <button
              type="button"
              className="mt-2 flex w-full items-start gap-2.5 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-muted/40"
              onClick={openOtherDevice}
            >
              <Monitor
                className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium">
                  {t("crossDevice.installDesktop")}
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                  {t("sync.desktopDownloadHint")}
                </span>
              </span>
              <ChevronRight
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                aria-hidden
              />
            </button>
          ) : null}
        </div>
      )}

      {shownError ? (
        <p className="mt-2 text-xs text-destructive">{shownError}</p>
      ) : null}

      {/* 升级引导只在配对完成后出现：同步还没建起来就先推销，会打断「先配对」。 */}
      {state.room && isCrossDevicePaired(state.room) ? (
        upgradeSlot ? (
          <div className="mt-3 border-t border-border/60 pt-3">{upgradeSlot}</div>
        ) : variant === "desktop" && !isProEdition ? (
          /* 开源桌面包：没有 SyncGate 的升级 footer，内建同款 Pro 桌面包提醒。 */
          <div className="mt-3 border-t border-border/60 pt-3">
            <FreeDesktopProUpsell />
          </div>
        ) : null
      ) : null}

      <Dialog
        open={replaceOpen}
        onOpenChange={(open) => {
          if (busy === null) setReplaceOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("sync.replaceTitle")}</DialogTitle>
            <DialogDescription>{t("sync.replaceDesc")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy !== null}
              onClick={() => setReplaceOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={busy !== null}
              onClick={() => {
                setReplaceOpen(false);
                void attemptJoin(true);
              }}
            >
              {t("sync.replaceConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (busy === null && !open) setRemoveTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("sync.removeDeviceTitle")}</DialogTitle>
            <DialogDescription>
              {t("sync.removeDeviceDesc", {
                device: removeTargetDevice ? deviceDisplayName(removeTargetDevice, t) : "",
              })}
            </DialogDescription>
          </DialogHeader>
          {actionError && busy === null ? (
            <p role="alert" className="text-xs text-destructive">
              {errorMessage(actionError)}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy !== null}
              onClick={() => setRemoveTarget(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={busy !== null}
              onClick={confirmRemove}
            >
              {busy === "remove" && <Spinner />}
              {t("crossDevice.confirmRemove")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 解绑会改变「谁负责提醒」，误触的代价是另一端突然不响，所以和移除一样走弹窗确认。 */}
      <Dialog
        open={unbindOpen}
        onOpenChange={(open) => {
          if (busy === null) setUnbindOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("sync.unbindTitle")}</DialogTitle>
            <DialogDescription>{t("sync.unbindDesc")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy !== null}
              onClick={() => setUnbindOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={busy !== null}
              onClick={() =>
                void run("unbind", async () => {
                  await unbindCrossDevice(true);
                  setUnbindOpen(false);
                })
              }
            >
              {busy === "unbind" && <Spinner />}
              {t("crossDevice.confirmUnbind")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 桌面端装手机版：二维码比跳浏览器更能装成，弹窗里只留一张码和一个兜底链接。 */}
      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("crossDevice.scanTitle")}</DialogTitle>
            <DialogDescription>{t("crossDevice.scanHint")}</DialogDescription>
          </DialogHeader>
          <div className="flex justify-center py-1">
            <PlayStoreQr size={148} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setQrOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={() => {
                void openUrl(PLAY_STORE_URL).catch(() => {});
                setQrOpen(false);
              }}
            >
              {t("crossDevice.openInBrowser")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
