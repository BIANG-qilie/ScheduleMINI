import { daysBetween } from "@/lib/anniversary";
import {
  CALL_CHANNEL_META,
  GAME_PLATFORM_META,
  SCHEDULE_TAG_META,
  ScheduleTagValues,
  WORK_KIND_META,
  formatDateKey,
  isPaired,
  itemAbsoluteInterval,
  itemCallChannel,
  itemDisplayTitle,
  itemGamePlatform,
  itemIsCourseSwap,
  itemOwner,
  itemRecurrence,
  itemSkippedDates,
  itemSpanMinutes,
  itemStartsOnDate,
  itemTag,
  itemWorkKind,
  occurrenceAnchorDate,
  parseAppConfig,
  parseDateKey,
  safeParseAppConfig,
  shiftDateKey,
  type ActivityEvent,
  type AppConfig,
  type CallChannel,
  type CoexistenceState,
  type DayOverride,
  type GamePlatform,
  type ItemOwner,
  type ScheduleItem,
  type ScheduleTag,
  type WorkKind,
} from "@/lib/config";
import { isCountdownItem } from "@/lib/countdown";
import { dayLabel } from "@/lib/day-memory";
import { resolveDayState } from "@/lib/holidays";
import {
  formatReportHours,
  summarizeWeek,
  visibleMinutesOnDate,
  type WeekSpan,
} from "@/lib/weekly-report";
import { assessNodes } from "@/lib/coexistence-nodes";

export const SUMMARY_VIEWS = [
  "overview",
  "category",
  "compare",
  "together",
  "time",
  "pending",
  "beyond",
] as const;
export type SummaryView = (typeof SUMMARY_VIEWS)[number];

export const SUMMARY_VIEW_LABEL: Record<SummaryView, string> = {
  overview: "总览",
  category: "分类与排行",
  compare: "两人对照",
  together: "共处",
  time: "时间与日子",
  pending: "未到与取消",
  beyond: "日程以外",
};

export const SUMMARY_PERSONS = ["all", "self", "partner", "shared"] as const;
export type SummaryPerson = (typeof SUMMARY_PERSONS)[number];

export const SUMMARY_RANGES = ["week", "month", "all"] as const;
export type SummaryRangeKind = (typeof SUMMARY_RANGES)[number];

export type SummaryQuery = {
  view: SummaryView;
  person: SummaryPerson;
  tag: ScheduleTag | "all";
  range: SummaryRangeKind;
  offset: number;
  now: Date;
};

export type DateSpan = {
  start: string;
  end: string;
  label: string;
};

export type HappenedOccurrence = {
  item: ScheduleItem;
  date: string;
  startAt: Date;
  endAt: Date;
  minutes: number;
  owner: ItemOwner;
  tag: ScheduleTag;
  title: string;
};

export type RankedTitle = {
  title: string;
  count: number;
  minutes: number;
};

export type NamedBucket = {
  key: string;
  label: string;
  count: number;
  minutes: number;
};

const ALL_LOOKBACK_DAYS = 366 * 2;
const ALL_LOOKAHEAD_DAYS = 366;
const DAYPARTS = [
  { key: "night", label: "夜里", from: 0, to: 5 },
  { key: "morning", label: "上午", from: 5, to: 11 },
  { key: "noon", label: "中午", from: 11, to: 13 },
  { key: "afternoon", label: "下午", from: 13, to: 17 },
  { key: "evening", label: "傍晚", from: 17, to: 21 },
  { key: "late", label: "晚上", from: 21, to: 24 },
] as const;

export class SummaryConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SummaryConfigError";
  }
}

/** 坏配置直接报错，绝不回退样例日程。 */
export function readSummaryConfig(raw: unknown): AppConfig {
  const parsed = safeParseAppConfig(raw);
  if (!parsed.success) {
    throw new SummaryConfigError("配置内容无效");
  }
  return parsed.data;
}

export function parseSummaryConfig(config: AppConfig): AppConfig {
  return parseAppConfig(config);
}

export function hidesPartner(config: Pick<AppConfig, "soloMode" | "couple">) {
  return Boolean(config.soloMode) || !isPaired(config.couple);
}

export function personOptions(config: Pick<AppConfig, "soloMode" | "couple">) {
  const options: { id: SummaryPerson; label: string }[] = [
    { id: "all", label: "全部人" },
    { id: "self", label: "我" },
  ];
  if (!hidesPartner(config)) options.push({ id: "partner", label: "对方" });
  options.push({ id: "shared", label: "共同" });
  return options;
}

function mondayOf(dayKey: string) {
  const weekday = parseDateKey(dayKey).getDay();
  const sinceMonday = weekday === 0 ? 6 : weekday - 1;
  return shiftDateKey(dayKey, -sinceMonday);
}

function monthStart(dayKey: string) {
  return `${dayKey.slice(0, 7)}-01`;
}

function monthEnd(dayKey: string) {
  const year = Number(dayKey.slice(0, 4));
  const month = Number(dayKey.slice(5, 7));
  const last = new Date(year, month, 0, 12, 0, 0, 0);
  return formatDateKey(last);
}

function shiftMonth(dayKey: string, offset: number) {
  const year = Number(dayKey.slice(0, 4));
  const month = Number(dayKey.slice(5, 7)) - 1 + offset;
  const date = new Date(year, month, 1, 12, 0, 0, 0);
  return formatDateKey(date);
}

export function eachDate(start: string, end: string) {
  const dates: string[] = [];
  if (start > end) return dates;
  let cursor = start;
  while (cursor <= end) {
    dates.push(cursor);
    cursor = shiftDateKey(cursor, 1);
  }
  return dates;
}

function collectEvidenceDates(config: AppConfig) {
  const dates: string[] = [];
  const push = (value?: string) => {
    if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) dates.push(value);
  };
  for (const item of config.items) {
    push(item.date);
    push(item.endDate);
    push(item.activeFrom);
    push(item.activeUntil);
    for (const skipped of itemSkippedDates(item)) push(skipped);
  }
  for (const memory of config.dayMemories ?? []) push(memory.date);
  for (const event of config.activity ?? []) {
    push(event.date);
    if (event.at) push(event.at.slice(0, 10));
  }
  for (const anniversary of config.anniversaries ?? []) push(anniversary.date);
  for (const key of Object.keys(config.dayOverrides ?? {})) push(key);
  for (const session of config.coexistence?.log ?? []) {
    push(session.startedAt.slice(0, 10));
    push(session.endedAt.slice(0, 10));
  }
  if (config.coexistence?.current?.startedAt) {
    push(config.coexistence.current.startedAt.slice(0, 10));
  }
  return dates;
}

export function resolveSummarySpan(
  config: AppConfig,
  range: SummaryRangeKind,
  offset: number,
  now: Date,
): DateSpan {
  const today = formatDateKey(now);
  if (range === "week") {
    const start = shiftDateKey(mondayOf(today), offset * 7);
    const end = shiftDateKey(start, 6);
    return { start, end, label: formatSpanLabel(start, end) };
  }
  if (range === "month") {
    const start = monthStart(shiftMonth(today, offset));
    const end = monthEnd(start);
    return { start, end, label: `${Number(start.slice(5, 7))}月` };
  }
  const evidence = collectEvidenceDates(config);
  let start = evidence.length ? evidence.reduce((a, b) => (a < b ? a : b)) : shiftDateKey(today, -ALL_LOOKBACK_DAYS);
  const floor = shiftDateKey(today, -ALL_LOOKBACK_DAYS);
  if (start < floor) start = floor;
  let end = today;
  for (const date of evidence) {
    if (date > end) end = date;
  }
  const ceiling = shiftDateKey(today, ALL_LOOKAHEAD_DAYS);
  if (end > ceiling) end = ceiling;
  if (config.items.some((item) => itemRecurrence(item) === "weekly" && !item.activeUntil)) {
    if (ceiling > end) end = ceiling;
  }
  return { start, end, label: "全部" };
}

export function previousSpan(span: DateSpan, range: SummaryRangeKind): DateSpan | null {
  if (range === "all") return null;
  if (range === "week") {
    const start = shiftDateKey(span.start, -7);
    const end = shiftDateKey(span.end, -7);
    return { start, end, label: formatSpanLabel(start, end) };
  }
  const start = monthStart(shiftMonth(span.start, -1));
  const end = monthEnd(start);
  return { start, end, label: `${Number(start.slice(5, 7))}月` };
}

export function formatSpanLabel(start: string, end: string) {
  if (start === end) return dayLabel(start);
  const startYear = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  if (startYear !== endYear) {
    return `${startYear}年${dayLabel(start)}–${endYear}年${dayLabel(end)}`;
  }
  if (start.slice(5, 7) !== end.slice(5, 7)) {
    return `${dayLabel(start)}–${dayLabel(end)}`;
  }
  return `${dayLabel(start)}–${Number(end.slice(8, 10))}日`;
}

function clockDate(dateKey: string, hhmm: string) {
  const date = parseDateKey(dateKey);
  const [hour, minute] = hhmm.split(":").map(Number);
  date.setHours(hour, minute, 0, 0);
  return date;
}

export function occurrenceBounds(item: ScheduleItem, dateKey: string) {
  const interval = itemAbsoluteInterval(item);
  if (interval && item.date === dateKey) {
    return { startAt: interval.startAt, endAt: interval.endAt };
  }
  const startAt = clockDate(dateKey, item.start);
  if (item.end > item.start) {
    return { startAt, endAt: clockDate(dateKey, item.end) };
  }
  return { startAt, endAt: clockDate(shiftDateKey(dateKey, 1), item.end) };
}

function matchesPerson(item: ScheduleItem, person: SummaryPerson) {
  if (person === "all") return true;
  return itemOwner(item) === person;
}

function matchesTag(item: ScheduleItem, tag: ScheduleTag | "all") {
  if (tag === "all") return true;
  return itemTag(item) === tag;
}

function filteredItems(
  items: readonly ScheduleItem[],
  person: SummaryPerson,
  tag: ScheduleTag | "all",
) {
  return items.filter((item) => matchesPerson(item, person) && matchesTag(item, tag));
}

function cycleStartHour(config: AppConfig) {
  return config.gridStartHour ?? 7;
}

export function minutesOnDate(
  item: ScheduleItem,
  dateKey: string,
  dayOverrides: Record<string, DayOverride>,
  startHour: number,
) {
  return visibleMinutesOnDate(item, dateKey, dayOverrides, startHour);
}

function happenedStart(item: ScheduleItem, dateKey: string, now: Date) {
  return occurrenceBounds(item, dateKey).startAt.getTime() <= now.getTime();
}

export function listHappenedOccurrences(
  config: AppConfig,
  span: DateSpan,
  person: SummaryPerson,
  tag: ScheduleTag | "all",
  now: Date,
): HappenedOccurrence[] {
  const items = filteredItems(config.items, person, tag);
  const found: HappenedOccurrence[] = [];
  for (const date of eachDate(span.start, span.end)) {
    const weekday = parseDateKey(date).getDay();
    for (const item of items) {
      if (!itemStartsOnDate(item, date, weekday, config.dayOverrides)) continue;
      if (!happenedStart(item, date, now)) continue;
      const bounds = occurrenceBounds(item, date);
      found.push({
        item,
        date,
        startAt: bounds.startAt,
        endAt: bounds.endAt,
        minutes: itemSpanMinutes(item),
        owner: itemOwner(item),
        tag: itemTag(item),
        title: itemDisplayTitle(item),
      });
    }
  }
  return found;
}

export function rangeMinutes(
  config: AppConfig,
  span: DateSpan,
  person: SummaryPerson,
  tag: ScheduleTag | "all",
  now: Date,
  happenedOnly: boolean,
) {
  const items = filteredItems(config.items, person, tag);
  const startHour = cycleStartHour(config);
  let minutes = 0;
  for (const date of eachDate(span.start, span.end)) {
    for (const item of items) {
      const visible = minutesOnDate(item, date, config.dayOverrides, startHour);
      if (visible <= 0) continue;
      if (happenedOnly) {
        const weekday = parseDateKey(date).getDay();
        const anchor = occurrenceAnchorDate(item, date, weekday);
        if (!happenedStart(item, anchor, now)) continue;
      }
      minutes += visible;
    }
  }
  return minutes;
}

function recordedDays(
  config: AppConfig,
  span: DateSpan,
  person: SummaryPerson,
  tag: ScheduleTag | "all",
  now: Date,
) {
  const items = filteredItems(config.items, person, tag);
  const startHour = cycleStartHour(config);
  let days = 0;
  for (const date of eachDate(span.start, span.end)) {
    let hit = false;
    for (const item of items) {
      const visible = minutesOnDate(item, date, config.dayOverrides, startHour);
      if (visible <= 0) continue;
      const weekday = parseDateKey(date).getDay();
      const anchor = occurrenceAnchorDate(item, date, weekday);
      if (!happenedStart(item, anchor, now)) continue;
      hit = true;
      break;
    }
    if (hit) days += 1;
  }
  return days;
}

function startsOnDateIgnoring(
  item: ScheduleItem,
  dateKey: string,
  dayOverrides: Record<string, DayOverride>,
  ignoreSkip: boolean,
  ignoreHoliday: boolean,
) {
  const probe: ScheduleItem = {
    ...item,
    skippedDates: ignoreSkip ? [] : item.skippedDates,
    tag: ignoreHoliday ? "life" : item.tag,
  };
  return itemStartsOnDate(probe, dateKey, parseDateKey(dateKey).getDay(), dayOverrides);
}

export function countSkipsAndCancels(
  config: AppConfig,
  span: DateSpan,
  person: SummaryPerson,
  tag: ScheduleTag | "all",
) {
  const items = filteredItems(config.items, person, tag);
  let skipped = 0;
  let holidayOff = 0;
  for (const date of eachDate(span.start, span.end)) {
    for (const item of items) {
      if (itemRecurrence(item) !== "weekly" || !item.enabled) continue;
      if (!startsOnDateIgnoring(item, date, {}, true, true)) continue;
      if (itemSkippedDates(item).includes(date)) {
        skipped += 1;
        continue;
      }
      if (
        itemTag(item) === "work" &&
        startsOnDateIgnoring(item, date, config.dayOverrides, true, true) &&
        !startsOnDateIgnoring(item, date, config.dayOverrides, true, false)
      ) {
        holidayOff += 1;
      }
    }
  }
  return { skipped, holidayOff, total: skipped + holidayOff };
}

export function listUpcomingOccurrences(
  config: AppConfig,
  span: DateSpan,
  person: SummaryPerson,
  tag: ScheduleTag | "all",
  now: Date,
) {
  const items = filteredItems(config.items, person, tag);
  const today = formatDateKey(now);
  const start = span.start > today ? span.start : today;
  const found: HappenedOccurrence[] = [];
  for (const date of eachDate(start, span.end)) {
    const weekday = parseDateKey(date).getDay();
    for (const item of items) {
      if (!itemStartsOnDate(item, date, weekday, config.dayOverrides)) continue;
      const bounds = occurrenceBounds(item, date);
      if (bounds.startAt.getTime() <= now.getTime()) continue;
      found.push({
        item,
        date,
        startAt: bounds.startAt,
        endAt: bounds.endAt,
        minutes: itemSpanMinutes(item),
        owner: itemOwner(item),
        tag: itemTag(item),
        title: itemDisplayTitle(item),
      });
    }
  }
  return found;
}

function rankTitles(occurrences: HappenedOccurrence[], limit = 8): RankedTitle[] {
  const bag = new Map<string, RankedTitle>();
  for (const row of occurrences) {
    const current = bag.get(row.title) ?? { title: row.title, count: 0, minutes: 0 };
    current.count += 1;
    current.minutes += row.minutes;
    bag.set(row.title, current);
  }
  return [...bag.values()]
    .sort((a, b) => b.count - a.count || b.minutes - a.minutes || a.title.localeCompare(b.title, "zh-CN"))
    .slice(0, limit);
}

function addBucket(bag: Map<string, NamedBucket>, key: string, label: string, minutes: number) {
  const current = bag.get(key) ?? { key, label, count: 0, minutes: 0 };
  current.count += 1;
  current.minutes += minutes;
  bag.set(key, current);
}

function bucketsOf(bag: Map<string, NamedBucket>) {
  return [...bag.values()].sort(
    (a, b) => b.minutes - a.minutes || b.count - a.count || a.label.localeCompare(b.label, "zh-CN"),
  );
}

function extremeOccurrence(occurrences: HappenedOccurrence[], pick: "longest" | "shortest") {
  if (occurrences.length === 0) return null;
  const sorted = [...occurrences].sort((a, b) =>
    pick === "longest"
      ? b.minutes - a.minutes || a.startAt.getTime() - b.startAt.getTime()
      : a.minutes - b.minutes || a.startAt.getTime() - b.startAt.getTime(),
  );
  const row = sorted[0];
  return { title: row.title, date: row.date, minutes: row.minutes };
}

export function formatHoursLabel(minutes: number) {
  return `${formatReportHours(minutes)} 小时`;
}

export function formatCountHours(count: number, minutes: number) {
  return `${count} 次 · ${formatHoursLabel(minutes)}`;
}

export function formatDeltaHours(current: number, previous: number) {
  const delta = current - previous;
  if (delta === 0) return "持平";
  const label = formatHoursLabel(Math.abs(delta));
  return delta > 0 ? `多 ${label}` : `少 ${label}`;
}

export function weekHourBuckets(
  items: readonly ScheduleItem[],
  span: WeekSpan,
  dayOverrides: Record<string, DayOverride> = {},
  startHour = 7,
) {
  return summarizeWeek(items, span, dayOverrides, startHour);
}

type Interval = { start: number; end: number; owner: ItemOwner; id: string };

function clipInterval(startAt: Date, endAt: Date, span: DateSpan): Interval | null {
  const rangeStart = clockDate(span.start, "00:00").getTime();
  const rangeEnd = clockDate(shiftDateKey(span.end, 1), "00:00").getTime();
  const start = Math.max(startAt.getTime(), rangeStart);
  const end = Math.min(endAt.getTime(), rangeEnd);
  if (end <= start) return null;
  return { start, end, owner: "self", id: "" };
}

function mergeMinutes(intervals: { start: number; end: number }[]) {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
  let total = 0;
  let curStart = sorted[0].start;
  let curEnd = sorted[0].end;
  for (let i = 1; i < sorted.length; i += 1) {
    const next = sorted[i];
    if (next.start <= curEnd) {
      curEnd = Math.max(curEnd, next.end);
    } else {
      total += curEnd - curStart;
      curStart = next.start;
      curEnd = next.end;
    }
  }
  total += curEnd - curStart;
  return Math.round(total / 60_000);
}

function overlapMinutes(left: Interval[], right: Interval[]) {
  let minutes = 0;
  for (const a of left) {
    for (const b of right) {
      const start = Math.max(a.start, b.start);
      const end = Math.min(a.end, b.end);
      if (end > start) minutes += Math.round((end - start) / 60_000);
    }
  }
  return minutes;
}

function selfOverlap(intervals: Interval[]) {
  let count = 0;
  let minutes = 0;
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      if (sorted[j].start >= sorted[i].end) break;
      const start = Math.max(sorted[i].start, sorted[j].start);
      const end = Math.min(sorted[i].end, sorted[j].end);
      if (end > start) {
        count += 1;
        minutes += Math.round((end - start) / 60_000);
      }
    }
  }
  return { count, minutes };
}

function ownerIntervals(
  occurrences: HappenedOccurrence[],
  span: DateSpan,
  owner: ItemOwner,
): Interval[] {
  const rows: Interval[] = [];
  for (const row of occurrences) {
    if (row.owner !== owner) continue;
    const clipped = clipInterval(row.startAt, row.endAt, span);
    if (!clipped) continue;
    rows.push({ ...clipped, owner, id: `${row.item.id}:${row.date}` });
  }
  return rows;
}

export function isCoexistenceItem(item: ScheduleItem) {
  if (itemOwner(item) !== "shared" || itemRecurrence(item) !== "once") return false;
  if (itemTag(item) !== "life") return false;
  const title = item.title.trim();
  const note = item.note?.trim() ?? "";
  return (title === "共处" || title.startsWith("共处 · 净")) && note.startsWith("净时长");
}

export function parseNetDurationMinutes(note: string | undefined) {
  const text = note?.trim() ?? "";
  const match = text.match(/^净时长\s+(.+)$/);
  if (!match) return null;
  const body = match[1];
  let minutes = 0;
  const hours = body.match(/(\d+)\s*小时/);
  const mins = body.match(/(\d+)\s*分(?:钟)?/);
  const secs = body.match(/(\d+)\s*秒/);
  if (hours) minutes += Number(hours[1]) * 60;
  if (mins) minutes += Number(mins[1]);
  if (secs) minutes += Number(secs[1]) / 60;
  if (!hours && !mins && !secs) return null;
  return minutes;
}

function pauseMs(session: { startedAt: string; endedAt?: string; pauses: { pausedAt: string; resumedAt?: string }[] }) {
  const end = session.endedAt ? new Date(session.endedAt).getTime() : Date.now();
  let ms = 0;
  for (const pause of session.pauses) {
    const pauseStart = new Date(pause.pausedAt).getTime();
    const pauseEnd = pause.resumedAt
      ? new Date(pause.resumedAt).getTime()
      : end;
    if (pauseEnd > pauseStart) ms += pauseEnd - pauseStart;
  }
  return ms;
}

function matchLog(
  item: ScheduleItem,
  log: CoexistenceState["log"],
) {
  if (!item.date) return null;
  return (
    log.find((session) => {
      const start = new Date(session.startedAt);
      const end = new Date(session.endedAt);
      return (
        formatDateKey(start) === item.date &&
        `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}` === item.start &&
        `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}` === item.end
      );
    }) ?? null
  );
}

function durationBuckets(occurrences: HappenedOccurrence[]): NamedBucket[] {
  const defs = [
    { key: "lt30", label: "不到 30 分钟", test: (m: number) => m < 30 },
    { key: "lt60", label: "30–60 分钟", test: (m: number) => m >= 30 && m < 60 },
    { key: "lt120", label: "1–2 小时", test: (m: number) => m >= 60 && m < 120 },
    { key: "gte120", label: "2 小时以上", test: (m: number) => m >= 120 },
  ];
  return defs.map((def) => {
    const rows = occurrences.filter((row) => def.test(row.minutes));
    return {
      key: def.key,
      label: def.label,
      count: rows.length,
      minutes: rows.reduce((sum, row) => sum + row.minutes, 0),
    };
  });
}

export type OverviewStats = {
  happenedCount: number;
  totalMinutes: number;
  recordedDays: number;
  dailyAverageMinutes: number;
  previousMinutes: number | null;
  deltaLabel: string | null;
  skipCancelCount: number;
  upcomingCount: number;
};

export type CategoryAllStats = {
  mode: "all";
  tags: { tag: ScheduleTag; label: string; count: number; minutes: number; percent: number }[];
  titles: RankedTitle[];
  longest: { title: string; date: string; minutes: number } | null;
  shortest: { title: string; date: string; minutes: number } | null;
};

export type CategoryTagStats = {
  mode: "tag";
  tag: ScheduleTag;
  label: string;
  count: number;
  minutes: number;
  averageMinutes: number;
  longest: { title: string; date: string; minutes: number } | null;
  shortest: { title: string; date: string; minutes: number } | null;
  titles: RankedTitle[];
  durationBuckets: NamedBucket[];
  workKinds?: NamedBucket[];
  classSubjects?: NamedBucket[];
  classAverageMinutes?: number;
  courseSwapCount?: number;
  tutoringTargets?: NamedBucket[];
  codingProjects?: NamedBucket[];
  commutePlaces?: NamedBucket[];
  commuteRoutes?: NamedBucket[];
  callChannels?: NamedBucket[];
  callAverageMinutes?: number;
  gamePlatforms?: NamedBucket[];
};

export type CompareStats = {
  showPartner: boolean;
  self: { count: number; minutes: number; byTag: { tag: ScheduleTag; label: string; minutes: number }[] };
  partner: { count: number; minutes: number; byTag: { tag: ScheduleTag; label: string; minutes: number }[] } | null;
  shared: { count: number; minutes: number };
  busier: "self" | "partner" | "tie" | null;
  apartMinutes: number;
  emptyMinutes: number;
  selfOverlap: { count: number; minutes: number };
  partnerOverlap: { count: number; minutes: number } | null;
};

export type TogetherStats = {
  count: number;
  totalMinutes: number;
  averageMinutes: number;
  longestMinutes: number;
  pauseCount: number;
  pauseMinutes: number;
  pauseSource: "log" | "note";
  segmentedCount: number;
  segmentCount: number;
  segmentTexts: NamedBucket[];
  gapDays: number[];
  averageGapDays: number | null;
  streakDays: number;
  lastDate: string | null;
};

export type TimeStats = {
  weekdays: { weekday: number; label: string; count: number; minutes: number }[];
  dayparts: NamedBucket[];
  longestDay: { date: string; minutes: number } | null;
  overnightCount: number;
  multiDayCount: number;
  multiDaySpanDays: number;
  weeklyCount: number;
  onceCount: number;
  weeklyPercent: number;
  oncePercent: number;
  weekdayCount: number;
  weekdayMinutes: number;
  weekendCount: number;
  weekendMinutes: number;
  holidayDays: number;
  makeupWorkDays: number;
  overrideOffDays: number;
  overrideWorkDays: number;
};

export type PendingStats = {
  upcomingCount: number;
  byTag: { tag: ScheduleTag; label: string; count: number }[];
  upcoming: { title: string; date: string; start: string; tag: ScheduleTag; label: string }[];
  skippedCount: number;
  holidayOffCount: number;
  disabledCount: number;
};

export type BeyondStats = {
  noteDays: number;
  photoCount: number;
  anniversaryCount: number;
  countdownCount: number;
  notedItemCount: number;
  created: number;
  updated: number;
  deleted: number;
  skipped: number;
  byPerson: { self: number; partner: number };
};

export type SummaryResult = {
  view: SummaryView;
  span: DateSpan;
  overview?: OverviewStats;
  category?: CategoryAllStats | CategoryTagStats;
  compare?: CompareStats;
  together?: TogetherStats;
  time?: TimeStats;
  pending?: PendingStats;
  beyond?: BeyondStats;
};

function overviewStats(config: AppConfig, query: SummaryQuery, span: DateSpan): OverviewStats {
  const happened = listHappenedOccurrences(config, span, query.person, query.tag, query.now);
  const totalMinutes = rangeMinutes(config, span, query.person, query.tag, query.now, true);
  const days = recordedDays(config, span, query.person, query.tag, query.now);
  const prev = previousSpan(span, query.range);
  const previousMinutes = prev
    ? rangeMinutes(config, prev, query.person, query.tag, query.now, true)
    : null;
  const skips = countSkipsAndCancels(config, span, query.person, query.tag);
  const upcoming = listUpcomingOccurrences(config, span, query.person, query.tag, query.now);
  return {
    happenedCount: happened.length,
    totalMinutes,
    recordedDays: days,
    dailyAverageMinutes: days > 0 ? totalMinutes / days : 0,
    previousMinutes,
    deltaLabel: previousMinutes == null ? null : formatDeltaHours(totalMinutes, previousMinutes),
    skipCancelCount: skips.total,
    upcomingCount: upcoming.length,
  };
}

function categoryStats(config: AppConfig, query: SummaryQuery, span: DateSpan): CategoryAllStats | CategoryTagStats {
  if (query.tag === "all") {
    const happened = listHappenedOccurrences(config, span, query.person, "all", query.now);
    const totalMinutes = rangeMinutes(config, span, query.person, "all", query.now, true);
    const tags = ScheduleTagValues.map((tag) => {
      const rows = happened.filter((row) => row.tag === tag);
      const minutes = rangeMinutes(config, span, query.person, tag, query.now, true);
      return {
        tag,
        label: SCHEDULE_TAG_META[tag].label,
        count: rows.length,
        minutes,
        percent: totalMinutes > 0 ? Math.round((minutes / totalMinutes) * 100) : 0,
      };
    });
    return {
      mode: "all",
      tags,
      titles: rankTitles(happened),
      longest: extremeOccurrence(happened, "longest"),
      shortest: extremeOccurrence(happened, "shortest"),
    };
  }

  const tag = query.tag;
  const happened = listHappenedOccurrences(config, span, query.person, tag, query.now);
  const minutes = rangeMinutes(config, span, query.person, tag, query.now, true);
  const stats: CategoryTagStats = {
    mode: "tag",
    tag,
    label: SCHEDULE_TAG_META[tag].label,
    count: happened.length,
    minutes,
    averageMinutes:
      happened.length > 0
        ? happened.reduce((sum, row) => sum + row.minutes, 0) / happened.length
        : 0,
    longest: extremeOccurrence(happened, "longest"),
    shortest: extremeOccurrence(happened, "shortest"),
    titles: rankTitles(happened),
    durationBuckets: durationBuckets(happened),
  };

  if (tag === "work") {
    const kinds = new Map<string, NamedBucket>();
    const subjects = new Map<string, NamedBucket>();
    const tutoring = new Map<string, NamedBucket>();
    const coding = new Map<string, NamedBucket>();
    let classMinutes = 0;
    let classCount = 0;
    let swaps = 0;
    for (const row of happened) {
      const kind = itemWorkKind(row.item) ?? "other";
      addBucket(kinds, kind, WORK_KIND_META[kind].label, row.minutes);
      if (kind === "class") {
        classCount += 1;
        classMinutes += row.minutes;
        const subject = [row.item.workPrimary?.trim(), row.item.workSecondary?.trim()]
          .filter(Boolean)
          .join(" · ") || row.title;
        addBucket(subjects, subject, subject, row.minutes);
        if (itemIsCourseSwap(row.item)) swaps += 1;
      }
      if (kind === "tutoring") {
        const target = row.item.workSecondary?.trim() || row.title;
        addBucket(tutoring, target, target, row.minutes);
      }
      if (kind === "coding") {
        const project = row.item.workPrimary?.trim() || row.title;
        addBucket(coding, project, project, row.minutes);
      }
    }
    stats.workKinds = (["class", "tutoring", "coding", "other"] as WorkKind[]).map((kind) => {
      const found = kinds.get(kind);
      return found ?? { key: kind, label: WORK_KIND_META[kind].label, count: 0, minutes: 0 };
    });
    stats.classSubjects = bucketsOf(subjects);
    stats.classAverageMinutes = classCount > 0 ? classMinutes / classCount : 0;
    stats.courseSwapCount = swaps;
    stats.tutoringTargets = bucketsOf(tutoring);
    stats.codingProjects = bucketsOf(coding);
  }

  if (tag === "commute") {
    const places = new Map<string, NamedBucket>();
    const routes = new Map<string, NamedBucket>();
    for (const row of happened) {
      const origin = row.item.origin?.trim();
      const destination = row.item.destination?.trim();
      if (origin) addBucket(places, origin, origin, row.minutes);
      if (destination) addBucket(places, destination, destination, row.minutes);
      const route = origin || destination ? `${origin || "—"} → ${destination || "—"}` : row.title;
      addBucket(routes, route, route, row.minutes);
    }
    stats.commutePlaces = bucketsOf(places);
    stats.commuteRoutes = bucketsOf(routes);
  }

  if (tag === "call") {
    const channels = new Map<string, NamedBucket>();
    for (const channel of Object.keys(CALL_CHANNEL_META) as CallChannel[]) {
      channels.set(channel, {
        key: channel,
        label: CALL_CHANNEL_META[channel].label,
        count: 0,
        minutes: 0,
      });
    }
    for (const row of happened) {
      const channel = itemCallChannel(row.item) ?? "phone";
      addBucket(channels, channel, CALL_CHANNEL_META[channel].label, row.minutes);
    }
    stats.callChannels = [...channels.values()];
    stats.callAverageMinutes =
      happened.length > 0
        ? happened.reduce((sum, row) => sum + row.minutes, 0) / happened.length
        : 0;
  }

  if (tag === "game") {
    const platforms = new Map<string, NamedBucket>();
    for (const platform of Object.keys(GAME_PLATFORM_META) as GamePlatform[]) {
      platforms.set(platform, {
        key: platform,
        label: GAME_PLATFORM_META[platform].label,
        count: 0,
        minutes: 0,
      });
    }
    platforms.set("unset", { key: "unset", label: "未选平台", count: 0, minutes: 0 });
    for (const row of happened) {
      const platform = itemGamePlatform(row.item);
      if (platform) addBucket(platforms, platform, GAME_PLATFORM_META[platform].label, row.minutes);
      else addBucket(platforms, "unset", "未选平台", row.minutes);
    }
    stats.gamePlatforms = [...platforms.values()].filter(
      (row) => row.key !== "unset" || row.count > 0,
    );
  }

  return stats;
}

function tagMinutes(
  occurrences: HappenedOccurrence[],
  owner: ItemOwner,
): { tag: ScheduleTag; label: string; minutes: number }[] {
  return ScheduleTagValues.map((tag) => ({
    tag,
    label: SCHEDULE_TAG_META[tag].label,
    minutes: occurrences
      .filter((row) => row.owner === owner && row.tag === tag)
      .reduce((sum, row) => sum + row.minutes, 0),
  })).filter((row) => row.minutes > 0);
}

function compareStats(config: AppConfig, query: SummaryQuery, span: DateSpan): CompareStats {
  const showPartner = !hidesPartner(config);
  const person: SummaryPerson = query.person === "partner" && !showPartner ? "all" : query.person;
  const happened = listHappenedOccurrences(config, span, "all", query.tag, query.now);
  const selfRows = happened.filter((row) => row.owner === "self");
  const partnerRows = happened.filter((row) => row.owner === "partner");
  const sharedRows = happened.filter((row) => row.owner === "shared");
  const selfMinutes = selfRows.reduce((sum, row) => sum + row.minutes, 0);
  const partnerMinutes = partnerRows.reduce((sum, row) => sum + row.minutes, 0);
  const includeSelf = person === "all" || person === "self";
  const includePartner = showPartner && (person === "all" || person === "partner");
  const selfIv = ownerIntervals(happened, span, "self");
  const partnerIv = ownerIntervals(happened, span, "partner");
  const sharedIv = ownerIntervals(happened, span, "shared");
  const rangeStart = clockDate(span.start, "00:00").getTime();
  const rangeEndCap = Math.min(
    clockDate(shiftDateKey(span.end, 1), "00:00").getTime(),
    query.now.getTime(),
  );
  const windowMinutes = Math.max(0, Math.round((rangeEndCap - rangeStart) / 60_000));
  const busy = mergeMinutes([...selfIv, ...partnerIv, ...sharedIv].map((row) => ({
    start: row.start,
    end: Math.min(row.end, rangeEndCap),
  })));
  let busier: CompareStats["busier"] = null;
  if (showPartner && person === "all") {
    if (selfMinutes > partnerMinutes) busier = "self";
    else if (partnerMinutes > selfMinutes) busier = "partner";
    else busier = "tie";
  }
  return {
    showPartner,
    self: {
      count: includeSelf ? selfRows.length : 0,
      minutes: includeSelf ? selfMinutes : 0,
      byTag: includeSelf ? tagMinutes(happened, "self") : [],
    },
    partner: includePartner
      ? {
          count: partnerRows.length,
          minutes: partnerMinutes,
          byTag: tagMinutes(happened, "partner"),
        }
      : null,
    shared: {
      count: person === "all" || person === "shared" ? sharedRows.length : 0,
      minutes: person === "all" || person === "shared" ? sharedRows.reduce((sum, row) => sum + row.minutes, 0) : 0,
    },
    busier,
    apartMinutes: showPartner && person === "all" ? overlapMinutes(selfIv, partnerIv) : 0,
    emptyMinutes: person === "all" ? Math.max(0, windowMinutes - busy) : 0,
    selfOverlap: includeSelf ? selfOverlap(selfIv) : { count: 0, minutes: 0 },
    partnerOverlap: includePartner ? selfOverlap(partnerIv) : null,
  };
}

function togetherStats(config: AppConfig, query: SummaryQuery, span: DateSpan): TogetherStats {
  const happened = listHappenedOccurrences(config, span, query.person === "all" ? "shared" : query.person, query.tag, query.now)
    .filter((row) => isCoexistenceItem(row.item));
  const log = config.coexistence?.log ?? [];
  let pauseCount = 0;
  let pauseMinutes = 0;
  let usedLog = false;
  let usedNote = false;
  let segmentedCount = 0;
  let segmentCount = 0;
  const texts = new Map<string, NamedBucket>();
  const dates = [...new Set(happened.map((row) => row.date))].sort();
  let totalMinutes = 0;
  let longestMinutes = 0;

  for (const row of happened) {
    const wall = row.minutes;
    const net = parseNetDurationMinutes(row.item.note);
    const minutes = net ?? wall;
    totalMinutes += minutes;
    longestMinutes = Math.max(longestMinutes, minutes);
    const session = matchLog(row.item, log);
    if (session) {
      usedLog = true;
      pauseCount += session.pauses.length;
      pauseMinutes += pauseMs(session) / 60_000;
    } else if (net != null) {
      usedNote = true;
      const paused = Math.max(0, wall - net);
      pauseMinutes += paused;
      if (paused > 0.05) pauseCount += 1;
    }
    if (row.item.coexistenceNodes) {
      const assessed = assessNodes(
        {
          date: row.item.date ?? row.date,
          start: row.item.start,
          end: row.item.end,
          endDate: row.item.endDate,
        },
        row.item.coexistenceNodes,
      );
      if (assessed.ok && assessed.segments.length > 1) {
        segmentedCount += 1;
        segmentCount += assessed.segments.length;
        for (const segment of assessed.segments) {
          const text = segment.text.trim();
          if (!text) continue;
          addBucket(texts, text, text, segment.minutes);
        }
      }
    }
  }

  const gapDays: number[] = [];
  for (let i = 1; i < dates.length; i += 1) {
    gapDays.push(daysBetween(dates[i - 1], dates[i]));
  }
  let streakDays = 0;
  let run = 0;
  let prev: string | null = null;
  for (const date of dates) {
    if (prev && daysBetween(prev, date) === 1) run += 1;
    else run = 1;
    streakDays = Math.max(streakDays, run);
    prev = date;
  }

  return {
    count: happened.length,
    totalMinutes,
    averageMinutes: happened.length > 0 ? totalMinutes / happened.length : 0,
    longestMinutes,
    pauseCount,
    pauseMinutes,
    pauseSource: usedLog ? "log" : usedNote ? "note" : "note",
    segmentedCount,
    segmentCount,
    segmentTexts: bucketsOf(texts),
    gapDays,
    averageGapDays: gapDays.length > 0 ? gapDays.reduce((sum, day) => sum + day, 0) / gapDays.length : null,
    streakDays,
    lastDate: dates.length ? dates[dates.length - 1] : null,
  };
}

function timeStats(config: AppConfig, query: SummaryQuery, span: DateSpan): TimeStats {
  const happened = listHappenedOccurrences(config, span, query.person, query.tag, query.now);
  const startHour = cycleStartHour(config);
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({
    weekday,
    label: `周${["日", "一", "二", "三", "四", "五", "六"][weekday]}`,
    count: happened.filter((row) => parseDateKey(row.date).getDay() === weekday).length,
    minutes: 0,
  }));
  const dayparts = DAYPARTS.map((part) => ({
    key: part.key,
    label: part.label,
    count: 0,
    minutes: 0,
  }));
  for (const row of happened) {
    const hour = row.startAt.getHours();
    const part = dayparts.find((entry) => {
      const def = DAYPARTS.find((item) => item.key === entry.key)!;
      return hour >= def.from && hour < def.to;
    });
    if (part) {
      part.count += 1;
      part.minutes += row.minutes;
    }
  }
  let longestDay: TimeStats["longestDay"] = null;
  let weekdayCount = 0;
  let weekdayMinutes = 0;
  let weekendCount = 0;
  let weekendMinutes = 0;
  let holidayDays = 0;
  let makeupWorkDays = 0;
  let overrideOffDays = 0;
  let overrideWorkDays = 0;
  const items = filteredItems(config.items, query.person, query.tag);
  for (const date of eachDate(span.start, span.end)) {
    let minutes = 0;
    for (const item of items) {
      const visible = minutesOnDate(item, date, config.dayOverrides, startHour);
      if (visible <= 0) continue;
      const weekday = parseDateKey(date).getDay();
      const anchor = occurrenceAnchorDate(item, date, weekday);
      if (!happenedStart(item, anchor, query.now)) continue;
      minutes += visible;
    }
    const weekday = parseDateKey(date).getDay();
    const bucket = weekdays.find((row) => row.weekday === weekday);
    if (bucket) bucket.minutes += minutes;
    if (minutes > 0 && (!longestDay || minutes > longestDay.minutes)) {
      longestDay = { date, minutes };
    }
    const dayCount = happened.filter((row) => row.date === date).length;
    if (weekday === 0 || weekday === 6) {
      weekendCount += dayCount;
      weekendMinutes += minutes;
    } else {
      weekdayCount += dayCount;
      weekdayMinutes += minutes;
    }
    const state = resolveDayState(date, config.dayOverrides);
    if (state.kind === "holiday") holidayDays += 1;
    if (state.kind === "work-on-weekend") makeupWorkDays += 1;
    if (config.dayOverrides[date] === "off") overrideOffDays += 1;
    if (config.dayOverrides[date] === "work") overrideWorkDays += 1;
  }

  const overnightCount = happened.filter((row) => {
    const startKey = formatDateKey(row.startAt);
    const endKey = formatDateKey(new Date(row.endAt.getTime() - 1));
    return startKey !== endKey;
  }).length;
  const multi = happened.filter((row) => {
    if (itemRecurrence(row.item) !== "once") return false;
    if (row.item.endDate && row.item.date && row.item.endDate > row.item.date) return true;
    const interval = itemAbsoluteInterval(row.item);
    if (!interval) return false;
    return daysBetween(formatDateKey(interval.startAt), formatDateKey(new Date(interval.endAt.getTime() - 1))) >= 2;
  });
  const multiDaySpanDays = multi.reduce((sum, row) => {
    const endKey = row.item.endDate ?? formatDateKey(new Date(row.endAt.getTime() - 1));
    return sum + daysBetween(row.date, endKey) + 1;
  }, 0);
  const weeklyCount = happened.filter((row) => itemRecurrence(row.item) === "weekly").length;
  const onceCount = happened.filter((row) => itemRecurrence(row.item) === "once").length;
  const total = weeklyCount + onceCount;
  return {
    weekdays,
    dayparts,
    longestDay,
    overnightCount,
    multiDayCount: multi.length,
    multiDaySpanDays,
    weeklyCount,
    onceCount,
    weeklyPercent: total > 0 ? Math.round((weeklyCount / total) * 100) : 0,
    oncePercent: total > 0 ? Math.round((onceCount / total) * 100) : 0,
    weekdayCount,
    weekdayMinutes,
    weekendCount,
    weekendMinutes,
    holidayDays,
    makeupWorkDays,
    overrideOffDays,
    overrideWorkDays,
  };
}

function pendingStats(config: AppConfig, query: SummaryQuery, span: DateSpan): PendingStats {
  const upcoming = listUpcomingOccurrences(config, span, query.person, query.tag, query.now);
  const skips = countSkipsAndCancels(config, span, query.person, query.tag);
  const disabledCount = filteredItems(config.items, query.person, query.tag).filter((item) => !item.enabled).length;
  return {
    upcomingCount: upcoming.length,
    byTag: ScheduleTagValues.map((tag) => ({
      tag,
      label: SCHEDULE_TAG_META[tag].label,
      count: upcoming.filter((row) => row.tag === tag).length,
    })),
    upcoming: upcoming.map((row) => ({
      title: row.title,
      date: row.date,
      start: row.item.start,
      tag: row.tag,
      label: SCHEDULE_TAG_META[row.tag].label,
    })),
    skippedCount: skips.skipped,
    holidayOffCount: skips.holidayOff,
    disabledCount,
  };
}

function inSpan(dateKey: string | undefined, span: DateSpan) {
  if (!dateKey) return false;
  return dateKey >= span.start && dateKey <= span.end;
}

function beyondStats(config: AppConfig, query: SummaryQuery, span: DateSpan): BeyondStats {
  const memories = (config.dayMemories ?? []).filter((memory) => inSpan(memory.date, span));
  const noteDays = memories.filter((memory) => memory.note.trim().length > 0).length;
  const photoCount = memories.reduce((sum, memory) => sum + memory.photos.length, 0);
  const anniversaryCount = (config.anniversaries ?? []).filter((item) => {
    if (query.range === "all") return true;
    if (item.yearly) {
      return eachDate(span.start, span.end).some((date) => date.slice(5) === item.date.slice(5));
    }
    return inSpan(item.date, span);
  }).length;
  const items = filteredItems(config.items, query.person, query.tag);
  const countdownCount = items.filter((item) => isCountdownItem(item)).length;
  const notedItemCount = items.filter((item) => (item.note ?? "").trim().length > 0).length;
  const selfId = config.couple.memberId;
  const partnerId = config.couple.partnerMemberId ?? "";
  const events = (config.activity ?? []).filter((event) => {
    const day = event.date ?? event.at.slice(0, 10);
    if (!inSpan(day, span) && query.range !== "all") return false;
    if (query.range === "all" && !inSpan(day, span) && day > span.end) return false;
    if (query.person === "all") return true;
    if (query.person === "self") return event.memberId === selfId;
    if (query.person === "partner") return Boolean(partnerId) && event.memberId === partnerId;
    return event.owner === "shared";
  });
  const countType = (type: ActivityEvent["type"]) => events.filter((event) => event.type === type).length;
  return {
    noteDays,
    photoCount,
    anniversaryCount,
    countdownCount,
    notedItemCount,
    created: countType("item.create"),
    updated: countType("item.update"),
    deleted: countType("item.delete"),
    skipped: countType("item.skip"),
    byPerson: {
      self: events.filter((event) => event.memberId === selfId).length,
      partner: partnerId ? events.filter((event) => event.memberId === partnerId).length : 0,
    },
  };
}

/** 只计算当前视角、人和标签。 */
export function computeSummary(config: AppConfig, query: SummaryQuery): SummaryResult {
  const safe = parseSummaryConfig(config);
  const person =
    query.person === "partner" && hidesPartner(safe) ? "all" : query.person;
  const nextQuery = { ...query, person };
  const span = resolveSummarySpan(safe, nextQuery.range, nextQuery.range === "all" ? 0 : nextQuery.offset, nextQuery.now);
  const result: SummaryResult = { view: nextQuery.view, span };
  if (nextQuery.view === "overview") result.overview = overviewStats(safe, nextQuery, span);
  else if (nextQuery.view === "category") result.category = categoryStats(safe, nextQuery, span);
  else if (nextQuery.view === "compare") result.compare = compareStats(safe, nextQuery, span);
  else if (nextQuery.view === "together") result.together = togetherStats(safe, nextQuery, span);
  else if (nextQuery.view === "time") result.time = timeStats(safe, nextQuery, span);
  else if (nextQuery.view === "pending") result.pending = pendingStats(safe, nextQuery, span);
  else result.beyond = beyondStats(safe, nextQuery, span);
  return result;
}

export function computeSummaryFromUnknown(raw: unknown, query: SummaryQuery): SummaryResult {
  return computeSummary(readSummaryConfig(raw), query);
}

export { formatReportHours };
