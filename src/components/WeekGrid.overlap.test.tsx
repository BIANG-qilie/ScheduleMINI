/** @vitest-environment jsdom */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WeekGrid } from "@/components/WeekGrid";
import { WEEK_MIN_CARD_PX, defaultCouple, type ScheduleItem } from "@/lib/config";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function weekly(
  id: string,
  start: string,
  end: string,
  title: string,
): ScheduleItem {
  return {
    id,
    start,
    end,
    title,
    weekdays: [1],
    enabled: true,
    recurrence: "weekly",
    tag: "work",
    workKind: "other",
    skippedDates: [],
    owner: "partner",
  };
}

function once(
  id: string,
  start: string,
  end: string,
  title: string,
): ScheduleItem {
  return {
    id,
    start,
    end,
    title,
    weekdays: [],
    enabled: true,
    recurrence: "once",
    date: "2026-12-07",
    tag: "life",
    skippedDates: [],
    owner: "self",
  };
}

const afternoon: ScheduleItem[] = [
  weekly("sci5", "14:20", "15:00", "科学 · 六5班"),
  once("leet", "14:40", "15:37", "重做 LeetCode"),
  once("tian", "15:12", "17:30", "与田皓博会议"),
  once("cursor", "15:12", "17:30", "续费 Cursor 和服务器"),
  weekly("sci2", "15:20", "16:00", "科学2 · 六年级1"),
];

function renderMonday(width: number, extra: ScheduleItem[] = []) {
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
  vi.setSystemTime(new Date(2026, 11, 7, 14, 0, 0));
  render(
    <WeekGrid
      items={[once("solo", "08:00", "12:00", "独自看书"), ...afternoon, ...extra]}
      couple={defaultCouple()}
      showHolidays={false}
      dayOverrides={{ "2026-12-07": "work" }}
      gridStartHour={7}
      gridEndHour={22}
      onCreateAt={vi.fn()}
      onEditItem={vi.fn()}
      onSkipOccurrence={vi.fn()}
      onDeleteItem={vi.fn()}
      onSetDayOverride={vi.fn()}
    />,
  );
  const lane = document.querySelector<HTMLElement>('[data-lane="2026-12-07"]');
  expect(lane).toBeTruthy();
  return lane!;
}

function block(lane: ParentNode, id: string, kind: "card" | "band") {
  return lane.querySelector<HTMLElement>(`[data-block="${kind}"][data-item-id="${id}"]`);
}

function bandLabels(lane: ParentNode) {
  return [...lane.querySelectorAll("[data-block='band-label']")].map(
    (el) => el.getAttribute("aria-label") ?? "",
  );
}

function verticalOverlap(a: HTMLElement, b: HTMLElement) {
  const aTop = Number.parseFloat(a.style.top);
  const aBottom = aTop + Number.parseFloat(a.style.height);
  const bTop = Number.parseFloat(b.style.top);
  const bBottom = bTop + Number.parseFloat(b.style.height);
  return aBottom > bTop && bBottom > aTop;
}

describe("2026-12-07 周视图重叠", () => {
  it("宽列里冲突日程都是胶囊，单独的长条仍是淡底", () => {
    const lane = renderMonday(640);
    const solo = block(lane, "solo", "band");
    expect(solo).toBeTruthy();
    expect(solo?.className).toContain("inset-x-0");
    expect(bandLabels(lane)).toEqual(["独自看书"]);

    const sci5 = block(lane, "sci5", "card");
    const leet = block(lane, "leet", "card");
    const tian = block(lane, "tian", "card");
    const renew = block(lane, "cursor", "card");
    const sci2 = block(lane, "sci2", "card");
    expect(sci5 && leet && tian && renew && sci2).toBeTruthy();
    for (const id of ["sci5", "leet", "tian", "cursor", "sci2"]) {
      expect(block(lane, id, "band")).toBeNull();
    }

    expect(verticalOverlap(sci5!, leet!)).toBe(true);
    expect(sci5!.style.left).not.toBe(leet!.style.left);
    expect(tian!.style.left).not.toBe(renew!.style.left);
    expect(tian!.textContent).toContain("15:12");
    expect(renew!.textContent).toContain("15:12");
    expect(sci5!.style.boxShadow).toContain("inset 2px 0 0");
    expect(leet!.style.boxShadow).toContain("inset 2px 0 0");
    const partnerDot = sci5!.querySelector("span");
    const selfDot = leet!.querySelector("span");
    expect(partnerDot?.style.backgroundColor).not.toBe(selfDot?.style.backgroundColor);

    const hourLines = [...lane.children].filter(
      (el) =>
        el instanceof HTMLElement &&
        el.className.includes("border-t") &&
        !el.className.includes("border-dashed"),
    ) as HTMLElement[];
    const line16 = hourLines[9];
    expect(line16).toBeTruthy();
    const top = Number.parseFloat(sci2!.style.top);
    const height = Number.parseFloat(sci2!.style.height);
    expect(top + height).toBeCloseTo(Number.parseFloat(line16.style.top) - 1, 5);
    expect(lane.querySelector("[data-block='pill']")).toBeNull();
  });

  it("原先能塞进四列 64px 的周格改成两列，+N 预览带上已显示的相邻项", () => {
    const lane = renderMonday(64 * 4);
    const cards = [...lane.querySelectorAll<HTMLElement>("[data-block='card']")];
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.style.width).toContain("50%");
      expect(card.style.width).not.toContain("25%");
    }
    const pill = lane.querySelector<HTMLButtonElement>("[data-block='pill']");
    expect(pill).toBeTruthy();
    expect(Number(pill!.textContent?.replace("+", ""))).toBeGreaterThanOrEqual(2);
    fireEvent.click(pill!);
    const menu = document.querySelector("[data-overflow-preview]");
    expect(menu?.textContent).toContain("续费 Cursor 和服务器");
    expect(menu?.textContent).toContain("与田皓博会议");
    expect(menu?.textContent).toContain("15:12–17:30");
    const renew = menu?.querySelector<HTMLElement>("[data-item-id='cursor'] [data-overflow-bar]");
    const tian = menu?.querySelector<HTMLElement>("[data-item-id='tian'] [data-overflow-bar]");
    expect(renew && tian).toBeTruthy();
    expect(renew!.style.left).toBe(tian!.style.left);
    expect(renew!.style.width).toBe(tian!.style.width);
    expect(menu?.textContent).not.toContain("这个时段还有");
  });

  it("只够两列时并排两张胶囊，其余进 +N", () => {
    const lane = renderMonday(WEEK_MIN_CARD_PX * 3);
    const sci5 = block(lane, "sci5", "card");
    const leet = block(lane, "leet", "card");
    const renew = block(lane, "cursor", "card");
    expect(sci5 && leet && renew).toBeTruthy();
    expect(verticalOverlap(sci5!, leet!)).toBe(true);
    expect(sci5!.style.left).not.toBe(leet!.style.left);
    expect(verticalOverlap(renew!, leet!)).toBe(true);
    expect(renew!.style.left).not.toBe(leet!.style.left);
    expect(renew!.style.width).toContain("50%");
    expect(renew!.textContent).toContain("15:12");
    for (const id of ["sci5", "leet", "tian", "cursor", "sci2"]) {
      expect(block(lane, id, "band")).toBeNull();
    }
    expect(bandLabels(lane).join(" ")).not.toMatch(/与田皓博会议|续费 Cursor|科学2|重做 LeetCode|六5班/);

    const pill = lane.querySelector<HTMLButtonElement>("[data-block='pill']");
    expect(pill).toBeTruthy();
    const hiddenCount = Number(pill!.textContent?.replace("+", ""));
    expect(hiddenCount).toBeGreaterThanOrEqual(2);
    fireEvent.click(pill!);
    const menu = document.querySelector(".overlap-menu");
    expect(menu?.textContent).toContain("与田皓博会议");
    expect(menu?.textContent).toContain("续费 Cursor 和服务器");
    expect(menu?.textContent).toContain("科学2 · 六年级1");
    expect(menu?.textContent).toContain("15:20–16:00");
    expect(menu?.textContent).toContain("15:12–17:30");
    const renewBar = menu?.querySelector<HTMLElement>("[data-item-id='cursor'] [data-overflow-bar]");
    const tianBar = menu?.querySelector<HTMLElement>("[data-item-id='tian'] [data-overflow-bar]");
    expect(renewBar && tianBar).toBeTruthy();
    expect(renewBar!.style.left).toBe(tianBar!.style.left);
    expect(renewBar!.style.width).toBe(tianBar!.style.width);
  });

  it("窄到只够一列时仍留一张铺满的卡片和 +N", () => {
    const lane = renderMonday(WEEK_MIN_CARD_PX);
    const cards = [...lane.querySelectorAll<HTMLElement>("[data-block='card']")];
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.style.width).toContain("100%");
    }
    const pill = lane.querySelector("[data-block='pill']");
    expect(pill?.textContent).toMatch(/^\+[1-9]/);
    expect(block(lane, "sci5", "card")).toBeTruthy();
  });
});
