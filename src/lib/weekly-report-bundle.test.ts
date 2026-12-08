import { beforeAll, describe, expect, it } from "vitest";
import { ensureHolidayData } from "@/lib/holidays";
import type { PersonSlice } from "@/lib/sync/couple";
import { storyFromMemberSlices } from "@/lib/weekly-report-room";
import { zonedTime } from "@/lib/weekly-report";

beforeAll(async () => {
  await ensureHolidayData();
});

describe("中继生成包", () => {
  it("与客户端 storyFromMemberSlices 同一份故事", async () => {
    const bundle = await import("../../sync-relay/weekly-story-bundle.mjs");
    const slices = [
      {
        memberId: "m-a",
        slice: { items: [], selfName: "甲", selfColor: "#0f766e", doc: "shared-v2", deletedItems: {} } as PersonSlice,
      },
      {
        memberId: "m-b",
        slice: { items: [], selfName: "乙", selfColor: "#a21caf", doc: "shared-v2", deletedItems: {} } as PersonSlice,
      },
    ];
    const now = zonedTime("2026-12-08", "10:00");
    const fromClient = await storyFromMemberSlices({ slices, weekId: "2026-11-30", now });
    const fromBundle = await bundle.storyFromMemberSlices({ slices, weekId: "2026-11-30", now });
    expect(fromBundle).toEqual(fromClient);
    expect(typeof bundle.encryptPayload).toBe("function");
    expect(typeof bundle.decryptPayload).toBe("function");
    expect(bundle.normalizeInviteCode("ab-12")).toBe("AB12");
  });
});
