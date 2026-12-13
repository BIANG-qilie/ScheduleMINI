import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import { zhCN } from "date-fns/locale";
import { Calendar, Clock, Diamond, Pencil, StickyNote, X } from "lucide-react";
import { choiceIcon } from "@/components/choice-icons";
import { OwnerChoices, TagChoices } from "@/components/ChoiceTiles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  parseDateKey,
  partnerFacingName,
  type ItemOwner,
} from "@/lib/config";
import { CoexistenceNodesEditor } from "@/components/CoexistenceNodes";
import type { CoexistenceItemDraft } from "@/lib/coexistence-draft";
import type { CoexistenceNodes } from "@/lib/coexistence-nodes";
import { ownerThemeStyle } from "@/lib/owner-theme";
import { useConfigStore } from "@/store/config-store";
import { cn } from "@/lib/utils";

type Props = {
  draft: CoexistenceItemDraft;
  netLabel: string;
  error: string | null;
  busy: boolean;
  onChange: (draft: CoexistenceItemDraft) => void;
  onNodes: (nodes: CoexistenceNodes | undefined) => void;
  onDismiss: () => void;
  onDiscard: () => void;
  onCommit: () => void;
};

function dateFace(dateKey: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return { day: "", week: "" };
  const date = parseDateKey(dateKey);
  return {
    day: format(date, "M月d日", { locale: zhCN }),
    week: format(date, "EEEE", { locale: zhCN }),
  };
}

function initial(name: string) {
  const chars = [...name.trim()];
  return chars[chars.length - 1] ?? "·";
}

function TimeField({
  id,
  label,
  value,
  onValue,
}: {
  id: string;
  label: string;
  value: string;
  onValue: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id} className="choice-sublabel">
        {choiceIcon(Clock)}
        {label}
      </Label>
      <div className="relative">
        <input
          id={id}
          type="time"
          step={60}
          value={value}
          onChange={(event) => onValue(event.target.value)}
          className="coex-end-time"
        />
        <div
          className="pointer-events-none absolute inset-0 flex items-center px-3.5 font-mono text-[15px] tabular"
          aria-hidden
        >
          {value}
        </div>
      </div>
    </div>
  );
}

export function CoexistenceEndSheet({
  draft,
  netLabel,
  error,
  busy,
  onChange,
  onNodes,
  onDismiss,
  onDiscard,
  onCommit,
}: Props) {
  const couple = useConfigStore((s) => s.config.couple);
  const dragStart = useRef<number | null>(null);
  const [dragY, setDragY] = useState(0);
  const [burst, setBurst] = useState(0);
  const face = dateFace(draft.date);
  const selfName = couple.selfName;
  const partnerName = partnerFacingName(couple);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy) return;
      event.preventDefault();
      onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onDismiss]);

  const setOwner = (owner: ItemOwner) => {
    onChange({ ...draft, owner });
    if (owner === "shared") setBurst((n) => n + 1);
  };

  return createPortal(
    <div className="coex-end-layer">
      <button
        type="button"
        aria-label="关闭结束共处"
        className="absolute inset-0 bg-[color-mix(in_oklab,var(--color-ink)_32%,transparent)]"
        onClick={onDismiss}
        disabled={busy}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="coex-end-heading"
        aria-busy={busy || undefined}
        className="coex-end-sheet owner-theme sheet-in relative z-10 flex flex-col overflow-hidden border border-[var(--owner-line)] bg-[var(--owner-card)] shadow-[var(--shadow-sheet)]"
        style={{
          ...ownerThemeStyle(draft.owner, couple),
          ...(dragY > 0 ? { transform: `translateY(${dragY}px)` } : {}),
        }}
      >
        <div className="coex-end-top relative shrink-0">
          <div
            className="sheet-grip"
            aria-hidden
            onPointerDown={(event) => {
              if (busy) return;
              dragStart.current = event.clientY;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (dragStart.current == null) return;
              setDragY(Math.max(0, event.clientY - dragStart.current));
            }}
            onPointerUp={() => {
              const pulled = dragY;
              dragStart.current = null;
              setDragY(0);
              if (pulled > 90) onDismiss();
            }}
            onPointerCancel={() => {
              dragStart.current = null;
              setDragY(0);
            }}
          >
            <span />
          </div>
          <button
            type="button"
            aria-label="关闭"
            className="coex-end-close"
            onClick={onDismiss}
            disabled={busy}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-dashed border-[var(--owner-line)] px-5 pb-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="relative h-[34px] w-[54px] shrink-0"
              role="img"
              aria-label={`${selfName}、${partnerName}`}
            >
              <i
                aria-hidden
                className="absolute left-0 top-0 grid h-[34px] w-[34px] place-items-center rounded-full border-2 border-[var(--owner-card)] font-display text-[12.5px] font-semibold not-italic text-white"
                style={{ backgroundColor: couple.selfColor }}
              >
                {initial(selfName)}
              </i>
              <i
                aria-hidden
                className="absolute left-5 top-0 grid h-[34px] w-[34px] place-items-center rounded-full border-2 border-[var(--owner-card)] font-display text-[12.5px] font-semibold not-italic text-white"
                style={{ backgroundColor: couple.partnerColor }}
              >
                {initial(partnerName)}
              </i>
            </div>
            <h2
              id="coex-end-heading"
              className="truncate font-display text-[21px] font-semibold leading-none tracking-[0.06em] text-[var(--color-ink)]"
            >
              结束共处
            </h2>
          </div>
          <span className="inline-flex h-[30px] shrink-0 items-center rounded-full bg-[var(--owner-seg-bg)] px-3 text-[12.5px] font-semibold text-[var(--owner-theme)]">
            {netLabel}
          </span>
        </header>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) onCommit();
          }}
        >
          <div
            data-coex-scroll
            className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain px-5 py-4"
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="coex-end-title" className="choice-inline-label">
                {choiceIcon(Pencil)}
                标题
              </Label>
              <Input
                id="coex-end-title"
                value={draft.title}
                className="h-[46px] rounded-[14px] px-3.5 text-[15px]"
                onChange={(event) => onChange({ ...draft, title: event.target.value })}
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="coex-end-date" className="choice-inline-label">
                {choiceIcon(Calendar)}
                日期
              </Label>
              <div className="relative">
                <input
                  id="coex-end-date"
                  type="date"
                  value={draft.date}
                  onChange={(event) => onChange({ ...draft, date: event.target.value })}
                  className="coex-end-date"
                />
                <div
                  className="pointer-events-none absolute inset-0 flex items-center px-3.5 text-[15px]"
                  aria-hidden
                >
                  <span>{face.day}</span>
                  {face.week ? (
                    <span className="ml-2 text-[13px] text-[var(--owner-muted)]">{face.week}</span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="choice-label">
                {choiceIcon(Clock)}
                <span>时间</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <TimeField
                  id="coex-end-start"
                  label="开始"
                  value={draft.start}
                  onValue={(start) => onChange({ ...draft, start })}
                />
                <TimeField
                  id="coex-end-end"
                  label="结束"
                  value={draft.end}
                  onValue={(end) => onChange({ ...draft, end })}
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="choice-label">
                {choiceIcon(Diamond)}
                <span>节点</span>
              </div>
              <CoexistenceNodesEditor
                range={{ date: draft.date, start: draft.start, end: draft.end }}
                nodes={draft.nodes}
                onChange={onNodes}
              />
            </div>

            <OwnerChoices
              value={draft.owner}
              selfLabel="自己"
              partnerLabel="对方"
              sharedLabel="共同"
              burst={burst}
              onChange={setOwner}
            />

            <TagChoices
              value={draft.tag}
              onChange={(tag) => onChange({ ...draft, tag })}
            />

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1">
                <Label htmlFor="coex-end-note" className="choice-inline-label">
                  {choiceIcon(StickyNote)}
                  备注
                </Label>
                <span className="text-xs font-normal text-[var(--owner-muted)]">选填</span>
              </div>
              <Input
                id="coex-end-note"
                value={draft.note}
                className="h-[46px] rounded-[14px] px-3.5 text-[15px]"
                onChange={(event) => onChange({ ...draft, note: event.target.value })}
              />
            </div>
          </div>

          {error ? (
            <p role="alert" className="px-5 pb-1 text-sm text-[var(--color-danger)]">
              {error}
            </p>
          ) : null}

          <div className="coex-end-foot grid shrink-0 grid-cols-[1fr_1.4fr] gap-2.5 px-5 pt-3">
            <button
              type="button"
              className="h-[50px] w-full rounded-[17px] border border-[var(--owner-line)] bg-white text-[15px] font-semibold text-[var(--color-ink)] disabled:opacity-50"
              onClick={onDiscard}
              disabled={busy}
            >
              不记入
            </button>
            <button
              type="submit"
              className={cn(
                "owner-save h-[50px] w-full rounded-[17px] text-[15px] font-semibold disabled:opacity-50",
              )}
              disabled={busy}
            >
              填入日程
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
