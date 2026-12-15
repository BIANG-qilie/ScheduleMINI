import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DayMemoryMark, DayMemoryStrip, useDayMemoryThumbs } from "@/components/DayMemoryPanel";
import { anniversaryNamesOnDate, memoryByDate } from "@/lib/day-memory";
import {
  WEEKDAY_LABELS,
  clockToCycleMinutes,
  columnCycleRanges,
  compareTime,
  applySoloWash,
  computeOverlapLayout,
  DAY_MIN_CARD_PX,
  formatDateKey,
  formatItemSpan,
  formatLowerBandHour,
  formatWeekRangeLabel,
  getCurrentWeekColumns,
  getWeekAnchor,
  gridDayHours,
  gridViewSpanHours,
  parseDateKey,
  itemAbsoluteInterval,
  itemDisplayTitle,
  itemOwner,
  isOverlapBand,
  overlapPreviewWindow,
  itemRecurrence,
  itemSpanMinutes,
  itemTag,
  shiftDateKey,
  ownerColor,
  ownerLabel,
  WEEK_MIN_CARD_PX,
  type Anniversary,
  type CoupleIdentity,
  type DayMemory,
  type DayOverride,
  type ScheduleItem,
} from "@/lib/config";
import { onHolidayData, resolveDayState, type DayLabel } from "@/lib/holidays";
import {
  TAG_BAR,
  formatItemSubline,
  itemHoverText,
} from "@/lib/schedule-style";
import {
  WASH_LINE_OPACITY,
  capsuleDashClass,
  washBackground,
} from "@/lib/week-shape";
import {
  REPLAY_CHIP_HEIGHT,
  REPLAY_CHIP_RAIL_LEFT,
  isRailMark,
  placeReplayBand,
  placeReplayLabel,
  REPLAY_NAME_LANE_PX,
  REPLAY_OVERLAP_RESERVE_PX,
  replayCapsuleInset,
  type ReplayRect,
} from "@/lib/replay-chip";
import { shortCapsuleCardWidth, shortCapsuleShowsTime } from "@/lib/short-capsule";
import { weekNodeLabel, weekNodeNames, weekNodeSlices, type WeekNodeSlice } from "@/lib/week-nodes";
import { cn } from "@/lib/utils";

const DAY_PX = 52;
const CYCLE_MINUTES = 24 * 60;

function minutesToClock(cycleStartHour: number, offsetMins: number) {
  const total = cycleStartHour * 60 + offsetMins;
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function columnOn(dateKey: string): {
  weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  dateKey: string;
  monthDay: string;
} {
  const date = parseDateKey(dateKey);
  return {
    weekday: date.getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6,
    dateKey,
    monthDay: `${date.getMonth() + 1}/${date.getDate()}`,
  };
}

type WeekGridProps = {
  items: ScheduleItem[];
  couple: CoupleIdentity;
  showHolidays: boolean;
  dayOverrides: Record<string, DayOverride>;
  gridStartHour: number;
  gridEndHour: number;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
  onCreateAt: (
    weekday: number,
    dateKey: string,
    start: string,
    end: string,
  ) => void;
  onEditItem: (item: ScheduleItem, dateKey?: string) => void;
  onOpenCountdown?: (item: ScheduleItem) => void;
  onSkipOccurrence: (item: ScheduleItem, dateKey: string) => void;
  onDeleteItem: (item: ScheduleItem) => void;
  onSetDayOverride: (dateKey: string, value: DayOverride | null) => void;
  /** board：七列周历。day：一次看一天，给手机用。 */
  layout?: "board" | "day";
  dayMemories?: readonly DayMemory[];
  anniversaries?: readonly Anniversary[];
  onOpenDay?: (dateKey: string) => void;
};

type GridMenu =
  | { kind: "day"; dateKey: string; x: number; y: number }
  | {
      kind: "item";
      item: ScheduleItem;
      dateKey: string;
      x: number;
      y: number;
    }
  | {
      kind: "overflow";
      dateKey: string;
      startMin: number;
      endMin: number;
      entries: {
        item: ScheduleItem;
        time: string;
        startMin: number;
        endMin: number;
      }[];
      x: number;
      y: number;
    };

function slotFrame(
  slot: { column: number; span: number; columnCount: number },
  reserveRight = 0,
  reserveLeft = 0,
) {
  const count = Math.max(1, slot.columnCount);
  const left = (slot.column / count) * 100;
  const width = (slot.span / count) * 100;
  const leftPad = Math.round((4 + reserveLeft * (1 - left / 100)) * 100) / 100;
  const widthCut =
    Math.round((8 + reserveRight + reserveLeft * (width / 100)) * 100) / 100;
  return {
    left: `calc(${left}% + ${leftPad}px)`,
    width: `calc(${width}% - ${widthCut}px)`,
  };
}

function quietRail(hex: string) {
  return `color-mix(in oklab, ${hex} 26%, var(--color-line))`;
}

function spineInk(hex: string) {
  return `color-mix(in oklab, ${hex} 40%, var(--color-ink-muted))`;
}

/** 一行大约 15px。段名和时段一起大约 26px。再矮或再窄就只留颜色。 */
function nodeCopy(slice: WeekNodeSlice, heightPx: number, widthPx: number) {
  const canName = Boolean(slice.name) && widthPx >= 56 && heightPx >= 15;
  const canTime = widthPx >= 72 && heightPx >= 15;
  if (canName && canTime && heightPx >= 26) {
    return { name: slice.name, time: slice.rangeLabel };
  }
  if (canName) return { name: slice.name, time: "" };
  if (canTime) return { name: "", time: slice.rangeLabel };
  return { name: "", time: "" };
}

function NodeFace({
  slices,
  height,
  width,
  dot,
}: {
  slices: WeekNodeSlice[];
  height: number;
  width: number;
  dot: string;
}) {
  return (
    <>
      <div data-node-clip="" className="absolute inset-0 z-0 overflow-hidden rounded-lg">
        {slices.map((slice, index) => {
          const px = (slice.height / 100) * height;
          const { name, time } = nodeCopy(slice, px, width);
          return (
            <div
              key={slice.key}
              data-node-seg=""
              className="absolute inset-x-0 overflow-hidden"
              style={{
                top: `${slice.top}%`,
                height: `${slice.height}%`,
                background: slice.color,
                color: slice.light ? "#fff" : "var(--color-ink)",
                borderTop: index > 0 ? "1.5px solid rgba(255,255,255,0.92)" : undefined,
              }}
            >
              {index === 0 ? (
                <span
                  data-node-owner=""
                  className="absolute left-2 top-2 h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: dot }}
                />
              ) : null}
              {name || time ? (
                <div
                  className={cn(
                    "pointer-events-none flex h-full max-h-full flex-col justify-center overflow-hidden px-2.5",
                    index === 0 ? "pl-5" : "pl-4",
                  )}
                >
                  {name ? (
                    <p data-node-name="" className="truncate text-[12.5px] font-medium leading-none">
                      {name}
                    </p>
                  ) : null}
                  {time ? (
                    <p
                      data-node-time=""
                      className={cn(
                        "truncate font-mono text-[10px] leading-none tabular-nums",
                        name && "mt-0.5",
                      )}
                      style={{
                        color: slice.light ? "rgba(255,255,255,0.88)" : "var(--color-ink-muted)",
                      }}
                    >
                      {time}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {slices.map((slice, index) =>
        index > 0 ? (
          <span
            key={`cut-${slice.key}`}
            className="week-node-diamond"
            data-node-diamond=""
            style={{ top: `${slice.top}%` }}
            aria-hidden
          />
        ) : null,
      )}
    </>
  );
}

export function WeekGrid({
  items,
  couple,
  showHolidays,
  dayOverrides,
  gridStartHour,
  gridEndHour,
  selectedIds,
  onToggleSelect,
  onCreateAt,
  onEditItem,
  onOpenCountdown,
  onSkipOccurrence,
  onDeleteItem,
  onSetDayOverride,
  layout = "board",
  dayMemories,
  anniversaries,
  onOpenDay,
}: WeekGridProps) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [menu, setMenu] = useState<GridMenu | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const pressTimer = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const ignoreScrollSync = useRef(false);
  const prependAdjust = useRef(0);
  const touchY = useRef<number | null>(null);
  const [phoneSpan, setPhoneSpan] = useState({ before: 1, after: 8 });
  const [holidayTick, setHolidayTick] = useState(0);
  const [laneWidth, setLaneWidth] = useState(0);
  const laneObserver = useRef<ResizeObserver | null>(null);

  useEffect(() => onHolidayData(() => setHolidayTick((n) => n + 1)), []);

  const measureLane = useCallback((node: HTMLDivElement | null) => {
    laneObserver.current?.disconnect();
    laneObserver.current = null;
    if (!node) return;
    const update = () => {
      const next = node.clientWidth;
      if (!(next > 0)) return;
      setLaneWidth((prev) => (prev === next ? prev : next));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    laneObserver.current = observer;
  }, []);

  useEffect(() => () => laneObserver.current?.disconnect(), []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const hours = useMemo(
    () => gridDayHours(gridStartHour),
    [gridStartHour],
  );
  const viewSpan = gridViewSpanHours(gridStartHour, gridEndHour);
  const todayKey = formatDateKey(now);
  const columns = useMemo(
    () => getCurrentWeekColumns(getWeekAnchor(weekOffset, now)),
    [weekOffset, todayKey],
  );
  const rangeLabel = formatWeekRangeLabel(columns);
  const isCurrentWeek = weekOffset === 0;
  const dayLayout = layout === "day";
  const weekStartKey = columns[0]?.dateKey;
  const phoneDays = useMemo(() => {
    if (!weekStartKey) return [];
    const start = shiftDateKey(weekStartKey, -phoneSpan.before);
    const count = phoneSpan.before + columns.length + phoneSpan.after;
    return Array.from({ length: count }, (_, i) =>
      columnOn(shiftDateKey(start, i)),
    );
  }, [weekStartKey, columns.length, phoneSpan.before, phoneSpan.after]);
  const memoryThumbs = useDayMemoryThumbs(
    dayMemories,
    (dayLayout ? phoneDays : columns).map((col) => col.dateKey),
  );
  const memorySrcs = memoryThumbs.srcs;
  const openDay = (
    dateKey: string,
    event: { clientX: number; clientY: number; stopPropagation: () => void; preventDefault?: () => void },
  ) => {
    event.stopPropagation();
    if (onOpenDay) {
      onOpenDay(dateKey);
      return;
    }
    const pos = placeMenu(event.clientX, event.clientY);
    setMenu({ kind: "day", dateKey, ...pos });
  };
  const focusCol =
    (dayLayout ? phoneDays : columns).find((col) => col.dateKey === focusKey) ??
    columns.find((col) => col.dateKey === todayKey) ??
    columns[0];
  const shown = dayLayout ? [] : columns;

  useEffect(() => {
    if (!dayLayout) return;
    if (phoneDays.some((col) => col.dateKey === focusKey)) return;
    const today = columns.find((col) => col.dateKey === todayKey);
    setFocusKey((today ?? columns[0])?.dateKey ?? null);
  }, [columns, dayLayout, focusKey, phoneDays, todayKey]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const extra = prependAdjust.current;
    if (!dayLayout || !el || !extra) return;
    prependAdjust.current = 0;
    // 顶上再往上：停在前一天的末尾，凌晨尾巴还在，不跳过
    el.scrollTop = Math.max(0, extra - 80);
  }, [dayLayout, phoneSpan.before]);

  useLayoutEffect(() => {
    if (!dayLayout) return;
    if (ignoreScrollSync.current) {
      ignoreScrollSync.current = false;
      return;
    }
    const el = scrollerRef.current;
    const section = el?.querySelector<HTMLElement>(
      `[data-day="${focusKey}"]`,
    );
    if (!el || !section) return;
    const delta =
      section.getBoundingClientRect().top - el.getBoundingClientRect().top;
    if (Math.abs(delta) < 1) return;
    el.scrollTop += delta;
  }, [dayLayout, focusKey]);

  const clearPress = () => {
    if (pressTimer.current != null) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  const placeMenu = (x: number, y: number, width = 220, height = 220) => {
    return {
      x: Math.max(8, Math.min(x, window.innerWidth - width)),
      y: Math.max(8, Math.min(y, window.innerHeight - height)),
    };
  };
  // 底边留白，避免贴底色块被圆角/滚动裁切
  const bottomPad = 12;
  const totalHeight = 24 * DAY_PX + bottomPad;
  const viewHeight = viewSpan * DAY_PX + bottomPad;

  const nowLineTopFor = (columnDateKey: string) => {
    if (!isCurrentWeek) return null;
    const hour = now.getHours();
    const hhmm = `${String(hour).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const today = formatDateKey(now);
    // 起点之前的钟点画在前一日列的下半段（那里才是今天凌晨）
    const ownerKey = hour < gridStartHour ? shiftDateKey(today, -1) : today;
    if (columnDateKey !== ownerKey) return null;
    const offset = clockToCycleMinutes(hhmm, gridStartHour);
    if (offset < 0 || offset > CYCLE_MINUTES) return null;
    return (offset / 60) * DAY_PX;
  };

  const enabledItems = useMemo(
    () => items.filter((it) => it.enabled).sort((a, b) => compareTime(a.start, b.start)),
    [items],
  );

  const dayLabels = useMemo(() => {
    const map = new Map<string, DayLabel>();
    const cols = dayLayout ? phoneDays : columns;
    for (const col of cols) {
      map.set(col.dateKey, resolveDayState(col.dateKey, dayOverrides));
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, dayLayout, phoneDays, dayOverrides, holidayTick]);

  const handleLaneClick = (
    weekday: number,
    dateKey: string,
    e: MouseEvent<HTMLDivElement>,
  ) => {
    setMenu(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const rawOffset = Math.floor((y / DAY_PX) * 60);
    const snapped = Math.floor(rawOffset / 30) * 30;
    const startOffset = Math.max(0, Math.min(CYCLE_MINUTES - 30, snapped));
    const endOffset = Math.min(CYCLE_MINUTES, startOffset + 60);
    if (endOffset <= startOffset) return;
    onCreateAt(
      weekday,
      dateKey,
      minutesToClock(gridStartHour, startOffset),
      minutesToClock(gridStartHour, endOffset),
    );
  };

  const syncPhoneDay = () => {
    const el = scrollerRef.current;
    if (!dayLayout || !el) return;
    const edge = el.getBoundingClientRect().top + 1;
    const sections = [...el.querySelectorAll<HTMLElement>("[data-day]")];
    let current = sections[0];
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= edge + 8) current = section;
      else break;
    }
    const key = current?.dataset.day;
    if (key && key !== focusKey) {
      ignoreScrollSync.current = true;
      setFocusKey(key);
    }
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
      setPhoneSpan((span) =>
        span.after >= 21 ? span : { ...span, after: span.after + 1 },
      );
    }
  };

  const extendPhoneUp = () => {
    const el = scrollerRef.current;
    if (!dayLayout || !el || el.scrollTop > 1) return;
    if (phoneSpan.before >= 21) return;
    const first = el.querySelector<HTMLElement>("[data-day]");
    prependAdjust.current = first?.offsetHeight ?? totalHeight;
    setPhoneSpan((span) => ({ ...span, before: span.before + 1 }));
  };

  const renderLane = (col: (typeof columns)[number], index: number) => {

            const label = dayLabels.get(col.dateKey);
            const dayItems: {
              item: ScheduleItem;
              startMin: number;
              endMin: number;
              overnight: boolean;
              spanned: boolean;
            }[] = [];
            for (const it of enabledItems) {
              const interval = itemAbsoluteInterval(it);
              const spanned =
                interval != null &&
                formatDateKey(interval.startAt) !== formatDateKey(interval.endAt);
              for (const range of columnCycleRanges(
                it,
                col.dateKey,
                col.weekday,
                dayOverrides,
                gridStartHour,
              )) {
                dayItems.push({ item: it, ...range, spanned });
              }
            }
            return (
              <div
                key={`c-${col.dateKey}`}
                className={cn(
                  "relative border-l border-[var(--color-line)]",
                  col.dateKey === todayKey &&
                    "bg-[color-mix(in_oklab,var(--color-accent)_5%,transparent)]",
                  label?.isOff &&
                    showHolidays &&
                    "bg-[color-mix(in_oklab,#b45309_4%,transparent)]",
                )}
                style={{ height: totalHeight }}
                data-lane={col.dateKey}
                ref={index === 0 ? measureLane : undefined}
                onClick={(e) => handleLaneClick(col.weekday, col.dateKey, e)}
              >
                {hours.map((h, i) => (
                  <div
                    key={`line-${col.dateKey}-${i}-${h}`}
                    className="pointer-events-none absolute inset-x-0 border-t border-[var(--color-line)]/70"
                    style={{ top: i * DAY_PX }}
                  />
                ))}
                {hours.map((h, i) => (
                  <div
                    key={`half-${col.dateKey}-${i}-${h}`}
                    className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[var(--color-line)]/40"
                    style={{ top: i * DAY_PX + DAY_PX / 2 }}
                  />
                ))}

                {hours.indexOf(0) > 0 ? (
                  <div
                    className="pointer-events-none absolute right-1 z-30 -translate-y-1/2 rounded bg-[var(--color-surface)]/95 px-1 font-mono text-[10px] tabular-nums text-[var(--color-ink-muted)]"
                    style={{ top: hours.indexOf(0) * DAY_PX }}
                  >
                    {formatLowerBandHour(0, col.dateKey)}
                  </div>
                ) : null}

                {(() => {
                  const placed = dayItems
                    .filter((entry) => entry.endMin > entry.startMin)
                    .map((entry) => {
                      const top = (entry.startMin / 60) * DAY_PX;
                      const height = Math.max(
                        10,
                        ((entry.endMin - entry.startMin) / 60) * DAY_PX - 1,
                      );
                      return { ...entry, top, height };
                    });
                  const byId = new Map(
                    placed.map((entry) => [
                      `${entry.item.id}@${entry.startMin}`,
                      entry,
                    ]),
                  );
                  const minCardWidth = dayLayout ? DAY_MIN_CARD_PX : WEEK_MIN_CARD_PX;
                  const laneForLayout =
                    laneWidth > 0 ? laneWidth : dayLayout ? minCardWidth * 2 : 0;
                  const bandFor = (entry: (typeof placed)[number]) =>
                    isOverlapBand({
                      startMin: entry.startMin,
                      endMin: entry.endMin,
                      durationMin: itemSpanMinutes(entry.item),
                      tag: itemTag(entry.item),
                    });
                  const replayShortIds = new Set(
                    placed
                      .filter((entry) =>
                        isRailMark({
                          dayLayout,
                          once: itemRecurrence(entry.item) === "once",
                          minutes: itemSpanMinutes(entry.item),
                          band: bandFor(entry),
                        }),
                      )
                      .map((entry) => `${entry.item.id}@${entry.startMin}`),
                  );
                  const layout = computeOverlapLayout(
                    applySoloWash(
                      placed
                        .filter(
                          (entry) =>
                            !replayShortIds.has(
                              `${entry.item.id}@${entry.startMin}`,
                            ),
                        )
                        .map((entry) => ({
                          id: `${entry.item.id}@${entry.startMin}`,
                          start: entry.startMin,
                          end: entry.endMin,
                          band: bandFor(entry),
                          owner: itemOwner(entry.item),
                        })),
                    ),
                    laneForLayout > 0
                      ? { laneWidth: laneForLayout, minCardWidth }
                      : undefined,
                  );
                  const bindItem = (item: ScheduleItem) => ({
                    onClick: (e: MouseEvent<HTMLButtonElement>) => {
                      e.stopPropagation();
                      if (suppressClick.current) {
                        suppressClick.current = false;
                        return;
                      }
                      if (e.shiftKey && onToggleSelect) {
                        onToggleSelect(item.id);
                        return;
                      }
                      onEditItem(item, col.dateKey);
                    },
                    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
                      if (e.pointerType === "mouse" && e.button !== 0) return;
                      const el = e.currentTarget;
                      clearPress();
                      pressTimer.current = window.setTimeout(() => {
                        suppressClick.current = true;
                        const rect = el.getBoundingClientRect();
                        const pos = placeMenu(rect.left + 8, rect.bottom);
                        setMenu({
                          kind: "item",
                          item,
                          dateKey: col.dateKey,
                          ...pos,
                        });
                      }, 480);
                    },
                    onPointerUp: clearPress,
                    onPointerCancel: clearPress,
                    onPointerLeave: clearPress,
                    onContextMenu: (e: MouseEvent<HTMLButtonElement>) => {
                      e.preventDefault();
                      e.stopPropagation();
                      clearPress();
                      const pos = placeMenu(e.clientX, e.clientY);
                      setMenu({
                        kind: "item",
                        item,
                        dateKey: col.dateKey,
                        ...pos,
                      });
                    },
                  });
                  const nodes: ReactNode[] = [];
                  const replayEntries = placed
                    .filter((entry) =>
                      replayShortIds.has(`${entry.item.id}@${entry.startMin}`),
                    )
                    .sort((a, b) => a.top - b.top || a.item.id.localeCompare(b.item.id));
                  const replayInset = replayCapsuleInset({
                    titles: replayEntries.map((entry) => itemDisplayTitle(entry.item)),
                    laneWidth: laneForLayout,
                    minCapsule: minCardWidth,
                  });
                  const overlappedCardIds = new Set<string>();
                  for (const [id] of layout.cards) {
                    const card = byId.get(id);
                    if (!card) continue;
                    const cardBottom = card.top + card.height;
                    for (const short of replayEntries) {
                      const spanBottom =
                        short.top + ((short.endMin - short.startMin) / 60) * DAY_PX;
                      if (spanBottom > card.top && cardBottom > short.top) {
                        overlappedCardIds.add(id);
                        break;
                      }
                    }
                  }
                  const spineOf = new Map<string, number>();
                  for (const id of layout.bands) {
                    const entry = byId.get(id);
                    if (!entry) continue;
                    const { item, startMin, top } = entry;
                    const height = Math.max(
                      8,
                      ((entry.endMin - entry.startMin) / 60) * DAY_PX,
                    );
                    const color = ownerColor(item, couple);
                    const ink = spineInk(TAG_BAR[itemTag(item)]);
                    const onceBand = itemRecurrence(item) === "once";
                    if (!spineOf.has(item.id)) spineOf.set(item.id, spineOf.size);
                    const spine = spineOf.get(item.id) ?? 0;
                    const head =
                      Math.abs(
                        startMin - clockToCycleMinutes(item.start, gridStartHour),
                      ) < 0.6;
                    const title = itemDisplayTitle(item);
                    const label = head ? title : `续 ${title}`;
                    const labelTop = !dayLayout && !head && top < 4 ? 10 : 0;
                    const nodeSlices = weekNodeSlices({
                      item,
                      dateKey: col.dateKey,
                      gridStartHour,
                      startMin,
                      endMin: entry.endMin,
                    });
                    if (nodeSlices) {
                      const nodeWidth = Math.max(
                        0,
                        (laneWidth > 0 ? laneWidth : dayLayout ? 320 : 0) - 12 - replayInset,
                      );
                      nodes.push(
                        <div
                          key={`band-${item.id}-${col.dateKey}-${startMin}`}
                          data-block="band"
                          data-item-id={item.id}
                          className="pointer-events-none absolute inset-x-0"
                          style={{ top, height }}
                        >
                          <button
                            type="button"
                            data-node-block=""
                            data-item-id={item.id}
                            title={weekNodeLabel(nodeSlices)}
                            aria-label={weekNodeLabel(nodeSlices)}
                            className={cn(
                              "week-node-block pointer-events-auto absolute z-[1] rounded-lg",
                              selectedIds?.has(item.id) &&
                                "ring-2 ring-[var(--color-ink)] ring-offset-1",
                            )}
                            style={{ top: 2, bottom: 2, left: 8 + replayInset, right: 4 }}
                            {...bindItem(item)}
                          >
                            <NodeFace
                              slices={nodeSlices}
                              height={Math.max(0, height - 4)}
                              width={nodeWidth}
                              dot={color}
                            />
                          </button>
                        </div>,
                      );
                      continue;
                    }
                    nodes.push(
                      <div
                        key={`band-${item.id}-${col.dateKey}-${startMin}`}
                        data-block="band"
                        data-item-id={item.id}
                        className="pointer-events-none absolute inset-x-0"
                        style={{ top, height }}
                      >
                        <div
                          data-block="band-wash"
                          className="absolute rounded-lg"
                          style={{
                            top: 2,
                            bottom: 2,
                            left: 8 + replayInset,
                            right: 4,
                            background: washBackground(TAG_BAR[itemTag(item)], onceBand),
                          }}
                        />
                        <button
                          type="button"
                          title={itemHoverText(item)}
                          aria-label={label}
                          className="pointer-events-auto absolute inset-y-0 z-[1] w-2.5"
                          style={{ left: spine * 8 + replayInset }}
                          {...bindItem(item)}
                        >
                          <span
                            className="absolute inset-y-0.5 left-1 w-0.5 rounded-full"
                            style={{ backgroundColor: ink, opacity: WASH_LINE_OPACITY }}
                          />
                        </button>
                        <button
                          type="button"
                          data-block="band-label"
                          title={itemHoverText(item)}
                          aria-label={label}
                          className={cn(
                            "grid-chip pointer-events-auto absolute z-[16] inline-flex h-5 max-w-[calc(100%-16px)] items-center gap-1 bg-transparent text-[11px] leading-none",
                            selectedIds?.has(item.id) &&
                              "ring-2 ring-[var(--color-ink)] ring-offset-1",
                          )}
                          style={{ left: spine * 8 + 6 + replayInset, top: labelTop }}
                          {...bindItem(item)}
                        >
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                            title={ownerLabel(item, couple)}
                            aria-label={ownerLabel(item, couple)}
                          />
                          {head ? null : (
                            <span className="shrink-0 text-[var(--color-ink-muted)]">
                              续
                            </span>
                          )}
                          <span className="truncate font-medium text-[var(--color-ink)]">
                            {title}
                          </span>
                          {head ? (
                            <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--color-ink-muted)]">
                              {item.start}
                            </span>
                          ) : null}
                        </button>
                      </div>,
                    );
                  }
                  for (const [id, slot] of layout.cards) {
                    const entry = byId.get(id);
                    if (!entry) continue;
                    const { item, startMin, overnight, spanned, top, height } = entry;
                    const once = itemRecurrence(item) === "once";
                    const courseSwap = !!item.isCourseSwap;
                    const subline = formatItemSubline(item);
                    const note = item.note?.trim() ?? "";
                    const roomy = height >= 46;
                    const showNote = !!note && height >= 78;
                    const showSub = roomy && !(showNote && height < 96);
                    const showOvernight = overnight && height >= 64 && !showNote;
                    const color = ownerColor(item, couple);
                    const rail = quietRail(TAG_BAR[itemTag(item)]);
                    const share =
                      (slot.span / Math.max(1, slot.columnCount)) * laneForLayout;
                    const timeLabel = spanned
                      ? formatItemSpan(item)
                      : `${item.start}–${item.end}`;
                    const spanRatio = slot.span / Math.max(1, slot.columnCount);
                    const reserveLeft = overlappedCardIds.has(id)
                      ? REPLAY_OVERLAP_RESERVE_PX
                      : replayInset;
                    // 短胶囊不在 button 上做 flex。部分 WebView 拉不满子项，空位还在也会被判成放不下。
                    const inlineTime =
                      !roomy &&
                      shortCapsuleShowsTime(
                        shortCapsuleCardWidth(share, reserveLeft, 0, spanRatio),
                        itemDisplayTitle(item),
                        timeLabel,
                      );
                    const nodeSlices = weekNodeSlices({
                      item,
                      dateKey: col.dateKey,
                      gridStartHour,
                      startMin,
                      endMin: entry.endMin,
                    });
                    if (nodeSlices) {
                      const nodeWidth = Math.max(0, share - reserveLeft - 16);
                      nodes.push(
                        <button
                          key={`${item.id}-${col.dateKey}-${startMin}`}
                          type="button"
                          data-block="card"
                          data-node-block=""
                          data-item-id={item.id}
                          title={weekNodeLabel(nodeSlices)}
                          aria-label={weekNodeLabel(nodeSlices)}
                          className={cn(
                            "week-node-block absolute block rounded-lg border text-left hover:z-30",
                            capsuleDashClass(once || courseSwap),
                            selectedIds?.has(item.id) &&
                              "ring-2 ring-[var(--color-ink)] ring-offset-1",
                          )}
                          style={{
                            top,
                            height,
                            ...slotFrame(slot, 0, reserveLeft),
                            zIndex: 10 + slot.column,
                            borderColor: "var(--color-line)",
                          }}
                          {...bindItem(item)}
                        >
                          <NodeFace
                            slices={nodeSlices}
                            height={height}
                            width={nodeWidth}
                            dot={color}
                          />
                        </button>,
                      );
                      continue;
                    }
                    nodes.push(
                      <button
                        key={`${item.id}-${col.dateKey}-${startMin}`}
                        type="button"
                        data-block="card"
                        data-item-id={item.id}
                        data-inline-time={inlineTime ? "1" : "0"}
                        title={itemHoverText(item)}
                        className={cn(
                          "grid-card absolute block overflow-hidden rounded-lg border bg-[var(--color-surface)] text-left text-[var(--color-ink)] hover:z-30",
                          // 矮卡片不留上下内边距。20 分钟约 16px，上下各 4px 会把 12.5px 的字裁成一条。
                          roomy ? "px-2.5 py-1.5" : "px-2 py-0",
                          capsuleDashClass(once || courseSwap),
                          selectedIds?.has(item.id) &&
                            "ring-2 ring-[var(--color-ink)] ring-offset-1",
                        )}
                        style={{
                          top,
                          height,
                          ...slotFrame(
                            slot,
                            0,
                            overlappedCardIds.has(id) ? REPLAY_OVERLAP_RESERVE_PX : replayInset,
                          ),
                          zIndex: 10 + slot.column,
                          borderColor: "var(--color-line)",
                          boxShadow: `inset 2px 0 0 ${rail}, inset 0 1px 0 rgba(255,252,246,0.9), 0 10px 18px -16px rgba(28,22,18,0.55)`,
                        }}
                        {...bindItem(item)}
                      >
                        <div
                          className={cn(
                            "flex min-w-0 gap-1.5 overflow-hidden",
                            roomy ? "h-full items-start" : "h-full w-full items-center",
                          )}
                        >
                          <span
                            className={cn(
                              "h-1.5 w-1.5 shrink-0 rounded-full",
                              roomy && "mt-[5px]",
                            )}
                            style={{ backgroundColor: color }}
                            title={ownerLabel(item, couple)}
                            aria-label={ownerLabel(item, couple)}
                          />
                          <div
                            className={cn(
                              "min-w-0",
                              !roomy && "flex flex-1 items-center",
                              inlineTime && "gap-2",
                            )}
                          >
                            <p
                              className={cn(
                                "font-medium tracking-tight",
                                !roomy && "min-w-0 flex-1",
                                height >= 72
                                  ? "line-clamp-2 text-[13px] leading-snug"
                                  : "truncate text-[12.5px] leading-none",
                              )}
                            >
                              {itemDisplayTitle(item)}
                            </p>
                            {inlineTime ? (
                              <p className="ml-auto shrink-0 font-mono text-[10px] leading-none tabular-nums text-[var(--color-ink-muted)]">
                                {timeLabel}
                              </p>
                            ) : null}
                            {showSub ? (
                              subline ? (
                                <p className="mt-1 truncate text-[10.5px] leading-none text-[var(--color-ink-muted)]">
                                  {subline}
                                </p>
                              ) : (
                                <p className="mt-1 truncate font-mono text-[10px] leading-none tabular-nums text-[var(--color-ink-muted)]">
                                  {timeLabel}
                                </p>
                              )
                            ) : null}
                            {spanned && subline && height >= 64 ? (
                              <p className="mt-1 truncate font-mono text-[10px] leading-none tabular-nums text-[var(--color-ink-muted)]">
                                {timeLabel}
                              </p>
                            ) : null}
                            {showNote ? (
                              <p
                                className={cn(
                                  "mt-1 text-[10.5px] leading-snug text-[var(--color-ink-muted)]",
                                  dayLayout
                                    ? "line-clamp-2 whitespace-normal break-words"
                                    : "truncate",
                                )}
                              >
                                {note}
                              </p>
                            ) : null}
                            {showOvernight ? (
                              <p className="mt-1 truncate text-[10.5px] leading-none text-[var(--color-ink-muted)]">
                                跨日
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </button>,
                    );
                  }
                  const cardObstacles: ReplayRect[] = [...layout.cards].flatMap(([id]) => {
                    const card = byId.get(id);
                    if (!card) return [];
                    return [
                      {
                        top: card.top,
                        bottom: card.top + card.height,
                        left: 0,
                        right: Math.max(laneForLayout, 1),
                      },
                    ];
                  });
                  const replayDrafts = replayEntries.map((entry) => {
                    const key = `${entry.item.id}@${entry.startMin}`;
                    const title = itemDisplayTitle(entry.item);
                    const spanHeight =
                      ((entry.endMin - entry.startMin) / 60) * DAY_PX;
                    const band = placeReplayBand({
                      top: entry.top,
                      height: spanHeight,
                      labelHeight: REPLAY_CHIP_HEIGHT,
                      obstacles: cardObstacles,
                    });
                    return { entry, key, title, spanHeight, band };
                  });
                  for (const draft of replayDrafts) {
                    const { entry, key, title, spanHeight, band } = draft;
                    const placedChip = placeReplayLabel({
                      title,
                      top: band.labelTop,
                      laneWidth: laneForLayout,
                      obstacles: [],
                      taken: [],
                    });
                    const clipName = band.besideClass && placedChip.label.length > 0;
                    const roleColor = ownerColor(entry.item, couple);
                    const roleDotStyle = {
                      backgroundColor: roleColor,
                      boxShadow: `0 0 0 2px color-mix(in oklab, ${roleColor} 22%, transparent)`,
                    };
                    nodes.push(
                      <div
                        key={`replay-wash-${key}`}
                        data-block="replay-wash"
                        data-item-id={entry.item.id}
                        data-span-top={String(entry.top)}
                        data-span-height={String(spanHeight)}
                        className="replay-span-wash pointer-events-none absolute"
                        style={{
                          top: band.washTop,
                          height: band.washHeight,
                          left: 4,
                          right: 4,
                          zIndex: 1,
                          background: `color-mix(in oklab, ${TAG_BAR[itemTag(entry.item)]} 18%, transparent)`,
                        }}
                      />,
                    );
                    nodes.push(
                      <button
                        key={`replay-${key}`}
                        type="button"
                        data-block="replay-chip"
                        data-item-id={entry.item.id}
                        data-label={placedChip.label}
                        title={itemHoverText(entry.item)}
                        aria-label={title}
                        className="replay-chip pointer-events-auto absolute z-[20]"
                        style={{ top: placedChip.top, left: REPLAY_CHIP_RAIL_LEFT }}
                        {...bindItem(entry.item)}
                      >
                        <span
                          className="replay-chip-dot"
                          data-replay-dot=""
                          data-owner={itemOwner(entry.item)}
                          style={roleDotStyle}
                          aria-hidden
                        />
                        {placedChip.label ? (
                          <span
                            className={cn(
                              "replay-chip-label",
                              clipName && "replay-chip-label-clip",
                            )}
                            style={clipName ? { maxWidth: REPLAY_NAME_LANE_PX } : undefined}
                          >
                            {placedChip.label}
                          </span>
                        ) : null}
                      </button>,
                    );
                  }
                  if (onOpenCountdown) {
                    for (const entry of placed) {
                      if (!entry.item.countdown) continue;
                      nodes.push(
                        <button
                          key={`countdown-${entry.item.id}-${entry.startMin}`}
                          type="button"
                          data-countdown="1"
                          className="countdown-ing pointer-events-auto absolute z-[40]"
                          style={{ top: entry.top, right: 4 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenCountdown(entry.item);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                        >
                          倒数ing
                        </button>,
                      );
                    }
                  }
                  for (const pill of layout.pills) {
                    const hidden = pill.hiddenIds
                      .map((id) => byId.get(id))
                      .filter((entry): entry is NonNullable<typeof entry> => !!entry);
                    const top = (pill.start / 60) * DAY_PX + 4;
                    nodes.push(
                      <button
                        key={`pill-${col.dateKey}-${pill.id}`}
                        type="button"
                        data-block="pill"
                        aria-label={`还有 ${hidden.length} 项`}
                        className="grid-pill absolute z-[24] flex h-[18px] w-[18px] items-center justify-center rounded-full border border-solid border-[var(--color-line)] bg-[var(--color-surface)] p-0 font-mono text-[9px] font-medium leading-none tabular-nums text-[var(--color-ink-muted)]"
                        style={{
                          top,
                          right: 4,
                          left: "auto",
                          width: 18,
                          height: 18,
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          const candidates = placed.filter(
                            (entry) =>
                              !replayShortIds.has(
                                `${entry.item.id}@${entry.startMin}`,
                              ),
                          );
                          const preview = overlapPreviewWindow(
                            candidates.map((entry) => ({
                              id: `${entry.item.id}@${entry.startMin}`,
                              start: entry.startMin,
                              end: entry.endMin,
                            })),
                            pill.hiddenIds,
                          );
                          const entries = candidates
                            .filter((entry) =>
                              preview.ids.includes(
                                `${entry.item.id}@${entry.startMin}`,
                              ),
                            )
                            .map((entry) => ({
                              item: entry.item,
                              startMin: entry.startMin,
                              endMin: entry.endMin,
                              time: entry.spanned
                                ? formatItemSpan(entry.item)
                                : `${entry.item.start}–${entry.item.end}`,
                            }))
                            .sort(
                              (a, b) =>
                                a.startMin - b.startMin ||
                                b.endMin -
                                  b.startMin -
                                  (a.endMin - a.startMin) ||
                                (itemOwner(a.item) === "self" ? 0 : 1) -
                                  (itemOwner(b.item) === "self" ? 0 : 1) ||
                                a.item.id.localeCompare(b.item.id),
                            );
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pos = placeMenu(rect.left, rect.bottom + 4, 360, 320);
                          setMenu({
                            kind: "overflow",
                            dateKey: col.dateKey,
                            startMin: preview.start,
                            endMin: preview.end,
                            entries,
                            ...pos,
                          });
                        }}
                      >
                        +{hidden.length}
                      </button>,
                    );
                  }
                  return nodes;
                })()}

                {(() => {
                  const nowLineTop = nowLineTopFor(col.dateKey);
                  if (nowLineTop == null) return null;
                  return (
                    <div
                      className="pointer-events-none absolute inset-x-0 z-30"
                      style={{ top: nowLineTop }}
                    >
                      <div className="now-line relative" />
                    </div>
                  );
                })()}
              </div>
            );
  };


  return (
    <div
      className={cn(
        "paper-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl",
        dayLayout && "phone-week",
      )}
      onClick={() => setMenu(null)}
    >
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-3 border-b border-[var(--color-line)] px-4 py-3">
        <div>
          <p className="font-display text-2xl leading-none tracking-tight text-[var(--color-ink)]">
            {isCurrentWeek
              ? "本周"
              : weekOffset > 0
                ? `往后第 ${weekOffset} 周`
                : `往前第 ${-weekOffset} 周`}
          </p>
          <p className="mt-1 font-mono text-[11px] tracking-wide text-[var(--color-ink-muted)]">
            {rangeLabel}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="上一周"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--color-line)] text-[var(--color-ink)] transition hover:bg-[var(--color-accent-soft)]"
            onClick={() => setWeekOffset((o) => o - 1)}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="下一周"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--color-line)] text-[var(--color-ink)] transition hover:bg-[var(--color-accent-soft)]"
            onClick={() => setWeekOffset((o) => o + 1)}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          {!isCurrentWeek ? (
            <button
              type="button"
              className="ml-1 inline-flex h-8 items-center rounded-full border border-[var(--color-line)] px-3 text-xs tracking-wide text-[var(--color-ink-muted)] transition hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-ink)]"
              onClick={() => setWeekOffset(0)}
            >
              回到本周
            </button>
          ) : null}
        </div>
      </div>

      {dayLayout ? (
        <div className="phone-days flex shrink-0 gap-1 overflow-x-auto px-2 py-2">
          {columns.map((col) => {
            const label = dayLabels.get(col.dateKey);
            const active = col.dateKey === focusCol?.dateKey;
            return (
              <button
                key={`chip-${col.dateKey}`}
                type="button"
                className={cn(
                  "flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center rounded-2xl px-1 py-1.5",
                  active
                    ? "bg-[var(--color-ink)] text-[var(--color-surface)]"
                    : "text-[var(--color-ink)]",
                  !active &&
                    col.dateKey === todayKey &&
                    "bg-[var(--color-accent-soft)]",
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  ignoreScrollSync.current = false;
                  setFocusKey(col.dateKey);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const pos = placeMenu(e.clientX, e.clientY);
                  setMenu({ kind: "day", dateKey: col.dateKey, ...pos });
                }}
              >
                <span className="text-[10px] tracking-wide">
                  周{WEEKDAY_LABELS[col.weekday]}
                </span>
                <span className="mt-0.5 font-display text-lg leading-none tabular-nums">
                  {Number(col.dateKey.slice(8, 10))}
                </span>
                {showHolidays && label && label.kind !== "none" ? (
                  <span
                    className={cn(
                      "mt-1 h-1 w-1 rounded-full",
                      label.isOff ? "bg-[var(--color-warn)]" : "bg-current opacity-50",
                    )}
                    title={label.name}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      <div
        ref={scrollerRef}
        data-week-scroll=""
        className="min-h-0 flex-1 overflow-auto"
        style={{ maxHeight: viewHeight + 8 }}
        onScroll={() => {
          if (dayLayout) syncPhoneDay();
        }}
        onWheel={(e) => {
          if (!dayLayout || e.deltaY >= 0) return;
          const el = scrollerRef.current;
          if (el && el.scrollTop <= 1) extendPhoneUp();
        }}
        onTouchStart={(e) => {
          touchY.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchMove={(e) => {
          if (!dayLayout) return;
          const y = e.touches[0]?.clientY;
          if (y == null || touchY.current == null) return;
          const pullingDown = y - touchY.current > 0;
          touchY.current = y;
          if (pullingDown) extendPhoneUp();
        }}
      >
        {dayLayout
          ? phoneDays.map((col, index) => {
              const label = dayLabels.get(col.dateKey);
              const off = label?.isOff;
              const memory = memoryByDate(dayMemories ?? [], col.dateKey);
              const anniversaryName = anniversaryNamesOnDate(
                anniversaries ?? [],
                col.dateKey,
              )[0];
              return (
                <section key={col.dateKey} data-day={col.dateKey}>
                  <div
                    data-day-header=""
                    data-date={col.dateKey}
                    className="sticky top-0 z-40 border-b border-[var(--color-line)] bg-[var(--color-surface)]"
                  >
                  <button
                    type="button"
                    className={cn(
                      "w-full px-3 py-2.5 text-center",
                      col.dateKey === todayKey && "bg-[var(--color-accent-soft)]",
                      off &&
                        showHolidays &&
                        "bg-[color-mix(in_oklab,var(--color-warn)_8%,var(--color-surface))]",
                    )}
                    onClick={(e) => openDay(col.dateKey, e)}
                  >
                    <div
                      className={cn(
                        "text-[11px] tracking-[0.14em] text-[var(--color-ink-muted)]",
                        col.dateKey === todayKey && "text-[var(--color-accent)]",
                      )}
                    >
                      周{WEEKDAY_LABELS[col.weekday]}
                    </div>
                    <div
                      className={cn(
                        "font-display mt-0.5 text-lg font-medium leading-none tabular-nums",
                        col.dateKey === todayKey
                          ? "text-[var(--color-accent)]"
                          : "text-[var(--color-ink)]",
                      )}
                    >
                      {col.monthDay}
                    </div>
                    {showHolidays && label && label.kind !== "none" ? (
                      <div
                        className={cn(
                          "mt-1 truncate text-[10px] font-normal",
                          label.isOff
                            ? "text-[var(--color-warn)]"
                            : "text-[var(--color-accent)]",
                        )}
                      >
                        {label.name}
                      </div>
                    ) : null}
                    {anniversaryName ? (
                      <div className="day-anniversary-name">{anniversaryName}</div>
                    ) : null}
                  </button>
                  <DayMemoryStrip
                    photoCount={memory?.photos.length ?? 0}
                    photoSrcs={memorySrcs[col.dateKey] ?? []}
                    note={memory?.note ?? ""}
                    reading={memoryThumbs.reading.has(col.dateKey)}
                    onOpen={() => onOpenDay?.(col.dateKey)}
                  />
                  </div>
                  <div
                    className="grid min-w-0"
                    style={{ gridTemplateColumns: "52px minmax(0, 1fr)" }}
                  >
                    <div className="relative" style={{ height: totalHeight }}>
                      {hours.map((h, i) => (
                        <div
                          key={`t-${col.dateKey}-${i}-${h}`}
                          className="absolute right-1 font-mono text-[10px] leading-none tabular-nums text-[var(--color-ink-muted)]"
                          style={{ top: i === 0 ? 4 : i * DAY_PX - 7 }}
                        >
                          {h < gridStartHour ? (
                            <span
                              className="block text-right leading-tight"
                              title={formatLowerBandHour(h, col.dateKey)}
                            >
                              {h === 0 ? (
                                <span className="block text-[9px]">
                                  {formatLowerBandHour(0, col.dateKey).split(" ")[0]}
                                </span>
                              ) : null}
                              <span className="block">
                                {String(h).padStart(2, "0")}:00
                              </span>
                            </span>
                          ) : (
                            String(h).padStart(2, "0")
                          )}
                        </div>
                      ))}
                    </div>
                    {renderLane(col, index)}
                  </div>
                </section>
              );
            })
          : null}
        <div
          className={cn(
            "grid",
            dayLayout ? "hidden" : "min-w-[720px]",
          )}
          style={{
            gridTemplateColumns: dayLayout
              ? "52px minmax(0, 1fr)"
              : "52px repeat(7, minmax(0, 1fr))",
          }}
        >
          <div className="sticky top-0 z-40 border-b border-[var(--color-line)] bg-[var(--color-surface)]" />
          {shown.map((col) => {
            const label = dayLabels.get(col.dateKey);
            const off = label?.isOff;
            const memory = memoryByDate(dayMemories ?? [], col.dateKey);
            const anniversaryName = anniversaryNamesOnDate(
              anniversaries ?? [],
              col.dateKey,
            )[0];
            const markSrc = memorySrcs[col.dateKey]?.[0];
            return (
              <button
                key={`h-${col.dateKey}`}
                type="button"
                className={cn(
                  "sticky top-0 z-40 border-b border-l border-[var(--color-line)] bg-[var(--color-surface)] px-1 py-2.5 text-center",
                  col.dateKey === todayKey && "bg-[var(--color-accent-soft)]",
                  off &&
                    showHolidays &&
                    "bg-[color-mix(in_oklab,var(--color-warn)_8%,var(--color-surface))]",
                )}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openDay(col.dateKey, e);
                }}
                onClick={(e) => openDay(col.dateKey, e)}
              >
                <div
                  className={cn(
                    "text-[11px] tracking-[0.14em] text-[var(--color-ink-muted)]",
                    col.dateKey === todayKey && "text-[var(--color-accent)]",
                  )}
                >
                  周{WEEKDAY_LABELS[col.weekday]}
                </div>
                <div
                  className={cn(
                    "font-display mt-0.5 text-lg font-medium leading-none tabular-nums",
                    col.dateKey === todayKey
                      ? "text-[var(--color-accent)]"
                      : "text-[var(--color-ink)]",
                  )}
                >
                  {col.monthDay}
                </div>
                {showHolidays && label && label.kind !== "none" ? (
                  <div
                    className={cn(
                      "mt-1 truncate text-[10px] font-normal",
                      label.isOff
                        ? "text-[var(--color-warn)]"
                        : "text-[var(--color-accent)]",
                    )}
                    title={label.name}
                  >
                    {label.name}
                  </div>
                ) : null}
                {anniversaryName ? (
                  <div className="day-anniversary-name">{anniversaryName}</div>
                ) : null}
                {memory && memory.photos.length > 0 ? (
                  <DayMemoryMark
                    src={markSrc}
                    reading={!markSrc && memoryThumbs.reading.has(col.dateKey)}
                  />
                ) : null}
              </button>
            );
          })}

          <div className="relative" style={{ height: totalHeight }}>
            {hours.map((h, i) => (
              <div
                key={`t-${i}-${h}`}
                className="absolute right-1.5 font-mono text-[10px] leading-none tabular-nums text-[var(--color-ink-muted)]"
                style={{ top: i === 0 ? 4 : i * DAY_PX - 7 }}
              >
                {h < gridStartHour ? (
                  dayLayout && focusCol ? (
                    <span className="block text-right leading-tight" title={formatLowerBandHour(h, focusCol.dateKey)}>
                      {h === 0 ? (
                        <span className="block text-[9px]">
                          {formatLowerBandHour(0, focusCol.dateKey).split(" ")[0]}
                        </span>
                      ) : null}
                      <span className="block">{String(h).padStart(2, "0")}:00</span>
                    </span>
                  ) : (
                    <span className="block text-right leading-tight" title="次日">
                      {h === 0 ? <span className="block text-[9px]">次日</span> : null}
                      <span className="block">{String(h).padStart(2, "0")}</span>
                    </span>
                  )
                ) : (
                  String(h).padStart(2, "0")
                )}
              </div>
            ))}
          </div>

          {shown.map((col, index) => renderLane(col, index))}
        </div>
      </div>

      {menu ? (
        <div
          className={cn(
            "fixed z-50 min-w-[148px] overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] py-1 shadow-[0_16px_40px_-24px_rgba(28,22,18,0.6)]",
            menu.kind === "overflow" && "overlap-menu",
          )}
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {menu.kind === "overflow" ? (
            <div
              data-overflow-preview=""
              className="max-h-80 w-[22rem] overflow-auto"
            >
              <p className="border-b border-[var(--color-line)] px-3.5 py-2.5 font-mono text-[12px] leading-none tabular-nums text-[var(--color-ink-muted)]">
                {minutesToClock(gridStartHour, menu.startMin)}–
                {minutesToClock(gridStartHour, menu.endMin)}
              </p>
              {menu.entries.map((entry) => {
                const color = ownerColor(entry.item, couple);
                const span = Math.max(1, menu.endMin - menu.startMin);
                const barLeft = ((entry.startMin - menu.startMin) / span) * 100;
                const barWidth = ((entry.endMin - entry.startMin) / span) * 100;
                return (
                  <button
                    key={`${entry.item.id}@${entry.startMin}`}
                    type="button"
                    data-item-id={entry.item.id}
                    className="grid w-full grid-cols-[7rem_minmax(0,1fr)_auto] items-center gap-2.5 px-3.5 py-2 text-left transition-colors duration-150 hover:bg-[var(--color-accent-soft)]"
                    onClick={() => {
                      onEditItem(entry.item, menu.dateKey);
                      setMenu(null);
                    }}
                  >
                    <span className="relative h-2 rounded-full bg-[var(--color-line)]/50">
                      <span
                        data-overflow-bar=""
                        className="absolute inset-y-0 rounded-full"
                        style={{
                          left: `${barLeft}%`,
                          width: `${barWidth}%`,
                          backgroundColor: color,
                        }}
                      />
                    </span>
                    <span className="min-w-0 truncate text-[13px] font-medium leading-snug">
                      {(() => {
                        const slices = weekNodeSlices({
                          item: entry.item,
                          dateKey: menu.dateKey,
                          gridStartHour,
                          startMin: entry.startMin,
                          endMin: entry.endMin,
                        });
                        return slices
                          ? weekNodeNames(slices)
                          : itemDisplayTitle(entry.item);
                      })()}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--color-ink-muted)]">
                      {entry.time}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : menu.kind === "item" ? (
            <>
              {menu.item.note?.trim() ? (
                <p className="border-b border-[var(--color-line)] px-3 py-2 text-xs leading-snug text-[var(--color-ink-muted)]">
                  {menu.item.note.trim()}
                </p>
              ) : null}
              <button
                type="button"
                className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-accent-soft)]"
                onClick={() => {
                  onEditItem(menu.item, menu.dateKey);
                  setMenu(null);
                }}
              >
                编辑
              </button>
              {onToggleSelect ? (
                <button
                  type="button"
                  className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-accent-soft)]"
                  onClick={() => {
                    onToggleSelect(menu.item.id);
                    setMenu(null);
                  }}
                >
                  {selectedIds?.has(menu.item.id) ? "取消选择" : "选择"}
                </button>
              ) : null}
              {itemRecurrence(menu.item) === "weekly" &&
              !menu.item.isCourseSwap ? (
                <button
                  type="button"
                  className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-accent-soft)]"
                  onClick={() => {
                    onSkipOccurrence(menu.item, menu.dateKey);
                    setMenu(null);
                  }}
                >
                  取消本次
                </button>
              ) : null}
              <button
                type="button"
                className="block min-h-11 w-full px-3 py-2 text-left text-sm text-[var(--color-danger)] hover:bg-[var(--color-accent-soft)]"
                onClick={() => {
                  onDeleteItem(menu.item);
                  setMenu(null);
                }}
              >
                删除
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-accent-soft)]"
                onClick={() => {
                  onSetDayOverride(menu.dateKey, "off");
                  setMenu(null);
                }}
              >
                设为放假
              </button>
              <button
                type="button"
                className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-accent-soft)]"
                onClick={() => {
                  onSetDayOverride(menu.dateKey, "work");
                  setMenu(null);
                }}
              >
                设为上班
              </button>
              <button
                type="button"
                className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-accent-soft)]"
                onClick={() => {
                  onSetDayOverride(menu.dateKey, null);
                  setMenu(null);
                }}
              >
                恢复默认
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
