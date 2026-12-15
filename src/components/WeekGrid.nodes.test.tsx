/** @vitest-environment jsdom */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WeekGrid } from "@/components/WeekGrid";
import type { ScheduleItem } from "@/lib/config";
import { defaultCouple } from "@/lib/config";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function once(patch: Partial<ScheduleItem> & Pick<ScheduleItem, "id" | "start" | "end" | "title">): ScheduleItem {
  return {
    weekdays: [],
    enabled: true,
    recurrence: "once",
    date: "2026-12-14",
    tag: "life",
    skippedDates: [],
    owner: "shared",
    ...patch,
  };
}

function renderGrid(layout: "day" | "board", width: number, items: ScheduleItem[]) {
  class StubResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", StubResizeObserver);
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get() {
      return width;
    },
  });
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 14, 12, 0, 0));
  render(
    <WeekGrid
      items={items}
      couple={defaultCouple()}
      showHolidays={false}
      dayOverrides={{}}
      gridStartHour={7}
      gridEndHour={2}
      layout={layout}
      onCreateAt={vi.fn()}
      onEditItem={vi.fn()}
      onSkipOccurrence={vi.fn()}
      onDeleteItem={vi.fn()}
      onSetDayOverride={vi.fn()}
    />,
  );
}

const withNodes = once({
  id: "nodes",
  start: "14:49",
  end: "21:30",
  title: "共处",
  coexistenceNodes: {
    cuts: ["16:40", "19:10"],
    texts: ["逛街", "晚饭", "散步"],
  },
});

const plain = once({
  id: "plain",
  start: "09:00",
  end: "12:00",
  title: "共处",
});

describe("周视图共处色块", () => {
  it("手机按天看时，有节点的共处分段上色，不写共处标题", () => {
    renderGrid("day", 390, [withNodes, plain]);
    const block = document.querySelector("[data-item-id='nodes'][data-node-block]");
    expect(block).toBeTruthy();
    expect(block?.textContent).not.toMatch(/共处/);
    expect(block?.textContent).toContain("逛街");
    expect(block?.textContent).toContain("14:49–16:40");
    expect(block?.textContent).toContain("晚饭");
    expect(block?.textContent).toContain("散步");
    const segs = block?.querySelectorAll("[data-node-seg]") ?? [];
    expect(segs).toHaveLength(3);
    expect((segs[0] as HTMLElement).style.background).toBe("rgb(246, 195, 211)");
    expect((segs[2] as HTMLElement).style.background).toBe("rgb(226, 68, 122)");
    expect(block?.querySelector("[data-node-diamond]")).toBeNull();
    expect(block?.querySelector("[data-node-owner]")).toBeNull();
    expect(block?.querySelector("[data-owner-dot]")).toBeNull();
    const plainLabel = document.querySelector("[data-item-id='plain'] [data-block='band-label']");
    expect(plainLabel?.textContent).toContain("共处");
    expect(plainLabel?.textContent).toContain("09:00");
    expect(plainLabel?.querySelector("[data-owner-dot]")).toBeNull();
  });

  it("七列很窄时省略段名，颜色还在", () => {
    renderGrid("board", 48, [withNodes]);
    const block = document.querySelector("[data-item-id='nodes'][data-node-block]");
    expect(block?.querySelectorAll("[data-node-seg]")).toHaveLength(3);
    expect(block?.querySelector("[data-node-diamond]")).toBeNull();
    expect(block?.querySelector("[data-owner-dot]")).toBeNull();
    expect(block?.querySelector("[data-node-name]")).toBeNull();
    expect(block?.textContent).not.toMatch(/共处/);
    expect(block?.textContent).not.toMatch(/逛街/);
  });

  it("三十来分钟的一段放得下段名，空内容只显示时段", () => {
    renderGrid("day", 390, [
      once({
        id: "short",
        start: "14:00",
        end: "18:00",
        title: "共处",
        coexistenceNodes: {
          cuts: ["14:38", "15:20"],
          texts: ["路上", "", "后面"],
        },
      }),
    ]);
    const block = document.querySelector("[data-item-id='short'][data-node-block]");
    const segs = [...(block?.querySelectorAll("[data-node-seg]") ?? [])];
    expect(segs).toHaveLength(3);
    expect(segs[0]?.textContent).toContain("路上");
    expect(segs[0]?.textContent).toContain("14:00–14:38");
    expect(segs[1]?.querySelector("[data-node-name]")).toBeNull();
    expect(segs[1]?.textContent).toContain("14:38–15:20");
    expect(segs[1]?.textContent).not.toMatch(/共处/);
    expect(segs[2]?.textContent).toContain("后面");
    expect(block?.querySelector("[data-node-diamond]")).toBeNull();
    expect(block?.querySelector("[data-owner-dot]")).toBeNull();
  });

  it("七列里跨日续段仍按节点分层", () => {
    renderGrid("board", 980, [
      once({
        id: "night",
        start: "14:49",
        end: "00:32",
        title: "共处",
        coexistenceNodes: {
          cuts: ["15:45"],
          texts: ["前半", "酒店玩玩吃吃喝喝"],
        },
      }),
    ]);
    const blocks = [
      ...document.querySelectorAll("[data-item-id='night'][data-node-block]"),
    ];
    expect(blocks).toHaveLength(2);
    const counts = blocks
      .map((block) => block.querySelectorAll("[data-node-seg]").length)
      .sort((a, b) => a - b);
    expect(counts).toEqual([1, 2]);
    for (const block of blocks) {
      expect(block.textContent).not.toMatch(/共处/);
      expect(block.textContent).not.toMatch(/续/);
      expect(block.textContent).not.toMatch(/次日/);
    }
    expect(document.querySelector("[data-item-id='night'][data-block='band-label']")).toBeNull();
    const lower = blocks.find((block) => block.querySelectorAll("[data-node-seg]").length === 1);
    expect((lower?.querySelector("[data-node-seg]") as HTMLElement | null)?.style.background).toBe(
      "rgb(226, 68, 122)",
    );
    expect(lower?.textContent).toContain("酒店玩玩吃吃喝喝");
    expect(lower?.getAttribute("aria-label")).toContain("15日 00:32");
    expect(lower?.getAttribute("aria-label")).not.toMatch(/次日/);
    for (const block of blocks) {
      expect(block.querySelector("[data-node-diamond]")).toBeNull();
      expect(block.querySelector("[data-owner-dot]")).toBeNull();
      expect(block.querySelector("[data-node-owner]")).toBeNull();
    }
  });

  it("没有节点的共处和续段也不画共同圆点，别的共同日程仍画", () => {
    renderGrid("board", 980, [
      plain,
      once({
        id: "bare",
        start: "14:49",
        end: "00:32",
        title: "共处",
      }),
      once({
        id: "dinner",
        start: "16:00",
        end: "18:00",
        date: "2026-12-15",
        title: "晚饭",
      }),
      once({
        id: "walk",
        start: "15:00",
        end: "15:40",
        date: "2026-12-15",
        title: "散步",
      }),
    ]);
    const bareLabels = [
      ...document.querySelectorAll("[data-item-id='bare'] [data-block='band-label']"),
    ];
    expect(bareLabels.map((label) => label.textContent?.replace(/\s/g, ""))).toEqual(
      expect.arrayContaining(["共处14:49", "续共处"]),
    );
    for (const root of document.querySelectorAll(
      "[data-item-id='plain'], [data-item-id='bare']",
    )) {
      expect(root.querySelector("[data-owner-dot]")).toBeNull();
    }
    for (const id of ["dinner", "walk"]) {
      expect(
        document.querySelector(`[data-item-id='${id}'] [data-owner-dot]`)?.getAttribute(
          "aria-label",
        ),
      ).toBe("共同");
    }
  });

  it("跨日时段写成日期", () => {
    renderGrid("day", 390, [
      once({
        id: "night",
        start: "21:23",
        end: "02:10",
        title: "共处",
        coexistenceNodes: {
          cuts: ["23:28", "01:47"],
          texts: ["晚饭", "夜路", ""],
        },
      }),
    ]);
    const block = document.querySelector("[data-item-id='night'][data-node-block]");
    expect(block?.textContent).toContain("15日 01:47");
    expect(block?.textContent).not.toMatch(/次日/);
    expect(block?.textContent).not.toMatch(/共处/);
  });
});
