"use client";

/**
 * 免费桌面版 + 账号已在手机买断 Pro 时的下载引导。
 *
 * 免费包没有 Pro 实现，但权益仍按 uid 读取：检测到已买断就必须明确告诉
 * 用户「去换 Pro 桌面版」，否则看起来像钱花了功能没到。这里用的是共享区
 * `useCloudEntitlement`（直读 Firestore），公开仓 stub 也能读到买断。
 *
 * 强提醒只弹一次，之后靠侧边栏常驻入口 + 红点兜底：用户点掉弹窗后仍能从
 * 任何页面找到升级入口。三态按 uid 存本地，换账号不继承忽略状态。
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { AlertTriangle, Download, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { arch, platform } from "@tauri-apps/plugin-os";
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
import { isProEdition } from "@/lib/edition";
import { isProUnlocked } from "@/lib/entitlement";
import { PRO_DESKTOP_URL, resolveProDesktopUrl } from "@/lib/pro-links";
import { track, trackFunnel, trackOnce, type ProSurface } from "@/lib/analytics";
import {
  parseProNudgeState,
  proNudgeKey,
  shouldShowProNudgeDialog,
  shouldShowProNudgeDot,
  type ProNudgeState,
} from "@/lib/pro-desktop-nudge";
import { useCloudEntitlement } from "@/hooks/use-cloud-entitlement";
import { useCloudAccount } from "@/hooks/use-cloud-account";

/** 统一入口：所有「下载 Pro 桌面版」点击都经这里，顺手灭红点。 */
export function openProDesktop(surface: ProSurface): void {
  markProNudgeSeen();
  trackFunnel("pro_cta_click", { surface, channel: "desktop" });
  let url = PRO_DESKTOP_URL;
  try {
    url = resolveProDesktopUrl(platform(), arch());
  } catch {
    // 浏览器预览 / os 权限未授予：回落到官网下载页自选。
  }
  void openUrl(url).catch(() => {});
}

/* -------------------------------------------------------------------------- */
/* 三态 store：弹窗与红点共享同一份状态，避免两处各读一次本地存储而漂移。 */
/* -------------------------------------------------------------------------- */

interface NudgeSnapshot {
  uid: string | null;
  state: ProNudgeState;
  /**
   * 登录触发的强提醒（会话级）：用户本会话亲手登录且权益确认买断时置位，
   * 不受「稍后」状态与 /setting/pro 页面抑制影响。关弹窗/点下载即清除。
   */
  loginPrompt: boolean;
}

const INITIAL: NudgeSnapshot = { uid: null, state: "seen", loginPrompt: false };
let snapshot: NudgeSnapshot = INITIAL;
const listeners = new Set<() => void>();

/**
 * 登录成功信号（use-cloud-account 在换取凭据成功后派发）。
 * armed 表示「本会话有过一次登录」，等权益确认买断后消费掉并弹一次强提醒；
 * 冷启动恢复的持久化身份不会置位，所以不会变成每次启动都弹。
 */
let loginPromptArmed = false;

const SIGNED_IN_EVENT = "shui:signed-in";

if (typeof window !== "undefined") {
  window.addEventListener(SIGNED_IN_EVENT, () => {
    loginPromptArmed = true;
  });
}

function publish(patch: Partial<NudgeSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) listener();
}

/** 换 uid 时重新读该账号的状态；没登录一律 seen（不提醒）。 */
function syncUid(uid: string | null): void {
  if (snapshot.uid === uid) return;
  if (!uid || typeof window === "undefined") {
    publish({ uid, state: "seen" });
    return;
  }
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(proNudgeKey(uid));
  } catch {
    // 隐私模式读不到就当首次，宁可多提醒一次。
  }
  publish({ uid, state: parseProNudgeState(raw) });
}

function persist(uid: string | null, state: ProNudgeState): void {
  if (!uid || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(proNudgeKey(uid), state);
  } catch {
    // 写不进去只影响下次冷启动，本次会话仍按新状态渲染。
  }
  if (snapshot.uid === uid) publish({ state });
}

function markProNudgeSeen(): void {
  persist(snapshot.uid, "seen");
  loginPromptArmed = false;
  if (snapshot.loginPrompt) publish({ loginPrompt: false });
}

function dismissProNudge(): void {
  persist(snapshot.uid, "later");
  loginPromptArmed = false;
  if (snapshot.loginPrompt) publish({ loginPrompt: false });
  track("pro_desktop_nudge_dismiss");
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => snapshot;
const getServerSnapshot = () => INITIAL;

export interface ProDesktopNudge {
  /** 前置条件是否满足：免费包 + 已登录 + 服务端确认买断。 */
  eligible: boolean;
  state: ProNudgeState;
  showDialog: boolean;
  /** 登录触发的会话级强提醒；不受三态与页面抑制影响，弹一次即清。 */
  loginPrompt: boolean;
  showDot: boolean;
  dismiss: () => void;
  markSeen: () => void;
}

export function useProDesktopNudge(): ProDesktopNudge {
  const { account } = useCloudAccount();
  const uid = account?.uid ?? null;
  const { entitlement, loading, uncertain } = useCloudEntitlement();
  const { uid: storeUid, state, loginPrompt } = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );

  // 登录态是异步恢复的；uid 落定后再同步该账号的三态，避免首帧用旧账号状态。
  useEffect(() => {
    syncUid(uid);
  }, [uid]);

  // 首帧 storeUid 还没跟上 uid 时按 seen 处理，宁可晚一帧弹，不能拿旧账号的
  // 「已忽略」压住新账号的强提醒。
  const currentState = storeUid === uid ? state : "seen";
  const eligible =
    !isProEdition &&
    Boolean(uid) &&
    !loading &&
    !uncertain &&
    isProUnlocked(entitlement);

  // 本会话登录成功后，一旦权益确认买断就消费掉 armed 标记，强制弹一次
  // 强提醒——哪怕这个账号之前点过「稍后」。登录后 Pro 功能依然用不了，
  // 是最需要被告知「去下载 Pro 桌面版」的时刻，静默就是流失。
  useEffect(() => {
    if (!eligible || !loginPromptArmed) return;
    loginPromptArmed = false;
    publish({ loginPrompt: true });
  }, [eligible]);

  const showDialog = eligible && (loginPrompt || shouldShowProNudgeDialog(currentState));

  const dismiss = useCallback(() => dismissProNudge(), []);
  const markSeen = useCallback(() => markProNudgeSeen(), []);

  return {
    eligible,
    state: currentState,
    showDialog,
    loginPrompt: eligible && loginPrompt,
    showDot: eligible && shouldShowProNudgeDot(currentState),
    dismiss,
    markSeen,
  };
}

/* -------------------------------------------------------------------------- */
/* 弹窗：强提醒，明确写出「装了 Pro 才能用 Pro 功能」 */
/* -------------------------------------------------------------------------- */

const UPGRADE_FEATURE_KEYS: readonly MessageKey[] = [
  "pro.compare.row.ring.label",
  "pro.compare.row.takeover.label",
  "pro.compare.row.records.label",
  "pro.compare.row.settings.label",
  "pro.compare.row.heatmap.label",
  "pro.compare.row.export.label",
];

/**
 * 模态强提醒。挂在设置布局上，移动端走 `/` 的 MobileApp，天然不会触发。
 * Open 由三态驱动：只有 unseen 打开；点关闭/稍后写 later，不再弹。
 */
export function ProDesktopUpgradeDialog() {
  const { t } = useI18n();
  const { showDialog, dismiss, loginPrompt } = useProDesktopNudge();
  const pathname = usePathname();
  // 升级页本身已有同款说明卡与下载按钮，常规三态弹窗不再压一层；
  // 但登录触发的会话级强提醒例外——登录就发生在 Pro 页，正是
  // 「登录完 Pro 功能还用不了」的第一时刻，必须立刻盖上来讲清楚。
  const suppressed = Boolean(pathname?.startsWith("/setting/pro") && !loginPrompt);
  const visible = showDialog && !suppressed;
  // 弹窗曝光只在真正可见时上报：被 Pro 页抑制时不记。
  const dialogShown = useRef(false);
  useEffect(() => {
    if (!visible) {
      dialogShown.current = false;
      return;
    }
    if (dialogShown.current) return;
    dialogShown.current = true;
    const reason = loginPrompt ? "login_nudge" : "desktop_build_nudge";
    trackOnce(`pro_view:desktop_build:${reason}`, "pro_view", {
      surface: "desktop_build_banner",
      reason,
      channel: "desktop",
    });
  }, [visible, loginPrompt]);
  if (suppressed) return null;

  return (
    <Dialog
      open={showDialog}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="mb-1 flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/15">
            <AlertTriangle
              className="h-5 w-5 text-amber-600 dark:text-amber-400"
              aria-hidden
            />
          </div>
          <DialogTitle>{t("pro.desktopBuild.title")}</DialogTitle>
          <DialogDescription>
            {t("pro.upgrade.dialog.notice")}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border bg-muted/40 p-3">
          <p className="text-xs font-medium leading-5">
            {t("pro.upgrade.dialog.blocked")}
          </p>
          <ul className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {UPGRADE_FEATURE_KEYS.map((key) => (
              <li
                key={key}
                className="flex items-start gap-1.5 text-xs leading-5 text-muted-foreground"
              >
                <X
                  className="mt-0.5 h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden
                />
                {t(key)}
              </li>
            ))}
          </ul>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={dismiss}>
            {t("pro.desktopBuild.dismiss")}
          </Button>
          <Button onClick={() => openProDesktop("desktop_build_banner")}>
            <Download className="mr-1 h-4 w-4" aria-hidden />
            {t("pro.desktopBuild.cta")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 兼容旧导出名：设置布局里原来挂的是横幅，现已换成模态。
 * 保留空实现只是避免外部引用断掉，本身不渲染任何东西。
 */
export function ProDesktopBuildBanner(): null {
  return null;
}
