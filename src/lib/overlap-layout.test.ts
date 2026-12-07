import { describe, expect, it } from "vitest";
import {
  DAY_MIN_CARD_PX,
  WEEK_MIN_CARD_PX,
  applySoloWash,
  columnCycleRanges,
  overlapPreviewWindow,
  computeOverlapLayout,
  isOverlapBand,
  itemSpanMinutes,
  resolveOnceSpan,
} from "@/lib/config";

describe("isOverlapBand", () => {
  it("washes past the capsule limit and keeps short calls on real duration", () => {
    expect(isOverlapBand({ startMin: 0, endMin: 30, tag: "call" })).toBe(false);
    expect(isOverlapBand({ startMin: 0, endMin: 90, tag: "call" })).toBe(true);
    expect(
      isOverlapBand({
        startMin: 0,
        endMin: 40,
        durationMin: 40,
        tag: "commute",
      }),
    ).toBe(false);
    expect(isOverlapBand({ startMin: 0, endMin: 30, tag: "life" })).toBe(false);
    expect(isOverlapBand({ startMin: 0, endMin: 120, tag: "work" })).toBe(false);
    expect(isOverlapBand({ startMin: 0, endMin: 121, tag: "work" })).toBe(true);
    expect(isOverlapBand({ startMin: 0, endMin: 61, tag: "life" })).toBe(true);
    expect(
      isOverlapBand({ startMin: 0, endMin: 90, durationMin: 5 * 60, tag: "life" }),
    ).toBe(true);
  });

  it("counts overnight and stored duration toward the 4 hour rule", () => {
    expect(itemSpanMinutes({ start: "09:00", end: "13:00" })).toBe(240);
    expect(itemSpanMinutes({ start: "22:00", end: "06:00" })).toBe(8 * 60);
    expect(
      itemSpanMinutes({
        start: "13:40",
        end: "20:00",
        durationMinutes: 3260,
      }),
    ).toBe(3260);
  });
});

describe("computeOverlapLayout bands", () => {
  it("keeps a long background item out of the columns", () => {
    const layout = computeOverlapLayout([
      { id: "call", start: 0, end: 600, band: true },
      { id: "meet", start: 120, end: 180 },
      { id: "science", start: 150, end: 210 },
    ]);
    expect(layout.bands).toEqual(["call"]);
    expect(layout.cards.has("call")).toBe(false);
    expect(layout.cards.get("meet")).toEqual({
      column: 0,
      span: 1,
      columnCount: 2,
    });
    expect(layout.cards.get("science")).toEqual({
      column: 1,
      span: 1,
      columnCount: 2,
    });
    expect(layout.pills).toEqual([]);
  });
});

describe("computeOverlapLayout expand-right", () => {
  it("stretches a card into free columns on its right", () => {
    const layout = computeOverlapLayout([
      { id: "a", start: 0, end: 180 },
      { id: "d", start: 10, end: 40 },
      { id: "b", start: 10, end: 70 },
      { id: "c", start: 120, end: 180 },
    ]);
    expect(layout.cards.get("a")).toEqual({ column: 0, span: 1, columnCount: 3 });
    expect(layout.cards.get("b")).toEqual({ column: 1, span: 1, columnCount: 3 });
    expect(layout.cards.get("d")).toEqual({ column: 2, span: 1, columnCount: 3 });
    expect(layout.cards.get("c")).toEqual({ column: 1, span: 2, columnCount: 3 });
  });
});

describe("computeOverlapLayout +N", () => {
  const afternoon = [
    { id: "math", start: 15 * 60, end: 16 * 60 + 10 },
    { id: "piano", start: 15 * 60 + 5, end: 16 * 60 },
    { id: "meet", start: 15 * 60 + 10, end: 16 * 60 + 20 },
    { id: "science", start: 15 * 60 + 20, end: 16 * 60 + 40 },
  ];

  it("shows the first k-1 cards and a +N pill on a narrow week column", () => {
    expect(WEEK_MIN_CARD_PX).toBe(84);
    const layout = computeOverlapLayout(afternoon, {
      laneWidth: WEEK_MIN_CARD_PX * 3,
      minCardWidth: WEEK_MIN_CARD_PX,
    });
    expect([...layout.cards.keys()]).toEqual(["math", "piano"]);
    expect(layout.cards.get("math")).toMatchObject({
      column: 0,
      span: 1,
      columnCount: 2,
    });
    expect(layout.cards.get("piano")).toMatchObject({
      column: 1,
      span: 1,
      columnCount: 2,
    });
    expect(layout.pills).toHaveLength(1);
    expect(layout.pills[0]?.hiddenIds).toEqual(["meet", "science"]);
    expect(layout.hiddenIds).toEqual(["meet", "science"]);
  });

  it("overflows a week cell that used to fit four 64px columns", () => {
    const layout = computeOverlapLayout(afternoon, {
      laneWidth: 64 * 4,
      minCardWidth: WEEK_MIN_CARD_PX,
    });
    expect(layout.pills).toHaveLength(1);
    for (const slot of layout.cards.values()) {
      expect(slot.columnCount).toBeLessThanOrEqual(2);
    }
  });

  it("keeps a readable card on the phone and folds the rest into +N", () => {
    expect(DAY_MIN_CARD_PX).toBe(120);
    const layout = computeOverlapLayout(afternoon, {
      laneWidth: 311,
      minCardWidth: DAY_MIN_CARD_PX,
    });
    expect([...layout.cards.keys()]).toEqual(["math"]);
    expect(layout.cards.get("math")).toMatchObject({
      column: 0,
      span: 1,
      columnCount: 1,
    });
    expect(layout.pills[0]?.hiddenIds).toEqual(["piano", "meet", "science"]);
  });

  it("keeps every card when the phone column is wide enough", () => {
    const layout = computeOverlapLayout(afternoon, {
      laneWidth: 520,
      minCardWidth: DAY_MIN_CARD_PX,
    });
    expect(layout.pills).toEqual([]);
    expect(layout.cards.size).toBe(4);
  });

  it("folds one time slot into a single badge", () => {
    const layout = computeOverlapLayout(
      [
        { id: "dinner", start: 17 * 60 + 30, end: 20 * 60 },
        { id: "grocery", start: 18 * 60, end: 18 * 60 + 30 },
        { id: "snack", start: 18 * 60, end: 18 * 60 + 20 },
        { id: "dishes", start: 19 * 60, end: 19 * 60 + 40 },
      ],
      { laneWidth: 311, minCardWidth: DAY_MIN_CARD_PX },
    );
    expect([...layout.cards.keys()]).toEqual(["dinner"]);
    expect(layout.pills).toHaveLength(1);
    expect(layout.pills[0]?.hiddenIds).toEqual(["grocery", "snack", "dishes"]);
  });

  it("keeps one full-width card plus +N when only one minimum slot fits", () => {
    const layout = computeOverlapLayout(
      [
        { id: "b", start: 0, end: 60 },
        { id: "a", start: 0, end: 60 },
      ],
      { laneWidth: WEEK_MIN_CARD_PX, minCardWidth: WEEK_MIN_CARD_PX },
    );
    expect([...layout.cards.keys()]).toEqual(["a"]);
    expect(layout.cards.get("a")).toEqual({
      column: 0,
      span: 1,
      columnCount: 1,
    });
    expect(layout.pills).toHaveLength(1);
    expect(layout.pills[0]?.hiddenIds).toEqual(["b"]);
    expect(layout.cards.size).toBeGreaterThan(0);
  });
});

describe("overnight column", () => {
  const night = {
    id: "night",
    start: "22:00",
    end: "06:00",
    title: "值夜",
    weekdays: [1],
    enabled: true,
    recurrence: "weekly" as const,
    tag: "rest" as const,
    skippedDates: [] as string[],
  };

  it("keeps 22:00–06:00 on the start day and paints it as a band", () => {
    expect(columnCycleRanges(night, "2026-09-21")).toEqual([
      { startMin: 15 * 60, endMin: 17 * 60, overnight: true },
      { startMin: 17 * 60, endMin: 23 * 60, overnight: true },
    ]);
    expect(columnCycleRanges(night, "2026-09-22")).toEqual([]);

    const ranges = columnCycleRanges(night, "2026-09-21");
    const layout = computeOverlapLayout([
      ...ranges.map((range) => ({
        id: `night@${range.startMin}`,
        start: range.startMin,
        end: range.endMin,
        band: isOverlapBand({
          startMin: range.startMin,
          endMin: range.endMin,
          durationMin: itemSpanMinutes(night),
          tag: night.tag,
        }),
      })),
      { id: "late", start: 16 * 60, end: 16 * 60 + 30 },
    ]);
    expect(layout.bands).toEqual(["night@900", "night@1020"]);
    expect(layout.cards.get("late")).toEqual({
      column: 0,
      span: 1,
      columnCount: 1,
    });
  });
});

describe("16日 13:40 → 18日 20:00", () => {
  it("stays visible on each day as a band and does not take a column", () => {
    const span = resolveOnceSpan({
      date: "2026-10-16",
      start: "13:40",
      endDate: "2026-10-18",
      end: "20:00",
    });
    expect(span.ok).toBe(true);
    if (!span.ok) return;
    const item = {
      id: "meet",
      start: span.start,
      end: span.end,
      title: "相处",
      weekdays: [] as number[],
      enabled: true,
      recurrence: "once" as const,
      date: span.date,
      endDate: span.endDate,
      durationMinutes: span.durationMinutes,
      tag: "life" as const,
      skippedDates: [] as string[],
    };
    expect(columnCycleRanges(item, "2026-10-16")).toEqual([
      { startMin: 6 * 60 + 40, endMin: 24 * 60, overnight: true },
    ]);
    expect(columnCycleRanges(item, "2026-10-17")).toEqual([
      { startMin: 0, endMin: 24 * 60, overnight: true },
    ]);
    expect(columnCycleRanges(item, "2026-10-18")).toEqual([
      { startMin: 0, endMin: 13 * 60, overnight: false },
    ]);
    expect(columnCycleRanges(item, "2026-10-15")).toEqual([]);
    expect(columnCycleRanges(item, "2026-10-19")).toEqual([]);

    for (const dateKey of ["2026-10-16", "2026-10-17", "2026-10-18"]) {
      const range = columnCycleRanges(item, dateKey)[0];
      expect(range).toBeDefined();
      if (!range) continue;
      expect(
        isOverlapBand({
          startMin: range.startMin,
          endMin: range.endMin,
          durationMin: item.durationMinutes,
          tag: item.tag,
        }),
      ).toBe(true);
    }

    const day17 = columnCycleRanges(item, "2026-10-17")[0];
    const layout = computeOverlapLayout([
      {
        id: "span@17",
        start: day17.startMin,
        end: day17.endMin,
        band: true,
      },
      { id: "class", start: 8 * 60, end: 9 * 60 },
    ]);
    expect(layout.bands).toEqual(["span@17"]);
    expect(layout.cards.has("span@17")).toBe(false);
    expect(layout.cards.get("class")).toEqual({
      column: 0,
      span: 1,
      columnCount: 1,
    });
  });
});

function at(hour: number, minute: number) {
  return hour * 60 + minute;
}

describe("solo wash", () => {
  it("does not wash two events with the same start and end", () => {
    const same = applySoloWash([
      {
        id: "tian",
        start: at(15, 12),
        end: at(17, 30),
        band: true,
        owner: "self",
      },
      {
        id: "cursor",
        start: at(15, 12),
        end: at(17, 30),
        band: true,
        owner: "self",
      },
    ]);
    expect(same.map((block) => block.band)).toEqual([false, false]);
    const layout = computeOverlapLayout(same);
    expect(layout.bands).toEqual([]);
    expect(layout.cards.get("cursor")?.column).not.toBe(layout.cards.get("tian")?.column);
    expect(layout.cards.get("cursor")?.columnCount).toBe(2);
  });

  it("does not wash a long event that overlaps another card", () => {
    expect(
      isOverlapBand({ startMin: at(15, 12), endMin: at(17, 30), tag: "life" }),
    ).toBe(true);
    const blocks = applySoloWash([
      {
        id: "meet",
        start: at(15, 12),
        end: at(17, 30),
        band: true,
        owner: "self",
      },
      { id: "sci2", start: at(15, 20), end: at(16, 0), band: false, owner: "partner" },
    ]);
    expect(blocks.find((block) => block.id === "meet")?.band).toBe(false);
    const layout = computeOverlapLayout(blocks);
    expect(layout.bands).toEqual([]);
    expect(layout.cards.has("meet")).toBe(true);
    expect(layout.cards.has("sci2")).toBe(true);
    expect(layout.cards.get("meet")?.column).not.toBe(layout.cards.get("sci2")?.column);
  });

  it("washes a long event that has its range to itself", () => {
    expect(isOverlapBand({ startMin: at(8, 0), endMin: at(12, 0), tag: "life" })).toBe(
      true,
    );
    const blocks = applySoloWash([
      { id: "read", start: at(8, 0), end: at(12, 0), band: true, owner: "self" },
      { id: "later", start: at(13, 0), end: at(14, 0), band: false, owner: "self" },
    ]);
    expect(blocks.find((block) => block.id === "read")?.band).toBe(true);
    const layout = computeOverlapLayout(blocks);
    expect(layout.bands).toEqual(["read"]);
    expect(layout.cards.has("read")).toBe(false);
    expect(layout.cards.has("later")).toBe(true);
  });

  it("keeps a wash that only touches the next card", () => {
    const blocks = applySoloWash([
      { id: "long", start: 0, end: 240, band: true },
      { id: "next", start: 240, end: 300, band: false },
    ]);
    expect(blocks.find((block) => block.id === "long")?.band).toBe(true);
  });
});

describe("cluster order", () => {
  it("puts the longer event on the left when starts match", () => {
    const layout = computeOverlapLayout([
      { id: "short", start: 10, end: 40 },
      { id: "long", start: 10, end: 80 },
    ]);
    expect(layout.cards.get("long")).toMatchObject({ column: 0 });
    expect(layout.cards.get("short")).toMatchObject({ column: 1 });
  });

  it("keeps self visible when start and duration match", () => {
    const layout = computeOverlapLayout(
      [
        { id: "partner-b", start: 0, end: 90, owner: "partner" },
        { id: "self", start: 0, end: 90, owner: "self" },
        { id: "partner-a", start: 0, end: 90, owner: "partner" },
      ],
      { laneWidth: WEEK_MIN_CARD_PX * 2, minCardWidth: WEEK_MIN_CARD_PX },
    );
    expect([...layout.cards.keys()]).toEqual(["self"]);
    expect(layout.pills[0]?.hiddenIds).toEqual(["partner-a", "partner-b"]);
    expect(layout.cards.get("self")?.columnCount).toBe(1);
  });
});

describe("2026-12-07 afternoon", () => {
  const afternoon = [
    {
      id: "sci5",
      start: at(14, 20),
      end: at(15, 0),
      tag: "work" as const,
      owner: "partner" as const,
    },
    {
      id: "leet",
      start: at(14, 40),
      end: at(15, 37),
      tag: "life" as const,
      owner: "self" as const,
    },
    {
      id: "tian",
      start: at(15, 12),
      end: at(17, 30),
      tag: "life" as const,
      owner: "self" as const,
    },
    {
      id: "cursor",
      start: at(15, 12),
      end: at(17, 30),
      tag: "life" as const,
      owner: "self" as const,
    },
    {
      id: "sci2",
      start: at(15, 20),
      end: at(16, 0),
      tag: "work" as const,
      owner: "partner" as const,
    },
  ];

  function laidOut(laneWidth?: number) {
    const blocks = applySoloWash(
      afternoon.map((item) => ({
        id: item.id,
        start: item.start,
        end: item.end,
        owner: item.owner,
        band: isOverlapBand({
          startMin: item.start,
          endMin: item.end,
          tag: item.tag,
        }),
      })),
    );
    return computeOverlapLayout(
      blocks,
      laneWidth == null
        ? undefined
        : { laneWidth, minCardWidth: WEEK_MIN_CARD_PX },
    );
  }

  it("places the class and LeetCode side by side, and the two meetings as capsules", () => {
    const layout = laidOut();
    expect(layout.bands).toEqual([]);
    expect(layout.pills).toEqual([]);
    expect(layout.cards.get("sci5")?.column).not.toBe(layout.cards.get("leet")?.column);
    expect(layout.cards.get("sci5")?.columnCount).toBe(layout.cards.get("leet")?.columnCount);
    expect(layout.cards.get("tian")?.column).not.toBe(layout.cards.get("cursor")?.column);
    expect(layout.cards.has("sci2")).toBe(true);
    expect(afternoon.find((item) => item.id === "sci2")?.end).toBe(at(16, 0));
  });

  it("keeps two minimum-width columns and folds the rest into +N", () => {
    const layout = laidOut(WEEK_MIN_CARD_PX * 3);
    expect(layout.bands).toEqual([]);
    expect(WEEK_MIN_CARD_PX).toBe(84);
    for (const slot of layout.cards.values()) {
      expect(slot.columnCount).toBeLessThanOrEqual(2);
    }
    expect(layout.pills).toHaveLength(1);
    expect(layout.pills[0]?.hiddenIds.length).toBeGreaterThanOrEqual(2);
    expect(layout.cards.has("sci5")).toBe(true);
    expect(layout.cards.has("leet")).toBe(true);
    expect(layout.cards.get("sci5")?.column).not.toBe(layout.cards.get("leet")?.column);
    expect(layout.pills[0]?.hiddenIds).toEqual(expect.arrayContaining(["tian", "sci2"]));
  });

  it("keeps a card when the week cell fits only one minimum width", () => {
    const layout = laidOut(WEEK_MIN_CARD_PX);
    expect(layout.cards.size).toBeGreaterThan(0);
    expect(layout.pills).toHaveLength(1);
    expect(layout.pills[0]?.hiddenIds.length).toBeGreaterThan(0);
    for (const slot of layout.cards.values()) {
      expect(slot).toMatchObject({ column: 0, span: 1, columnCount: 1 });
    }
    expect(layout.cards.has("sci5")).toBe(true);
  });

  it("pulls already-visible siblings into the overflow window", () => {
    const layout = laidOut(WEEK_MIN_CARD_PX * 2);
    const hidden = layout.pills[0]?.hiddenIds ?? [];
    expect(hidden).toEqual(expect.arrayContaining(["leet", "tian", "sci2"]));
    expect(hidden).not.toContain("cursor");
    const preview = overlapPreviewWindow(
      afternoon.map((item) => ({
        id: item.id,
        start: item.start,
        end: item.end,
      })),
      hidden,
    );
    expect(preview.ids).toEqual(
      expect.arrayContaining(["sci5", "leet", "cursor", "tian", "sci2"]),
    );
    expect(preview.start).toBe(at(14, 20));
    expect(preview.end).toBe(at(17, 30));
  });
});
