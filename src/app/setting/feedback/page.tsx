"use client";

import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { useRouter } from "next/navigation";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ArrowLeft, Copy, Lock, Mail, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";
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

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 桌面端反馈页，与移动端 FeedbackSheet 共用 feedback.ts 的投递层与文案：
 * 分类 → 正文 → 选填回信邮箱 → 拉起系统邮件客户端。
 * 不谎报「提交成功」，拉不起邮件 App 时提供复制邮箱兜底。
 */
export default function FeedbackPage() {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [category, setCategory] = useState<FeedbackCategory>(
    FEEDBACK_CATEGORIES[0]
  );
  const [message, setMessage] = useState("");
  const [replyEmail, setReplyEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [version, setVersion] = useState("");

  useEffect(() => {
    getVersion().then(setVersion).catch(() => {});
    track("feedback_view", { platform: "desktop" });
  }, []);

  const trimmedMessage = message.trim();
  const trimmedReply = replyEmail.trim();
  const messageInvalid = trimmedMessage.length === 0;
  const replyInvalid = trimmedReply.length > 0 && !EMAIL_PATTERN.test(trimmedReply);

  const copyEmail = async () => {
    try {
      await writeText(FEEDBACK_EMAIL);
      track("feedback_copy_email", { platform: "desktop" });
      toast.success(t("feedback.emailCopied"));
    } catch {
      toast.error(t("feedback.copyFailed"));
    }
  };

  const showMailUnavailable = () => {
    track("feedback_mail_unavailable", { platform: "desktop" });
    toast.error(t("feedback.mailUnavailable"), {
      description: t("feedback.mailFallbackHint"),
      duration: 8000,
      action: {
        label: t("feedback.copyEmail"),
        onClick: () => void copyEmail(),
      },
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
    track("feedback_submit", { category, locale, platform: "desktop" });

    try {
      const environment = await loadAppEnvironment();
      await submitFeedback({
        message: trimmedMessage,
        category,
        locale,
        version,
        platform: "desktop",
        environment,
        replyEmail: trimmedReply || undefined,
      });
      track("feedback_sent", { category, locale, platform: "desktop" });
      setMessage("");
      setReplyEmail("");
      toast.success(t("feedback.sent"));
    } catch (error) {
      // 没有 Firebase 配置（纯 Web 预览）时保持原来的邮件路径。
      if (error instanceof FeedbackCloudUnavailableError) {
        await sendByEmail();
        return;
      }
      track("feedback_send_failed", { category, locale, platform: "desktop" });
      toast.error(t("feedback.sendFailed"), {
        description: t("feedback.sendFailedHint"),
        duration: 8000,
        action: {
          label: t("feedback.sendByEmail"),
          onClick: () => void sendByEmail(),
        },
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label={t("feedback.back")}
          onClick={() => router.push("/setting/about/")}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h3 className="text-lg font-medium">{t("feedback.title")}</h3>
      </div>

      <div className="mb-4 rounded-lg border bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 p-4 dark:from-blue-950/50 dark:via-indigo-950/40 dark:to-purple-950/40">
        <div className="mb-2 flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Mail className="h-4 w-4" />
          </span>
          <span className="text-sm font-semibold">{t("feedback.hero.title")}</span>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t("feedback.hero.subtitle")}
        </p>
      </div>

      <div className="mb-4 rounded-lg border p-4 shadow-xs">
        <label className="mb-3 block text-sm font-medium">
          {t("feedback.category.label")}
        </label>
        <div className="flex flex-wrap gap-2">
          {FEEDBACK_CATEGORIES.map((item) => {
            const selected = item === category;
            return (
              <button
                key={item}
                type="button"
                disabled={submitting}
                aria-pressed={selected}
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
      </div>

      <div className="mb-4 rounded-lg border p-4 shadow-xs">
        <label htmlFor="feedback-message" className="mb-1 block text-sm font-medium">
          {t("feedback.content.label")}
        </label>
        <p className="mb-3 text-xs text-muted-foreground">
          {t("feedback.content.hint")}
        </p>
        <textarea
          id="feedback-message"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          disabled={submitting}
          maxLength={MAX_FEEDBACK_LENGTH}
          rows={7}
          placeholder={t("feedback.content.placeholder")}
          className="w-full resize-y rounded-lg border border-input bg-background p-3 text-sm leading-6 text-foreground placeholder:text-muted-foreground/70 focus:border-ring focus:outline-none"
        />
        <p className="mt-1 text-right text-xs text-muted-foreground tabular-nums">
          {message.length} / {MAX_FEEDBACK_LENGTH}
        </p>
      </div>

      <div className="mb-4 rounded-lg border p-4 shadow-xs">
        <label htmlFor="feedback-reply" className="mb-1 block text-sm font-medium">
          {t("feedback.reply.label")}
        </label>
        <p className="mb-3 text-xs text-muted-foreground">
          {t("feedback.reply.hint")}
        </p>
        <input
          id="feedback-reply"
          type="email"
          value={replyEmail}
          onChange={(event) => setReplyEmail(event.target.value)}
          disabled={submitting}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          inputMode="email"
          placeholder={t("feedback.reply.placeholder")}
          className={cn(
            "h-10 w-full rounded-lg border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none",
            replyInvalid ? "border-destructive" : "border-input focus:border-ring"
          )}
        />
        {replyInvalid && (
          <p className="mt-1 text-xs text-destructive">
            {t("feedback.reply.invalid")}
          </p>
        )}
      </div>

      <div className="mb-4 flex gap-2 rounded-lg bg-primary/10 p-3">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p className="text-xs leading-5 text-muted-foreground">
          {t("feedback.privacy")}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <Button
          size="lg"
          disabled={messageInvalid || replyInvalid || submitting}
          onClick={() => void submit()}
        >
          <Send className="mr-2 h-4 w-4" />
          {submitting ? t("feedback.submitting") : t("feedback.submit")}
        </Button>
        <Button variant="ghost" size="lg" onClick={() => void copyEmail()}>
          <Copy className="mr-2 h-4 w-4" />
          {t("feedback.copyEmail")}
        </Button>
      </div>
    </div>
  );
}
