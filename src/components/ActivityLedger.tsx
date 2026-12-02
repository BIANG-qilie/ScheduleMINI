import { useMemo } from "react";
import {
  ACTIVITY_EMPTY,
  presentActivity,
  type ActivityTarget,
} from "@/lib/activity";
import type { ActivityEvent, Anniversary, DayMemory, ScheduleItem } from "@/lib/config";

export function ActivityLedger({
  events,
  selfMemberId,
  items,
  anniversaries,
  dayMemories,
  onOpen,
}: {
  events: ActivityEvent[];
  selfMemberId: string;
  items: readonly ScheduleItem[];
  anniversaries: readonly Anniversary[];
  dayMemories: readonly DayMemory[];
  onOpen: (target: ActivityTarget) => void;
}) {
  const rows = useMemo(
    () => presentActivity(events, selfMemberId, { items, anniversaries, dayMemories }),
    [events, selfMemberId, items, anniversaries, dayMemories],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div>
        <h2 className="font-display text-[1.7rem] leading-none text-[var(--color-ink)]">记录册</h2>
        <p className="mt-2 text-sm text-[var(--color-ink-muted)]">
          最近的改动。「这一天」是某天留下的短记和照片。
        </p>
      </div>
      {rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-dashed border-[var(--color-line)] px-6 py-16 text-center">
          <p className="max-w-sm font-display text-xl leading-snug text-[var(--color-ink)]">
            {ACTIVITY_EMPTY}
          </p>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 space-y-2 overflow-auto pr-1">
          {rows.map((row) => {
            const body = (
              <>
                <p className="text-sm leading-snug text-[var(--color-ink)]">{row.text}</p>
                <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                  {row.by === "self" ? "我" : "对方"}
                </p>
              </>
            );
            return (
              <li key={row.id}>
                {row.target ? (
                  <button
                    type="button"
                    className="w-full rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-3 text-left"
                    onClick={() => onOpen(row.target!)}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-3">
                    {body}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
