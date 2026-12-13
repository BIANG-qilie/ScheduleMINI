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
    expect(again.message).toMatch(/已经截过/);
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
