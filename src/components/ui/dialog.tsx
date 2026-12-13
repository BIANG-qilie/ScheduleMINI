import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const dismissStack: Array<() => void> = [];

type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  /** 标题上方的短标；缺省不显示 */
  eyebrow?: string;
  /** 编辑器等长表单：收紧滚动区、粘性底栏 */
  dense?: boolean;
  /** 宽幅组合面板（编辑器） */
  panel?: boolean;
  /** 贴底的矮层，大约占屏幕三分之一 */
  third?: boolean;
  /** 内容自己排版：去掉内边距，正文区交给子节点滚动 */
  flush?: boolean;
  /** 标题左侧，例如返回 */
  leading?: React.ReactNode;
  /** 标题右侧、关闭按钮之前 */
  accessory?: React.ReactNode;
  /** 视觉标题。缺省用 title；对话框无障碍名仍是 title */
  heading?: string;
  headingClassName?: string;
  centerHeading?: boolean;
  style?: React.CSSProperties;
  /**
   * 仅手机：整张卡片离底边的距离（px）。
   * 桌面端仍居中，不使用这个值。
   */
  mobileLift?: number;
};

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
  eyebrow,
  dense = false,
  panel = false,
  third = false,
  flush = false,
  leading,
  accessory,
  heading,
  headingClassName,
  centerHeading = false,
  mobileLift,
  style,
}: DialogProps) {
  const dragStart = React.useRef<number | null>(null);
  const [dragY, setDragY] = React.useState(0);

  React.useEffect(() => {
    if (!open) return;
    const dismiss = () => onOpenChange(false);
    dismissStack.push(dismiss);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (dismissStack[dismissStack.length - 1] !== dismiss) return;
      event.preventDefault();
      onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      const index = dismissStack.lastIndexOf(dismiss);
      if (index >= 0) dismissStack.splice(index, 1);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  if (!open) return null;

  const closeButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="shrink-0"
      aria-label="关闭"
      onClick={() => onOpenChange(false)}
    >
      <X className="h-4 w-4" aria-hidden />
    </Button>
  );
  const titleNode = (
    <h2
      className={cn(
        "font-display font-medium leading-none tracking-tight text-[var(--color-ink)]",
        third ? "text-lg" : "text-[1.65rem]",
        eyebrow && !centerHeading && "mt-1",
        headingClassName,
      )}
    >
      {heading ?? title}
    </h2>
  );

  // 此刻页有位移动画和滚动裁剪。对话框留在那一块里时，fixed 盖不住顶栏。
  return createPortal(
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4",
        mobileLift != null && "update-dialog-lift",
      )}
      style={
        mobileLift == null
          ? undefined
          : ({ "--update-dialog-lift": `${mobileLift}px` } as React.CSSProperties)
      }
    >
      <button
        type="button"
        aria-label={`关闭${title}`}
        className="absolute inset-0 bg-[color-mix(in_oklab,var(--color-ink)_46%,transparent)] backdrop-blur-[2px]"
        onClick={() => onOpenChange(false)}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "sheet-in relative z-10 flex w-full flex-col overflow-hidden border border-[var(--color-line)] bg-[var(--color-surface)] shadow-[var(--shadow-sheet)]",
          "max-h-[min(94vh,900px)] rounded-t-3xl sm:rounded-3xl",
          panel
            ? "sm:max-w-[920px]"
            : dense
              ? "sm:max-w-md"
              : "sm:max-w-lg",
          !panel && !dense && !third && !flush && "p-5 sm:p-6",
          third && "create-sheet",
          className,
        )}
        style={{
          ...style,
          ...(dragY > 0 ? { transform: `translateY(${dragY}px)` } : {}),
        }}
      >
        <div
          className="sheet-grip"
          aria-hidden
          onPointerDown={(e) => {
            dragStart.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (dragStart.current == null) return;
            setDragY(Math.max(0, e.clientY - dragStart.current));
          }}
          onPointerUp={() => {
            const pulled = dragY;
            dragStart.current = null;
            setDragY(0);
            if (pulled > 90) onOpenChange(false);
          }}
          onPointerCancel={() => {
            dragStart.current = null;
            setDragY(0);
          }}
        >
          <span />
        </div>
        <div
          className={cn(
            "sheet-head flex shrink-0 gap-4 border-b border-[var(--color-line)]",
            centerHeading ? "items-center" : "items-start justify-between",
            flush || panel || dense ? "px-5 py-4 sm:px-6" : third ? "mb-3 px-4 pt-1" : "mb-5",
          )}
        >
          {centerHeading ? (
            <>
              <div className="flex min-w-16 shrink-0 items-center">{leading}</div>
              <h2
                className={cn(
                  "min-w-0 flex-1 text-center font-sans text-[17px] font-semibold leading-none text-[var(--color-ink)]",
                  headingClassName,
                )}
              >
                {heading ?? title}
              </h2>
              <div className="flex min-w-16 shrink-0 items-center justify-end gap-2">
                {accessory}
                {closeButton}
              </div>
            </>
          ) : (
            <>
              <div className="min-w-0 pt-0.5">
                {leading}
                {eyebrow ? <p className="kicker">{eyebrow}</p> : null}
                {titleNode}
                {description ? (
                  <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">
                    {description}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {accessory}
                {closeButton}
              </div>
            </>
          )}
        </div>
        <div
          className={cn(
            "min-h-0 flex-1 overflow-x-hidden overflow-y-auto",
            flush
              ? "flex flex-col !overflow-hidden p-0"
              : panel
              ? "px-5 py-5 sm:px-7 sm:py-6"
              : dense
                ? "flex flex-col gap-5 px-4 py-4"
                : third
                  ? "flex flex-col px-4 pb-4 pt-1"
                  : "flex flex-col gap-4 py-1",
          )}
        >
          {children}
        </div>
        {footer ? (
          <div
            className={cn(
              "sheet-foot flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--color-line)] bg-[color-mix(in_oklab,var(--color-bg)_35%,var(--color-surface))]",
              panel || dense ? "px-5 py-3.5 sm:px-7" : "mt-5 pt-4",
            )}
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
