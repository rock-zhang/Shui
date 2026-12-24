"use client";

/**
 * 移动端时间滚轮。
 *
 * 原生 `<input type="time">` 在 iOS 与 Android 的 WebView 里各是一套系统弹层，
 * 观感和设置页其它控件对不上，两端也不一致。这里按 UIDatePicker 的轮盘做一套：
 * 两列（时 / 分）滚动吸附、中间高亮带、上下渐隐、每次落档给一次选择触感。
 *
 * 值只在点「完成」时提交：`patchAlert` 会立即写盘并重排原生闹钟，滚轮过程中
 * 每落一档都提交会让系统通知队列被反复重建。
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useBackToClose } from "@/hooks/use-back-to-close";

/** 单行高度与可见行数：5 行是系统滚轮的观感，中间一行即当前值。 */
const ITEM_HEIGHT = 36;
const VISIBLE_ROWS = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ROWS;

const HOURS = Array.from({ length: 24 }, (_, index) =>
  String(index).padStart(2, "0")
);
/** 分钟档位按 10 分钟一档：喝水提醒不需要精确到分，滚轮也更短更好选。 */
const MINUTE_STEP = 10;
const MINUTES = Array.from({ length: 60 / MINUTE_STEP }, (_, index) =>
  String(index * MINUTE_STEP).padStart(2, "0")
);

/** 旧配置里存过非整 10 分钟的值（如 09:05）时，就近对齐到档位（最大 50）。 */
function snapMinute(minute: string): string {
  const n = Number(minute);
  if (!Number.isFinite(n)) return "00";
  const snapped = Math.min(50, Math.max(0, Math.round(n / MINUTE_STEP) * MINUTE_STEP));
  return String(snapped).padStart(2, "0");
}

/** `"09:30"` → `["09", "30"]`；非法输入回退到 09:00。 */
function splitTime(value: string): [string, string] {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return ["09", "00"];
  return [match[1].padStart(2, "0"), snapMinute(match[2])];
}

function WheelColumn({
  values,
  value,
  onChange,
  label,
}: {
  values: string[];
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const nodeRef = useRef<HTMLDivElement>(null);
  const initialIndex = useRef(Math.max(values.indexOf(value), 0));
  const committed = useRef(initialIndex.current);
  const frame = useRef(0);

  // 打开面板时直接落位到当前值；用 layout effect 避免先闪一下 00。
  useLayoutEffect(() => {
    const node = nodeRef.current;
    if (node) node.scrollTop = initialIndex.current * ITEM_HEIGHT;
  }, []);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const handleScroll = () => {
    if (frame.current) return;
    // 滚动事件一帧内会连发多次，合到下一帧再算落档，避免频繁 setState。
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const node = nodeRef.current;
      if (!node) return;
      const index = Math.min(
        values.length - 1,
        Math.max(0, Math.round(node.scrollTop / ITEM_HEIGHT))
      );
      if (index === committed.current) return;
      committed.current = index;
      haptic("selection");
      onChange(values[index]);
    });
  };

  return (
    <div
      ref={nodeRef}
      onScroll={handleScroll}
      role="listbox"
      aria-label={label}
      className="h-full min-w-0 flex-1 snap-y snap-mandatory overflow-y-scroll overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      style={{
        paddingTop: (WHEEL_HEIGHT - ITEM_HEIGHT) / 2,
        paddingBottom: (WHEEL_HEIGHT - ITEM_HEIGHT) / 2,
      }}
    >
      {values.map((item) => (
        <div
          key={item}
          role="option"
          aria-selected={item === value}
          className={
            item === value
              ? "flex snap-center items-center justify-center text-lg font-semibold tabular-nums"
              : "flex snap-center items-center justify-center text-lg tabular-nums text-muted-foreground"
          }
          style={{ height: ITEM_HEIGHT }}
        >
          {item}
        </div>
      ))}
    </div>
  );
}

export function TimeWheelSheet({
  open,
  value,
  title,
  onClose,
  onConfirm,
}: {
  open: boolean;
  /** `HH:mm`。 */
  value: string;
  title: string;
  onClose: () => void;
  onConfirm: (value: string) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<[string, string]>(() => splitTime(value));

  // Android 返回键先关面板，否则会直接把 App 切到后台。
  useBackToClose(open, onClose);

  // 每次打开都从当前配置值重新起算：上一次取消掉的草稿不能留到下一次。
  useEffect(() => {
    if (open) setDraft(splitTime(value));
  }, [open, value]);

  const commit = () => {
    onConfirm(`${draft[0]}:${draft[1]}`);
    onClose();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        /* 首启引导（z-60）会盖住默认 z-50 的面板，遮罩一并抬高：
           面板打开期间引导退到遮罩下面，滚轮始终是可操作的最上层。 */
        overlayClassName="z-[65]"
        className="z-[65] mx-auto max-w-sm rounded-t-2xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div
          data-sheet-drag
          aria-hidden
          className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/40"
        />
        <p className="pt-1 text-center text-sm font-medium">{title}</p>

        <div className="relative" style={{ height: WHEEL_HEIGHT }}>
          {/* 中间高亮带：系统滚轮用一条淡色底标出当前行。 */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-lg bg-muted/70"
            style={{ height: ITEM_HEIGHT }}
          />
          <div
            className="relative flex h-full items-center"
            style={{
              maskImage:
                "linear-gradient(to bottom, transparent, black 26%, black 74%, transparent)",
              WebkitMaskImage:
                "linear-gradient(to bottom, transparent, black 26%, black 74%, transparent)",
            }}
          >
            <WheelColumn
              values={HOURS}
              value={draft[0]}
              onChange={(hour) => setDraft((prev) => [hour, prev[1]])}
              label={t("mobile.timeWheel.hour")}
            />
            <span
              aria-hidden
              className="shrink-0 px-1 text-lg font-semibold text-muted-foreground"
            >
              :
            </span>
            <WheelColumn
              values={MINUTES}
              value={draft[1]}
              onChange={(minute) => setDraft((prev) => [prev[0], minute])}
              label={t("mobile.timeWheel.minute")}
            />
          </div>
        </div>

        <div className="flex gap-2 pb-1">
          <Button variant="ghost" className="min-h-11 flex-1" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button className="min-h-11 flex-1" onClick={commit}>
            {t("common.done")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
