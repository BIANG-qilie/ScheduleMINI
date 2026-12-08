import copyBank from "@/lib/weekly-report-copy.json";
import {
  columnSegmentsOnDate,
  formatTagLabel,
  isOvernightItem,
  itemAbsoluteInterval,
  itemOwner,
  itemSegmentOnDate,
  itemTag,
  parseDateKey,
  shiftDateKey,
  type DayOverride,
  type ItemOwner,
  type ScheduleItem,
  type ScheduleTag,
} from "@/lib/config";
import { dayLabel } from "@/lib/day-memory";
import type { WeeklyReportState } from "@/lib/weekly-report-state";

/** 报告按这个时区切周一到周日。应用没有单独的时区设置，默认上海。 */
export const REPORT_TIME_ZONE = "Asia/Shanghai";

export const REPORT_SHARED_COLOR = "#f3a6a0";

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const WEEKDAY_LABEL = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

export type ZonedParts = {
  dayKey: string;
  hour: number;
  minute: number;
  weekday: number;
};

export function zonedParts(date: Date, timeZone = REPORT_TIME_ZONE): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(date);
  const bag = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  let hour = bag.hour ?? "00";
  if (hour === "24") hour = "00";
  return {
    dayKey: `${bag.year}-${bag.month}-${bag.day}`,
    hour: Number(hour),
    minute: Number(bag.minute ?? "0"),
    weekday: WEEKDAY_INDEX[bag.weekday ?? "Sun"] ?? 0,
  };
}

/** 把时区里的钟面时间换成一个绝对时刻。 */
export function zonedTime(dayKey: string, hhmm: string, timeZone = REPORT_TIME_ZONE): Date {
  const [year, month, day] = dayKey.split("-").map(Number);
  const [hour, minute] = hhmm.split(":").map(Number);
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let i = 0; i < 4; i += 1) {
    const got = zonedParts(new Date(utc), timeZone);
    const [gy, gm, gd] = got.dayKey.split("-").map(Number);
    const want = Date.UTC(year, month - 1, day, hour, minute, 0);
    const have = Date.UTC(gy, gm - 1, gd, got.hour, got.minute, 0);
    const delta = want - have;
    if (delta === 0) break;
    utc += delta;
  }
  return new Date(utc);
}

export type WeekSpan = {
  /** 被回顾的那个周一，也是这份报告的 id */
  id: string;
  start: string;
  end: string;
};

function mondayOf(dayKey: string, weekday: number) {
  const sinceMonday = weekday === 0 ? 6 : weekday - 1;
  return shiftDateKey(dayKey, -sinceMonday);
}

function spanEndingSundayBefore(mondayKey: string): WeekSpan {
  const start = shiftDateKey(mondayKey, -7);
  return { id: start, start, end: shiftDateKey(mondayKey, -1) };
}

/**
 * 周一 08:00 回顾刚结束的周一到周日。
 * 08:00 之前仍属于上一轮通知窗口。
 */
export function notifyWeek(now: Date, timeZone = REPORT_TIME_ZONE): WeekSpan {
  const parts = zonedParts(now, timeZone);
  const thisMonday = mondayOf(parts.dayKey, parts.weekday);
  const opened = zonedTime(thisMonday, "08:00", timeZone);
  const boundary = now.getTime() >= opened.getTime() ? thisMonday : shiftDateKey(thisMonday, -7);
  return spanEndingSundayBefore(boundary);
}

/** 随时可看的那一周：最近一个已经结束的周一到周日，从周一 0 点起就算结束。 */
export function previewWeek(now: Date, timeZone = REPORT_TIME_ZONE): WeekSpan {
  const parts = zonedParts(now, timeZone);
  return spanEndingSundayBefore(mondayOf(parts.dayKey, parts.weekday));
}

const REPORT_WEEK_MIN = 12;
const REPORT_WEEK_MAX = 52;

/** 列表从刚结束的一周往回走。没有更早的日程时也给出一段可翻的周。 */
export function reportWeeks(now: Date, earliestDay: string | null, timeZone = REPORT_TIME_ZONE): WeekSpan[] {
  const latest = previewWeek(now, timeZone);
  let floor = shiftDateKey(latest.start, -7 * (REPORT_WEEK_MIN - 1));
  if (earliestDay && /^\d{4}-\d{2}-\d{2}$/.test(earliestDay)) {
    const monday = mondayOf(earliestDay, parseDateKey(earliestDay).getDay());
    if (monday < floor) floor = monday;
  }
  const weeks: WeekSpan[] = [];
  let cursor = latest;
  while (weeks.length < REPORT_WEEK_MAX && cursor.start >= floor) {
    weeks.push(cursor);
    const prev = spanEndingSundayBefore(cursor.start);
    if (prev.start >= cursor.start) break;
    cursor = prev;
  }
  return weeks;
}

export function earliestReportDay(items: readonly ScheduleItem[]): string | null {
  let earliest: string | null = null;
  for (const item of items) {
    for (const day of [item.date, item.endDate]) {
      if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      if (!earliest || day < earliest) earliest = day;
    }
  }
  return earliest;
}

export function formatWeekRange(span: WeekSpan) {
  const dash = "–";
  const startYear = span.start.slice(0, 4);
  const endYear = span.end.slice(0, 4);
  if (startYear !== endYear) {
    return `${startYear}年${dayLabel(span.start)}${dash}${endYear}年${dayLabel(span.end)}`;
  }
  const startMonth = span.start.slice(5, 7);
  const endMonth = span.end.slice(5, 7);
  if (startMonth !== endMonth) {
    return `${dayLabel(span.start)}${dash}${dayLabel(span.end)}`;
  }
  const endDay = Number(span.end.slice(8, 10));
  return `${dayLabel(span.start)}${dash}${endDay}日`;
}

export function weekDates(span: WeekSpan): string[] {
  const dates: string[] = [];
  let cursor = span.start;
  while (cursor <= span.end) {
    dates.push(cursor);
    cursor = shiftDateKey(cursor, 1);
  }
  return dates;
}

export function formatWeekDate(dayKey: string, withYear: boolean) {
  const [year, month, day] = dayKey.split("-");
  return withYear ? `${year}.${month}.${day}` : `${month}.${day}`;
}

const TENS = ["", "十", "二十", "三十", "四十", "五十", "六十", "七十", "八十", "九十"] as const;
const DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"] as const;

function tenLabel(tens: number) {
  if (tens <= 1) return "十来个小时";
  if (tens < 10) return `${TENS[tens]}来个小时`;
  if (tens === 10) return "一百来个小时";
  const hundred = Math.floor(tens / 10);
  const rest = tens % 10;
  const head = hundred === 1 ? "一百" : `${DIGITS[hundred]}百`;
  if (rest === 0) return `${head}来个小时`;
  return `${head}${TENS[rest]}来个小时`;
}

/** 0 不用这个空位。更大的小时按「三十来个」这样续。 */
export function sharedApprox(hours: number): string | null {
  if (!(hours > 0)) return null;
  if (hours <= 3) return "两三个小时";
  if (hours <= 6) return "四五个小时";
  if (hours <= 10) return "七八个小时";
  if (hours <= 16) return "十来个小时";
  if (hours <= 24) return "二十来个小时";
  return tenLabel(Math.max(3, Math.round(hours / 10)));
}

export function lampIntensity(hours: number) {
  return Math.min(1, Math.max(0.22, 0.22 + (hours / 40) * 0.78));
}

export function lampTintAmount(intensity: number) {
  return 0.62 + intensity * 0.35;
}

export function lampLitAmount(intensity: number) {
  return 0.06 + intensity * 0.48;
}

export function formatReportHours(minutes: number) {
  const hours = Math.round(minutes / 6) / 10;
  if (!Number.isFinite(hours)) return "0";
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
}

function clockMinutes(hhmm: string) {
  if (hhmm === "24:00") return 24 * 60;
  const [hour, minute] = hhmm.split(":").map(Number);
  return hour * 60 + minute;
}

function segmentMinutes(start: string, end: string) {
  const from = clockMinutes(start);
  const to = clockMinutes(end);
  if (to > from) return to - from;
  if (to < from) return 24 * 60 - from + to;
  return 0;
}

/** 某一天上看得见的分钟。工作标签在假日和自定义放假日记 0。 */
export function visibleMinutesOnDate(
  item: ScheduleItem,
  dateKey: string,
  dayOverrides: Record<string, DayOverride> = {},
  cycleStartHour = 7,
) {
  const weekday = parseDateKey(dateKey).getDay();
  if (itemAbsoluteInterval(item)) {
    const segment = itemSegmentOnDate(item, dateKey, weekday, dayOverrides, cycleStartHour);
    return segment ? segmentMinutes(segment.start, segment.end) : 0;
  }
  return columnSegmentsOnDate(item, dateKey, weekday, dayOverrides, cycleStartHour).reduce(
    (sum, segment) => sum + segmentMinutes(segment.start, segment.end),
    0,
  );
}

export type SharedBlock = {
  date: string;
  start: string;
  end: string;
  title: string;
  tag: ScheduleTag;
  minutes: number;
  overnight: boolean;
};

export type WeekFacts = {
  span: WeekSpan;
  selfMinutes: number;
  partnerMinutes: number;
  sharedMinutes: number;
  totalMinutes: number;
  sharedByTag: Partial<Record<ScheduleTag, number>>;
  blocks: SharedBlock[];
};

function ownerBucket(owner: ItemOwner): "selfMinutes" | "partnerMinutes" | "sharedMinutes" {
  if (owner === "partner") return "partnerMinutes";
  if (owner === "shared") return "sharedMinutes";
  return "selfMinutes";
}

export function summarizeWeek(
  items: readonly ScheduleItem[],
  span: WeekSpan,
  dayOverrides: Record<string, DayOverride> = {},
  cycleStartHour = 7,
): WeekFacts {
  const facts: WeekFacts = {
    span,
    selfMinutes: 0,
    partnerMinutes: 0,
    sharedMinutes: 0,
    totalMinutes: 0,
    sharedByTag: {},
    blocks: [],
  };
  for (const dateKey of weekDates(span)) {
    for (const item of items) {
      const minutes = visibleMinutesOnDate(item, dateKey, dayOverrides, cycleStartHour);
      if (minutes <= 0) continue;
      const owner = itemOwner(item);
      facts[ownerBucket(owner)] += minutes;
      if (owner !== "shared") continue;
      const tag = itemTag(item);
      facts.sharedByTag[tag] = (facts.sharedByTag[tag] ?? 0) + minutes;
      const weekday = parseDateKey(dateKey).getDay();
      const segment = itemAbsoluteInterval(item)
        ? itemSegmentOnDate(item, dateKey, weekday, dayOverrides, cycleStartHour)
        : columnSegmentsOnDate(item, dateKey, weekday, dayOverrides, cycleStartHour)[0];
      if (!segment) continue;
      const title = item.title.trim();
      if (!title) continue;
      facts.blocks.push({
        date: dateKey,
        start: segment.start,
        end: segment.end,
        title,
        tag,
        minutes,
        overnight:
          isOvernightItem(item) ||
          segment.end === "24:00" ||
          segment.start === "00:00" ||
          clockMinutes(segment.end) < clockMinutes(segment.start),
      });
    }
  }
  facts.totalMinutes = facts.selfMinutes + facts.partnerMinutes + facts.sharedMinutes;
  return facts;
}

export function hoursOf(minutes: number) {
  return minutes / 60;
}

type CopyItem = { main: string; sub?: string; brand?: string };
type CopyGroup = { title: string; when: string; items: CopyItem[] };
type CopyPage = { name: string; groups: CopyGroup[] };

const bank = copyBank as Record<string, CopyPage>;

export type ReportPageId = "cover" | "tone" | "shared" | "lamps" | "signature" | "share";

export type ReportLine = {
  id: string;
  main: string;
  sub: string;
  brand?: string;
};

function groupLines(page: ReportPageId, index: number): ReportLine[] {
  const group = bank[page]?.groups[index];
  if (!group) return [];
  return group.items.map((item, itemIndex) => ({
    id: `${page}.${index}.${itemIndex}`,
    main: item.main,
    sub: item.sub ?? "",
    brand: item.brand,
  }));
}

const TAG_PAGES: Record<"call" | "game" | "work", { tone: number; shared: number }> = {
  call: { tone: 3, shared: 3 },
  game: { tone: 4, shared: 4 },
  work: { tone: 5, shared: 5 },
};

export type DominantTag = "call" | "game" | "work" | null;

/** 标签句只留在自己的池子里。占比不超过一半，或和其他标签持平，就不进标签池。 */
export function dominantSharedTag(facts: WeekFacts): DominantTag {
  if (facts.sharedMinutes <= 0) return null;
  const ranked = (["call", "game", "work"] as const)
    .map((tag) => ({ tag, minutes: facts.sharedByTag[tag] ?? 0 }))
    .sort((a, b) => b.minutes - a.minutes);
  const top = ranked[0];
  if (!top || top.minutes <= 0) return null;
  if (top.minutes < facts.sharedMinutes * 0.5) return null;
  if (ranked[1] && ranked[1].minutes === top.minutes) return null;
  return top.tag;
}

function dedupePool(lines: ReportLine[]) {
  const seen = new Set<string>();
  return lines.filter((line) => {
    if (seen.has(line.id)) return false;
    seen.add(line.id);
    return true;
  });
}

/**
 * 一个场景只在自己的组里轮换。
 * 共同为 0 只用温暖组。口吻组只并进非标签、非零的常规范，不进标签池。
 */
export function scenePool(page: ReportPageId, facts: WeekFacts): ReportLine[] {
  const sharedHours = hoursOf(facts.sharedMinutes);
  const totalHours = hoursOf(facts.totalMinutes);
  const tag = dominantSharedTag(facts);
  const selfHours = hoursOf(facts.selfMinutes);
  const partnerHours = hoursOf(facts.partnerMinutes);
  const brighter =
    selfHours >= partnerHours * 2 || partnerHours >= selfHours * 2
      ? Math.max(selfHours, partnerHours) > 0
      : false;

  if (page === "cover") {
    if (sharedHours === 0) return groupLines("cover", 2);
    if (totalHours >= 40) return groupLines("cover", 3);
    if (totalHours < 20) return groupLines("cover", 4);
    return dedupePool([...groupLines("cover", 1), ...groupLines("cover", 5)]);
  }
  if (page === "tone") {
    if (sharedHours === 0) return groupLines("tone", 2);
    if (tag) return groupLines("tone", TAG_PAGES[tag].tone);
    if (sharedHours >= 8) return groupLines("tone", 0);
    return groupLines("tone", 1);
  }
  if (page === "shared") {
    if (sharedHours === 0) return [];
    if (tag) return groupLines("shared", TAG_PAGES[tag].shared);
    if (sharedHours >= 8) return groupLines("shared", 0);
    return groupLines("shared", 1);
  }
  if (page === "lamps") {
    if (sharedHours === 0) return groupLines("lamps", 3);
    if (brighter) return groupLines("lamps", 0);
    if (selfHours >= 8 && partnerHours >= 8 && sharedHours >= 8) return groupLines("lamps", 2);
    return groupLines("lamps", 1);
  }
  if (page === "share") {
    if (sharedHours === 0) return groupLines("share", 2);
    if (tag) return groupLines("share", 3);
    if (sharedHours >= 8) return dedupePool([...groupLines("share", 0), ...groupLines("share", 4)]);
    return dedupePool([...groupLines("share", 1), ...groupLines("share", 4)]);
  }
  return [];
}

export function pickLine(pool: readonly ReportLine[], lastId: string | undefined): ReportLine | null {
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];
  const index = pool.findIndex((line) => line.id === lastId);
  return pool[(index + 1) % pool.length];
}

function daypart(start: string) {
  const hour = clockMinutes(start) / 60;
  if (hour >= 5 && hour < 11) return "上午";
  if (hour >= 11 && hour < 13) return "中午";
  if (hour >= 13 && hour < 17) return "下午";
  if (hour >= 17 && hour < 21) return "傍晚到夜里";
  return "夜里";
}

export type SignatureScene = {
  group: number;
  slots: Record<string, string>;
};

/** 没有能对上日程的时刻，就不做这一页。文案库里的空底板组不拿来凑页。 */
export function signatureScene(facts: WeekFacts): SignatureScene | null {
  const blocks = facts.blocks;
  if (blocks.length === 0) return null;
  const callsByDate = new Map<string, SharedBlock[]>();
  for (const block of blocks) {
    if (block.tag !== "call") continue;
    const list = callsByDate.get(block.date) ?? [];
    list.push(block);
    callsByDate.set(block.date, list);
  }
  for (const [date, calls] of callsByDate) {
    if (calls.length < 2) continue;
    const ordered = [...calls].sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
    const [first, second] = ordered;
    const title = first.title === second.title ? first.title : formatTagLabel("call");
    return {
      group: 0,
      slots: {
        weekday: WEEKDAY_LABEL[parseDateKey(date).getDay()],
        eventDate: dayLabel(date),
        daypart: daypart(first.start),
        eventTitle: title,
        timeA: first.start,
        timeB: second.start,
      },
    };
  }
  const overnight = blocks.filter((block) => block.overnight).sort((a, b) => b.minutes - a.minutes)[0];
  if (overnight) {
    return {
      group: 2,
      slots: {
        weekday: "跨日",
        eventDate: dayLabel(overnight.date),
        daypart: daypart(overnight.start),
        eventTitle: overnight.title,
        timeA: overnight.start,
        timeB: overnight.end,
      },
    };
  }
  const longest = [...blocks].sort((a, b) => b.minutes - a.minutes || a.start.localeCompare(b.start))[0];
  if (longest.tag === "game") {
    return {
      group: 3,
      slots: {
        weekday: WEEKDAY_LABEL[parseDateKey(longest.date).getDay()],
        eventDate: dayLabel(longest.date),
        daypart: daypart(longest.start),
        eventTitle: longest.title,
        timeA: longest.start,
        timeB: longest.end,
      },
    };
  }
  return {
    group: 1,
    slots: {
      weekday: WEEKDAY_LABEL[parseDateKey(longest.date).getDay()],
      eventDate: dayLabel(longest.date),
      daypart: daypart(longest.start),
      eventTitle: longest.title,
      timeA: longest.start,
      timeB: longest.end,
    },
  };
}

export type StorySlots = Record<string, string>;

export function storySlots(facts: WeekFacts, signature: SignatureScene | null): StorySlots {
  const sharedHours = hoursOf(facts.sharedMinutes);
  const tags = (Object.entries(facts.sharedByTag) as [ScheduleTag, number][])
    .filter(([, minutes]) => minutes > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => formatTagLabel(tag));
  const sameYear = facts.span.start.slice(0, 4) === facts.span.end.slice(0, 4);
  return {
    weekStart: formatWeekDate(facts.span.start, true),
    weekEnd: formatWeekDate(facts.span.end, !sameYear),
    sharedApprox: sharedApprox(sharedHours) ?? "",
    sharedHours: formatReportHours(facts.sharedMinutes),
    selfHours: formatReportHours(facts.selfMinutes),
    partnerHours: formatReportHours(facts.partnerMinutes),
    totalHours: formatReportHours(facts.totalMinutes),
    tags: tags.join("、"),
    tagA: formatTagLabel("call"),
    tagB: formatTagLabel("game"),
    weekday: signature?.slots.weekday ?? "",
    eventDate: signature?.slots.eventDate ?? "",
    daypart: signature?.slots.daypart ?? "",
    eventTitle: signature?.slots.eventTitle ?? "",
    timeA: signature?.slots.timeA ?? "",
    timeB: signature?.slots.timeB ?? "",
  };
}

export function fillLine(line: ReportLine, slots: StorySlots): ReportLine {
  const apply = (text: string) => text.replace(/\{(\w+)\}/g, (_, key: string) => slots[key] ?? "");
  return {
    ...line,
    main: apply(line.main),
    sub: apply(line.sub),
    brand: line.brand ? apply(line.brand) : undefined,
  };
}

export type StoryPage = {
  id: ReportPageId;
  line: ReportLine;
  chips: string[];
};

export type WeeklyStory = {
  span: WeekSpan;
  facts: WeekFacts;
  pages: StoryPage[];
  templateIds: Record<string, string>;
};

function chipsFor(page: ReportPageId, facts: WeekFacts) {
  if (page !== "shared") return [];
  const tags = (Object.entries(facts.sharedByTag) as [ScheduleTag, number][])
    .filter(([, minutes]) => minutes > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([tag]) => formatTagLabel(tag));
  return [...tags, `共同 ${formatReportHours(facts.sharedMinutes)}h`];
}

export function buildWeeklyStory(
  items: readonly ScheduleItem[],
  span: WeekSpan,
  dayOverrides: Record<string, DayOverride>,
  state: WeeklyReportState,
  cycleStartHour = 7,
): WeeklyStory {
  const facts = summarizeWeek(items, span, dayOverrides, cycleStartHour);
  const signature = signatureScene(facts);
  const slots = storySlots(facts, signature);
  const templateIds = { ...state.templateIds };
  const pages: StoryPage[] = [];
  const order: ReportPageId[] = ["cover", "tone", "shared", "lamps", "signature", "share"];
  for (const id of order) {
    if (id === "shared" && facts.sharedMinutes === 0) continue;
    if (id === "signature") {
      if (!signature) continue;
      const pool = groupLines("signature", signature.group);
      const picked = pickLine(pool, templateIds.signature);
      if (!picked) continue;
      templateIds.signature = picked.id;
      pages.push({ id, line: fillLine(picked, slots), chips: [] });
      continue;
    }
    const pool = scenePool(id, facts).filter((line) => {
      if (!line.main.includes("{sharedApprox}") && !line.sub.includes("{sharedApprox}")) return true;
      return Boolean(slots.sharedApprox);
    });
    const picked = pickLine(pool, templateIds[id]);
    if (!picked) continue;
    templateIds[id] = picked.id;
    pages.push({ id, line: fillLine(picked, slots), chips: chipsFor(id, facts) });
  }
  return { span, facts, pages, templateIds };
}

/** 列表上的一句提要。固定取该场景的第一句，不推进故事里的轮换。 */
export function weekBlurb(facts: WeekFacts) {
  const signature = signatureScene(facts);
  const slots = storySlots(facts, signature);
  const pool = scenePool("tone", facts).filter((line) => {
    const raw = `${line.main}${line.sub}`;
    return !raw.includes("{sharedApprox}") || Boolean(slots.sharedApprox);
  });
  const line = pool[0];
  if (!line) return "这一周写在这里。";
  const text = fillLine(line, slots).main.replace(/\{[a-zA-Z]+\}/g, "").trim();
  return text || "这一周写在这里。";
}

export function toastCopy(story: WeeklyStory) {
  const tone = story.pages.find((page) => page.id === "tone");
  return {
    title: "周报到了",
    body: tone?.line.main || "上一周的日子，写在这里。",
  };
}

export function shouldNotifyWeek(now: Date, state: WeeklyReportState, timeZone = REPORT_TIME_ZONE) {
  const week = notifyWeek(now, timeZone);
  if (state.lastViewedWeekId === week.id) return null;
  if (state.lastNotifiedWeekId === week.id) return null;
  return week;
}
