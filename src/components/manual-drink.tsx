"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Minus, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { recordDrink } from "@/utils/record-drink";
import { DrinkTypePicker, drinkTypeIcon } from "@/components/drink-type-picker";
import {
  DEFAULT_DRINK_TYPE,
  DRINK_TYPE_LABEL_KEYS,
  type DrinkType,
} from "@/lib/drink-types";
import { trackDrinkRecorded } from "@/lib/analytics";
import { useI18n } from "@/lib/i18n";
import {
  DEFAULT_ALERT,
  DEFAULT_QUICK_AMOUNTS,
  emitRefresh,
  MAX_QUICK_AMOUNT,
  MIN_QUICK_AMOUNT,
  normalizeQuickAmounts,
  readConfig,
  STEP_QUICK_AMOUNT,
  writeConfig,
  type AlertConfig,
} from "@/lib/mobile";

export function ManualDrink({ onRecorded }: { onRecorded: () => void }) {
  const { t } = useI18n();
  const busy = useRef(false);
  const pending = useRef<{ amount: number; id: string; type: DrinkType } | null>(null);
  const [drinkType, setDrinkType] = useState<DrinkType>(DEFAULT_DRINK_TYPE);
  // 饮品类型不常用：默认收起，只显示当前类型 + 「更多」入口。
  const [typeOpen, setTypeOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [amounts, setAmounts] = useState<number[]>([...DEFAULT_QUICK_AMOUNTS]);
  const [draft, setDraft] = useState<number[]>([...DEFAULT_QUICK_AMOUNTS]);
  const [editing, setEditing] = useState(false);
  const [savingAmounts, setSavingAmounts] = useState(false);

  // 快捷杯量与提醒窗口 / 通知 / 托盘共用 `alert.quickAmounts`，
  // 这里只负责读取和编辑，其它消费方各自读同一份配置。
  useEffect(() => {
    let cancelled = false;
    void readConfig<AlertConfig>("alert", DEFAULT_ALERT).then((alert) => {
      if (cancelled) return;
      const next = normalizeQuickAmounts(alert.quickAmounts);
      setAmounts(next);
      setDraft(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit(amount: number) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(false);
    try {
      // A failed/uncertain response keeps its ID for an explicit retry.
      if (!pending.current) {
        pending.current = { amount, id: crypto.randomUUID(), type: drinkType };
      }
      const entry = pending.current;
      const receipt = await recordDrink(entry.amount, entry.id, entry.type);
      pending.current = null;
      trackDrinkRecorded(receipt, entry.amount, "manual_today");
      onRecorded();
    } catch (failure) {
      console.error("手动记录失败:", failure);
      setError(true);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  function adjust(index: number, delta: number) {
    setDraft((previous) =>
      previous.map((value, slot) =>
        slot === index
          ? Math.min(
              MAX_QUICK_AMOUNT,
              Math.max(MIN_QUICK_AMOUNT, value + delta)
            )
          : value
      )
    );
  }

  async function saveAmounts() {
    if (savingAmounts) return;
    setSavingAmounts(true);
    try {
      // 写回时合并当前 alert，避免覆盖目标、间隔等其它字段。
      const alert = await readConfig<AlertConfig>("alert", DEFAULT_ALERT);
      await writeConfig("alert", { ...alert, quickAmounts: draft });
      setAmounts(draft);
      setEditing(false);
      // 提醒窗口 / 托盘 / 系统通知都监听刷新事件，保存后立即切换到新档位。
      emitRefresh();
    } catch (failure) {
      console.error("保存快捷杯量失败:", failure);
      toast.error(t("common.manualDrink.quickAmountsSaveFailed"));
    } finally {
      setSavingAmounts(false);
    }
  }

  const TypeIcon = drinkTypeIcon(drinkType);

  return (
    <section className="mb-4 rounded-lg border p-4" aria-label={t("common.manualDrink.label")}>
      <h4 className="text-sm font-medium">{t("common.manualDrink.title")}</h4>
      <p className="mt-1 text-xs text-muted-foreground">{t("common.manualDrink.description")}</p>
      {editing ? (
        <div className="mt-3 space-y-2">
          {draft.map((amount, index) => (
            <div
              key={index}
              className="flex items-center justify-between gap-2 rounded-md border px-2 py-1"
            >
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8"
                aria-label={t("common.manualDrink.decrease")}
                disabled={savingAmounts || amount <= MIN_QUICK_AMOUNT}
                onClick={() => adjust(index, -STEP_QUICK_AMOUNT)}
              >
                <Minus />
              </Button>
              <span className="w-16 text-center text-sm font-medium tabular-nums">
                {amount}ml
              </span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8"
                aria-label={t("common.manualDrink.increase")}
                disabled={savingAmounts || amount >= MAX_QUICK_AMOUNT}
                onClick={() => adjust(index, STEP_QUICK_AMOUNT)}
              >
                <Plus />
              </Button>
            </div>
          ))}
          <div className="flex gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={savingAmounts}
              onClick={() => setDraft([...DEFAULT_QUICK_AMOUNTS])}
            >
              {t("common.manualDrink.resetQuickAmounts")}
            </Button>
            <Button type="button" size="sm" disabled={savingAmounts} onClick={() => void saveAmounts()}>
              {t("common.manualDrink.done")}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-3 flex items-center gap-3">
            <span className="text-xs font-medium">
              {t("common.manualDrink.typeLabel")}
            </span>
            <Popover open={typeOpen} onOpenChange={setTypeOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={saving || error}
                  aria-label={`${t("common.manualDrink.typeLabel")} · ${t(
                    DRINK_TYPE_LABEL_KEYS[drinkType]
                  )}`}
                  className="h-8 max-w-[16rem] justify-between gap-2 px-2.5 text-xs font-normal"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <TypeIcon
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                    <span className="truncate">
                      {t(DRINK_TYPE_LABEL_KEYS[drinkType])}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
                    {t("common.manualDrink.moreTypes")}
                    <ChevronDown className="size-3.5" aria-hidden />
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-[22rem] p-3">
                <DrinkTypePicker
                  value={drinkType}
                  onChange={(next) => {
                    setDrinkType(next);
                    setTypeOpen(false);
                  }}
                  disabled={saving || error}
                  columns="compact"
                />
              </PopoverContent>
            </Popover>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {amounts.map((amount, index) => (
              <Button
                key={index}
                size="sm"
                variant="outline"
                disabled={saving || error}
                onClick={() => submit(amount)}
              >
                +{amount}ml
              </Button>
            ))}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-8"
              aria-label={t("common.manualDrink.editQuickAmounts")}
              title={t("common.manualDrink.editQuickAmounts")}
              onClick={() => {
                setDraft(amounts);
                setEditing(true);
              }}
            >
              <Pencil />
            </Button>
            {error && <Button size="sm" disabled={saving} onClick={() => submit(pending.current?.amount ?? 100)}>{t("common.manualDrink.retry")}</Button>}
          </div>
        </>
      )}
      <p className={`mt-2 text-xs ${error ? "text-destructive" : "text-muted-foreground"}`} role={error ? "alert" : "status"}>
        {saving ? t("common.manualDrink.saving") : error ? t("common.manualDrink.uncertain") : ""}
      </p>
    </section>
  );
}
