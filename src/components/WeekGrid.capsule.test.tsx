/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WeekGrid } from "@/components/WeekGrid";
import { defaultCouple, type ScheduleItem } from "@/lib/config";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function item(id: string, start: string, end: string, title: string): ScheduleItem {
  return {
    id,
    start,
    end,
    title,
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    enabled: true,
    recurrence: "weekly",
    tag: "life",
    skippedDates: [],
    owner: "self",
  };
}

function renderWeek(width: number, extra: ScheduleItem[] = []) {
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
  render(
    <WeekGrid
      items={[
        item("short-name", "09:00", "09:20", "六5"),
        item("long-20", "08:00", "08:20", "数学课作业"),
        item("long-40", "14:00", "14:40", "数学课作业"),
        ...extra,
      ]}
      couple={defaultCouple()}
      showHolidays={false}
      dayOverrides={{}}
      gridStartHour={7}
      gridEndHour={22}
      onCreateAt={vi.fn()}
      onEditItem={vi.fn()}
      onSkipOccurrence={vi.fn()}
      onDeleteItem={vi.fn()}
      onSetDayOverride={vi.fn()}
    />,
  );
}

function cards(title: string) {
  return screen
    .getAllByRole("button", { name: new RegExp(title) })
    .filter((el) => el.getAttribute("data-block") === "card");
}

describe("周视图短胶囊", () => {
  it("窄列放不下时只留标题，20 分钟和 40 分钟一样", () => {
    renderWeek(150);
    const longs = cards("数学课作业");
    expect(longs.length).toBeGreaterThan(0);
    for (const card of longs) {
      expect(card.getAttribute("data-inline-time")).toBe("0");
      expect(card.textContent).not.toMatch(/\d{2}:\d{2}/);
      expect(card.classList.contains("flex")).toBe(false);
    }
    const shorts = cards("六5");
    expect(shorts.length).toBeGreaterThan(0);
    for (const card of shorts) {
      expect(card.getAttribute("data-inline-time")).toBe("1");
      expect(card.textContent).toContain("09:00–09:20");
    }
  });

  it("宽列放得下时仍显示时段", () => {
    renderWeek(420);
    const longs = cards("数学课作业");
    expect(longs.length).toBeGreaterThan(0);
    for (const card of longs) {
      expect(card.getAttribute("data-inline-time")).toBe("1");
      expect(card.textContent).toMatch(/\d{2}:\d{2}–\d{2}:\d{2}/);
    }
  });

  it("20 分钟卡片去掉上下内边距，高度仍是这段时间", () => {
    renderWeek(420, [item("roomy", "15:00", "16:00", "开会")]);
    const borderY = 2;
    const fontPx = 12.5;
    const heightFor = (minutes: number) => Math.max(10, (minutes / 60) * 52 - 1);

    const shorts = cards("六5");
    expect(shorts.length).toBeGreaterThan(0);
    for (const card of shorts) {
      const height = Number.parseFloat(card.style.height);
      expect(height).toBeCloseTo(heightFor(20), 5);
      expect(height).toBeLessThan((20 / 60) * 52);
      expect(card.classList.contains("py-0")).toBe(true);
      expect(card.classList.contains("py-1")).toBe(false);
      const title = card.querySelector("p");
      expect(title?.className).toContain("text-[12.5px]");
      expect(title?.className).toContain("leading-none");
      expect(title?.className).toContain("truncate");
      expect(title?.className).not.toContain("line-clamp-2");
      expect(height - borderY).toBeGreaterThanOrEqual(fontPx);
    }

    const mid = cards("数学课作业").find((card) => card.textContent?.includes("14:00"));
    expect(mid).toBeTruthy();
    expect(Number.parseFloat(mid!.style.height)).toBeCloseTo(heightFor(40), 5);
    expect(mid!.classList.contains("py-0")).toBe(true);

    const roomy = cards("开会");
    expect(roomy.length).toBeGreaterThan(0);
    for (const card of roomy) {
      expect(Number.parseFloat(card.style.height)).toBeCloseTo(heightFor(60), 5);
      expect(card.classList.contains("py-1.5")).toBe(true);
      expect(card.classList.contains("py-0")).toBe(false);
    }
  });
});
