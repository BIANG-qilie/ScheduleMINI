import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { AppBlocklistPage } from "@/components/AppBlocklistPage";
import {
  readCallAllowlist,
  type KeyValueStore,
} from "@/lib/call-allowlist";
import { readAppBlocklist, writeAppBlocklist } from "@/lib/app-blocklist";
import {
  rememberAppCues,
  rememberedAppCue,
} from "@/lib/app-tag-memory";
import {
  annotateReplayCues,
  readReplayMarks,
  forgetReplayMarks,
  rememberReplayMarks,
} from "@/lib/replay-marks";
import {
  formatDateKey,
  formatTagLabel,
  GAME_PLATFORM_OPTIONS,
  SCHEDULE_TAG_OPTIONS,
  type GamePlatform,
  type ItemOwner,
  type ScheduleTag,
} from "@/lib/config";
import {
  buildShortReplayCues,
  confirmReplayDrafts,
  formatCueRange,
  onceItemsToExistingSpans,
  parseDayReplayRead,
  replayDayChoices,
  type DayReplayRead,
  type ExistingOnceSpan,
  type ReplayCue,
  type ReplayScheduleDraft,
  type ReplaySelection,
} from "@/lib/day-replay";
import {
  dayReplayBridge,
  hasDayReplayBridge,
  readDayReplay,
  type DayReplayBridge,
} from "@/lib/day-replay-native";
import { createId } from "@/lib/utils";

type RowState = ReplaySelection & {
  filled: boolean;
  owner: ItemOwner;
  gamePlatform: GamePlatform | "";
};

const OWNER_OPTIONS: { id: ItemOwner; label: string }[] = [
  { id: "self", label: "自己的" },
  { id: "partner", label: "对方的" },
  { id: "shared", label: "共同的" },
];

function cueKey(cue: ReplayCue) {
  if (cue.kind === "call") return `call:${cue.start}:${cue.end}`;
  return `app:${cue.packageName}:${cue.start}:${cue.end}`;
}

function rowsFromAnnotated(
  annotated: { cue: ReplayCue; filled: boolean }[],
  storage?: KeyValueStore,
): RowState[] {
  return annotated.map(({ cue, filled }) => {
    if (cue.kind === "call") {
      return {
        cue,
        checked: false,
        title: cue.title,
        tag: "call" as const,
        owner: "self" as const,
        gamePlatform: "" as const,
        filled,
      };
    }
    const memory = rememberedAppCue(cue.packageName, storage);
    return {
      cue,
      checked: false,
      title: cue.label,
      tag: memory.tag,
      owner: memory.owner,
      gamePlatform: memory.gamePlatform ?? "",
      filled,
    };
  });
}

type ScheduleOnceSource = {
  id?: string;
  title?: string;
  tag?: string;
  recurrence?: string;
  date?: string;
  start: string;
  end: string;
  endDate?: string;
  durationMinutes?: number;
  enabled?: boolean;
};

type Props = {
  onCommit: (drafts: ReplayScheduleDraft[]) => Promise<void> | void;
  bridge?: DayReplayBridge | null;
  storage?: KeyValueStore;
  scheduleItems?: readonly ScheduleOnceSource[];
  existingOnce?: readonly ExistingOnceSpan[];
  /** 受控打开；与 trigger 二选一即可 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 默认：问候下的一行字。传 null 时不画触发器。 */
  trigger?: "text" | null;
};

export function DayReplayEntry({
  onCommit,
  bridge,
  storage,
  scheduleItems,
  existingOnce,
  open: openProp,
  onOpenChange,
  trigger = "text",
}: Props) {
  const resolved = bridge === undefined ? dayReplayBridge() : bridge;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (!controlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const [dayOffset, setDayOffset] = useState(0);
  const [cardIndex, setCardIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [allowlist, setAllowlist] = useState<string[]>([]);
  const [rows, setRows] = useState<RowState[]>([]);
  const [busy, setBusy] = useState(false);
  const [blocklistOpen, setBlocklistOpen] = useState(false);
  const [swipeX, setSwipeX] = useState(0);
  const [touchStart, setTouchStart] = useState<number | null>(null);

  const dayChoices = useMemo(() => replayDayChoices(new Date()), [open]);

  const canRead =
    typeof resolved?.readDay === "function" ||
    typeof resolved?.readToday === "function";

  useEffect(() => {
    if (!open || !canRead) return;
    load(dayOffset);
    // 仅在打开时读一次当天；切日走 switchDay。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!canRead) return null;

  const onceForDay = (dateKey: string): readonly ExistingOnceSpan[] => {
    if (scheduleItems) {
      return onceItemsToExistingSpans(scheduleItems, dateKey);
    }
    return existingOnce ?? [];
  };

  const fillRows = (
    nextPayload: Extract<DayReplayRead, { ok: true }>,
    numbers: string[],
    dateKey: string,
    keepEdits: boolean,
  ) => {
    const cues = buildShortReplayCues({
      events: nextPayload.events,
      calls: nextPayload.calls,
      allowlist: numbers,
      queryTime: nextPayload.queryTime,
      blockedPackages: readAppBlocklist(storage),
    });
    const liveIds = new Set(
      (scheduleItems ?? []).flatMap((item) => (item.id ? [item.id] : [])),
    );
    const nextRows = rowsFromAnnotated(
      annotateReplayCues({
        cues,
        marks: readReplayMarks(storage),
        onceItems: scheduleItems ?? [],
        dateKey,
        spans: onceForDay(dateKey),
        liveIds,
      }),
      storage,
    );
    setRows((current) => {
      if (!keepEdits) return nextRows;
      const previous = new Map(current.map((row) => [cueKey(row.cue), row]));
      return nextRows.map((row) => {
        const old = previous.get(cueKey(row.cue));
        if (!old) return row;
        return {
          ...row,
          checked: old.checked,
          title: old.title,
          tag: old.tag,
          owner: old.owner,
          gamePlatform: old.gamePlatform,
        };
      });
    });
    setCardIndex((index) =>
      keepEdits ? Math.min(index, Math.max(0, nextRows.length - 1)) : 0,
    );
  };

  const load = (offset: number, keepEdits = false) => {
    setLoading(true);
    setError(null);
    setFormError(null);
    const numbers = readCallAllowlist(storage);
    setAllowlist(numbers);
    const dateKey =
      replayDayChoices(new Date())[offset]?.dateKey ?? formatDateKey();
    try {
      const raw = resolved ? readDayReplay(resolved, offset) : undefined;
      if (typeof raw !== "string") {
        setRows([]);
        setError("读不到这一天的记录。");
        return;
      }
      const parsed = parseDayReplayRead(raw);
      if (!parsed.ok) {
        setRows([]);
        setError(
          parsed.reason === "permission"
            ? "需要使用情况与通话权限。"
            : "读不到这一天的记录。",
        );
        return;
      }
      fillRows(parsed, numbers, dateKey, keepEdits);
    } catch {
      setRows([]);
      setError("读不到这一天的记录。");
    } finally {
      setLoading(false);
    }
  };

  const commit = async () => {
    const { drafts, rejected, marks } = confirmReplayDrafts(rows, createId);
    if (rejected > 0) {
      setFormError("勾选的条目需要有标签。");
      return;
    }
    if (drafts.length === 0) {
      setFormError("先勾上要记下的几条。");
      return;
    }
    setBusy(true);
    rememberReplayMarks(marks, storage);
    try {
      await onCommit(drafts);
      rememberAppCues(
        rows.flatMap((row) => {
          if (!row.checked || row.cue.kind !== "app") return [];
          if (!row.tag) return [];
          return [
            {
              packageName: row.cue.packageName,
              tag: row.tag,
              owner: row.owner,
              gamePlatform:
                row.tag === "game" && row.gamePlatform
                  ? row.gamePlatform
                  : undefined,
            },
          ];
        }),
        storage,
      );
      setOpen(false);
    } catch {
      forgetReplayMarks(
        marks.map((mark) => mark.itemId),
        storage,
      );
      setFormError("没写进去，本机分类没改。");
    } finally {
      setBusy(false);
    }
  };

  const openDialog = () => {
    setDayOffset(0);
    setOpen(true);
    load(0);
  };

  const switchDay = (offset: number) => {
    if (offset === dayOffset) return;
    setDayOffset(offset);
    load(offset);
  };

  const goCard = (next: number) => {
    if (rows.length === 0) return;
    setCardIndex(Math.min(Math.max(0, next), rows.length - 1));
    setSwipeX(0);
  };

  const blockPackage = (packageName: string) => {
    const current = readAppBlocklist(storage);
    if (!current.includes(packageName)) {
      writeAppBlocklist([...current, packageName], storage);
    }
    const remaining = rows.filter(
      (row) => row.cue.kind !== "app" || row.cue.packageName !== packageName,
    );
    setRows(remaining);
    setCardIndex((index) => Math.min(index, Math.max(0, remaining.length - 1)));
  };

  let triggerNode: ReactNode = null;
  if (trigger === "text") {
    triggerNode = (
      <button type="button" className="now-replay-link" onClick={openDialog}>
        根据手机记录补日程
      </button>
    );
  }

  const active = rows[cardIndex];

  return (
    <>
      {triggerNode}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) load(dayOffset);
        }}
        title="补录日程"
        description="对照手机记录，勾选要留下的时段。"
        className="phone-sheet sm:max-w-lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              type="button"
              onClick={() => void commit()}
              disabled={busy || loading}
            >
              记下勾选的
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div
            className="flex flex-wrap gap-1.5"
            role="tablist"
            aria-label="补哪一天"
          >
            {dayChoices.map((day) => (
              <button
                key={day.offset}
                type="button"
                role="tab"
                aria-selected={day.offset === dayOffset}
                className={
                  day.offset === dayOffset
                    ? "rounded-full border border-[var(--color-ink)] bg-[var(--color-ink)] px-3 py-1 text-xs text-[var(--color-surface)]"
                    : "rounded-full border border-[var(--color-line)] bg-[var(--color-bg)] px-3 py-1 text-xs text-[var(--color-ink-muted)]"
                }
                onClick={() => switchDay(day.offset)}
              >
                {day.label}
              </button>
            ))}
          </div>

          {loading ? (
            <p className="text-sm text-[var(--color-ink-muted)]">正在读取…</p>
          ) : null}
          {error ? (
            <div className="space-y-2">
              <p className="text-sm text-[var(--color-danger)]">{error}</p>
              {resolved?.requestAccess ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => resolved.requestAccess?.()}
                >
                  去系统里允许
                </Button>
              ) : null}
            </div>
          ) : null}
          {formError ? (
            <p className="text-sm text-[var(--color-danger)]">{formError}</p>
          ) : null}
          {!loading && !error && rows.length === 0 ? (
            <p className="text-sm text-[var(--color-ink-muted)]">
              这一天没有可核对的时段。
            </p>
          ) : null}

          {active ? (
            <div className="space-y-2">
              <p className="text-xs text-[var(--color-ink-muted)]">
                {cardIndex + 1} / {rows.length} · 左右滑切换，勾选可多选
              </p>
              <div
                className="touch-pan-y overflow-hidden"
                onTouchStart={(event) => {
                  setTouchStart(event.changedTouches[0]?.clientX ?? null);
                }}
                onTouchMove={(event) => {
                  if (touchStart == null) return;
                  const x = event.changedTouches[0]?.clientX ?? touchStart;
                  setSwipeX(x - touchStart);
                }}
                onTouchEnd={() => {
                  if (Math.abs(swipeX) > 48) {
                    goCard(cardIndex + (swipeX < 0 ? 1 : -1));
                  } else {
                    setSwipeX(0);
                  }
                  setTouchStart(null);
                }}
              >
                <div
                  className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-4 transition-transform"
                  style={{ transform: `translateX(${swipeX * 0.35}px)` }}
                  data-testid="replay-cue-card"
                >
                  {active.filled ? (
                    <p className="mb-2 text-xs text-[var(--color-ink-muted)]">已补录</p>
                  ) : null}
                  {active.cue.kind === "call" ? (
                    <>
                      <p className="text-sm font-medium text-[var(--color-ink)]">
                        手机通话
                      </p>
                      <p className="mt-1 text-sm tabular text-[var(--color-ink-muted)]">
                        {formatCueRange(active.cue.start, active.cue.end)}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-xs text-[var(--color-ink-muted)]">
                        线索 · {active.cue.label}
                      </p>
                      <p className="mt-1 text-sm tabular text-[var(--color-ink)]">
                        {formatCueRange(active.cue.start, active.cue.end)}
                      </p>
                      <Input
                        className="mt-3"
                        value={active.title}
                        placeholder={active.cue.label}
                        aria-label={`${active.cue.label}的标题`}
                        onChange={(event) => {
                          const title = event.target.value;
                          setRows((current) =>
                            current.map((item, itemIndex) =>
                              itemIndex === cardIndex ? { ...item, title } : item,
                            ),
                          );
                        }}
                      />
                      <select
                        className="mt-2 h-10 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] px-3 text-sm"
                        aria-label={`${active.cue.label}的标签`}
                        value={active.tag}
                        onChange={(event) => {
                          const tag = event.target.value as ScheduleTag | "";
                          setRows((current) =>
                            current.map((item, itemIndex) =>
                              itemIndex === cardIndex ? { ...item, tag } : item,
                            ),
                          );
                        }}
                      >
                        {SCHEDULE_TAG_OPTIONS.map((option) => (
                          <option key={option.id} value={option.id}>
                            {formatTagLabel(option.id)}
                          </option>
                        ))}
                      </select>
                      {active.tag === "game" ? (
                        <label className="mt-2 block text-xs text-[var(--color-ink-muted)]">
                          平台
                          <select
                            className="mt-1 h-10 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] px-3 text-sm text-[var(--color-ink)]"
                            aria-label={`${active.cue.label}的平台`}
                            value={active.gamePlatform}
                            onChange={(event) => {
                              const gamePlatform = event.target.value as
                                | GamePlatform
                                | "";
                              setRows((current) =>
                                current.map((item, itemIndex) =>
                                  itemIndex === cardIndex
                                    ? { ...item, gamePlatform }
                                    : item,
                                ),
                              );
                            }}
                          >
                            <option value="">未选</option>
                            {GAME_PLATFORM_OPTIONS.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                      <label className="mt-2 block text-xs text-[var(--color-ink-muted)]">
                        归属
                        <select
                          className="mt-1 h-10 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] px-3 text-sm text-[var(--color-ink)]"
                          aria-label={`${active.cue.label}的归属`}
                          value={active.owner}
                          onChange={(event) => {
                            const owner = event.target.value as ItemOwner;
                            setRows((current) =>
                              current.map((item, itemIndex) =>
                                itemIndex === cardIndex
                                  ? { ...item, owner }
                                  : item,
                              ),
                            );
                          }}
                        >
                          {OWNER_OPTIONS.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        className="mt-3 text-xs text-[var(--color-ink-muted)] underline-offset-2 hover:underline"
                        onClick={() => {
                          if (active.cue.kind !== "app") return;
                          blockPackage(active.cue.packageName);
                        }}
                      >
                        加入黑名单
                      </button>
                    </>
                  )}
                  <label className="mt-3 flex items-center gap-2 text-sm text-[var(--color-ink)]">
                    <input
                      type="checkbox"
                      checked={active.checked}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setRows((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === cardIndex ? { ...item, checked } : item,
                          ),
                        );
                      }}
                    />
                    记下这一条
                  </label>
                </div>
              </div>
              <div className="flex justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={cardIndex <= 0}
                  onClick={() => goCard(cardIndex - 1)}
                >
                  上一条
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={cardIndex >= rows.length - 1}
                  onClick={() => goCard(cardIndex + 1)}
                >
                  下一条
                </Button>
              </div>
            </div>
          ) : null}

          <button
            type="button"
            className="text-xs text-[var(--color-ink-muted)] underline-offset-2 hover:underline"
            onClick={() => setBlocklistOpen(true)}
          >
            应用黑名单
          </button>
          {allowlist.length === 0 ? (
            <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
              号码名单为空时通话不会出现；到 设置 → 数据 里改。
            </p>
          ) : null}
        </div>
      </Dialog>
      <AppBlocklistPage
        open={blocklistOpen}
        onOpenChange={(next) => {
          setBlocklistOpen(next);
          if (!next) load(dayOffset, true);
        }}
        storage={storage}
        bridge={resolved ?? null}
      />
    </>
  );
}

export { hasDayReplayBridge };
