import { DEFAULT_PARTNER_COLOR, DEFAULT_SELF_COLOR, shiftDateKey, type ScheduleItem } from "@/lib/config";
import { ensureHolidayData } from "@/lib/holidays";
import {
  applyTombstones,
  flipOwnerForLocal,
  mergeItemsLww,
  mergeTombstones,
  type PersonSlice,
} from "@/lib/sync/couple";
import {
  buildWeeklyStory,
  formatWeekRange,
  previewWeek,
  weekBlurb,
  zonedTime,
  type WeeklyStory,
} from "@/lib/weekly-report";
import { emptyWeeklyReportState } from "@/lib/weekly-report-state";

export type WeeklyReportCast = {
  selfName: string;
  partnerName: string;
  selfColor: string;
  partnerColor: string;
};

const HEX = /^#[0-9A-Fa-f]{6}$/;

function colorOr(value: string, fallback: string) {
  return HEX.test(value) ? value : fallback;
}

function isReviewMonday(weekId: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekId)) return false;
  const nextMonday = shiftDateKey(weekId, 7);
  return previewWeek(zonedTime(nextMonday, "00:00")).id === weekId;
}

export async function storyFromMemberSlices(args: {
  slices: { memberId: string; slice: PersonSlice }[];
  weekId: string;
  now: Date;
  previousTemplateIds?: Record<string, string>;
}): Promise<
  | { ok: true; story: WeeklyStory; cast: WeeklyReportCast; range: string; blurb: string }
  | { ok: false; error: "missing_slice" | "bad_week" | "future_week" }
> {
  if (!isReviewMonday(args.weekId)) return { ok: false, error: "bad_week" };
  if (args.weekId > previewWeek(args.now).id) return { ok: false, error: "future_week" };
  if (args.slices.length < 2) return { ok: false, error: "missing_slice" };
  await ensureHolidayData();
  const [self, partner] = [...args.slices].sort((a, b) => a.memberId.localeCompare(b.memberId));
  const selfItems = (self.slice.items ?? []).map((it) => ({
    ...it,
    owner: it.owner ?? "self",
  }));
  const partnerItems: ScheduleItem[] = (partner.slice.items ?? []).map((it) => ({
    ...it,
    owner: flipOwnerForLocal(it.owner),
    ownerId: it.ownerId || partner.memberId,
  }));
  const items = applyTombstones(
    mergeItemsLww(selfItems, partnerItems),
    mergeTombstones(self.slice.deletedItems, partner.slice.deletedItems),
  );
  const span = { id: args.weekId, start: args.weekId, end: shiftDateKey(args.weekId, 6) };
  const state = emptyWeeklyReportState();
  state.templateIds = { ...(args.previousTemplateIds ?? {}) };
  const story = buildWeeklyStory(items, span, {}, state, 7);
  const cast: WeeklyReportCast = {
    selfName: self.slice.selfName.trim() || "我",
    partnerName: partner.slice.selfName.trim() || "对方",
    selfColor: colorOr(self.slice.selfColor, DEFAULT_SELF_COLOR),
    partnerColor: colorOr(partner.slice.selfColor, DEFAULT_PARTNER_COLOR),
  };
  return {
    ok: true,
    story,
    cast,
    range: formatWeekRange(span),
    blurb: weekBlurb(story.facts),
  };
}
