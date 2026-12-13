import {
  ActivityEventSchema,
  type ActivityEvent,
  type ActivityType,
  type Anniversary,
  type DayMemory,
  type ItemOwner,
  type ScheduleItem,
} from "@/lib/config";
import { dayLabel, noteFirstLine } from "@/lib/day-memory";
import { createId } from "@/lib/utils";

/** 同一人、同一对象的连续修改并成一条。 */
export const ACTIVITY_WINDOW_MS = 2 * 60 * 1000;
/** 超过这么久的事件修剪掉，避免切片膨胀。 */
export const ACTIVITY_KEEP_MS = 90 * 24 * 60 * 60 * 1000;
export const ACTIVITY_KEEP_MAX = 400;

export const ACTIVITY_EMPTY = "从这次更新起，会把双方的改动记在这里。";
export const ACTIVITY_SYNC_MISSING = "这次同步没有带上记录册。";

const READ_KEY = "schedulemini.activityReadAt";

export type ActivityDraft = {
  memberId: string;
  type: ActivityType;
  refs?: string[];
  date?: string;
  title?: string;
  summary?: string;
  count?: number;
  owner?: ItemOwner;
};

export type ActivityTarget =
  | { kind: "item"; id: string }
  | { kind: "day"; date: string }
  | { kind: "anniversary"; id: string }
  | { kind: "countdown"; id: string };

export type ActivityRow = {
  id: string;
  at: string;
  memberId: string;
  type: ActivityType;
  text: string;
  by: "self" | "partner";
  target: ActivityTarget | null;
};

type Burst = {
  type: ActivityType;
  refs?: string[];
  date?: string;
  title?: string;
  summary?: string;
  count?: number;
  owner?: ItemOwner;
  memberId: string;
};

function clip(value: string | undefined, max = 200) {
  const text = value?.trim();
  if (!text) return undefined;
  return text.length > max ? text.slice(0, max) : text;
}

function ownerOf(item: { owner?: ItemOwner }): ItemOwner {
  return item.owner ?? "self";
}

function sameText(a?: string, b?: string) {
  return (a ?? "").trim() === (b ?? "").trim();
}

function sameDays(a?: number[], b?: number[]) {
  return [...(a ?? [])].sort((x, y) => x - y).join(",") === [...(b ?? [])].sort((x, y) => x - y).join(",");
}

function sameList(a?: string[], b?: string[]) {
  return [...(a ?? [])].sort().join("|") === [...(b ?? [])].sort().join("|");
}

function addedDates(before: string[], after: string[]) {
  const have = new Set(before);
  return after.filter((date) => !have.has(date));
}

function itemSnapshot(item: ScheduleItem): ActivityDraft {
  return {
    memberId: "",
    type: "item.update",
    refs: [item.id],
    title: clip(item.title),
    owner: ownerOf(item),
    date: item.date,
  };
}

function trackedEqual(before: ScheduleItem, after: ScheduleItem) {
  return (
    sameText(before.title, after.title) &&
    before.start === after.start &&
    before.end === after.end &&
    sameText(before.note, after.note) &&
    sameDays(before.weekdays, after.weekdays) &&
    before.enabled === after.enabled &&
    (before.recurrence ?? "weekly") === (after.recurrence ?? "weekly") &&
    (before.date ?? "") === (after.date ?? "") &&
    (before.endDate ?? "") === (after.endDate ?? "") &&
    (before.tag ?? "work") === (after.tag ?? "work") &&
    (before.activeFrom ?? "") === (after.activeFrom ?? "") &&
    (before.activeUntil ?? "") === (after.activeUntil ?? "") &&
    sameText(before.origin, after.origin) &&
    sameText(before.destination, after.destination) &&
    (before.callChannel ?? "") === (after.callChannel ?? "") &&
    (before.gamePlatform ?? "") === (after.gamePlatform ?? "") &&
    (before.workKind ?? "") === (after.workKind ?? "") &&
    sameText(before.workPrimary, after.workPrimary) &&
    sameText(before.workSecondary, after.workSecondary) &&
    Boolean(before.isCourseSwap) === Boolean(after.isCourseSwap) &&
    (before.durationMinutes ?? 0) === (after.durationMinutes ?? 0) &&
    ownerOf(before) === ownerOf(after) &&
    sameNodes(before.coexistenceNodes, after.coexistenceNodes)
  );
}

function sameNodes(
  before?: { cuts: string[]; texts: string[] },
  after?: { cuts: string[]; texts: string[] },
) {
  const left = before ?? { cuts: [], texts: [] };
  const right = after ?? { cuts: [], texts: [] };
  return (
    left.cuts.join("\n") === right.cuts.join("\n") &&
    left.texts.join("\n") === right.texts.join("\n")
  );
}

/** 一次保存里日程真正变了什么。没变就不记。归属不是操作者。 */
export function itemChangeDrafts(
  before: ScheduleItem | null,
  after: ScheduleItem | null,
  memberId: string,
): ActivityDraft[] {
  if (!before && !after) return [];
  if (!after && before) {
    return [
      {
        memberId,
        type: "item.delete",
        refs: [before.id],
        title: clip(before.title),
        owner: ownerOf(before),
      },
    ];
  }
  if (!before && after) {
    return [{ ...itemSnapshot(after), memberId, type: "item.create" }];
  }
  if (!before || !after) return [];
  const drafts: ActivityDraft[] = [];
  const skippedBefore = before.skippedDates ?? [];
  const skippedAfter = after.skippedDates ?? [];
  if (!sameList(skippedBefore, skippedAfter)) {
    for (const date of addedDates(skippedBefore, skippedAfter)) {
      drafts.push({
        memberId,
        type: "item.skip",
        refs: [after.id],
        date,
        title: clip(after.title),
        owner: ownerOf(after),
      });
    }
    for (const date of addedDates(skippedAfter, skippedBefore)) {
      drafts.push({
        memberId,
        type: "item.unskip",
        refs: [after.id],
        date,
        title: clip(after.title),
        owner: ownerOf(after),
      });
    }
  }
  if (Boolean(before.countdown) !== Boolean(after.countdown)) {
    drafts.push({
      memberId,
      type: after.countdown ? "countdown.set" : "countdown.clear",
      refs: [after.id],
      title: clip(after.title),
      owner: ownerOf(after),
    });
  }
  if (!trackedEqual(before, after)) {
    drafts.push({ ...itemSnapshot(after), memberId, type: "item.update" });
  }
  return drafts;
}

export function deleteDrafts(items: ScheduleItem[], memberId: string): ActivityDraft[] {
  const live = items.filter((item) => item.id);
  if (live.length === 0) return [];
  if (live.length === 1) return itemChangeDrafts(live[0], null, memberId);
  return [
    {
      memberId,
      type: "item.delete",
      refs: live.map((item) => item.id),
      count: live.length,
      summary: "批量",
    },
  ];
}

export function batchDraft(
  items: ScheduleItem[],
  kind: "tag" | "owner" | "both",
  memberId: string,
): ActivityDraft | null {
  if (items.length === 0) return null;
  const summary = kind === "both" ? "标签+归属" : kind === "tag" ? "标签" : "归属";
  if (items.length === 1) {
    return {
      memberId,
      type: "item.update",
      refs: [items[0].id],
      title: clip(items[0].title),
      owner: ownerOf(items[0]),
      summary,
    };
  }
  return {
    memberId,
    type: "item.update",
    refs: items.map((item) => item.id),
    count: items.length,
    summary,
  };
}

export function memoryChangeDrafts(
  before: DayMemory[],
  after: DayMemory[],
  memberId: string,
): ActivityDraft[] {
  const prev = new Map(before.map((memory) => [memory.date, memory]));
  const next = new Map(after.map((memory) => [memory.date, memory]));
  const dates = [...new Set([...prev.keys(), ...next.keys()])].sort();
  const drafts: ActivityDraft[] = [];
  for (const date of dates) {
    const left = prev.get(date);
    const right = next.get(date);
    if (left && !right) {
      drafts.push({ memberId, type: "memory.delete", date, title: dayLabel(date) });
      continue;
    }
    if (!right) continue;
    const noteChanged = left ? left.note !== right.note : Boolean(right.note.trim());
    if (noteChanged) {
      const line = noteFirstLine(right.note);
      drafts.push({
        memberId,
        type: "memory.note",
        date,
        title: clip(line),
        summary: line ? undefined : "clear",
      });
    }
    const beforeIds = new Set((left?.photos ?? []).map((photo) => photo.id));
    const afterIds = new Set(right.photos.map((photo) => photo.id));
    const addedPhotos = right.photos.filter((photo) => !beforeIds.has(photo.id));
    const removed = (left?.photos ?? []).filter((photo) => !afterIds.has(photo.id)).length;
    if (addedPhotos.length > 0) {
      drafts.push({
        memberId,
        type: "memory.photos.add",
        date,
        count: addedPhotos.length,
        refs: addedPhotos.map((photo) => photo.id),
        title: dayLabel(date),
      });
    }
    if (removed > 0) {
      drafts.push({
        memberId,
        type: "memory.photo.remove",
        date,
        count: removed,
        title: dayLabel(date),
      });
    }
  }
  return drafts;
}

export function anniversaryChangeDraft(
  before: Anniversary | null,
  after: Anniversary | null,
  memberId: string,
): ActivityDraft | null {
  if (!before && after) {
    return {
      memberId,
      type: "anniversary.create",
      refs: [after.id],
      title: clip(after.name),
      date: after.date,
    };
  }
  if (before && !after) {
    return {
      memberId,
      type: "anniversary.delete",
      refs: [before.id],
      title: clip(before.name),
      date: before.date,
    };
  }
  if (!before || !after) return null;
  const same =
    before.name.trim() === after.name.trim() &&
    before.date === after.date &&
    (before.note ?? "").trim() === (after.note ?? "").trim() &&
    Boolean(before.yearly) === Boolean(after.yearly);
  if (same) return null;
  return {
    memberId,
    type: "anniversary.update",
    refs: [after.id],
    title: clip(after.name),
    date: after.date,
  };
}

/** 只记显示名和称呼。只改颜色不记；和颜色同一次保存仍是这一条。 */
export function profileChangeDraft(
  before: { selfName: string; addressForThem: string },
  after: { selfName: string; addressForThem: string },
  memberId: string,
): ActivityDraft | null {
  const name = before.selfName.trim() !== after.selfName.trim();
  const address = before.addressForThem.trim() !== after.addressForThem.trim();
  if (!name && !address) return null;
  return {
    memberId,
    type: "profile.update",
    summary: name && address ? "name+address" : name ? "name" : "address",
    title: clip(after.selfName),
  };
}

export function coexistenceStartDraft(memberId: string): ActivityDraft {
  return { memberId, type: "coexistence.start" };
}

/** 结束并写下共同日程时合成一条，不另记「新增日程」。 */
export function coexistenceEndDraft(
  memberId: string,
  shared?: { id: string; title: string; owner?: ItemOwner } | null,
): ActivityDraft {
  if (!shared) return { memberId, type: "coexistence.end" };
  return {
    memberId,
    type: "coexistence.end",
    refs: [shared.id],
    title: clip(shared.title),
    owner: shared.owner ?? "shared",
  };
}

function burstKey(event: Burst) {
  if (event.type === "item.create" || event.type === "item.update") {
    if ((event.count ?? 1) > 1 || (event.refs?.length ?? 0) > 1) {
      return `item.batch:${event.summary ?? ""}:${[...(event.refs ?? [])].sort().join(",")}`;
    }
    return `item:${event.refs?.[0] ?? ""}`;
  }
  if (event.type === "anniversary.create" || event.type === "anniversary.update") {
    return `ann:${event.refs?.[0] ?? ""}`;
  }
  if (event.type === "memory.photos.add" || event.type === "memory.photo.remove") {
    return `${event.type}:${event.date ?? ""}`;
  }
  if (event.type === "memory.note") return `memory.note:${event.date ?? ""}`;
  if (event.type === "profile.update") return "profile";
  if (event.type === "countdown.set" || event.type === "countdown.clear") {
    return `countdown:${event.refs?.[0] ?? ""}`;
  }
  const ref = event.refs?.[0] ?? "";
  return `${event.type}:${ref}:${event.date ?? ""}`;
}

function canFold(prev: Burst & { at: string }, next: Burst & { at: string }) {
  if (prev.memberId !== next.memberId) return false;
  if (burstKey(prev) !== burstKey(next)) return false;
  const gap = Date.parse(next.at) - Date.parse(prev.at);
  if (!Number.isFinite(gap) || gap < 0 || gap > ACTIVITY_WINDOW_MS) return false;
  if (prev.type === next.type) return true;
  if (
    (prev.type === "item.create" || prev.type === "item.update") &&
    next.type === "item.update"
  ) {
    return true;
  }
  if (
    (prev.type === "anniversary.create" || prev.type === "anniversary.update") &&
    next.type === "anniversary.update"
  ) {
    return true;
  }
  return false;
}

function mergeIdList(prev: string[], next: string[]) {
  const seen = new Set<string>();
  const refs: string[] = [];
  for (const id of [...prev, ...next]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    refs.push(id);
  }
  return refs;
}

function mergeBurst<T extends Burst>(prev: T, next: T): T {
  const type =
    prev.type === "item.create" && next.type === "item.update"
      ? "item.create"
      : prev.type === "anniversary.create" && next.type === "anniversary.update"
        ? "anniversary.create"
        : next.type;
  let count = next.count;
  let refs = next.refs ?? prev.refs;
  const photoFold =
    (prev.type === "memory.photos.add" && next.type === "memory.photos.add") ||
    (prev.type === "memory.photo.remove" && next.type === "memory.photo.remove");
  if (photoFold) {
    count = (prev.count ?? 1) + (next.count ?? 1);
    refs = prev.refs?.length && next.refs?.length ? mergeIdList(prev.refs, next.refs) : undefined;
  }
  let summary = next.summary ?? prev.summary;
  if (prev.type === "profile.update" && next.type === "profile.update") {
    const bits = new Set(
      `${prev.summary ?? ""}+${next.summary ?? ""}`.split("+").filter(Boolean),
    );
    if (bits.has("name") && bits.has("address")) summary = "name+address";
    else if (bits.has("name")) summary = "name";
    else if (bits.has("address")) summary = "address";
  }
  return {
    ...prev,
    ...next,
    type,
    count,
    summary,
    title: next.title ?? prev.title,
    owner: next.owner ?? prev.owner,
    date: next.date ?? prev.date,
    refs,
  };
}

export function packActivity(events: ActivityEvent[], now = new Date().toISOString()): ActivityEvent[] {
  const cutoff = new Date(Date.parse(now) - ACTIVITY_KEEP_MS).toISOString();
  const sorted = [...events].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const fresh = sorted.filter((event) => event.at >= cutoff);
  const capped = fresh.length > ACTIVITY_KEEP_MAX ? fresh.slice(fresh.length - ACTIVITY_KEEP_MAX) : fresh;
  return capped.map((event) => {
    const packed: ActivityEvent = {
      id: event.id,
      at: event.at,
      memberId: event.memberId,
      type: event.type,
    };
    if (event.refs?.length) packed.refs = [...event.refs];
    if (event.date) packed.date = event.date;
    if (event.title) packed.title = event.title;
    if (event.summary) packed.summary = event.summary;
    if (event.count != null) packed.count = event.count;
    if (event.owner) packed.owner = event.owner;
    return packed;
  });
}

export function commitActivity(
  existing: ActivityEvent[] | undefined,
  drafts: ActivityDraft[],
  at: string,
  idFactory: () => string = createId,
): ActivityEvent[] {
  const events = [...(existing ?? [])];
  for (const draft of drafts) {
    const next: ActivityEvent = {
      id: idFactory(),
      at,
      memberId: draft.memberId,
      type: draft.type,
      ...(draft.refs?.length ? { refs: [...draft.refs] } : {}),
      ...(draft.date ? { date: draft.date } : {}),
      ...(draft.title ? { title: clip(draft.title) } : {}),
      ...(draft.summary ? { summary: draft.summary } : {}),
      ...(draft.count ? { count: draft.count } : {}),
      ...(draft.owner ? { owner: draft.owner } : {}),
    };
    const index = [...events].reverse().findIndex((event) => canFold(event, next));
    if (index >= 0) {
      const atIndex = events.length - 1 - index;
      const prev = events[atIndex];
      const merged = mergeBurst(prev, next);
      events[atIndex] = { ...merged, id: prev.id, at: next.at, memberId: prev.memberId };
      continue;
    }
    events.push(next);
  }
  return packActivity(events, at);
}

export function mergeActivity(
  ...groups: (ActivityEvent[] | undefined)[]
): ActivityEvent[] {
  const byId = new Map<string, ActivityEvent>();
  for (const group of groups) {
    for (const event of group ?? []) {
      const prev = byId.get(event.id);
      if (!prev || event.at > prev.at) byId.set(event.id, event);
    }
  }
  const newest = [...byId.values()].reduce((max, event) => (event.at > max ? event.at : max), "");
  return packActivity([...byId.values()], newest || new Date().toISOString());
}

export function flipActivityOwner<T extends { owner?: ItemOwner }>(event: T, mine: boolean): T {
  if (mine || !event.owner || event.owner === "shared") return event;
  return { ...event, owner: event.owner === "self" ? "partner" : "self" };
}

/** 切片没带 activity 字段时 missing。空数组表示这台新端还没有事件。 */
export function readSliceActivity(
  slice: { activity?: unknown } | null | undefined,
  mine: boolean,
  hasField: boolean,
): { events: ActivityEvent[]; missing: boolean } {
  if (!slice || !hasField) return { events: [], missing: !mine && Boolean(slice) };
  if (!Array.isArray(slice.activity)) return { events: [], missing: !mine };
  const events: ActivityEvent[] = [];
  for (const entry of slice.activity) {
    const parsed = ActivityEventSchema.safeParse(entry);
    if (!parsed.success) continue;
    events.push(flipActivityOwner(parsed.data, mine));
  }
  return { events, missing: false };
}

function actorIsSelf(event: { memberId: string }, selfMemberId: string) {
  return event.memberId === selfMemberId;
}

function who(event: { memberId: string }, selfMemberId: string) {
  return actorIsSelf(event, selfMemberId) ? "我" : "对方";
}

/** 归属只用来修饰「谁的日程」，操作者始终看 memberId。 */
function owned(event: { memberId: string; owner?: ItemOwner }, selfMemberId: string) {
  const mine = actorIsSelf(event, selfMemberId);
  if (event.owner === "shared") return "共同的";
  if (event.owner === "partner") return mine ? "对方的" : "";
  if (event.owner === "self" && !mine) return "我的";
  return "";
}

function quote(title?: string) {
  return title?.trim() ? `「${title.trim()}」` : "";
}

function countLabel(count: number | undefined, one: string) {
  const n = count ?? 1;
  return n === 1 ? one : `${n}张`;
}

export function activityText(event: ActivityEvent, selfMemberId: string) {
  const name = who(event, selfMemberId);
  const poss = owned(event, selfMemberId);
  const title = quote(event.title);
  const count = event.count ?? 1;
  if (event.type === "item.update" && count > 1) {
    if (event.summary === "归属") return `${name}改了 ${count} 条的归属`;
    if (event.summary === "标签+归属") return `${name}改了 ${count} 条的标签和归属`;
    return `${name}改了 ${count} 条的标签`;
  }
  if (event.type === "item.delete" && count > 1) return `${name}删了 ${count} 条日程`;
  switch (event.type) {
    case "item.create":
      return `${name}写下了${poss}${title}`;
    case "item.update":
      if (event.summary === "标签") return `${name}改了${poss}${title}的标签`;
      if (event.summary === "归属") return `${name}改了${poss}${title}的归属`;
      if (event.summary === "标签+归属") return `${name}改了${poss}${title}的标签和归属`;
      return `${name}改了${poss}${title}`;
    case "item.delete":
      return `${name}删了${poss}${title}`;
    case "item.skip":
      return `${name}跳过了${poss}${title}的${event.date ? dayLabel(event.date) : "这一次"}`;
    case "item.unskip":
      return `${name}恢复了${poss}${title}的${event.date ? dayLabel(event.date) : "这一次"}`;
    case "memory.note":
      return event.title ? `${name}写下了${quote(event.title)}` : `${name}清掉了${event.date ? dayLabel(event.date) : "这一天"}的短记`;
    case "memory.photos.add":
      return `${name}在${event.date ? dayLabel(event.date) : "这一天"}加了${countLabel(event.count, "一张")}照片`;
    case "memory.photo.remove":
      return `${name}从${event.date ? dayLabel(event.date) : "这一天"}拿走了${countLabel(event.count, "一张")}照片`;
    case "memory.delete":
      return `${name}删掉了${event.date ? dayLabel(event.date) : "这一天"}的回忆`;
    case "anniversary.create":
      return `${name}记下了纪念日${title}`;
    case "anniversary.update":
      return `${name}改了纪念日${title}`;
    case "anniversary.delete":
      return `${name}删了纪念日${title}`;
    case "countdown.set":
      return `${name}把${poss}${title}设成了倒数日`;
    case "countdown.clear":
      return `${name}取消了${poss}${title}的倒数日`;
    case "coexistence.start":
      return `${name}开始了共处`;
    case "coexistence.end":
      return event.title ? `${name}结束了共处，写下了${title}` : `${name}结束了共处`;
    case "profile.update":
      if (event.summary === "name+address") return `${name}改了名字和称呼`;
      if (event.summary === "address") return `${name}改了对对方的称呼`;
      return `${name}改了名字`;
    default:
      return "";
  }
}

export function activityTarget(
  event: ActivityEvent,
  ctx: {
    items: readonly Pick<ScheduleItem, "id">[];
    anniversaries: readonly Pick<Anniversary, "id">[];
    dayMemories: readonly Pick<DayMemory, "date">[];
  },
): ActivityTarget | null {
  const ref = event.refs?.[0];
  const hasItem = (id?: string) => Boolean(id) && ctx.items.some((item) => item.id === id);
  switch (event.type) {
    case "item.create":
    case "item.update":
    case "item.skip":
    case "item.unskip":
      if ((event.count ?? 1) > 1 || (event.refs?.length ?? 0) > 1) return null;
      return hasItem(ref) ? { kind: "item", id: ref! } : null;
    case "countdown.set":
    case "countdown.clear":
      return hasItem(ref) ? { kind: "countdown", id: ref! } : null;
    case "memory.note":
    case "memory.photos.add":
    case "memory.photo.remove":
      if (!event.date) return null;
      return ctx.dayMemories.some((memory) => memory.date === event.date)
        ? { kind: "day", date: event.date }
        : null;
    case "anniversary.create":
    case "anniversary.update":
      if (!ref) return null;
      return ctx.anniversaries.some((item) => item.id === ref)
        ? { kind: "anniversary", id: ref }
        : null;
    case "coexistence.end":
      return hasItem(ref) ? { kind: "item", id: ref! } : null;
    default:
      return null;
  }
}

/** 按时间折成连续修改，仍是从早到晚。展示层再决定翻不翻序。 */
export function foldedActivityEvents(
  events: ActivityEvent[] | undefined,
  selfMemberId: string,
): ActivityEvent[] {
  const sorted = [...(events ?? [])].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const folded: ActivityEvent[] = [];
  for (const event of sorted) {
    if (!activityText(event, selfMemberId)) continue;
    const prev = folded[folded.length - 1];
    if (prev && canFold(prev, event)) {
      const merged = mergeBurst(prev, event);
      folded[folded.length - 1] = { ...merged, id: prev.id, at: event.at, memberId: prev.memberId };
      continue;
    }
    folded.push(event);
  }
  return folded;
}

export function presentActivity(
  events: ActivityEvent[] | undefined,
  selfMemberId: string,
  ctx: {
    items: readonly Pick<ScheduleItem, "id">[];
    anniversaries: readonly Pick<Anniversary, "id">[];
    dayMemories: readonly Pick<DayMemory, "date">[];
  },
): ActivityRow[] {
  return foldedActivityEvents(events, selfMemberId)
    .map((event) => ({
      id: event.id,
      at: event.at,
      memberId: event.memberId,
      type: event.type,
      text: activityText(event, selfMemberId),
      by: actorIsSelf(event, selfMemberId) ? ("self" as const) : ("partner" as const),
      target: activityTarget(event, ctx),
    }))
    .filter((row) => row.text)
    .reverse();
}

export function activityReadCursor() {
  try {
    return globalThis.localStorage?.getItem(READ_KEY) ?? "";
  } catch {
    return "";
  }
}

export function markActivityRead(at: string) {
  if (!at) return;
  try {
    const current = activityReadCursor();
    if (at > current) globalThis.localStorage?.setItem(READ_KEY, at);
  } catch {
    // 读不到本地游标时，这次打开只是不记已读
  }
}

export function newestActivityAt(events: ActivityEvent[] | undefined) {
  return (events ?? []).reduce((max, event) => (event.at > max ? event.at : max), "");
}

/** 未读只数对方。自己的操作在流里，不计入。同一 memberId 的其他设备仍是自己。 */
export function unreadActivityCount(
  events: ActivityEvent[] | undefined,
  selfMemberId: string,
  cursor = activityReadCursor(),
) {
  const rows = presentActivity(events, selfMemberId, {
    items: [],
    anniversaries: [],
    dayMemories: [],
  });
  return rows.filter((row) => row.by === "partner" && row.at > cursor).length;
}
