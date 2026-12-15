import { parseDateKey, type ScheduleItem } from "@/lib/config";
import {
  assessNodes,
  formatAxisClock,
  normalizeCoexistenceNodes,
  segmentColor,
} from "@/lib/coexistence-nodes";

export type WeekNodeSlice = {
  key: string;
  top: number;
  height: number;
  color: string;
  light: boolean;
  name: string;
  rangeLabel: string;
};

/** 这一列里，带分割点的共处要画成上下相接的色块。没有节点则返回空。 */
export function weekNodeSlices(input: {
  item: ScheduleItem;
  dateKey: string;
  gridStartHour: number;
  startMin: number;
  endMin: number;
}): WeekNodeSlice[] | null {
  const nodes = normalizeCoexistenceNodes(input.item.coexistenceNodes);
  if (!nodes || nodes.cuts.length === 0 || !input.item.date) return null;
  const assessed = assessNodes(
    {
      date: input.item.date,
      start: input.item.start,
      end: input.item.end,
      ...(input.item.endDate && input.item.endDate !== input.item.date
        ? { endDate: input.item.endDate }
        : {}),
    },
    nodes,
  );
  if (!assessed.ok || assessed.segments.length < 2) return null;
  const columnStart = parseDateKey(input.dateKey);
  columnStart.setHours(input.gridStartHour, 0, 0, 0);
  const sliceStart = columnStart.getTime() + input.startMin * 60_000;
  const sliceEnd = columnStart.getTime() + input.endMin * 60_000;
  const span = sliceEnd - sliceStart;
  if (!(span > 0)) return null;
  const slices: WeekNodeSlice[] = [];
  const home = input.item.date || input.dateKey;
  assessed.segments.forEach((segment, index) => {
    const from = Math.max(segment.startMs, sliceStart);
    const to = Math.min(segment.endMs, sliceEnd);
    if (to - from < 500) return;
    slices.push({
      key: `${segment.startMs}-${segment.endMs}`,
      top: ((from - sliceStart) / span) * 100,
      height: ((to - from) / span) * 100,
      color: segmentColor(index, assessed.segments.length),
      light: index === assessed.segments.length - 1,
      name: segment.text.trim(),
      rangeLabel: `${formatAxisClock(segment.startMs, home)}–${formatAxisClock(segment.endMs, home)}`,
    });
  });
  return slices.length > 0 ? slices : null;
}

export function weekNodeLabel(slices: WeekNodeSlice[]) {
  return slices
    .map((slice) => [slice.name, slice.rangeLabel].filter(Boolean).join(" "))
    .join("，");
}

export function weekNodeNames(slices: WeekNodeSlice[]) {
  const names = slices.map((slice) => slice.name).filter(Boolean);
  return names.length > 0 ? names.join("、") : weekNodeLabel(slices);
}
