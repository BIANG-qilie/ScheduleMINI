import { readAnniversary } from "@/lib/anniversary";
import {
  formatDateKey,
  itemDisplayTitle,
  itemRecurrence,
  ownerColor,
  parseDateKey,
  shiftDateKey,
  type AppConfig,
  type ScheduleItem,
} from "@/lib/config";
import {
  clockPartsBetween,
  countdownWindows,
  isCountdownItem,
} from "@/lib/countdown";
import { ensureHolidayData } from "@/lib/holidays";
import { TAG_BAR } from "@/lib/schedule-style";

/** 与 widget-snapshot.json 同目录。主屏幕小组件只读这一份，不解析 config.json。 */
export const MARK_WIDGET_SNAPSHOT_FILE = "mark-widget-snapshot.json";

const HORIZON_DAYS = 370;
const DAY_MS = 86_400_000;

export type MarkWindow = {
  startDate: string;
  /** HH:mm，本地墙钟。换时区后按这组字段重算，不把生成时的绝对毫秒钉死。 */
  start: string;
  endDate: string;
  end: string;
};

export type MarkAnniversary = {
  id: string;
  name: string;
  date: string;
  yearly: boolean;
};

export type MarkCountdown = {
  id: string;
  title: string;
  tagColor: string;
  ownerColor: string;
  /** 周循环且快照里还有下一段。用尽后请打开应用，不写成结束。 */
  continues: boolean;
  fallbackEndDate: string;
  windows: MarkWindow[];
};

export type MarkWidgetSnapshot = {
  version: 1;
  untilMs: number;
  anniversaries: MarkAnniversary[];
  countdowns: MarkCountdown[];
};

export type MarkPin = {
  kind: "anniversary" | "countdown";
  id: string;
};

export type MarkEmptyMessage = "还没有纪念日" | "还没有倒数日" | "打开念念笔记更新";

export type MarkFace =
  | { kind: "empty"; message: MarkEmptyMessage }
  | { kind: "anniversary"; mode: "count"; days: number; title: string }
  | { kind: "anniversary"; mode: "today"; phrase: string; title: string }
  | {
      kind: "countdown";
      mode: "days";
      days: number;
      title: string;
      tagColor: string;
      ownerColor: string;
    }
  | {
      kind: "countdown";
      mode: "clock";
      hours: number;
      minutes: number;
      title: string;
      tagColor: string;
      ownerColor: string;
    }
  | { kind: "countdown"; mode: "during" }
  | { kind: "countdown"; mode: "ended"; sentence: string; title: string };

export function markToolsTarget(
  kind: string,
  id: string,
): { name: "anniversary"; id: string } | { name: "countdown"; id: string } | null {
  if (!id) return null;
  if (kind === "anniversary") return { name: "anniversary", id };
  if (kind === "countdown") return { name: "countdown", id };
  return null;
}

function atClock(dateKey: string, clock: string) {
  const date = parseDateKey(dateKey);
  const [hour, minute] = clock.split(":").map(Number);
  date.setHours(hour, minute, 0, 0);
  return date;
}

function clockText(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function endedSentenceFromKey(endKey: string) {
  const [year, month, day] = endKey.split("-").map(Number);
  if (!year || !month || !day) return null;
  return `结束在 ${year}年${month}月${day}日`;
}

function emptyFor(pin: MarkPin): MarkFace {
  return {
    kind: "empty",
    message: pin.kind === "countdown" ? "还没有倒数日" : "还没有纪念日",
  };
}

function countdownContinues(item: ScheduleItem, now: Date) {
  if (!item.enabled || itemRecurrence(item) !== "weekly") return false;
  const horizonKey = shiftDateKey(formatDateKey(now), HORIZON_DAYS);
  return !item.activeUntil || item.activeUntil > horizonKey;
}

function fallbackEndKey(item: ScheduleItem, now: Date, overrides: AppConfig["dayOverrides"]) {
  const windows = countdownWindows(item, now, overrides);
  const last = [...windows].reverse().find((window) => window.end.getTime() <= now.getTime());
  const end = last?.end ?? atClock(item.date ?? formatDateKey(now), item.end);
  return formatDateKey(end);
}

export async function buildMarkWidgetSnapshot(
  config: AppConfig,
  now = new Date(),
): Promise<MarkWidgetSnapshot> {
  await ensureHolidayData();
  const overrides = config.dayOverrides;
  const horizonEnd = parseDateKey(shiftDateKey(formatDateKey(now), HORIZON_DAYS + 1));
  const anniversaries: MarkAnniversary[] = [];
  for (const item of config.anniversaries) {
    const name = item.name.trim();
    if (!name || !item.date) continue;
    anniversaries.push({
      id: item.id,
      name,
      date: item.date,
      yearly: item.yearly,
    });
  }
  const countdowns: MarkCountdown[] = [];
  for (const item of config.items) {
    if (!isCountdownItem(item)) continue;
    const windows = countdownWindows(item, now, overrides);
    countdowns.push({
      id: item.id,
      title: itemDisplayTitle(item),
      tagColor: TAG_BAR[item.tag ?? "work"],
      ownerColor: ownerColor(item, config.couple),
      continues: countdownContinues(item, now) && windows.length > 0,
      fallbackEndDate: fallbackEndKey(item, now, overrides),
      windows: windows.map((window) => ({
        startDate: formatDateKey(window.start),
        start: clockText(window.start),
        endDate: formatDateKey(window.end),
        end: clockText(window.end),
      })),
    });
  }
  return {
    version: 1,
    untilMs: horizonEnd.getTime(),
    anniversaries,
    countdowns,
  };
}

type ResolvedWindow = { start: number; end: number; endDate: string };

function resolvedWindows(item: MarkCountdown): ResolvedWindow[] {
  return item.windows
    .map((window) => ({
      start: atClock(window.startDate, window.start).getTime(),
      end: atClock(window.endDate, window.end).getTime(),
      endDate: window.endDate,
    }))
    .filter((window) => window.end > window.start)
    .sort((a, b) => a.start - b.start);
}

function countdownFace(item: MarkCountdown, now: Date): MarkFace {
  const nowMs = now.getTime();
  const windows = resolvedWindows(item);
  const current = windows.find((window) => window.start <= nowMs && nowMs < window.end);
  if (current) return { kind: "countdown", mode: "during" };
  const next = windows.find((window) => window.start > nowMs);
  if (next) {
    const parts = clockPartsBetween(now, new Date(next.start));
    if (parts.days >= 1) {
      return {
        kind: "countdown",
        mode: "days",
        days: parts.days,
        title: item.title,
        tagColor: item.tagColor,
        ownerColor: item.ownerColor,
      };
    }
    return {
      kind: "countdown",
      mode: "clock",
      hours: parts.hours,
      minutes: parts.minutes,
      title: item.title,
      tagColor: item.tagColor,
      ownerColor: item.ownerColor,
    };
  }
  if (item.continues) return { kind: "empty", message: "打开念念笔记更新" };
  const past = [...windows].reverse().find((window) => window.end <= nowMs);
  const sentence = endedSentenceFromKey(past?.endDate ?? item.fallbackEndDate);
  if (!sentence) return { kind: "empty", message: "还没有倒数日" };
  return { kind: "countdown", mode: "ended", sentence, title: item.title };
}

function anniversaryFace(item: MarkAnniversary, todayKey: string): MarkFace {
  const reading = readAnniversary(
    { name: item.name, date: item.date, yearly: item.yearly },
    todayKey,
  );
  if (reading.today || reading.days <= 0) {
    const phrase = item.yearly ? `今天就是第 ${reading.index ?? 0} 次` : "就是今天";
    return { kind: "anniversary", mode: "today", phrase, title: item.name };
  }
  const title = item.yearly ? `第 ${reading.index ?? 0} 次 ${item.name}` : item.name;
  return { kind: "anniversary", mode: "count", days: reading.days, title };
}

/** 快照 + 钉住的一件 + 现在 → 2×2 上的字。三种状态不同时出现，主屏幕不写秒。 */
export function renderMarkPin(
  snapshot: MarkWidgetSnapshot | null,
  pin: MarkPin,
  now = new Date(),
): MarkFace {
  if (!snapshot || snapshot.version !== 1) return emptyFor(pin);
  if (pin.kind === "anniversary") {
    const item = snapshot.anniversaries.find((entry) => entry.id === pin.id);
    if (!item) return emptyFor(pin);
    return anniversaryFace(item, formatDateKey(now));
  }
  const item = snapshot.countdowns.find((entry) => entry.id === pin.id);
  if (!item) return emptyFor(pin);
  return countdownFace(item, now);
}

function nextMidnight(now: Date) {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return next;
}

function nextMinute(now: Date) {
  const next = new Date(now);
  next.setSeconds(0, 0);
  if (next.getTime() <= now.getTime()) next.setMinutes(next.getMinutes() + 1);
  return next;
}

/**
 * 下一次字会变的时刻。纪念日是本地零点。
 * 倒数日是开始、结束，以及天数跳变（满 24 小时一档，与工具页同一把尺）；不足一天则下一分钟。
 * 不按秒排。
 */
export function nextMarkBoundary(
  snapshot: MarkWidgetSnapshot | null,
  pins: MarkPin[],
  now = new Date(),
): number | null {
  if (!snapshot || snapshot.version !== 1) return null;
  const nowMs = now.getTime();
  let best = Number.POSITIVE_INFINITY;
  const consider = (time: number) => {
    if (time > nowMs && time < best) best = time;
  };
  for (const pin of pins) {
    if (pin.kind === "anniversary") {
      if (snapshot.anniversaries.some((entry) => entry.id === pin.id)) {
        consider(nextMidnight(now).getTime());
      }
      continue;
    }
    const item = snapshot.countdowns.find((entry) => entry.id === pin.id);
    if (!item) continue;
    const windows = resolvedWindows(item);
    const current = windows.find((window) => window.start <= nowMs && nowMs < window.end);
    if (current) {
      consider(current.end);
      continue;
    }
    const next = windows.find((window) => window.start > nowMs);
    if (!next) continue;
    consider(next.start);
    const days = Math.floor((next.start - nowMs) / DAY_MS);
    if (days >= 1) {
      const dropAt = next.start - days * DAY_MS;
      consider(dropAt > nowMs ? dropAt : nowMs + 1000);
      consider(nextMidnight(now).getTime());
    } else {
      consider(nextMinute(now).getTime());
    }
  }
  return Number.isFinite(best) ? best : null;
}
