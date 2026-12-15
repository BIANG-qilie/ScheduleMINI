import { describe, expect, it } from "vitest";
import { clockToCycleMinutes, type ScheduleItem } from "@/lib/config";
import { weekNodeLabel, weekNodeSlices } from "@/lib/week-nodes";

function item(patch: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id: "coex",
    start: "14:49",
    end: "21:30",
    title: "共处",
    weekdays: [],
    enabled: true,
    recurrence: "once",
    date: "2026-12-14",
    tag: "life",
    skippedDates: [],
    owner: "shared",
    coexistenceNodes: {
      cuts: ["16:40", "19:10"],
      texts: ["逛街", "晚饭", "散步"],
    },
    ...patch,
  };
}

describe("周视图共处节点", () => {
  it("按分割点切成由浅到深的三段，并写出内容和时段", () => {
    const slices = weekNodeSlices({
      item: item(),
      dateKey: "2026-12-14",
      gridStartHour: 7,
      startMin: (14 * 60 + 49) - 7 * 60,
      endMin: (21 * 60 + 30) - 7 * 60,
    });
    expect(slices).toEqual([
      expect.objectContaining({
        name: "逛街",
        rangeLabel: "14:49–16:40",
        color: "#f6c3d3",
        light: false,
      }),
      expect.objectContaining({
        name: "晚饭",
        rangeLabel: "16:40–19:10",
        color: "#ee7ea1",
      }),
      expect.objectContaining({
        name: "散步",
        rangeLabel: "19:10–21:30",
        color: "#e2447a",
        light: true,
      }),
    ]);
    expect(weekNodeLabel(slices!)).not.toMatch(/共处/);
  });

  it("没有分割点时不改成色块", () => {
    expect(
      weekNodeSlices({
        item: item({ coexistenceNodes: undefined }),
        dateKey: "2026-12-14",
        gridStartHour: 7,
        startMin: 0,
        endMin: 60,
      }),
    ).toBeNull();
  });

  it("过了午夜写成日期，不写次日", () => {
    const slices = weekNodeSlices({
      item: item({
        start: "21:23",
        end: "07:25",
        coexistenceNodes: {
          cuts: ["23:28", "01:47"],
          texts: ["晚饭", "夜路", ""],
        },
      }),
      dateKey: "2026-12-14",
      gridStartHour: 7,
      startMin: (21 * 60 + 23) - 7 * 60,
      endMin: 24 * 60,
    });
    expect(slices?.map((slice) => slice.rangeLabel)).toEqual([
      "21:23–23:28",
      "23:28–15日 01:47",
      "15日 01:47–15日 07:25",
    ]);
    expect(slices?.map((slice) => slice.rangeLabel).join(" ")).not.toMatch(/次日/);
    const visible = slices!.reduce((sum, slice) => sum + slice.height, 0);
    expect(visible).toBeCloseTo(100, 5);
  });

  it("同一列的次日凌晨仍按节点切开，并写成日期", () => {
    const slices = weekNodeSlices({
      item: item({
        start: "14:49",
        end: "00:32",
        coexistenceNodes: {
          cuts: ["15:45"],
          texts: ["前半", "酒店玩玩吃吃喝喝"],
        },
      }),
      dateKey: "2026-12-14",
      gridStartHour: 7,
      startMin: clockToCycleMinutes("00:00", 7),
      endMin: clockToCycleMinutes("00:32", 7),
    });
    expect(slices).toEqual([
      expect.objectContaining({
        name: "酒店玩玩吃吃喝喝",
        rangeLabel: "15:45–15日 00:32",
        color: "#e2447a",
      }),
    ]);
    expect(slices?.map((slice) => slice.rangeLabel).join(" ")).not.toMatch(/次日/);
  });

  it("续到下一列时仍按起始日写成日期", () => {
    const slices = weekNodeSlices({
      item: item({
        start: "22:00",
        end: "08:30",
        coexistenceNodes: {
          cuts: ["01:00"],
          texts: ["夜", "晨"],
        },
      }),
      dateKey: "2026-12-15",
      gridStartHour: 7,
      startMin: 0,
      endMin: 90,
    });
    expect(slices?.[0]?.name).toBe("晨");
    expect(slices?.[0]?.rangeLabel).toBe("15日 01:00–15日 08:30");
    expect(slices?.[0]?.rangeLabel).not.toMatch(/次日/);
  });
});
