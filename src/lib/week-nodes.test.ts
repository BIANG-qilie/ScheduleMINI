import { describe, expect, it } from "vitest";
import type { ScheduleItem } from "@/lib/config";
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
});
