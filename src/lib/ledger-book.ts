import { foldedActivityEvents, activityTarget, type ActivityTarget } from "@/lib/activity";
import type { ActivityEvent, Anniversary, DayMemory, ItemOwner } from "@/lib/config";
import { dayLabel } from "@/lib/day-memory";

const SHANGHAI = "Asia/Shanghai";
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"] as const;

export type LedgerCardKind = "item" | "photo" | "note" | "anniv" | "coex" | "profile" | "gone";

export type LedgerPhoto = {
  id: string;
  file: string;
  mime: string;
};

export type LedgerCard = {
  id: string;
  at: string;
  kind: LedgerCardKind;
  kicker?: string;
  object?: string;
  quote?: string;
  chip?: string;
  meta: string;
  target: ActivityTarget | null;
  photos: LedgerPhoto[];
  memoryDate?: string;
};

export type LedgerPage = {
  dayKey: string;
  label: string;
  weekday: string;
  cards: LedgerCard[];
};

type ShanghaiStamp = {
  dayKey: string;
  clock: string;
  weekday: string;
};

/** 顶边为轴。0 是平放，180 是翻过装订。角度只往正方向走。 */
export function upwardFlipAngle(progress: number) {
  const t = Math.min(1, Math.max(0, progress));
  return t * 180;
}

/** 超过约 120° 后两面变淡。透明度打在纸面上，不打在 3D 容器上。 */
export function upwardFlipFaceOpacity(angle: number) {
  if (angle <= 120) return 1;
  if (angle >= 180) return 0;
  return 1 - (angle - 120) / 60;
}

export function shanghaiStamp(at: string | Date): ShanghaiStamp | null {
  const date = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SHANGHAI,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(date);
  const bag = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const weekdayIndex = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[
    bag.weekday as "Sun"
  ];
  let hour = bag.hour ?? "00";
  if (hour === "24") hour = "00";
  return {
    dayKey: `${bag.year}-${bag.month}-${bag.day}`,
    clock: `${hour.padStart(2, "0")}:${(bag.minute ?? "00").padStart(2, "0")}`,
    weekday: `周${WEEKDAYS[weekdayIndex ?? 0]}`,
  };
}

function quote(title?: string) {
  const text = title?.trim();
  return text ? `「${text}」` : "";
}

function possessive(event: ActivityEvent, selfMemberId: string) {
  const mine = event.memberId === selfMemberId;
  if (event.owner === "shared") return "共同的";
  if (event.owner === "partner") return mine ? "对方的" : "";
  if ((event.owner as ItemOwner | undefined) === "self" && !mine) return "我的";
  return "";
}

function photoLine(verb: "加了" | "拿走了", count?: number) {
  const n = count ?? 1;
  return n <= 1 ? `${verb}一张照片` : `${verb} ${n} 张照片`;
}

function updateKicker(summary?: string) {
  if (summary === "标签") return "改了标签";
  if (summary === "归属") return "改了归属";
  if (summary === "标签+归属") return "改了标签和归属";
  return "改了";
}

function batchUpdate(summary: string | undefined, count: number) {
  if (summary === "归属") return `改了 ${count} 条的归属`;
  if (summary === "标签+归属") return `改了 ${count} 条的标签和归属`;
  return `改了 ${count} 条的标签`;
}

function stillPhotos(event: ActivityEvent, dayMemories: readonly DayMemory[]): LedgerPhoto[] {
  if (event.type !== "memory.photos.add" || !event.date) return [];
  const memory = dayMemories.find((item) => item.date === event.date);
  if (!memory || memory.photos.length === 0) return [];
  const count = event.count ?? memory.photos.length;
  return memory.photos.slice(-count).map((photo) => ({
    id: photo.id,
    file: photo.file,
    mime: photo.mime,
  }));
}

function cardOf(
  event: ActivityEvent,
  selfMemberId: string,
  dayMemories: readonly DayMemory[],
  ctx: {
    items: readonly { id: string }[];
    anniversaries: readonly Anniversary[];
    dayMemories: readonly DayMemory[];
  },
): Omit<LedgerCard, "meta"> & { meta?: string } {
  const count = event.count ?? 1;
  const title = event.title?.trim();
  const chip = event.date ? dayLabel(event.date) : undefined;
  const target = activityTarget(event, ctx);
  const base = { id: event.id, at: event.at, photos: [] as LedgerPhoto[], target };

  if (event.type === "item.delete" || event.type === "anniversary.delete" || event.type === "memory.delete") {
    let object = "删掉了";
    if (event.type === "memory.delete") object = "删掉了这一天的回忆";
    else if (event.type === "anniversary.delete") object = `删了纪念日${quote(title)}`;
    else if (count > 1) object = `删了 ${count} 条日程`;
    else object = `删了${possessive(event, selfMemberId)}${quote(title)}`;
    return { ...base, kind: "gone", object, target: null };
  }

  switch (event.type) {
    case "item.create":
      return { ...base, kind: "item", kicker: "写下了", object: title };
    case "item.update":
      if (count > 1) return { ...base, kind: "item", object: batchUpdate(event.summary, count), target: null };
      return { ...base, kind: "item", kicker: updateKicker(event.summary), object: title };
    case "item.skip":
      return { ...base, kind: "item", kicker: "跳过了这一次", object: title, chip };
    case "item.unskip":
      return { ...base, kind: "item", kicker: "恢复了这一次", object: title, chip };
    case "memory.note":
      return title
        ? { ...base, kind: "note", kicker: "当天的短记", quote: title, memoryDate: event.date }
        : { ...base, kind: "note", object: "清掉了短记", memoryDate: event.date };
    case "memory.photos.add":
      return {
        ...base,
        kind: "photo",
        object: photoLine("加了", event.count),
        photos: stillPhotos(event, dayMemories),
        memoryDate: event.date,
      };
    case "memory.photo.remove":
      return { ...base, kind: "photo", object: photoLine("拿走了", event.count), memoryDate: event.date };
    case "anniversary.create":
      return { ...base, kind: "anniv", kicker: "记下了纪念日", object: title, chip };
    case "anniversary.update":
      return { ...base, kind: "anniv", kicker: "改了纪念日", object: title, chip };
    case "countdown.set":
      return { ...base, kind: "item", kicker: "设成了倒数日", object: title };
    case "countdown.clear":
      return { ...base, kind: "item", kicker: "取消了倒数日", object: title };
    case "coexistence.start":
      return { ...base, kind: "coex", object: "开始了共处" };
    case "coexistence.end":
      return title
        ? { ...base, kind: "coex", kicker: "结束了共处", object: `写下了${quote(title)}` }
        : { ...base, kind: "coex", object: "结束了共处" };
    case "profile.update":
      return {
        ...base,
        kind: "profile",
        object:
          event.summary === "name+address"
            ? "改了名字和称呼"
            : event.summary === "name"
              ? "改了名字"
              : "改了对对方的称呼",
      };
    default:
      return { ...base, kind: "item", object: title };
  }
}

/** 只给有事件的上海日历日建页。页内从早到晚，页序从更早到今天。 */
export function buildLedgerBook(
  events: ActivityEvent[] | undefined,
  selfMemberId: string,
  ctx: {
    items: readonly { id: string }[];
    anniversaries: readonly Anniversary[];
    dayMemories: readonly DayMemory[];
  },
): LedgerPage[] {
  const pages = new Map<string, LedgerPage>();
  for (const event of foldedActivityEvents(events, selfMemberId)) {
    const stamp = shanghaiStamp(event.at);
    if (!stamp) continue;
    const built = cardOf(event, selfMemberId, ctx.dayMemories, ctx);
    const who = event.memberId === selfMemberId ? "我" : "对方";
    const card: LedgerCard = { ...built, photos: built.photos, meta: `${who} · ${stamp.clock}` };
    const page = pages.get(stamp.dayKey) ?? {
      dayKey: stamp.dayKey,
      label: dayLabel(stamp.dayKey),
      weekday: stamp.weekday,
      cards: [],
    };
    page.cards.push(card);
    pages.set(stamp.dayKey, page);
  }
  return [...pages.values()].sort((a, b) => a.dayKey.localeCompare(b.dayKey));
}
