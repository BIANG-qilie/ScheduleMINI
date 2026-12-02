import { describe, expect, it } from "vitest";
import {
  ACTIVITY_EMPTY,
  activityTarget,
  activityText,
  anniversaryChangeDraft,
  flipActivityOwner,
  batchDraft,
  coexistenceEndDraft,
  commitActivity,
  itemChangeDrafts,
  memoryChangeDrafts,
  mergeActivity,
  presentActivity,
  profileChangeDraft,
  readSliceActivity,
  unreadActivityCount,
} from "@/lib/activity";
import { ActivityTypes, parseAppConfig, type ScheduleItem } from "@/lib/config";

const self = "member-self";
const partner = "member-partner";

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
    ownerId: self,
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...partial,
  };
}

describe("记录册", () => {
  it("升级后是空的，不用旧 updatedAt 编历史", () => {
    const config = parseAppConfig({
      version: 1,
      showHolidays: true,
      widgetVisible: true,
      couple: { memberId: self, selfName: "我", partnerName: "对方" },
      items: [item({ id: "old", title: "旧日程", updatedAt: "2024-01-01T00:00:00.000Z" })],
    });
    expect(config.activity).toEqual([]);
    expect(presentActivity(config.activity, self, { items: config.items, anniversaries: [], dayMemories: [] })).toEqual([]);
    expect(ACTIVITY_EMPTY).toContain("从这次更新起");
  });

  it("坏掉的单条不影响其余日程", () => {
    const config = parseAppConfig({
      version: 1,
      showHolidays: true,
      widgetVisible: true,
      couple: { memberId: self },
      items: [],
      activity: [{ id: "ok", at: "2026-12-02T00:00:00.000Z", memberId: self, type: "item.create", title: "留下" }, { nope: true }],
    });
    expect(config.activity).toHaveLength(1);
    expect(config.activity[0]?.title).toBe("留下");
  });

  it("科目里没有设置、放假、共处暂停和浏览", () => {
    const joined = ActivityTypes.join(" ");
    expect(joined).not.toMatch(/settings|override|pause|browse|relay|widget/);
    expect(ActivityTypes).toContain("coexistence.start");
    expect(ActivityTypes).toContain("coexistence.end");
    expect(profileChangeDraft(
      { selfName: "我", addressForThem: "" },
      { selfName: "我", addressForThem: "" },
      self,
    )).toBeNull();
  });

  it("操作者看 memberId，不把归属当成谁做的", () => {
    const drafts = itemChangeDrafts(
      item({ id: "a", title: "看病", owner: "partner" }),
      item({ id: "a", title: "看病", owner: "partner", note: "复查" }),
      self,
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.memberId).toBe(self);
    expect(drafts[0]?.owner).toBe("partner");
    const [event] = commitActivity([], drafts, "2026-12-02T01:00:00.000Z", () => "e1");
    expect(activityText(event, self)).toBe("我改了对方的「看病」");
    expect(activityText({ ...event, memberId: partner }, self)).toBe("对方改了「看病」");
  });

  it("对方写下的标题按对方显示，同一身份的另一台仍是我", () => {
    const [event] = commitActivity(
      [],
      itemChangeDrafts(null, item({ id: "h", title: "汕大附一 就医", owner: "self" }), partner),
      "2026-12-02T02:00:00.000Z",
      () => "e2",
    );
    const flipped = flipActivityOwner(event, false);
    expect(activityText(flipped, self)).toBe("对方写下了「汕大附一 就医」");
    expect(activityText({ ...event, memberId: self }, self)).toBe("我写下了「汕大附一 就医」");
    expect(unreadActivityCount([event], self, "")).toBe(1);
    expect(unreadActivityCount([{ ...event, memberId: self }], self, "")).toBe(0);
  });

  it("短时间连续修改并成一条，批量改归属合成一组", () => {
    const first = itemChangeDrafts(
      item({ id: "a", title: "看病" }),
      item({ id: "a", title: "复查" }),
      self,
    );
    const second = itemChangeDrafts(
      item({ id: "a", title: "复查" }),
      item({ id: "a", title: "复查完毕" }),
      self,
    );
    const once = commitActivity(
      commitActivity([], first, "2026-12-02T03:00:00.000Z", () => "e3"),
      second,
      "2026-12-02T03:00:30.000Z",
      () => "e4",
    );
    expect(once).toHaveLength(1);
    expect(once[0]?.id).toBe("e3");
    expect(once[0]?.title).toBe("复查完毕");

    const later = commitActivity(
      once,
      itemChangeDrafts(item({ id: "a", title: "复查完毕" }), item({ id: "a", title: "下周" }), self),
      "2026-12-02T03:05:00.000Z",
      () => "e5",
    );
    expect(later).toHaveLength(2);

    const batch = batchDraft(
      [item({ id: "a", title: "甲" }), item({ id: "b", title: "乙", owner: "partner" })],
      "owner",
      self,
    );
    const grouped = commitActivity([], batch ? [batch] : [], "2026-12-02T04:00:00.000Z", () => "batch");
    expect(grouped).toHaveLength(1);
    expect(activityText(grouped[0], self)).toBe("我改了 2 条的归属");
  });

  it("连加的照片并成一条，删照片不带原图", () => {
    const drafts = memoryChangeDrafts(
      [],
      [{
        date: "2026-03-02",
        note: "",
        updatedAt: "2026-12-02T05:00:00.000Z",
        photos: [
          { id: "p1", file: "abcdefgh.jpg", mime: "image/jpeg", bytes: 10 },
          { id: "p2", file: "abcdefgi.jpg", mime: "image/jpeg", bytes: 11 },
        ],
      }],
      partner,
    );
    expect(drafts.map((draft) => draft.type)).toEqual(["memory.photos.add"]);
    expect(drafts[0]?.count).toBe(2);
    expect(drafts[0]?.refs).toEqual(["p1", "p2"]);
    const [event] = commitActivity([], drafts, "2026-12-02T05:00:00.000Z", () => "photo");
    expect(activityText(event, self)).toBe("对方在3月2日加了2张照片");
    expect(JSON.stringify(event)).not.toMatch(/jpeg|bytes|file/);

    const removed = memoryChangeDrafts(
      [{
        date: "2026-03-02",
        note: "在",
        updatedAt: "2026-12-02T05:00:00.000Z",
        photos: [{ id: "p1", file: "abcdefgh.jpg", mime: "image/jpeg", bytes: 10 }],
      }],
      [{ date: "2026-03-02", note: "在", updatedAt: "2026-12-02T05:01:00.000Z", photos: [] }],
      partner,
    );
    const [gone] = commitActivity([], removed, "2026-12-02T05:01:00.000Z", () => "rm");
    expect(activityText(gone, self)).toBe("对方从3月2日拿走了一张照片");
    expect(JSON.stringify(gone)).not.toContain("abcdefgh");
  });

  it("短记用写下的那一句，结束共处并记日程只成一条", () => {
    const note = memoryChangeDrafts(
      [],
      [{ date: "2026-03-02", note: "汕大附一 就医", updatedAt: "2026-12-02T06:00:00.000Z", photos: [] }],
      partner,
    );
    const [event] = commitActivity([], note, "2026-12-02T06:00:00.000Z", () => "note");
    expect(activityText(event, self)).toBe("对方写下了「汕大附一 就医」");

    const end = coexistenceEndDraft(self, { id: "shared-1", title: "共处" });
    expect(end.type).toBe("coexistence.end");
    expect(itemChangeDrafts(null, item({ id: "shared-1", title: "共处", owner: "shared", recurrence: "once", date: "2026-12-02", weekdays: [] }), self).some((draft) => draft.type === "item.create")).toBe(true);
    const [row] = commitActivity([], [end], "2026-12-02T06:10:00.000Z", () => "end");
    expect(activityText(row, self)).toBe("我结束了共处，写下了「共处」");
  });

  it("名字和称呼同一次保存并成一条，只改颜色不记", () => {
    expect(profileChangeDraft(
      { selfName: "我", addressForThem: "宝宝" },
      { selfName: "阿宁", addressForThem: "宝宝" },
      self,
    )?.summary).toBe("name");
    const both = profileChangeDraft(
      { selfName: "我", addressForThem: "" },
      { selfName: "阿宁", addressForThem: "宝" },
      self,
    );
    const [event] = commitActivity([], both ? [both] : [], "2026-12-02T07:00:00.000Z", () => "name");
    expect(activityText(event, self)).toBe("我改了名字和称呼");
  });

  it("已删除的对象不能再打开，还在的可以", () => {
    const [created] = commitActivity(
      [],
      itemChangeDrafts(null, item({ id: "live", title: "还在" }), self),
      "2026-12-02T08:00:00.000Z",
      () => "live",
    );
    const [removed] = commitActivity(
      [],
      itemChangeDrafts(item({ id: "gone", title: "没了" }), null, self),
      "2026-12-02T08:01:00.000Z",
      () => "gone",
    );
    const ctx = {
      items: [{ id: "live" }],
      anniversaries: [] as { id: string }[],
      dayMemories: [] as { date: string }[],
    };
    expect(activityTarget(created, ctx)).toEqual({ kind: "item", id: "live" });
    expect(activityTarget(removed, ctx)).toBeNull();
    const memory = memoryChangeDrafts(
      [{ date: "2026-03-02", note: "在", updatedAt: "2026-12-02T08:00:00.000Z", photos: [] }],
      [],
      self,
    );
    const [dayGone] = commitActivity([], memory, "2026-12-02T08:02:00.000Z", () => "day");
    expect(activityTarget(dayGone, ctx)).toBeNull();
  });

  it("对方切片里的归属要翻转到本机，同一条取较新的", () => {
    const remote = readSliceActivity(
      {
        activity: [{
          id: "e",
          at: "2026-12-02T09:00:00.000Z",
          memberId: partner,
          type: "item.create",
          title: "看病",
          owner: "self",
          refs: ["a"],
        }],
      },
      false,
      true,
    );
    expect(remote.missing).toBe(false);
    expect(remote.events[0]?.owner).toBe("partner");
    expect(activityText(remote.events[0], self)).toBe("对方写下了「看病」");

    const missing = readSliceActivity({}, false, false);
    expect(missing.missing).toBe(true);
    expect(missing.events).toEqual([]);

    const ownOld = readSliceActivity({}, true, false);
    expect(ownOld.missing).toBe(false);

    const merged = mergeActivity(
      [{ id: "e", at: "2026-12-02T09:00:00.000Z", memberId: self, type: "item.update", title: "旧" }],
      [{ id: "e", at: "2026-12-02T09:02:00.000Z", memberId: self, type: "item.update", title: "新" }],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]?.title).toBe("新");
  });

  it("两台几乎同时改同一条，展示时并成一行", () => {
    const events = [
      ...commitActivity([], itemChangeDrafts(item({ id: "a", title: "甲" }), item({ id: "a", title: "乙" }), self), "2026-12-02T10:00:00.000Z", () => "one"),
      ...commitActivity([], itemChangeDrafts(item({ id: "a", title: "乙" }), item({ id: "a", title: "丙" }), self), "2026-12-02T10:00:20.000Z", () => "two"),
    ];
    const rows = presentActivity(events, self, { items: [{ id: "a" }], anniversaries: [], dayMemories: [] });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.text).toBe("我改了「丙」");
  });

  it("纪念日的新增和删除都留标题", () => {
    const created = anniversaryChangeDraft(null, {
      id: "ann",
      name: "在一起",
      date: "2020-05-20",
      yearly: true,
    }, self);
    expect(created?.type).toBe("anniversary.create");
    const [event] = commitActivity([], created ? [created] : [], "2026-12-02T11:00:00.000Z", () => "ann");
    expect(activityText(event, partner)).toBe("对方记下了纪念日「在一起」");
    expect(activityTarget(event, { items: [], anniversaries: [], dayMemories: [] })).toBeNull();
    expect(activityTarget(event, { items: [], anniversaries: [{ id: "ann" }], dayMemories: [] })).toEqual({
      kind: "anniversary",
      id: "ann",
    });
  });
});
