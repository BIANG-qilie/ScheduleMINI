import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ActivityEvent, DayMemory } from "@/lib/config";
import {
  buildLedgerBook,
  shanghaiStamp,
  upwardFlipAngle,
  upwardFlipFaceOpacity,
} from "@/lib/ledger-book";

const self = "member-self";
const partner = "member-partner";

function event(partial: ActivityEvent): ActivityEvent {
  return partial;
}

describe("ledger book", () => {
  it("翻页角只往正方向走，过 120° 才让纸面变淡", () => {
    expect(upwardFlipAngle(0)).toBe(0);
    expect(upwardFlipAngle(0.5)).toBe(90);
    expect(upwardFlipAngle(1)).toBe(180);
    expect(upwardFlipAngle(-0.4)).toBe(0);
    expect(upwardFlipAngle(3)).toBe(180);
    expect(upwardFlipFaceOpacity(90)).toBe(1);
    expect(upwardFlipFaceOpacity(150)).toBeCloseTo(0.5);
    expect(upwardFlipFaceOpacity(180)).toBe(0);
    const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
    const flip = css.slice(css.indexOf("@keyframes ledger-flip-off"), css.indexOf(".ledger-face {"));
    expect(flip).toContain("rotateX(180deg)");
    expect(flip).toContain("rotateX(0deg)");
    expect(flip).not.toMatch(/rotateX\(\s*-/);
  });

  it("按上海日历日分页，页内从早到晚，不拿旧 updatedAt 编日子", () => {
    const late = shanghaiStamp("2026-12-01T16:00:00.000Z");
    const early = shanghaiStamp("2026-12-01T15:59:00.000Z");
    expect(early?.dayKey).toBe("2026-12-01");
    expect(early?.clock).toBe("23:59");
    expect(late?.dayKey).toBe("2026-12-02");
    expect(late?.clock).toBe("00:00");
    expect(late?.weekday).toBe("周三");

    const pages = buildLedgerBook(
      [
        event({
          id: "evening",
          at: "2026-12-02T06:20:00.000Z",
          memberId: partner,
          type: "item.create",
          title: "数学 · 五2",
          refs: ["math"],
          owner: "partner",
        }),
        event({
          id: "morning",
          at: "2026-12-02T00:01:00.000Z",
          memberId: self,
          type: "item.skip",
          title: "数学 · 五2",
          date: "2026-12-02",
          refs: ["math"],
          owner: "self",
        }),
        event({
          id: "yesterday",
          at: "2026-12-01T13:06:00.000Z",
          memberId: partner,
          type: "memory.photos.add",
          date: "2026-12-01",
          count: 3,
        }),
      ],
      self,
      { items: [{ id: "math" }], anniversaries: [], dayMemories: [] },
    );
    expect(pages.map((page) => page.label)).toEqual(["12月1日", "12月2日"]);
    expect(pages[1]?.weekday).toBe("周三");
    expect(pages[1]?.cards.map((card) => card.id)).toEqual(["morning", "evening"]);
    expect(pages[1]?.cards[0]).toMatchObject({
      kicker: "跳过了这一次",
      object: "数学 · 五2",
      chip: "12月2日",
      meta: "我 · 08:01",
    });
    expect(pages[1]?.cards[1]?.meta).toBe("对方 · 14:20");
    expect(pages[1]?.cards[1]?.kicker).toBe("写下了");
    expect(pages[0]?.cards[0]?.object).toBe("加了 3 张照片");
    expect(pages[0]?.cards[0]?.kicker).toBeUndefined();
    expect(pages[0]?.cards[0]?.photos).toEqual([]);
  });

  it("卡片按类型分开，操作者只留在时间那一行", () => {
    const memory: DayMemory = {
      date: "2026-12-01",
      note: "晚饭后去海边走了走",
      updatedAt: "2026-12-01T13:08:00.000Z",
      photos: [
        { id: "p1", file: "photo-one.jpg", mime: "image/jpeg", bytes: 12 },
        { id: "p2", file: "photo-two.jpg", mime: "image/jpeg", bytes: 12 },
        { id: "p3", file: "photo-three.jpg", mime: "image/jpeg", bytes: 12 },
      ],
    };
    const pages = buildLedgerBook(
      [
        event({
          id: "photos",
          at: "2026-12-01T13:06:00.000Z",
          memberId: partner,
          type: "memory.photos.add",
          date: "2026-12-01",
          count: 3,
        }),
        event({
          id: "note",
          at: "2026-12-01T13:08:00.000Z",
          memberId: partner,
          type: "memory.note",
          date: "2026-12-01",
          title: "晚饭后去海边走了走",
        }),
        event({
          id: "anniv",
          at: "2026-12-02T02:02:00.000Z",
          memberId: self,
          type: "anniversary.create",
          title: "在一起",
          date: "2020-09-17",
          refs: ["anniv-1"],
        }),
        event({
          id: "start",
          at: "2026-12-02T10:40:00.000Z",
          memberId: partner,
          type: "coexistence.start",
        }),
        event({
          id: "end",
          at: "2026-12-02T13:05:00.000Z",
          memberId: self,
          type: "coexistence.end",
          title: "一起吃饭",
          refs: ["shared-1"],
          owner: "shared",
        }),
        event({
          id: "name",
          at: "2026-12-02T01:12:00.000Z",
          memberId: partner,
          type: "profile.update",
          summary: "address",
        }),
        event({
          id: "gone",
          at: "2026-12-02T05:40:00.000Z",
          memberId: partner,
          type: "item.delete",
          title: "没了",
          refs: ["gone"],
          owner: "self",
        }),
      ],
      self,
      {
        items: [{ id: "shared-1" }],
        anniversaries: [{ id: "anniv-1", name: "在一起", date: "2020-09-17", yearly: true }],
        dayMemories: [memory],
      },
    );
    const flat = pages.flatMap((page) => page.cards);
    const photos = flat.find((card) => card.id === "photos");
    expect(photos?.photos.map((photo) => photo.id)).toEqual(["p1", "p2", "p3"]);
    expect(photos?.object).not.toContain("12月1日");
    expect(flat.find((card) => card.id === "note")).toMatchObject({
      kind: "note",
      kicker: "当天的短记",
      quote: "晚饭后去海边走了走",
      meta: "对方 · 21:08",
    });
    expect(flat.find((card) => card.id === "anniv")).toMatchObject({
      kind: "anniv",
      kicker: "记下了纪念日",
      object: "在一起",
      chip: "9月17日",
    });
    expect(flat.find((card) => card.id === "start")?.object).toBe("开始了共处");
    expect(flat.find((card) => card.id === "end")).toMatchObject({
      kind: "coex",
      kicker: "结束了共处",
      object: "写下了「一起吃饭」",
      target: { kind: "item", id: "shared-1" },
    });
    const profile = flat.find((card) => card.id === "name");
    expect(profile?.kind).toBe("profile");
    expect(profile?.object).toBe("改了对对方的称呼");
    expect(profile?.kicker).toBeUndefined();
    expect(flat.find((card) => card.id === "gone")).toMatchObject({
      kind: "gone",
      object: "删了我的「没了」",
      meta: "对方 · 13:40",
      target: null,
    });
    const text = JSON.stringify(flat);
    expect(text).not.toContain("已经不在了");
    expect(text).not.toContain("在一起的时间");
    expect(text).not.toContain("改了称呼");
  });
});
