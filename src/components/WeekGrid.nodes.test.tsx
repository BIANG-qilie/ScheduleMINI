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
    expect(block?.querySelectorAll("[data-node-diamond]")).toHaveLength(2);
    expect(block?.querySelector("[data-node-owner]")).toBeTruthy();
    const plainLabel = document.querySelector("[data-item-id='plain'] [data-block='band-label']");
    expect(plainLabel?.textContent).toContain("共处");
    expect(plainLabel?.textContent).toContain("09:00");
  });

  it("七列很窄时省略段名，颜色和菱形还在", () => {
    renderGrid("board", 48, [withNodes]);
    const block = document.querySelector("[data-item-id='nodes'][data-node-block]");
    expect(block?.querySelectorAll("[data-node-seg]")).toHaveLength(3);
    expect(block?.querySelectorAll("[data-node-diamond]")).toHaveLength(2);
    expect(block?.querySelector("[data-node-name]")).toBeNull();
    expect(block?.textContent).not.toMatch(/共处/);
    expect(block?.textContent).not.toMatch(/逛街/);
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
