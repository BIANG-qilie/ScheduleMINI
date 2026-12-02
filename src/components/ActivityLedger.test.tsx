/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActivityLedger } from "@/components/ActivityLedger";
import { ACTIVITY_EMPTY, commitActivity, itemChangeDrafts } from "@/lib/activity";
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
  });
});
