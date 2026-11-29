"use client";

/**
 * 语言选择器：移动端底部抽屉 / 桌面端与外观主题一致的下拉框。
 *
 * 数据源 SUPPORTED_LOCALES + LOCALE_DISPLAY_NAMES 自动生成，新增语言零改动。
 * 「跟随系统」独立首项，附带解析出的系统语言自我称呼（Telegram 式惯例）；
 * 语言一律用自我称呼展示，不随界面语言翻译。点选即切换。
 */
import { useState } from "react";
import { Check, Languages } from "lucide-react";
import { track } from "@/lib/analytics";
import {
  detectSystemLocale,
  LOCALE_DISPLAY_NAMES,
  SUPPORTED_LOCALES,
  useI18n,
  type LanguagePreference,
} from "@/lib/i18n";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { cn } from "@/lib/utils";

function OptionRow({
  name,
  sub,
  selected,
  onSelect,
}: {
  name: string;
  /** 「跟随系统」行的副标题：解析出的系统语言自我称呼。 */
  sub?: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors",
        selected ? "bg-accent font-medium text-primary" : "hover:bg-muted"
      )}
    >
      {sub ? (
        <span className="flex min-w-0 flex-col">
          <span className="text-base leading-6">{name}</span>
          <span className="text-xs font-normal leading-4 text-muted-foreground">
            {sub}
          </span>
        </span>
      ) : (
        <span className="text-base leading-6">{name}</span>
      )}
      {selected ? (
        <Check className="size-4 shrink-0" aria-hidden="true" />
      ) : (
        <span className="size-4 shrink-0" aria-hidden="true" />
      )}
    </button>
  );
}

export function LanguagePicker({ variant }: { variant: "mobile" | "desktop" }) {
  const { t, preference, setPreference } = useI18n();
  const [open, setOpen] = useState(false);
  // Android 返回键关抽屉而不是退 App（桌面/iOS 上是 no-op）。
  useBackToClose(open, () => setOpen(false));
  const systemPreview = LOCALE_DISPLAY_NAMES[detectSystemLocale()];
  const currentLabel =
    preference === "system"
      ? t("language.system")
      : LOCALE_DISPLAY_NAMES[preference];

  function pick(next: LanguagePreference) {
    if (next !== preference) {
      track("language_changed", { from: preference, to: next });
    }
    setPreference(next);
    setOpen(false);
  }

  const options = (
    <div className="flex flex-col gap-1">
      <OptionRow
        name={t("language.system")}
        sub={systemPreview}
        selected={preference === "system"}
        onSelect={() => pick("system")}
      />
      {SUPPORTED_LOCALES.map((locale) => (
        <OptionRow
          key={locale}
          name={LOCALE_DISPLAY_NAMES[locale]}
          selected={preference === locale}
          onSelect={() => pick(locale)}
        />
      ))}
    </div>
  );

  if (variant === "desktop") {
    return (
      <Select
        value={preference}
        onValueChange={(value) => pick(value as LanguagePreference)}
      >
        <SelectTrigger className="w-[150px]" aria-label={t("language.title")}>
          <SelectValue>{currentLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value="system">
            {t("language.system")} · {systemPreview}
          </SelectItem>
          {SUPPORTED_LOCALES.map((locale) => (
            <SelectItem key={locale} value={locale}>
              {LOCALE_DISPLAY_NAMES[locale]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-10 items-center gap-1.5 rounded-md border bg-transparent px-3 text-sm font-normal shadow-xs transition-colors hover:bg-muted/60"
      >
        <Languages
          className="size-3.5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="max-w-[160px] truncate">{currentLabel}</span>
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto max-w-md gap-1 rounded-t-2xl px-4 pb-8 pt-3"
        >
          <div
            className="mx-auto mb-1 h-1 w-9 rounded-full bg-muted-foreground/30"
            aria-hidden="true"
          />
          <SheetTitle className="px-2 pb-1 text-center text-xs font-normal text-muted-foreground">
            {t("language.title")}
          </SheetTitle>
          {options}
        </SheetContent>
      </Sheet>
    </>
  );
}
