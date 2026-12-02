import { describe, expect, it } from "vitest";
import { parseAppConfig, type ScheduleItem } from "@/lib/config";
import { commitActivity, itemChangeDrafts } from "@/lib/activity";
import { mergeDiskAndOutgoing } from "@/lib/config-merge";

function item(partial: Partial<ScheduleItem> & Pick<ScheduleItem, "id" | "title">): ScheduleItem {
  return {
    start: "09:00",
    end: "10:00",
    weekdays: [1],
    enabled: true,
    recurrence: "weekly",
    tag: "life",
    skippedDates: [],
    owner: "self",
    ownerId: "member-self",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...partial,
  };
}

function config(items: ScheduleItem[], extra: Record<string, unknown> = {}) {
  return parseAppConfig({
    version: 1,
    showHolidays: true,
    widgetVisible: true,
    couple: { memberId: "member-self" },
    items,
    ...extra,
  });
}

describe("mergeDiskAndOutgoing", () => {
  it("keeps a CLI item the open window has not seen yet", () => {
    const diskItem = item({ id: "from-cli", title: "命令行", updatedAt: "2026-11-30T00:00:00.000Z" });
    const edited = item({ id: "from-ui", title: "界面", updatedAt: "2026-11-30T01:00:00.000Z" });
    const merged = mergeDiskAndOutgoing(
      config([diskItem, edited]),
      config([edited]),
    );
    expect(merged.items.map((entry) => entry.id)).toEqual(["from-ui", "from-cli"]);
  });

  it("lets the newer write win and honors a tombstone", () => {
    const older = item({ id: "same", title: "旧", updatedAt: "2026-11-01T00:00:00.000Z" });
    const newer = item({ id: "same", title: "新", updatedAt: "2026-11-02T00:00:00.000Z" });
    expect(
      mergeDiskAndOutgoing(config([older]), config([newer])).items[0]?.title,
    ).toBe("新");
    expect(
      mergeDiskAndOutgoing(config([newer]), config([older])).items[0]?.title,
    ).toBe("新");
    const removed = mergeDiskAndOutgoing(
      config([older]),
      config([], { deletedItems: { same: "2026-11-03T00:00:00.000Z" } }),
    );
    expect(removed.items).toEqual([]);
    expect(removed.deletedItems.same).toBe("2026-11-03T00:00:00.000Z");
  });

  it("keeps a day memory the saving window has not seen", () => {
    const onDisk = {
      date: "2026-12-01",
      note: "一起吃饭",
      updatedAt: "2026-12-01T12:00:00.000Z",
      photos: [],
    };
    const edited = item({ id: "from-ui", title: "界面", updatedAt: "2026-12-01T13:00:00.000Z" });
    const kept = mergeDiskAndOutgoing(
      config([], { dayMemories: [onDisk] }),
      config([edited]),
    );
    expect(kept.items.map((entry) => entry.id)).toEqual(["from-ui"]);
    expect(kept.dayMemories).toEqual([onDisk]);

    const newer = { ...onDisk, note: "晚饭", updatedAt: "2026-12-01T18:00:00.000Z" };
    expect(
      mergeDiskAndOutgoing(
        config([], { dayMemories: [onDisk] }),
        config([], { dayMemories: [newer] }),
      ).dayMemories[0]?.note,
    ).toBe("晚饭");

    const removed = mergeDiskAndOutgoing(
      config([], { dayMemories: [onDisk] }),
      config([], { deletedDayMemories: { "2026-12-01": "2026-12-02T00:00:00.000Z" } }),
    );
    expect(removed.dayMemories).toEqual([]);
    expect(removed.deletedDayMemories["2026-12-01"]).toBe("2026-12-02T00:00:00.000Z");
  });

  it("keeps a ledger line the saving window has not seen", () => {
    const cli = commitActivity(
      [],
      itemChangeDrafts(null, item({ id: "from-cli", title: "命令行" }), "member-self"),
      "2026-12-02T01:00:00.000Z",
      () => "cli-event",
    );
    const edited = item({ id: "from-ui", title: "界面", updatedAt: "2026-12-02T02:00:00.000Z" });
    const merged = mergeDiskAndOutgoing(
      config([item({ id: "from-cli", title: "命令行" })], { activity: cli }),
      config([edited]),
    );
    expect(merged.items.map((entry) => entry.id)).toEqual(["from-ui", "from-cli"]);
    expect(merged.activity.map((event) => event.id)).toEqual(["cli-event"]);
  });
});
