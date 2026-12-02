/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActivityLedger } from "@/components/ActivityLedger";
import { ACTIVITY_EMPTY, commitActivity, itemChangeDrafts } from "@/lib/activity";
import type { ScheduleItem } from "@/lib/config";

afterEach(() => {
  cleanup();
});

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

describe("ActivityLedger", () => {
  it("升级后先是空的", () => {
    render(
      <ActivityLedger
        events={[]}
        selfMemberId="member-self"
        items={[]}
        anniversaries={[]}
        dayMemories={[]}
        onOpen={() => undefined}
      />,
    );
    expect(screen.getByRole("heading", { name: "记录册" })).toBeTruthy();
    expect(screen.getByText(/这一天/)).toBeTruthy();
    expect(screen.getByText(ACTIVITY_EMPTY)).toBeTruthy();
  });

  it("还在的日程能打开，删掉的只留说明", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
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
    render(
      <ActivityLedger
        events={gone}
        selfMemberId="member-self"
        items={[item("live", "还在")]}
        anniversaries={[]}
        dayMemories={[]}
        onOpen={onOpen}
      />,
    );
    expect(screen.getByText("对方删了我的「没了」")).toBeTruthy();
    expect(screen.getByText("对方删了我的「没了」").closest("button")).toBeNull();
    await user.click(screen.getByRole("button", { name: /我写下了「还在」/ }));
    expect(onOpen).toHaveBeenCalledWith({ kind: "item", id: "live" });
  });
});
