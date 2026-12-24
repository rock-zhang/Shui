"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getVersion } from "@tauri-apps/api/app";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ChevronLeft,
  Copy,
  Mail,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useEdgeSwipeBack } from "@/hooks/use-edge-swipe-back";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { usePlatform } from "@/hooks/use-platform";
import { useSlideIn } from "@/hooks/use-slide-in";
import { useI18n } from "@/lib/i18n";
import {
  buildFeedbackMailto,
  CATEGORY_MESSAGE_KEYS,
  FEEDBACK_CATEGORIES,
  FEEDBACK_EMAIL,
  FeedbackCloudUnavailableError,
  loadAppEnvironment,
  MAX_FEEDBACK_LENGTH,
  submitFeedback,
  type FeedbackCategory,
} from "@/lib/feedback";
import { MobileSection } from "./ui";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 全屏反馈面板，交互对齐 easy china 的 FeedbackScreen：
 * 分类选择 → 正文 → 选填回信邮箱 → 隐私说明 → 拉起系统邮件客户端。
 * 拉不起邮件 App 时不谎报成功，提供复制邮箱兜底。
 */
export function FeedbackSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [category, setCategory] = useState<FeedbackCategory>(
    FEEDBACK_CATEGORIES[0]
  );
  const [message, setMessage] = useState("");
  const [replyEmail, setReplyEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [version, setVersion] = useState("");

  useEffect(() => {
    if (!open) return;
    getVersion().then(setVersion).catch(() => {});
    track("feedback_view");
  }, [open]);

  // 和其它二级页同一套推入/退出：整屏从右滑入，不做淡入。
  // 它原先直接 `if (!open) return null`，所以点「意见反馈」是硬切一屏。
  const { isIOS } = usePlatform();
  // 同一个 ref：焦点陷阱锁住它，边缘返回手势也直接在它上面写 transform
  // （绕开 React state，避免每帧重渲染导致不跟手）。
  const sheetRef = useRef<HTMLDivElement>(null);
  const { mounted, style, handleTransitionEnd } = useSlideIn(open);

  // iOS：左边缘右滑返回；表单里正在输入时也先收键盘再滑动。位移直接写进
  // sheetRef，不触发重渲染。
  const edgeSwipe = useEdgeSwipeBack({
    enabled: isIOS,
    onClose,
    targetRef: sheetRef,
  });

  // 焦点陷阱：读屏用户打开反馈页后只在表单内走，不串回「我的」页。
  useFocusTrap(sheetRef, mounted);

  // 面板打开时吃掉 Android 返回键，避免一次返回就退出 App。
  // 用 mounted 而不是 open：退场动画播完才注销返回键接管。
  useBackToClose(mounted, onClose);

  if (!mounted) return null;

  const trimmedMessage = message.trim();
  const trimmedReply = replyEmail.trim();
  const messageInvalid = trimmedMessage.length === 0;
  const replyInvalid = trimmedReply.length > 0 && !EMAIL_PATTERN.test(trimmedReply);

  const copyEmail = async () => {
    try {
      await writeText(FEEDBACK_EMAIL);
      track("feedback_copy_email");
      toast.success(t("feedback.emailCopied"));
    } catch {
      toast.error(t("feedback.copyFailed"));
    }
  };

  const showMailUnavailable = () => {
    track("feedback_mail_unavailable");
    toast.error(t("feedback.mailUnavailable"), {
      description: t("feedback.mailFallbackHint"),
      action: { label: t("feedback.copyEmail"), onClick: () => void copyEmail() },
    });
  };

  /** 云端不可用时的兜底：仍然只负责生成邮件草稿，不谎报已发送。 */
  const sendByEmail = async () => {
    try {
      const environment = await loadAppEnvironment();
      await openUrl(
        buildFeedbackMailto({
          message: trimmedMessage,
          category,
          locale,
          version,
          environment,
          replyEmail: trimmedReply || undefined,
        })
      );
      toast.info(t("feedback.mailOpened"));
    } catch {
      showMailUnavailable();
    }
  };

  const submit = async () => {
    if (messageInvalid || replyInvalid || submitting) return;

    setSubmitting(true);
    track("feedback_submit", { category, locale });

    try {
      const environment = await loadAppEnvironment();
      await submitFeedback({
        message: trimmedMessage,
        category,
        locale,
        version,
        platform: isIOS ? "ios" : "android",
        environment,
        replyEmail: trimmedReply || undefined,
      });
      track("feedback_sent", { category, locale });
      setMessage("");
      setReplyEmail("");
      toast.success(t("feedback.sent"));
      onClose();
    } catch (error) {
      // 没有 Firebase 配置时保持原来的邮件路径。
      if (error instanceof FeedbackCloudUnavailableError) {
        await sendByEmail();
        return;
      }
      track("feedback_send_failed", { category, locale });
      toast.error(t("feedback.sendFailed"), {
        description: t("feedback.sendFailedHint"),
        action: { label: t("feedback.sendByEmail"), onClick: () => void sendByEmail() },
      });
    } finally {
      setSubmitting(false);
    }
  };

  const sheet = (
    <div
      ref={sheetRef}
      tabIndex={-1}
      className="mobile-root fixed inset-0 z-50 flex flex-col bg-background"
      style={{ ...style, touchAction: isIOS ? "pan-y" : undefined }}
      onTransitionEnd={handleTransitionEnd}
      {...edgeSwipe.handlers}
      role="dialog"
      aria-modal="true"
      aria-label={t("feedback.title")}
    >
      {/* 安全区已由 .mobile-root 的 padding-top 让出，这里不能再加一次
          env(safe-area-inset-top)，否则状态栏下方会多出一条空白。
          导航栏与 MobileSettingsPage 保持同一套结构：左侧「‹ 上一页标题」
          居中标题，避免反馈页箭头样式和其他二级页不一致。 */}
      <header className="relative flex min-h-11 shrink-0 items-center justify-center border-b-[0.5px] border-border/60 px-14">
        <button
          type="button"
          onClick={onClose}
          aria-label={t("feedback.back")}
          className="absolute left-1 inline-flex min-h-11 max-w-[45%] items-center gap-0.5 rounded-lg pl-1 pr-2 text-[15px] text-primary transition-opacity active:opacity-60"
        >
          <ChevronLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="truncate">{t("mobile.tab.me")}</span>
        </button>
        <h1 className="truncate text-[17px] font-semibold leading-tight tracking-tight">
          {t("feedback.title")}
        </h1>
      </header>

      <div
        data-kb-avoid
        className="mobile-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3"
      >
        {/* 头部说明 */}
        <div className="mb-3 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 p-4 dark:from-blue-950/40 dark:to-indigo-950/30">
          <div className="mb-2 flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Mail className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold">
              {t("feedback.hero.title")}
            </span>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {t("feedback.hero.subtitle")}
          </p>
        </div>

        {/* 反馈类型 */}
        <MobileSection title={t("feedback.category.label")}>
          <div className="flex flex-wrap gap-2">
            {FEEDBACK_CATEGORIES.map((item) => {
              const selected = item === category;
              return (
                <button
                  key={item}
                  type="button"
                  disabled={submitting}
                  aria-pressed={selected}
                  data-mobile-press
                  onClick={() => setCategory(item)}
                  className={cn(
                    "min-h-9 rounded-full border px-3 text-xs font-medium transition-colors",
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border/70 bg-muted/40 text-muted-foreground hover:bg-muted"
                  )}
                >
                  {t(CATEGORY_MESSAGE_KEYS[item])}
                </button>
              );
            })}
          </div>
        </MobileSection>

        {/* 反馈正文 */}
        <MobileSection
          title={t("feedback.content.label")}
          description={t("feedback.content.hint")}
        >
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            disabled={submitting}
            maxLength={MAX_FEEDBACK_LENGTH}
            rows={6}
            aria-label={t("feedback.content.label")}
            placeholder={t("feedback.content.placeholder")}
            className="min-h-[9rem] w-full resize-y rounded-xl border border-input bg-background p-3 text-sm leading-6 text-foreground placeholder:text-muted-foreground/70 focus:border-ring focus:outline-none"
          />
          <p className="mt-1 text-right text-[11px] text-muted-foreground tabular-nums">
            {message.length} / {MAX_FEEDBACK_LENGTH}
          </p>
        </MobileSection>

        {/* 回信邮箱（选填） */}
        <MobileSection
          title={t("feedback.reply.label")}
          description={t("feedback.reply.hint")}
        >
          <input
            type="email"
            value={replyEmail}
            onChange={(event) => setReplyEmail(event.target.value)}
            disabled={submitting}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="email"
            aria-label={t("feedback.reply.label")}
            placeholder={t("feedback.reply.placeholder")}
            className={cn(
              "h-11 w-full rounded-xl border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none",
              replyInvalid ? "border-destructive" : "border-input focus:border-ring"
            )}
          />
          {replyInvalid && (
            <p className="mt-1 text-xs text-destructive">
              {t("feedback.reply.invalid")}
            </p>
          )}
        </MobileSection>

        {/* 主操作 */}
        <Button
          className="min-h-12 w-full"
          disabled={messageInvalid || replyInvalid || submitting}
          onClick={() => void submit()}
        >
          {submitting ? (
            <Spinner />
          ) : (
            <Send className="mr-2 h-4 w-4" />
          )}
          {submitting
            ? t("feedback.submitting")
            : t("feedback.submit")}
        </Button>

        <button
          type="button"
          onClick={() => void copyEmail()}
          className="mx-auto mt-3 flex min-h-10 items-center gap-1.5 text-xs font-medium text-muted-foreground"
        >
          <Copy className="h-3.5 w-3.5" />
          {t("feedback.copyEmail")}
        </button>
      </div>
    </div>
  );

  // 必须挂到 body：反馈页由 mobile-app 根节点渲染，而根节点是 overflow-hidden
  // 的容器。Android WebView 会把这种容器里的 fixed 子层和父级裁剪合并，
  // 推入的 transform 过渡被吞掉，表现成「直接硬切」；设置子页与 Pro 介绍页
  // 同属全屏推入页，也统一挂到 body。
  return typeof document === "undefined"
    ? sheet
    : createPortal(sheet, document.body);
}
