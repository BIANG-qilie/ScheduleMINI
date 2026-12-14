import { z } from "zod";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const CutSchema = z.string().regex(TIME_RE);

export const CoexistenceNodesSchema = z.object({
  cuts: z.array(CutSchema).max(48),
  texts: z.array(z.string().max(80)).max(49),
});

/** 一次共处上的截断点，和切开后每一段的内容。 */
export type CoexistenceNodes = z.infer<typeof CoexistenceNodesSchema>;

export type NodeRange = {
  date: string;
  start: string;
  end: string;
  /** 结束日。缺省时，结束钟点不晚于开始则算到次日。 */
  endDate?: string;
};

export type CutStatus =
  | "inside"
  | "duplicate"
  | "edge-start"
  | "edge-end"
  | "many"
  | "none"
  | "order";

export type AssessedCut = {
  at: string;
  status: CutStatus;
  instant?: number;
};

export type NodeSegment = {
  start: string;
  end: string;
  text: string;
  minutes: number;
  startMs: number;
  endMs: number;
};

export type NodeAssessment = {
  ok: boolean;
  message: string | null;
  cuts: AssessedCut[];
  segments: NodeSegment[];
};

export type NodeEdit =
  | { ok: true; nodes: CoexistenceNodes }
  | { ok: false; message: string };

type Bounds = { startAt: Date; endAt: Date };
type ClockHit = Date | "none" | "edge-start" | "edge-end" | "many";

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function clockOf(date: Date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatDay(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function axisDay(ms: number) {
  return formatDay(new Date(ms));
}

/** 和周视图下半段一样：仍在起始日只写钟点，过了午夜写成「14日 01:47」。 */
export function formatAxisClock(ms: number, homeDate: string) {
  const at = new Date(ms);
  const clock = clockOf(at);
  if (formatDay(at) === homeDate) return clock;
  return `${at.getDate()}日 ${clock}`;
}

const AXIS_LABEL_GAP = 8;

/** 开始和结束始终留下。会叠上相邻时间的分割点不画。 */
export function hiddenAxisCuts(
  cuts: { index: number; left: number; right: number }[],
  start: { left: number; right: number },
  end: { left: number; right: number },
  gap = AXIS_LABEL_GAP,
) {
  const crowded = (
    a: { left: number; right: number },
    b: { left: number; right: number },
  ) => a.left < b.right + gap && b.left < a.right + gap;
  const hidden: number[] = [];
  let previous = start;
  for (const cut of [...cuts].sort((a, b) => a.left - b.left)) {
    if (crowded(cut, previous) || crowded(cut, end)) hidden.push(cut.index);
    else previous = cut;
  }
  return hidden;
}

function addDays(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return formatDay(date);
}

function at(dateKey: string, hhmm: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = hhmm.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

export function joinNodeText(left: string, right: string) {
  const a = left.trim();
  const b = right.trim();
  if (!a) return right.trim();
  if (!b) return left.trim();
  if (a === b) return a;
  return `${a} · ${b}`;
}

function blankNodes(nodes: CoexistenceNodes) {
  return nodes.cuts.length === 0 && nodes.texts.every((text) => !text.trim());
}

/** 丢掉无法读取的形状。合法的截断点原样留下，不按时间轴重排。 */
export function normalizeCoexistenceNodes(value: unknown): CoexistenceNodes | undefined {
  if (value == null || typeof value !== "object") return undefined;
  const raw = value as { cuts?: unknown; texts?: unknown };
  if (!Array.isArray(raw.cuts)) return undefined;
  const textsIn = Array.isArray(raw.texts)
    ? raw.texts.map((text) => (typeof text === "string" ? text.slice(0, 80) : ""))
    : [];
  const cuts: string[] = [];
  const texts: string[] = [textsIn[0] ?? ""];
  for (let index = 0; index < raw.cuts.length && cuts.length < 48; index += 1) {
    const cut = raw.cuts[index];
    const following = textsIn[index + 1] ?? "";
    if (typeof cut === "string" && TIME_RE.test(cut)) {
      cuts.push(cut);
      texts.push(following);
      continue;
    }
    texts[texts.length - 1] = joinNodeText(texts[texts.length - 1] ?? "", following);
  }
  const nodes = { cuts, texts: texts.slice(0, cuts.length + 1) };
  if (blankNodes(nodes)) return undefined;
  return nodes;
}

export function boundsOf(range: NodeRange): Bounds | null {
  if (!DATE_RE.test(range.date) || !TIME_RE.test(range.start) || !TIME_RE.test(range.end)) {
    return null;
  }
  if (range.endDate && !DATE_RE.test(range.endDate)) return null;
  const startAt = at(range.date, range.start);
  const endDate =
    range.endDate && range.endDate !== range.date
      ? range.endDate
      : range.end <= range.start
        ? addDays(range.date, 1)
        : range.date;
  if (range.end === range.start && (!range.endDate || range.endDate === range.date)) {
    return null;
  }
  const endAt = at(endDate, range.end);
  if (endAt.getTime() <= startAt.getTime()) return null;
  return { startAt, endAt };
}

function clocksBetween(bounds: Bounds, hhmm: string) {
  const [hour, minute] = hhmm.split(":").map(Number);
  const found: Date[] = [];
  const cursor = new Date(bounds.startAt);
  cursor.setHours(0, 0, 0, 0);
  const last = new Date(bounds.endAt);
  last.setHours(0, 0, 0, 0);
  for (let guard = 0; cursor.getTime() <= last.getTime() && guard < 400; guard += 1) {
    const hit = new Date(cursor);
    hit.setHours(hour, minute, 0, 0);
    found.push(hit);
    cursor.setDate(cursor.getDate() + 1);
  }
  return found;
}

function classifyClock(bounds: Bounds, hhmm: string, mode: "open" | "fixed"): ClockHit {
  const hits = clocksBetween(bounds, hhmm);
  const start = bounds.startAt.getTime();
  const end = bounds.endAt.getTime();
  const inside = hits.filter((hit) => {
    const time = hit.getTime();
    if (time <= start) return false;
    return mode === "open" ? time <= end : time < end;
  });
  if (inside.length > 1) return "many";
  if (inside.length === 1) return inside[0];
  if (hits.some((hit) => hit.getTime() === end)) return "edge-end";
  if (hits.some((hit) => hit.getTime() === start)) return "edge-start";
  return "none";
}

function problemText(status: Exclude<CutStatus, "inside">, at: string) {
  switch (status) {
    case "edge-start":
      return `${at} 落在开始上`;
    case "edge-end":
      return `${at} 落在结束上`;
    case "duplicate":
      return `${at} 和已有分割点重合`;
    case "many":
      return `${at} 对上了不止一个时刻`;
    case "order":
      return "分割点顺序乱了";
    default:
      return `${at} 不在这段时间里`;
  }
}

function wholeSegment(bounds: Bounds, text: string): NodeSegment {
  const minutes = Math.round((bounds.endAt.getTime() - bounds.startAt.getTime()) / 60_000);
  return {
    start: clockOf(bounds.startAt),
    end: clockOf(bounds.endAt),
    text,
    minutes,
    startMs: bounds.startAt.getTime(),
    endMs: bounds.endAt.getTime(),
  };
}

function padTexts(texts: string[], length: number) {
  const next = texts.slice(0, length);
  while (next.length < length) next.push("");
  return next;
}

export function assessNodes(range: NodeRange, nodes?: CoexistenceNodes): NodeAssessment {
  const bounds = boundsOf(range);
  const normalized = normalizeCoexistenceNodes(nodes);
  if (!bounds) {
    return { ok: false, message: "这段时间不成立", cuts: [], segments: [] };
  }
  if (!normalized) {
    return {
      ok: true,
      message: null,
      cuts: [],
      segments: [wholeSegment(bounds, "")],
    };
  }
  const seen = new Set<string>();
  const cuts: AssessedCut[] = [];
  for (const cut of normalized.cuts) {
    if (seen.has(cut)) {
      cuts.push({ at: cut, status: "duplicate" });
      continue;
    }
    seen.add(cut);
    const hit = classifyClock(bounds, cut, "fixed");
    if (hit instanceof Date) {
      cuts.push({ at: cut, status: "inside", instant: hit.getTime() });
      continue;
    }
    cuts.push({ at: cut, status: hit });
  }
  const broken = cuts.find((cut) => cut.status !== "inside");
  if (broken && broken.status !== "inside") {
    return {
      ok: false,
      message: problemText(broken.status, broken.at),
      cuts,
      segments: [],
    };
  }
  let previous = bounds.startAt.getTime();
  for (const cut of cuts) {
    if ((cut.instant ?? 0) <= previous) {
      return {
        ok: false,
        message: problemText("order", cut.at),
        cuts: cuts.map((item) =>
          item.at === cut.at && item.instant === cut.instant
            ? { ...item, status: "order" as const }
            : item,
        ),
        segments: [],
      };
    }
    previous = cut.instant ?? previous;
  }
  const texts = padTexts(normalized.texts, cuts.length + 1);
  const points = [bounds.startAt.getTime(), ...cuts.map((cut) => cut.instant ?? 0), bounds.endAt.getTime()];
  const segments: NodeSegment[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const startMs = points[index];
    const endMs = points[index + 1];
    const minutes = Math.round((endMs - startMs) / 60_000);
    if (minutes <= 0) {
      return { ok: false, message: "会切出空段", cuts, segments: [] };
    }
    segments.push({
      start: clockOf(new Date(startMs)),
      end: clockOf(new Date(endMs)),
      text: texts[index] ?? "",
      minutes,
      startMs,
      endMs,
    });
  }
  return { ok: true, message: null, cuts, segments };
}

function placeBoundary(
  nodes: CoexistenceNodes,
  bounds: Bounds,
  hhmm: string,
  textAfter: string,
  mode: "open" | "fixed",
): CoexistenceNodes {
  const at = classifyClock(bounds, hhmm, mode);
  const instant = at instanceof Date ? at.getTime() : Number.POSITIVE_INFINITY;
  let index = nodes.cuts.length;
  for (let cursor = 0; cursor < nodes.cuts.length; cursor += 1) {
    const other = classifyClock(bounds, nodes.cuts[cursor], mode);
    if (other instanceof Date && instant < other.getTime()) {
      index = cursor;
      break;
    }
  }
  const cuts = nodes.cuts.slice();
  cuts.splice(index, 0, hhmm);
  const texts = padTexts(nodes.texts, nodes.cuts.length + 1);
  texts.splice(index + 1, 0, textAfter);
  return { cuts, texts: texts.slice(0, cuts.length + 1) };
}

function rejectClock(hit: ClockHit, hhmm: string): NodeEdit {
  if (hit instanceof Date) return { ok: false, message: `${hhmm} 不在这段时间里` };
  return { ok: false, message: problemText(hit === "none" ? "none" : hit, hhmm) };
}

export function addCut(
  nodes: CoexistenceNodes | undefined,
  range: NodeRange,
  hhmm: string,
): NodeEdit {
  const bounds = boundsOf(range);
  if (!bounds) return { ok: false, message: "这段时间不成立" };
  if (!TIME_RE.test(hhmm)) return { ok: false, message: "时间格式应为 HH:mm" };
  const base = normalizeCoexistenceNodes(nodes) ?? { cuts: [], texts: [""] };
  if (base.cuts.includes(hhmm)) {
    return { ok: false, message: `${hhmm} 和已有分割点重合` };
  }
  if (base.cuts.length >= 48) return { ok: false, message: "放不下更多分割点" };
  const hit = classifyClock(bounds, hhmm, "fixed");
  if (!(hit instanceof Date)) return rejectClock(hit, hhmm);
  return { ok: true, nodes: placeBoundary(base, bounds, hhmm, "", "fixed") };
}

export function addOpenCut(
  nodes: CoexistenceNodes | undefined,
  startedAt: Date,
  now: Date,
): NodeEdit {
  const startMinute = new Date(startedAt);
  startMinute.setSeconds(0, 0);
  const nowMinute = new Date(now);
  nowMinute.setSeconds(0, 0);
  if (nowMinute.getTime() <= startMinute.getTime()) {
    return { ok: false, message: `${clockOf(nowMinute)} 落在开始上` };
  }
  const hhmm = clockOf(now);
  const base = normalizeCoexistenceNodes(nodes) ?? { cuts: [], texts: [""] };
  if (base.cuts.includes(hhmm)) return { ok: false, message: "这一分钟已经有分割点" };
  const bounds = { startAt: startedAt, endAt: nowMinute };
  const hit = classifyClock(bounds, hhmm, "open");
  if (hit === "many") return { ok: false, message: `${hhmm} 对上了不止一个时刻` };
  if (!(hit instanceof Date)) return { ok: false, message: `${hhmm} 落在开始上` };
  return { ok: true, nodes: placeBoundary(base, bounds, hhmm, "", "open") };
}

export function suggestCutTime(range: NodeRange, nodes?: CoexistenceNodes) {
  const bounds = boundsOf(range);
  if (!bounds) return null;
  const resolved: Date[] = [];
  for (const cut of normalizeCoexistenceNodes(nodes)?.cuts ?? []) {
    const hit = classifyClock(bounds, cut, "fixed");
    if (hit instanceof Date) resolved.push(hit);
  }
  resolved.sort((a, b) => a.getTime() - b.getTime());
  const points = [bounds.startAt, ...resolved, bounds.endAt];
  let best: { start: Date; end: Date } | null = null;
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    const gap = end.getTime() - start.getTime();
    if (gap < 2 * 60_000) continue;
    if (!best || gap > best.end.getTime() - best.start.getTime()) best = { start, end };
  }
  if (!best) return null;
  const halfway = Math.floor((best.end.getTime() - best.start.getTime()) / 60_000 / 2);
  const at = new Date(best.start.getTime() + Math.max(1, halfway) * 60_000);
  if (at.getTime() >= best.end.getTime()) return null;
  const hhmm = clockOf(at);
  const existing = new Set(normalizeCoexistenceNodes(nodes)?.cuts ?? []);
  if (existing.has(hhmm)) return null;
  return hhmm;
}

export function addSuggestedCut(nodes: CoexistenceNodes | undefined, range: NodeRange): NodeEdit {
  const hhmm = suggestCutTime(range, nodes);
  if (!hhmm) return { ok: false, message: "没有空档" };
  return addCut(nodes, range, hhmm);
}

export function moveCut(
  nodes: CoexistenceNodes,
  range: NodeRange,
  index: number,
  hhmm: string,
): NodeEdit {
  const bounds = boundsOf(range);
  if (!bounds) return { ok: false, message: "这段时间不成立" };
  if (!TIME_RE.test(hhmm)) return { ok: false, message: "时间格式应为 HH:mm" };
  if (index < 0 || index >= nodes.cuts.length) {
    return { ok: false, message: "没有这个分割点" };
  }
  if (nodes.cuts.some((cut, cursor) => cursor !== index && cut === hhmm)) {
    return { ok: false, message: `${hhmm} 和已有分割点重合` };
  }
  const hit = classifyClock(bounds, hhmm, "fixed");
  if (!(hit instanceof Date)) return rejectClock(hit, hhmm);
  const following = nodes.texts[index + 1] ?? "";
  const rest: CoexistenceNodes = {
    cuts: nodes.cuts.filter((_, cursor) => cursor !== index),
    texts: padTexts(
      [...nodes.texts.slice(0, index + 1), ...nodes.texts.slice(index + 2)],
      nodes.cuts.length,
    ),
  };
  return { ok: true, nodes: placeBoundary(rest, bounds, hhmm, following, "fixed") };
}

/** 把分割点拖到时间轴上的某一刻，再收进左右空档里最近的一分钟。 */
export function dragCutTo(
  nodes: CoexistenceNodes,
  range: NodeRange,
  index: number,
  targetMs: number,
): NodeEdit {
  const viewed = assessNodes(range, nodes);
  if (!viewed.ok) return { ok: false, message: viewed.message ?? "分割点不在这段时间里" };
  const left = viewed.segments[index];
  const right = viewed.segments[index + 1];
  if (!left || !right || !Number.isFinite(targetMs)) {
    return { ok: false, message: "没有这个分割点" };
  }
  const min = left.startMs + 60_000;
  const max = right.endMs - 60_000;
  if (min > max) return { ok: false, message: "没有空档" };
  const rounded = Math.round(targetMs / 60_000) * 60_000;
  const clamped = Math.min(max, Math.max(min, rounded));
  const hhmm = clockOf(new Date(clamped));
  if (nodes.cuts[index] === hhmm) return { ok: true, nodes };
  return moveCut(nodes, range, index, hhmm);
}

export function removeCut(nodes: CoexistenceNodes, index: number) {
  if (index < 0 || index >= nodes.cuts.length) return normalizeCoexistenceNodes(nodes);
  const merged = joinNodeText(nodes.texts[index] ?? "", nodes.texts[index + 1] ?? "");
  return normalizeCoexistenceNodes({
    cuts: nodes.cuts.filter((_, cursor) => cursor !== index),
    texts: [...nodes.texts.slice(0, index), merged, ...nodes.texts.slice(index + 2)],
  });
}

export function setSegmentText(
  nodes: CoexistenceNodes | undefined,
  index: number,
  text: string,
) {
  const base = normalizeCoexistenceNodes(nodes) ?? { cuts: [], texts: [""] };
  const texts = padTexts(base.texts, base.cuts.length + 1);
  if (index < 0 || index >= texts.length) return normalizeCoexistenceNodes(base);
  texts[index] = text.slice(0, 80);
  return normalizeCoexistenceNodes({ cuts: base.cuts, texts });
}

const SEGMENT_RAMP = ["#f6c3d3", "#ee7ea1", "#e2447a"];

export function segmentColor(index: number, count: number) {
  if (count <= 1) return SEGMENT_RAMP[2];
  if (count === 2) return SEGMENT_RAMP[index === 0 ? 0 : 2];
  if (count === 3) return SEGMENT_RAMP[index] ?? SEGMENT_RAMP[2];
  const amount = index / (count - 1);
  const from = [0xf6, 0xc3, 0xd3];
  const to = [0xe2, 0x44, 0x7a];
  const mixed = from.map((channel, cursor) =>
    Math.round(channel + (to[cursor] - channel) * amount),
  );
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

export type LiveNodes = {
  ok: boolean;
  message: string | null;
  startLabel: string;
  segments: NodeSegment[];
  cuts: AssessedCut[];
};

/** 进行中的轴以「现在」为尽头。当前这一分钟上的截断点留在末尾，不并进上一段。 */
export function describeLive(startedAt: Date, now: Date, nodes?: CoexistenceNodes): LiveNodes {
  const startMinute = new Date(startedAt);
  startMinute.setSeconds(0, 0);
  const nowMinute = new Date(now);
  nowMinute.setSeconds(0, 0);
  const openEnd = new Date(Math.max(nowMinute.getTime(), startMinute.getTime()) + 60_000);
  const endDate = formatDay(openEnd);
  const startDate = formatDay(startMinute);
  const assessed = assessNodes(
    {
      date: startDate,
      start: clockOf(startMinute),
      end: clockOf(openEnd),
      ...(endDate === startDate ? {} : { endDate }),
    },
    nodes,
  );
  if (!assessed.ok) {
    return {
      ok: false,
      message: assessed.message,
      startLabel: clockOf(startMinute),
      segments: [],
      cuts: assessed.cuts,
    };
  }
  const spanEnd = Math.max(now.getTime(), startMinute.getTime() + 1000);
  const segments = assessed.segments.map((segment, index) => {
    if (index !== assessed.segments.length - 1) return segment;
    return {
      ...segment,
      end: clockOf(new Date(spanEnd)),
      endMs: spanEnd,
      minutes: Math.max(0, Math.round((spanEnd - segment.startMs) / 60_000)),
    };
  });
  if (segments.length > 0) segments[0] = { ...segments[0], startMs: startMinute.getTime() };
  return {
    ok: true,
    message: null,
    startLabel: clockOf(startMinute),
    segments,
    cuts: assessed.cuts,
  };
}

export function formatNodeMinutes(minutes: number) {
  const span = Math.max(0, minutes);
  if (span < 60) return `${span} 分钟`;
  const hours = Math.floor(span / 60);
  const rest = span % 60;
  if (rest === 0) return `${hours} 小时`;
  return `${hours} 小时 ${rest} 分钟`;
}
