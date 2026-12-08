/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActivityLedger } from "@/components/ActivityLedger";
import { ACTIVITY_EMPTY, commitActivity, itemChangeDrafts, memoryChangeDrafts } from "@/lib/activity";
import * as photoStore from "@/lib/day-memory-store";
import type { ActivityEvent, ScheduleItem } from "@/lib/config";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const now = new Date("2026-12-02T03:00:00.000Z");

function item(id: string, title: string): ScheduleItem {
  return {
    id,
    title,
    start: "09:00",
    end: "10:00",
    weekdays: [1],
    enabled: true,
    recurrence: "weekly",
    tag: "life",
    skippedDates: [],
    owner: "self",
    ownerId: "member-self",
    updatedAt: "2026-12-02T00:00:00.000Z",
  };
}

function renderLedger(
  events: ActivityEvent[],
  options: { layout?: "phone" | "desk"; reducedMotion?: boolean; items?: ScheduleItem[] } = {},
) {
  const onOpen = vi.fn();
  render(
    <ActivityLedger
      events={events}
      selfMemberId="member-self"
      items={options.items ?? []}
      anniversaries={[]}
      dayMemories={[]}
      onOpen={onOpen}
      now={now}
      layout={options.layout ?? "desk"}
      reducedMotion={options.reducedMotion}
    />,
  );
  return onOpen;
}

describe("ActivityLedger", () => {
  it("照片还没读出来时先占一格", () => {
    const spy = vi.spyOn(photoStore, "readDayPhoto").mockImplementation(
      () => new Promise(() => {}),
    );
    const memory = {
      date: "2026-12-02",
      note: "",
      updatedAt: "2026-12-02T01:00:00.000Z",
      photos: [{ id: "p1", file: "abcdefgh.jpg", mime: "image/jpeg" as const, bytes: 10 }],
    };
    const drafts = memoryChangeDrafts([], [memory], "member-self");
    const events = commitActivity([], drafts, "2026-12-02T01:00:00.000Z", () => "photo-event");
    render(
      <ActivityLedger
        events={events}
        selfMemberId="member-self"
        items={[]}
        anniversaries={[]}
        dayMemories={[memory]}
        onOpen={vi.fn()}
        now={now}
        layout="desk"
      />,
    );
    expect(document.querySelector(".ledger-thumb.memory-pending")).toBeTruthy();
    expect(document.querySelector(".ledger-thumbs img")).toBeNull();
    cleanup();
    spy.mockRestore();
  });

  it("升级后先是空的，落在今天这一页", () => {
    renderLedger([]);
    expect(screen.getByRole("heading", { name: "12月2日" })).toBeTruthy();
    expect(screen.getByText(ACTIVITY_EMPTY)).toBeTruthy();
    expect(screen.getByText("今天")).toBeTruthy();
    expect(screen.queryByText("更早")).toBeNull();
  });

  it("电脑摊开最近两天，删掉的不能点", async () => {
    const user = userEvent.setup();
    const live = commitActivity(
      [],
      itemChangeDrafts(null, item("live", "还在"), "member-self"),
      "2026-12-02T01:00:00.000Z",
      () => "live-event",
    );
    const gone = commitActivity(
      live,
      itemChangeDrafts(item("gone", "没了"), null, "member-partner"),
      "2026-12-02T02:00:00.000Z",
      () => "gone-event",
    );
    const earlier = commitActivity(
      gone,
      itemChangeDrafts(null, item("old", "昨天的课"), "member-self"),
      "2026-12-01T10:00:00.000Z",
      () => "old-event",
    );
    const older = commitActivity(
      earlier,
      itemChangeDrafts(null, item("older", "更早的课"), "member-self"),
      "2026-11-30T02:00:00.000Z",
      () => "older-event",
    );
    const onOpen = renderLedger(older, {
      items: [item("live", "还在"), item("old", "昨天的课"), item("older", "更早的课")],
    });
    const right = document.querySelector(".ledger-page-recto");
    expect(right?.textContent).toContain("还在");
    expect(right?.textContent).toContain("删了我的「没了」");
    expect(right?.textContent?.indexOf("还在")).toBeLessThan(right?.textContent?.indexOf("没了") ?? 0);
    expect(screen.getByText("删了我的「没了」").closest("button")).toBeNull();
    expect(screen.queryByText("已经不在了")).toBeNull();
    expect(document.querySelector(".ledger-page-verso")?.textContent).toContain("昨天的课");
    await user.click(screen.getByRole("button", { name: /还在/ }));
    expect(onOpen).toHaveBeenCalledWith({ kind: "item", id: "live" });
    await user.click(screen.getByRole("button", { name: "更早" }));
    expect(document.querySelector(".ledger-page-recto")?.textContent).toContain("昨天的课");
    expect(document.querySelector(".ledger-page-recto")?.textContent).not.toContain("还在");
  });

  it("手机先打开最近一天，减少动效时直接换成前一天", async () => {
    const user = userEvent.setup();
    const events = commitActivity(
      [],
      itemChangeDrafts(null, item("live", "还在"), "member-self"),
      "2026-12-02T01:00:00.000Z",
      () => "live-event",
    ).concat(
      commitActivity(
        [],
        itemChangeDrafts(null, item("old", "昨天的课"), "member-self"),
        "2026-12-01T10:00:00.000Z",
        () => "old-event",
      ),
    );
    renderLedger(events, {
      layout: "phone",
      reducedMotion: true,
      items: [item("live", "还在"), item("old", "昨天的课")],
    });
    expect(screen.getByRole("heading", { name: "12月2日" })).toBeTruthy();
    expect(screen.queryByText("昨天的课")).toBeNull();
    expect(document.querySelector("[data-ledger-leaf]")).toBeNull();
    await user.click(screen.getByRole("button", { name: "翻到12月1日" }));
    expect(screen.getByRole("heading", { name: "12月1日" })).toBeTruthy();
    expect(screen.getByText("昨天的课")).toBeTruthy();
    expect(screen.queryByText("还在")).toBeNull();
    await user.click(screen.getByRole("button", { name: "今天" }));
    expect(screen.getByRole("heading", { name: "12月2日" })).toBeTruthy();
  });

  it("向上翻用正的 rotateX", async () => {
    const user = userEvent.setup();
    const events = commitActivity(
      [],
      itemChangeDrafts(null, item("live", "还在"), "member-self"),
      "2026-12-02T01:00:00.000Z",
      () => "live-event",
    ).concat(
      commitActivity(
        [],
        itemChangeDrafts(null, item("old", "昨天的课"), "member-self"),
        "2026-12-01T10:00:00.000Z",
        () => "old-event",
      ),
    );
    renderLedger(events, {
      layout: "phone",
      reducedMotion: false,
      items: [item("live", "还在"), item("old", "昨天的课")],
    });
    await user.click(screen.getByRole("button", { name: "翻到12月1日" }));
    const leaf = document.querySelector<HTMLElement>("[data-ledger-leaf]");
    expect(leaf?.dataset.flip).toBe("off");
    expect(leaf?.className).toContain("ledger-leaf-off");
    expect(leaf?.style.transformOrigin).toBe("50% 0");
    expect(leaf?.style.transform ?? "").not.toContain("-");
    const back = document.querySelector<HTMLElement>(".ledger-face-back");
    expect(back?.style.transform).toBe("rotateX(180deg)");
    expect(back?.className).toContain("ledger-face-off");
    expect(back?.querySelector(".back-mark")?.textContent).toBe("12月2日");
    expect(back?.querySelector(".back-rule")).toBeTruthy();
    expect(back?.querySelector(".ledger-card")).toBeNull();
    expect(back?.textContent).not.toContain("还在");
  });

  it("三页时在最早一页点今天，一次落到最新一页", async () => {
    const user = userEvent.setup();
    const events = ["最早一页", "中间一页", "最新一页"].map((title, index) => {
      const at = ["2026-11-30T02:00:00.000Z", "2026-12-01T02:00:00.000Z", "2026-12-02T02:00:00.000Z"][index]!;
      return commitActivity([], itemChangeDrafts(null, item(title, title), "member-self"), at, () => title)[0]!;
    });
    const { rerender } = render(
      <ActivityLedger
        events={events}
        selfMemberId="member-self"
        items={[]}
        anniversaries={[]}
        dayMemories={[]}
        onOpen={vi.fn()}
        now={now}
        layout="phone"
        reducedMotion
      />,
    );
    await user.click(screen.getByRole("button", { name: "翻到12月1日" }));
    await user.click(screen.getByRole("button", { name: "翻到11月30日" }));
    expect(screen.getByRole("heading", { name: "11月30日" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "今天" }));
    expect(screen.getByRole("heading", { name: "12月2日" })).toBeTruthy();
    expect(screen.getByText("最新一页")).toBeTruthy();
    expect(screen.queryByText("中间一页")).toBeNull();
    expect(screen.queryByText("最早一页")).toBeNull();

    rerender(
      <ActivityLedger
        events={events}
        selfMemberId="member-self"
        items={[]}
        anniversaries={[]}
        dayMemories={[]}
        onOpen={vi.fn()}
        now={now}
        layout="phone"
        reducedMotion
      />,
    );
    await user.click(screen.getByRole("button", { name: "翻到12月1日" }));
    await user.click(screen.getByRole("button", { name: "翻到11月30日" }));
    rerender(
      <ActivityLedger
        events={events}
        selfMemberId="member-self"
        items={[]}
        anniversaries={[]}
        dayMemories={[]}
        onOpen={vi.fn()}
        now={now}
        layout="phone"
        reducedMotion={false}
      />,
    );
    await user.click(screen.getByRole("button", { name: "今天" }));
    const leaf = document.querySelector<HTMLElement>("[data-ledger-leaf]");
    expect(leaf?.dataset.flip).toBe("on");
    expect(leaf?.textContent).toContain("最新一页");
    expect(document.querySelector(".ledger-tilt [data-ledger-leaf]")).toBeTruthy();
    expect(document.querySelector(".ledger-tilt .ledger-under")).toBeNull();
    expect(document.querySelector(".ledger-under .ledger-page")).toBeTruthy();
    expect(document.querySelector(".ledger-under")?.textContent).toContain("最早一页");
    expect(document.querySelector(".ledger-under")?.textContent).not.toContain("中间一页");
    const back = document.querySelector(".ledger-face-back");
    expect(back?.querySelector(".back-mark")?.textContent).toBe("12月2日");
    expect(back?.querySelector(".ledger-card")).toBeNull();
  });

  it("方向定下来后捕获在看得见的装订页上", () => {
    const proto = HTMLElement.prototype as HTMLElement & {
      setPointerCapture: (pointerId: number) => void;
    };
    const original = proto.setPointerCapture;
    const captured: HTMLElement[] = [];
    proto.setPointerCapture = function (this: HTMLElement) {
      captured.push(this);
    };
    const events = commitActivity(
      [],
      itemChangeDrafts(null, item("live", "还在"), "member-self"),
      "2026-12-02T01:00:00.000Z",
      () => "live-event",
    ).concat(
      commitActivity(
        [],
        itemChangeDrafts(null, item("old", "昨天的课"), "member-self"),
        "2026-12-01T10:00:00.000Z",
        () => "old-event",
      ),
    );
    renderLedger(events, {
      layout: "phone",
      reducedMotion: false,
      items: [item("live", "还在"), item("old", "昨天的课")],
    });
    const body = document.querySelector<HTMLElement>(".ledger-phone .ledger-page-body");
    expect(body).toBeTruthy();
    Object.defineProperty(body!, "scrollTop", { value: 0, configurable: true });
    Object.defineProperty(body!, "clientHeight", { value: 480, configurable: true });
    Object.defineProperty(body!, "scrollHeight", { value: 480, configurable: true });
    fireEvent.pointerDown(body!, { clientY: 500, pointerId: 4 });
    fireEvent.pointerMove(document, { clientY: 494, pointerId: 4 });
    expect(captured).toHaveLength(0);
    fireEvent.pointerMove(document, { clientY: 400, pointerId: 4 });
    expect(document.querySelector(".ledger-rest-quiet")).toBeTruthy();
    expect(captured).toHaveLength(1);
    expect(captured[0]?.classList.contains("ledger-phone")).toBe(true);
    expect(captured[0]?.classList.contains("ledger-rest")).toBe(false);
    expect(captured[0]?.classList.contains("ledger-page-body")).toBe(false);
    const leaf = document.querySelector<HTMLElement>("[data-ledger-leaf]");
    const mid = leaf?.style.transform ?? "";
    expect(mid).toMatch(/rotateX\(/);
    expect(mid).not.toMatch(/rotateX\(\s*-/);
    fireEvent.pointerMove(body!, { clientY: 220, pointerId: 4, bubbles: false });
    expect(leaf?.style.transform).toBe(mid);
    fireEvent.pointerMove(document, { clientY: 220, pointerId: 4 });
    expect(leaf?.style.transform).not.toBe(mid);
    fireEvent.pointerUp(document, { clientY: 220, pointerId: 4 });
    proto.setPointerCapture = original;
  });

  it("周报页签挂在装订处，不进书脊", () => {
    const onOpenWeekly = vi.fn();
    const events = commitActivity(
      [],
      itemChangeDrafts(null, item("live", "还在"), "member-self"),
      "2026-12-02T01:00:00.000Z",
      () => "live-event",
    );
    render(
      <ActivityLedger
        events={events}
        selfMemberId="member-self"
        items={[item("live", "还在")]}
        anniversaries={[]}
        dayMemories={[]}
        onOpen={vi.fn()}
        onOpenWeekly={onOpenWeekly}
        now={now}
        layout="desk"
      />,
    );
    const deskTab = screen.getByRole("button", { name: "周报" });
    expect(deskTab.closest(".ledger-bind-row")).toBeTruthy();
    expect(deskTab.closest(".ledger-gutter")).toBeNull();
    expect(document.querySelector(".ledger-desk .ledger-stitches")).toBeNull();
    expect(document.querySelector(".ledger-desk .ledger-gutter")).not.toBeNull();
    fireEvent.click(deskTab);
    expect(onOpenWeekly).toHaveBeenCalledTimes(1);
    cleanup();
    render(
      <ActivityLedger
        events={events}
        selfMemberId="member-self"
        items={[item("live", "还在")]}
        anniversaries={[]}
        dayMemories={[]}
        onOpen={vi.fn()}
        onOpenWeekly={onOpenWeekly}
        now={now}
        layout="phone"
        reducedMotion
      />,
    );
    const phoneTab = screen.getByRole("button", { name: "周报" });
    expect(phoneTab.closest(".ledger-binding")).toBeTruthy();
    expect(document.querySelector(".ledger-gutter")).toBeNull();
  });

  it("不传周报回调时没有周报按钮", () => {
    renderLedger([], { layout: "desk" });
    expect(screen.queryByRole("button", { name: "周报" })).toBeNull();
    cleanup();
    renderLedger([], { layout: "phone" });
    expect(screen.queryByRole("button", { name: "周报" })).toBeNull();
  });
});
