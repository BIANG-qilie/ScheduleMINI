import { describe, expect, it } from "vitest";
import {
  emptyConfig,
  parseAppConfig,
  safeParseAppConfig,
} from "@/lib/config";
import { mergeCoexistenceLww } from "@/lib/sync/couple";
import {
  addCut,
  addOpenCut,
  addSuggestedCut,
  describeLive,
  assessNodes,
  dragCutTo,
  formatAxisClock,
  hiddenAxisCuts,
  moveCut,
  normalizeCoexistenceNodes,
  removeCut,
  setSegmentText,
  type CoexistenceNodes,
} from "@/lib/coexistence-nodes";

const afternoon = { date: "2026-12-13", start: "16:40", end: "18:21" };

function nodes(cuts: string[], texts: string[]): CoexistenceNodes {
  return { cuts, texts };
}

describe("截断点分段", () => {
  it("截断点把整段切开，每段带自己的内容和时长", () => {
    const viewed = assessNodes(
      afternoon,
      nodes(["17:10", "18:00"], ["散步", "吃饭", "回家"]),
    );
    expect(viewed.ok).toBe(true);
    expect(viewed.segments.map((segment) => segment.start + "–" + segment.end)).toEqual([
      "16:40–17:10",
      "17:10–18:00",
      "18:00–18:21",
    ]);
    expect(viewed.segments.map((segment) => segment.text)).toEqual(["散步", "吃饭", "回家"]);
    expect(viewed.segments.map((segment) => segment.minutes)).toEqual([30, 50, 21]);
  });

  it("后加的截断点插进对应的一段，左边留下原文，右边先空着", () => {
    const first = addCut(undefined, afternoon, "18:00");
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const named = setSegmentText(first.nodes, 0, "出门");
    const second = addCut(named, afternoon, "17:10");
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.nodes.cuts).toEqual(["17:10", "18:00"]);
    expect(second.nodes.texts).toEqual(["出门", "", ""]);
  });

  it("内容可以为空", () => {
    const viewed = assessNodes(afternoon, nodes(["17:10"], ["", ""]));
    expect(viewed.ok).toBe(true);
    expect(viewed.segments.map((segment) => segment.text)).toEqual(["", ""]);
  });

  it("没有截断点时整段还是一段", () => {
    const viewed = assessNodes(afternoon, undefined);
    expect(viewed.ok).toBe(true);
    expect(viewed.cuts).toEqual([]);
    expect(viewed.segments).toHaveLength(1);
    expect(viewed.segments[0]).toMatchObject({ start: "16:40", end: "18:21", text: "" });
  });

  it("跨过午夜时按时间轴放截断点", () => {
    const viewed = assessNodes(
      { date: "2026-12-13", start: "23:30", end: "01:15" },
      nodes(["00:10"], ["夜路", "到家"]),
    );
    expect(viewed.ok).toBe(true);
    expect(viewed.segments.map((segment) => `${segment.start}–${segment.end}`)).toEqual([
      "23:30–00:10",
      "00:10–01:15",
    ]);
    expect(viewed.segments.map((segment) => segment.minutes)).toEqual([40, 65]);
  });
});

describe("重合截断点", () => {
  it("和已有截断点重合时不切开", () => {
    const current = nodes(["17:10"], ["散步", ""]);
    const again = addCut(current, afternoon, "17:10");
    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.message).toMatch(/重合/);
    expect(assessNodes(afternoon, current).segments).toHaveLength(2);
  });

  it("落在开始或结束上时不切开", () => {
    expect(addCut(undefined, afternoon, "16:40").ok).toBe(false);
    expect(addCut(undefined, afternoon, "18:21").ok).toBe(false);
    const onEnd = assessNodes(afternoon, nodes(["18:21"], ["散步", ""]));
    expect(onEnd.ok).toBe(false);
    expect(onEnd.segments).toEqual([]);
    expect(onEnd.message).toMatch(/18:21/);
    expect(onEnd.message).toMatch(/结束/);
  });

  it("进行中的轴保留已经切开的段，并把当前分钟留在末尾", () => {
    const started = new Date(2026, 11, 13, 16, 40, 0);
    const now = new Date(2026, 11, 13, 18, 21, 0);
    const live = describeLive(
      started,
      now,
      nodes(["17:10", "18:00"], ["散步", "吃饭", "回家"]),
    );
    expect(live.ok).toBe(true);
    expect(live.segments.map((segment) => segment.text)).toEqual(["散步", "吃饭", "回家"]);
    expect(live.segments.map((segment) => `${segment.start}–${segment.end}`)).toEqual([
      "16:40–17:10",
      "17:10–18:00",
      "18:00–18:21",
    ]);
  });

  it("进行中这一分钟可以截，和开始同一分钟不行", () => {
    const started = new Date(2026, 11, 13, 16, 40, 0);
    const sameMinute = new Date(2026, 11, 13, 16, 40, 20);
    const later = new Date(2026, 11, 13, 18, 21, 0);
    expect(addOpenCut(undefined, started, sameMinute).ok).toBe(false);
    const added = addOpenCut(undefined, started, later);
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.nodes.cuts).toEqual(["18:21"]);
    const again = addOpenCut(added.nodes, started, new Date(2026, 11, 13, 18, 21, 40));
    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.message).toMatch(/分割点/);
  });
});

describe("改起止后的截断点", () => {
  it("落在新范围外的截断点留在原处，不生成错乱的段", () => {
    const current = nodes(["17:10", "18:00"], ["散步", "吃饭", "回家"]);
    const snapshot = structuredClone(current);
    const shrunk = assessNodes({ ...afternoon, end: "17:30" }, current);
    expect(current).toEqual(snapshot);
    expect(shrunk.ok).toBe(false);
    expect(shrunk.segments).toEqual([]);
    expect(shrunk.message).toMatch(/18:00/);
    expect(shrunk.cuts.find((cut) => cut.at === "17:10")?.status).toBe("inside");
    expect(shrunk.cuts.find((cut) => cut.at === "18:00")?.status).not.toBe("inside");

    const restored = assessNodes(afternoon, current);
    expect(restored.ok).toBe(true);
    expect(restored.segments.map((segment) => segment.text)).toEqual(["散步", "吃饭", "回家"]);
  });

  it("开始时间盖过截断点时同样指出来", () => {
    const viewed = assessNodes(
      { ...afternoon, start: "17:30" },
      nodes(["17:10", "18:00"], ["散步", "吃饭", "回家"]),
    );
    expect(viewed.ok).toBe(false);
    expect(viewed.segments).toEqual([]);
    expect(viewed.message).toMatch(/17:10/);
  });

  it("可以把截断点挪回范围内，不能挪到另一点上", () => {
    const current = nodes(["17:10", "18:00"], ["散步", "吃饭", "回家"]);
    const blocked = moveCut(current, { ...afternoon, end: "17:30" }, 1, "18:00");
    expect(blocked.ok).toBe(false);
    const moved = moveCut(current, { ...afternoon, end: "17:30" }, 1, "17:20");
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.nodes.cuts).toEqual(["17:10", "17:20"]);
    expect(moved.nodes.texts).toEqual(["散步", "吃饭", "回家"]);
    const clash = moveCut(moved.nodes, afternoon, 1, "17:10");
    expect(clash.ok).toBe(false);
  });

  it("没有两分钟的空档就不再加截断点", () => {
    const tight = { date: "2026-12-13", start: "16:40", end: "16:42" };
    const placed = addSuggestedCut(nodes(["16:41"], ["", ""]), tight);
    expect(placed.ok).toBe(false);
    if (placed.ok) return;
    expect(placed.message).toMatch(/没有空档/);
  });
});

describe("拖动分割点", () => {
  const night = { date: "2026-12-13", start: "21:47", end: "04:01" };
  const current = nodes(["23:33", "01:20"], ["散步", "吃饭", "回家"]);

  function atMs(hhmm: string) {
    const viewed = assessNodes(night, current);
    const hit = viewed.segments.find((segment) => segment.start === hhmm || segment.end === hhmm);
    if (!hit) throw new Error(hhmm);
    return hit.start === hhmm ? hit.startMs : hit.endMs;
  }

  it("松手落在最近的一分钟，分段内容还留在原来的段上", () => {
    const viewed = assessNodes(night, current);
    const target = viewed.segments[1].startMs + 30 * 60_000 + 20_000;
    const moved = dragCutTo(current, night, 0, target);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.nodes.cuts).toEqual(["00:03", "01:20"]);
    expect(moved.nodes.texts).toEqual(["散步", "吃饭", "回家"]);
    const again = assessNodes(night, moved.nodes);
    expect(again.segments.map((segment) => segment.text)).toEqual(["散步", "吃饭", "回家"]);
    expect(again.segments.map((segment) => `${segment.start}–${segment.end}`)).toEqual([
      "21:47–00:03",
      "00:03–01:20",
      "01:20–04:01",
    ]);
  });

  it("拖到开始、结束或相邻分割点上时停在允许的最近一分钟", () => {
    const ontoStart = dragCutTo(current, night, 0, atMs("21:47") - 5 * 60_000);
    const ontoNext = dragCutTo(current, night, 0, atMs("01:20"));
    const ontoEnd = dragCutTo(current, night, 1, atMs("04:01") + 10 * 60_000);
    const ontoPrev = dragCutTo(current, night, 1, atMs("23:33"));
    expect(ontoStart.ok && ontoStart.nodes.cuts).toEqual(["21:48", "01:20"]);
    expect(ontoNext.ok && ontoNext.nodes.cuts).toEqual(["01:19", "01:20"]);
    expect(ontoEnd.ok && ontoEnd.nodes.cuts).toEqual(["23:33", "04:00"]);
    expect(ontoPrev.ok && ontoPrev.nodes.cuts).toEqual(["23:33", "23:34"]);
    for (const result of [ontoStart, ontoNext, ontoEnd, ontoPrev]) {
      if (!result.ok) continue;
      expect(result.nodes.texts).toEqual(["散步", "吃饭", "回家"]);
    }
  });
});

describe("轴上的时间", () => {
  const home = "2026-12-13";
  const at = (day: number, hour: number, minute: number) =>
    new Date(2026, 11, day, hour, minute).getTime();

  it("午夜之后写成日期加钟点，和周视图的 14日 00:00 同一类", () => {
    expect(formatAxisClock(at(13, 21, 23), home)).toBe("21:23");
    expect(formatAxisClock(at(13, 23, 28), home)).toBe("23:28");
    expect(formatAxisClock(at(14, 1, 47), home)).toBe("14日 01:47");
    expect(formatAxisClock(at(14, 15, 4), home)).toBe("14日 15:04");
  });

  it("开始已经在下一天时，也写它实际的日期", () => {
    expect(formatAxisClock(at(14, 1, 47), home)).toBe("14日 01:47");
    expect(formatAxisClock(at(14, 15, 4), home)).toBe("14日 15:04");
  });
});

describe("轴上挤在一起的分割点", () => {
  const start = { left: 0, right: 42 };
  const end = { left: 196, right: 280 };

  it("会叠上开始或结束的不画，离得开的留下", () => {
    const hidden = hiddenAxisCuts(
      [
        { index: 0, left: 12, right: 54 },
        { index: 1, left: 70, right: 112 },
      ],
      start,
      end,
    );
    expect(hidden).toEqual([0]);
  });

  it("带日期的字更宽，原来放得下的钟点也会被收起", () => {
    const narrow = hiddenAxisCuts([{ index: 0, left: 52, right: 94 }], start, end);
    const wide = hiddenAxisCuts([{ index: 0, left: 20, right: 106 }], start, end);
    expect(narrow).toEqual([]);
    expect(wide).toEqual([0]);
  });

  it("前一个收起后，后面不叠的仍画出来", () => {
    const hidden = hiddenAxisCuts(
      [
        { index: 0, left: 12, right: 54 },
        { index: 1, left: 120, right: 162 },
      ],
      start,
      end,
    );
    expect(hidden).toEqual([0]);
  });
});

describe("去掉截断点", () => {
  it("去掉一个截断点后两段合成一段，两边的内容都还在", () => {
    const merged = removeCut(nodes(["17:10", "18:00"], ["散步", "吃饭", "回家"]), 0);
    expect(merged?.cuts).toEqual(["18:00"]);
    expect(merged?.texts).toEqual(["散步 · 吃饭", "回家"]);
  });
});

describe("旧数据没有节点", () => {
  it("合法节点写在日程和进行中的共处上", () => {
    const parsed = parseAppConfig({
      version: 1,
      showHolidays: true,
      widgetVisible: true,
      coexistence: {
        current: {
          id: "live",
          startedAt: "2026-12-13T08:40:00.000Z",
          pauses: [],
          coexistenceNodes: { cuts: ["17:10"], texts: ["散步", ""] },
        },
        updatedAt: "2026-12-13T08:40:00.000Z",
        log: [],
      },
      items: [
        {
          id: "kept",
          start: "16:40",
          end: "18:21",
          title: "共处",
          weekdays: [],
          enabled: true,
          recurrence: "once",
          date: "2026-12-13",
          coexistenceNodes: {
            cuts: ["17:10", "18:00"],
            texts: ["散步", "吃饭", "回家"],
          },
        },
      ],
    });
    expect(parsed.items[0].coexistenceNodes).toEqual({
      cuts: ["17:10", "18:00"],
      texts: ["散步", "吃饭", "回家"],
    });
    expect(parsed.coexistence.current?.coexistenceNodes).toEqual({
      cuts: ["17:10"],
      texts: ["散步", ""],
    });
  });

  it("没有节点字段的日程和进行中的共处都能打开", () => {
    const parsed = parseAppConfig({
      version: 1,
      showHolidays: true,
      widgetVisible: true,
      coexistence: {
        current: {
          id: "old-session",
          startedAt: "2026-12-13T08:40:00.000Z",
          pauses: [],
        },
        updatedAt: "2026-12-13T08:40:00.000Z",
        log: [],
      },
      items: [
        {
          id: "old-item",
          start: "09:00",
          end: "10:00",
          title: "旧日程",
          weekdays: [1],
          enabled: true,
        },
      ],
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].title).toBe("旧日程");
    expect(parsed.items[0].coexistenceNodes).toBeUndefined();
    expect(parsed.coexistence.current?.coexistenceNodes).toBeUndefined();
    expect(parsed.items.some((item) => item.id.startsWith("sample-"))).toBe(false);
  });

  it("坏掉的节点字段不会把整份日程换成样例", () => {
    const parsed = parseAppConfig({
      version: 1,
      showHolidays: true,
      widgetVisible: true,
      items: [
        {
          id: "keep",
          start: "09:00",
          end: "10:00",
          title: "留下",
          weekdays: [1],
          enabled: true,
          coexistenceNodes: "坏了",
        },
      ],
    });
    expect(parsed.items.map((item) => item.title)).toEqual(["留下"]);
    expect(parsed.items[0].coexistenceNodes).toBeUndefined();
    expect(emptyConfig().items).toEqual([]);
    expect(parsed.items.some((item) => item.title === "早餐或开工")).toBe(false);
  });

  it("整份配置不是 JSON 对象时仍然解析失败", () => {
    expect(safeParseAppConfig({ version: 1, items: "bad" }).success).toBe(false);
    expect(normalizeCoexistenceNodes("坏了")).toBeUndefined();
  });
});

describe("共处会话同步节点", () => {
  it("后写的进行中会话带着截断点", () => {
    const local = {
      current: {
        id: "s",
        startedAt: "2026-12-13T08:40:00.000Z",
        pauses: [] as { pausedAt: string; resumedAt?: string }[],
      },
      updatedAt: "2026-12-13T08:40:00.000Z",
    };
    const remote = {
      current: {
        id: "s",
        startedAt: "2026-12-13T08:40:00.000Z",
        pauses: [],
        coexistenceNodes: nodes(["17:10"], ["散步", ""]),
      },
      updatedAt: "2026-12-13T09:00:00.000Z",
    };
    expect(mergeCoexistenceLww(local, remote)?.current?.coexistenceNodes).toEqual(
      nodes(["17:10"], ["散步", ""]),
    );
  });
});
