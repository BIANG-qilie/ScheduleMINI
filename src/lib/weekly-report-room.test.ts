import { beforeAll, describe, expect, it } from "vitest";
import type { ScheduleItem } from "@/lib/config";
import { ensureHolidayData } from "@/lib/holidays";
import { buildWeeklyStory, previewWeek, zonedTime } from "@/lib/weekly-report";
import { emptyWeeklyReportState } from "@/lib/weekly-report-state";
import type { PersonSlice } from "@/lib/sync/couple";
import { storyFromMemberSlices } from "@/lib/weekly-report-room";

beforeAll(async () => {
  await ensureHolidayData();
});

function item(partial: Partial<ScheduleItem> & Pick<ScheduleItem, "id" | "title" | "owner">): ScheduleItem {
  return {
    start: "09:00",
    end: "12:00",
    weekdays: [1],
    enabled: true,
    recurrence: "weekly",
    tag: "life",
    skippedDates: [],
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...partial,
  } as ScheduleItem;
}

function slice(items: ScheduleItem[], selfName: string, selfColor: string): PersonSlice {
  return { items, selfName, selfColor, doc: "shared-v2", deletedItems: {} };
}

const now = zonedTime("2026-12-08", "10:00");
const weekId = "2026-11-30";

describe("房间周报定稿", () => {
  it("成员 id 较小的一方是我，句子与直接调用 buildWeeklyStory 相同", async () => {
    const mine = item({ id: "a", title: "我的课", owner: "self" });
    const theirs = item({ id: "b", title: "对方的课", owner: "self", start: "14:00", end: "16:00" });
    const result = await storyFromMemberSlices({
      now,
      weekId,
      slices: [
        { memberId: "m-b", slice: slice([theirs], "乙", "#a21caf") },
        { memberId: "m-a", slice: slice([mine], "甲", "#0f766e") },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cast).toEqual({
      selfName: "甲",
      partnerName: "乙",
      selfColor: "#0f766e",
      partnerColor: "#a21caf",
    });
    expect(result.range).toBe("11月30日–12月6日");
    const direct = buildWeeklyStory(
      [mine, { ...theirs, owner: "partner" }],
      { id: weekId, start: weekId, end: "2026-12-06" },
      {},
      emptyWeeklyReportState(),
      7,
    );
    expect(result.story.pages).toEqual(direct.pages);
    expect(result.story.facts).toEqual(direct.facts);
    expect(result.blurb.length).toBeGreaterThan(0);
  });

  it("只有一份切片、未来周、非周一分别拒绝", async () => {
    const only = await storyFromMemberSlices({
      now,
      weekId,
      slices: [{ memberId: "m-a", slice: slice([], "甲", "#0f766e") }],
    });
    expect(only).toEqual({ ok: false, error: "missing_slice" });
    const future = previewWeek(now).id;
    const later = await storyFromMemberSlices({
      now,
      weekId: "2026-12-07",
      slices: [
        { memberId: "m-a", slice: slice([], "甲", "#0f766e") },
        { memberId: "m-b", slice: slice([], "乙", "#a21caf") },
      ],
    });
    expect(later).toEqual({ ok: false, error: "future_week" });
    expect(future < "2026-12-07").toBe(true);
    const bad = await storyFromMemberSlices({
      now,
      weekId: "2026-12-01",
      slices: [
        { memberId: "m-a", slice: slice([], "甲", "#0f766e") },
        { memberId: "m-b", slice: slice([], "乙", "#a21caf") },
      ],
    });
    expect(bad).toEqual({ ok: false, error: "bad_week" });
  });

  it("上一份 templateIds 会推进 pickLine", async () => {
    const slices = [
      { memberId: "m-a", slice: slice([], "甲", "#0f766e") },
      { memberId: "m-b", slice: slice([], "乙", "#a21caf") },
    ];
    const first = await storyFromMemberSlices({ now, weekId, slices });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = await storyFromMemberSlices({
      now,
      weekId,
      previousTemplateIds: first.story.templateIds,
      slices,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.story.templateIds).not.toEqual(first.story.templateIds);
  });
});
