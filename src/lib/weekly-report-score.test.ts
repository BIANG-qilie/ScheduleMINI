import { describe, expect, it } from "vitest";
import type { WeekFacts } from "@/lib/weekly-report";
import { composeWeeklyScore } from "@/lib/weekly-report-score";

function facts(patch: Partial<WeekFacts> = {}): WeekFacts {
  const base: WeekFacts = {
    span: { id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" },
    selfMinutes: 180,
    partnerMinutes: 120,
    sharedMinutes: 90,
    totalMinutes: 390,
    sharedByTag: { call: 60, game: 20, work: 10 },
    blocks: [
      {
        date: "2026-12-01",
        start: "20:00",
        end: "21:30",
        title: "晚饭",
        tag: "life",
        minutes: 90,
        overnight: false,
      },
    ],
  };
  return {
    ...base,
    ...patch,
    span: { ...base.span, ...patch.span },
    sharedByTag: { ...base.sharedByTag, ...patch.sharedByTag },
  };
}

describe("周报配乐", () => {
  it("同一份定稿每次生成同一首", () => {
    const week = facts();
    expect(composeWeeklyScore(week)).toEqual(composeWeeklyScore(facts()));
    expect(composeWeeklyScore(week).melody.length).toBe(32);
    expect(composeWeeklyScore(week).bass.length).toBe(32);
    expect(composeWeeklyScore(week).chords).toHaveLength(4);
  });

  it("不同的周在速度、调式或旋律上分开", () => {
    const quiet = composeWeeklyScore(
      facts({
        selfMinutes: 0,
        partnerMinutes: 0,
        sharedMinutes: 0,
        totalMinutes: 0,
        sharedByTag: { call: 0, game: 0, work: 0 },
        blocks: [],
      }),
    );
    const callWeek = composeWeeklyScore(facts());
    const gameWeek = composeWeeklyScore(
      facts({
        sharedMinutes: 80,
        sharedByTag: { call: 10, game: 60, work: 10 },
      }),
    );
    const workWeek = composeWeeklyScore(
      facts({
        sharedMinutes: 80,
        sharedByTag: { call: 10, game: 10, work: 60 },
      }),
    );
    const busy = composeWeeklyScore(
      facts({
        selfMinutes: 2000,
        partnerMinutes: 2000,
        sharedMinutes: 400,
        totalMinutes: 4400,
      }),
    );
    const otherDates = composeWeeklyScore(
      facts({
        span: { id: "2026-12-07", start: "2026-12-07", end: "2026-12-13" },
        blocks: [
          {
            date: "2026-12-09",
            start: "09:00",
            end: "11:00",
            title: "一起改作业",
            tag: "work",
            minutes: 120,
            overnight: false,
          },
        ],
      }),
    );
    expect(quiet.tempo).toBeLessThan(busy.tempo);
    expect(quiet.mode).toBe("ionian");
    expect(callWeek.mode).toBe("dorian");
    expect(gameWeek.mode).toBe("mixolydian");
    expect(workWeek.mode).toBe("aeolian");
    expect(callWeek.melody).not.toEqual(otherDates.melody);
    expect(callWeek.tempo).not.toBe(otherDates.tempo);
    const modes = new Set([quiet.mode, callWeek.mode, gameWeek.mode, workWeek.mode]);
    expect(modes.size).toBeGreaterThan(1);
  });

  it("共同标签打平就不用某一种标签的调式", () => {
    const tied = composeWeeklyScore(
      facts({
        sharedByTag: { call: 40, game: 40, work: 0 },
      }),
    );
    expect(tied.mode).toBe("ionian");
  });
});
