import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { ScheduleItem } from "@/lib/config";
import { ensureHolidayData } from "@/lib/holidays";
import { curlLayers } from "@/lib/curl-layout";
import {
  buildWeeklyStory,
  dominantSharedTag,
  formatReportHours,
  lampIntensity,
  lampLitAmount,
  lampTintAmount,
  notifyWeek,
  pickLine,
  earliestReportDay,
  formatWeekRange,
  previewWeek,
  reportWeeks,
  scenePool,
  sharedApprox,
  shouldNotifyWeek,
  signatureScene,
  summarizeWeek,
  visibleMinutesOnDate,
  weekBlurb,
  zonedTime,
  type ReportLine,
} from "@/lib/weekly-report";
import {
  emptyWeeklyReportState,
  parseWeeklyReportState,
} from "@/lib/weekly-report-state";

beforeAll(async () => {
  await ensureHolidayData();
});

function item(partial: Partial<ScheduleItem> & Pick<ScheduleItem, "id" | "title">): ScheduleItem {
  return {
    start: "09:00",
    end: "12:00",
    weekdays: [1],
    enabled: true,
    recurrence: "weekly",
    tag: "life",
    skippedDates: [],
    ...partial,
  } as ScheduleItem;
}

const week = { id: "2026-09-21", start: "2026-09-21", end: "2026-09-27" };

describe("本周报告的周界", () => {
  it("周一 08:00 回顾上一周的周一到周日", () => {
    const monday = zonedTime("2026-12-07", "08:00");
    const reviewed = notifyWeek(monday);
    expect(reviewed).toEqual({
      id: "2026-11-30",
      start: "2026-11-30",
      end: "2026-12-06",
    });
    const before = new Date(monday.getTime() - 60_000);
    expect(notifyWeek(before).id).toBe("2026-11-23");
    expect(previewWeek(before)).toEqual(reviewed);
    expect(previewWeek(monday)).toEqual(reviewed);
    const sunday = zonedTime("2026-12-06", "22:00");
    expect(previewWeek(sunday).id).toBe("2026-11-23");
  });

  it("错过周一 08:00 后，这一周只通知一次", () => {
    const monday = zonedTime("2026-12-07", "08:00");
    const later = new Date(monday.getTime() + 3 * 24 * 60 * 60_000);
    const fresh = emptyWeeklyReportState();
    expect(shouldNotifyWeek(monday, fresh)?.id).toBe("2026-11-30");
    expect(shouldNotifyWeek(later, fresh)?.id).toBe("2026-11-30");
    expect(shouldNotifyWeek(new Date(monday.getTime() - 60_000), fresh)?.id).toBe("2026-11-23");
    const notified = { ...fresh, lastNotifiedWeekId: "2026-11-30" };
    expect(shouldNotifyWeek(later, notified)).toBeNull();
    expect(shouldNotifyWeek(monday, { ...fresh, lastViewedWeekId: "2026-11-30" })).toBeNull();
  });
});

describe("共同时长的说法和灯", () => {
  it("按小时分桶，0 不用这个空位", () => {
    expect(sharedApprox(0)).toBeNull();
    expect(sharedApprox(3)).toBe("两三个小时");
    expect(sharedApprox(3.01)).toBe("四五个小时");
    expect(sharedApprox(6)).toBe("四五个小时");
    expect(sharedApprox(6.01)).toBe("七八个小时");
    expect(sharedApprox(10)).toBe("七八个小时");
    expect(sharedApprox(10.01)).toBe("十来个小时");
    expect(sharedApprox(16)).toBe("十来个小时");
    expect(sharedApprox(16.01)).toBe("二十来个小时");
    expect(sharedApprox(24)).toBe("二十来个小时");
    expect(sharedApprox(30)).toBe("三十来个小时");
    expect(sharedApprox(36)).toBe("四十来个小时");
  });

  it("时长映射到灯罩亮度和着色，不改蒙版形状", () => {
    expect(lampIntensity(0)).toBeCloseTo(0.22);
    expect(lampIntensity(30.4)).toBeCloseTo(0.22 + (30.4 / 40) * 0.78);
    expect(lampIntensity(40)).toBeCloseTo(1);
    expect(lampIntensity(80)).toBe(1);
    expect(lampTintAmount(lampIntensity(30.4))).toBeCloseTo(0.62 + lampIntensity(30.4) * 0.35);
    expect(lampLitAmount(1)).toBeCloseTo(0.54);
    expect(lampLitAmount(0.22)).toBeCloseTo(0.06 + 0.22 * 0.48);
  });
});

describe("时长跟着现有的可见规则", () => {
  it("法定假日和自定义放假不计入工作标签", () => {
    const work = item({
      id: "class",
      title: "科学",
      tag: "work",
      weekdays: [5],
      start: "09:00",
      end: "12:00",
    });
    const life = item({
      id: "life",
      title: "散步",
      tag: "life",
      weekdays: [5],
      start: "09:00",
      end: "12:00",
    });
    expect(visibleMinutesOnDate(work, "2026-09-25", {})).toBe(0);
    expect(visibleMinutesOnDate(life, "2026-09-25", {})).toBe(180);
    const tuesday = item({
      id: "tue",
      title: "语文",
      tag: "work",
      weekdays: [2],
      start: "10:00",
      end: "11:00",
    });
    expect(visibleMinutesOnDate(tuesday, "2026-09-22", {})).toBe(60);
    expect(visibleMinutesOnDate(tuesday, "2026-09-22", { "2026-09-22": "off" })).toBe(0);
    const once = item({
      id: "once",
      title: "中秋家宴",
      tag: "work",
      recurrence: "once",
      date: "2026-09-25",
      weekdays: [],
      start: "18:00",
      end: "20:00",
    });
    expect(visibleMinutesOnDate(once, "2026-09-25", {})).toBe(120);
  });

  it("共同为 0 时跳过共同页，没有可核对的时刻就没有签名页", () => {
    const facts = summarizeWeek(
      [item({ id: "solo", title: "自己的课", owner: "self", weekdays: [1], start: "09:00", end: "12:00" })],
      week,
      {},
    );
    expect(facts.sharedMinutes).toBe(0);
    expect(signatureScene(facts)).toBeNull();
    const story = buildWeeklyStory([item({ id: "solo", title: "自己的课", owner: "self" })], week, {}, emptyWeeklyReportState());
    expect(story.pages.map((page) => page.id)).toEqual(["cover", "tone", "lamps", "share"]);
    const text = story.pages.map((page) => `${page.line.main}\n${page.line.sub}`).join("\n");
    expect(text).not.toContain("两盏心");
    expect(text).not.toContain("缺席");
    expect(text).not.toContain("约事");
    expect(text).not.toMatch(/\{[a-zA-Z]+\}/);
  });
});

describe("文案只在选中的场景里轮换", () => {
  it("标签句不漏进普通池，共同为 0 只用温暖组", () => {
    const calm = summarizeWeek(
      [
        item({ id: "s", title: "一起吃饭", owner: "shared", tag: "life", weekdays: [1, 2, 3, 4, 5], start: "18:00", end: "20:00" }),
      ],
      week,
      {},
    );
    expect(hoursOfShared(calm)).toBeGreaterThanOrEqual(8);
    expect(dominantSharedTag(calm)).toBeNull();
    expect(scenePool("tone", calm).every((line) => line.id.startsWith("tone.0."))).toBe(true);

    const calls = summarizeWeek(
      [
        item({ id: "c", title: "微信通话", owner: "shared", tag: "call", weekdays: [1, 2, 3, 4], start: "20:00", end: "22:00" }),
        item({ id: "g", title: "一局", owner: "shared", tag: "game", weekdays: [5], start: "21:00", end: "22:00" }),
      ],
      week,
      {},
    );
    expect(dominantSharedTag(calls)).toBe("call");
    const callPool = scenePool("tone", calls);
    expect(callPool.every((line) => line.id.startsWith("tone.3."))).toBe(true);
    expect(callPool.some((line) => line.main.includes("一起过了"))).toBe(false);

    const none = summarizeWeek([], week, {});
    expect(scenePool("tone", none).every((line) => line.id.startsWith("tone.2."))).toBe(true);
    expect(scenePool("cover", none).every((line) => line.id.startsWith("cover.2."))).toBe(true);
    expect(scenePool("lamps", none).every((line) => line.id.startsWith("lamps.3."))).toBe(true);
    expect(scenePool("shared", none)).toEqual([]);
  });

  it("同一分支里轮换，不跳到别的组", () => {
    const facts = summarizeWeek(
      [item({ id: "s", title: "晚饭", owner: "shared", tag: "life", weekdays: [1], start: "18:00", end: "20:00" })],
      week,
      {},
    );
    const pool = scenePool("tone", facts);
    const first = pickLine(pool, undefined) as ReportLine;
    const second = pickLine(pool, first.id) as ReportLine;
    expect(second.id).not.toBe(first.id);
    expect(second.id.startsWith(first.id.slice(0, "tone.1.".length))).toBe(true);
    expect(pool).toContainEqual(second);
  });

  it("同一晚两段共同通话才用签名的通话场景", () => {
    const facts = summarizeWeek(
      [
        item({
          id: "a",
          title: "微信通话",
          owner: "shared",
          tag: "call",
          recurrence: "once",
          date: "2026-09-21",
          weekdays: [],
          start: "17:08",
          end: "18:00",
        }),
        item({
          id: "b",
          title: "微信通话",
          owner: "shared",
          tag: "call",
          recurrence: "once",
          date: "2026-09-21",
          weekdays: [],
          start: "20:30",
          end: "21:10",
        }),
      ],
      week,
      {},
    );
    const scene = signatureScene(facts);
    expect(scene?.group).toBe(0);
    expect(scene?.slots.eventTitle).toBe("微信通话");
    expect(scene?.slots.timeA).toBe("17:08");
    expect(scene?.slots.timeB).toBe("20:30");
    const story = buildWeeklyStory(
      [
        item({
          id: "a",
          title: "微信通话",
          owner: "shared",
          tag: "call",
          recurrence: "once",
          date: "2026-09-21",
          weekdays: [],
          start: "17:08",
          end: "18:00",
        }),
        item({
          id: "b",
          title: "微信通话",
          owner: "shared",
          tag: "call",
          recurrence: "once",
          date: "2026-09-21",
          weekdays: [],
          start: "20:30",
          end: "21:10",
        }),
      ],
      week,
      {},
      emptyWeeklyReportState(),
    );
    expect(story.pages.map((page) => page.id)).toContain("signature");
    expect(story.pages.map((page) => page.id)).toContain("shared");
    const signature = story.pages.find((page) => page.id === "signature");
    expect(signature?.line.sub).toContain("17:08");
    expect(signature?.line.main).not.toContain("{");
  });

  it("一边的小时达到另一边两倍，就用更亮的那一组", () => {
    const facts = summarizeWeek(
      [
        item({ id: "me", title: "我的课", owner: "self", weekdays: [1, 2, 3, 4, 5], start: "09:00", end: "15:00" }),
        item({ id: "you", title: "对方的课", owner: "partner", weekdays: [1], start: "09:00", end: "12:00" }),
        item({ id: "us", title: "晚饭", owner: "shared", tag: "life", weekdays: [1], start: "18:00", end: "20:00" }),
      ],
      week,
      {},
    );
    expect(facts.sharedMinutes).toBeGreaterThan(0);
    expect(facts.selfMinutes).toBeGreaterThanOrEqual(facts.partnerMinutes * 2);
    expect(scenePool("lamps", facts).every((line) => line.id.startsWith("lamps.0."))).toBe(true);
  });
});

describe("周报列表", () => {
  const tuesday = zonedTime("2026-12-08", "10:00");

  it("从刚结束的一周往回列，每张卡是周一到周日", () => {
    const weeks = reportWeeks(tuesday, null);
    expect(weeks[0]).toEqual({ id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" });
    expect(weeks[1]).toEqual({ id: "2026-11-23", start: "2026-11-23", end: "2026-11-29" });
    expect(weeks).toHaveLength(12);
    for (const week of weeks) {
      expect(new Date(`${week.start}T12:00:00`).getDay()).toBe(1);
      expect(new Date(`${week.end}T12:00:00`).getDay()).toBe(0);
    }
    expect(formatWeekRange(weeks[0])).toBe("11月30日–12月6日");
    expect(formatWeekRange({ id: "2025-12-29", start: "2025-12-29", end: "2026-01-04" })).toBe(
      "2025年12月29日–2026年1月4日",
    );
    expect(formatWeekRange({ id: "2026-12-01", start: "2026-12-01", end: "2026-12-07" })).toBe(
      "12月1日–7日",
    );
  });

  it("更早的日程会把列表拉长，但不会无限往回", () => {
    const reached = reportWeeks(tuesday, "2026-01-05");
    expect(reached[0].start).toBe("2026-11-30");
    expect(reached[reached.length - 1]?.start <= "2026-01-05").toBe(true);
    expect(reached.length).toBeGreaterThan(12);
    expect(reached.length).toBeLessThanOrEqual(52);
    expect(reportWeeks(tuesday, "2020-01-06")).toHaveLength(52);
    expect(earliestReportDay([item({ id: "old", title: "旧", date: "2026-02-02", weekdays: [], recurrence: "once" })])).toBe(
      "2026-02-02",
    );
  });

  it("提要来自这一周的场景，不留空位", () => {
    const facts = summarizeWeek([], reportWeeks(tuesday, null)[0]);
    const line = weekBlurb(facts);
    expect(line).not.toMatch(/\{/);
    expect(line).not.toContain("两盏心");
    expect(line.length).toBeGreaterThan(0);
  });
});

describe("翻页纸张", () => {
  it("两个方向上，底下那页和静止页是同一张矩形", () => {
    const container = { width: 390, height: 700 };
    const inset = { side: 8, bottom: 10 };
    for (const direction of ["earlier", "newer"] as const) {
      const layers = curlLayers(container, inset, direction);
      expect(layers.incoming).toEqual(layers.settled);
      expect(layers.leaf).toEqual(layers.settled);
      expect(layers.incoming.width).toBe(374);
      expect(layers.incoming.height).toBe(690);
    }
  });

  it("记录册的底页不再套第二层边距，透视只包住叶子", () => {
    const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.ledger-phone \.ledger-under \.ledger-page\s*\{[^}]*margin:\s*0/);
    expect(css).toMatch(/\.ledger-tilt\s*\{[^}]*perspective:\s*1600px/);
    expect(css).not.toMatch(/\.ledger-stage\s*\{[^}]*perspective\s*:/);
    expect(css).toMatch(/\.ledger-under\s*\{[^}]*overflow:\s*hidden/);
    const report = readFileSync(new URL("../components/weekly-report.css", import.meta.url), "utf8");
    expect(report).not.toContain("mix-blend-mode");
    expect(report).toMatch(/\.report-under\s*\{[^}]*inset:\s*0/);
    expect(report).toMatch(/\.report-tilt\s*\{[^}]*perspective:\s*1600px/);
  });
});

describe("报告状态", () => {
  it("坏掉的记录当成没记过，文案里没有两盏心", () => {
    const copy = readFileSync(new URL("./weekly-report-copy.json", import.meta.url), "utf8");
    expect(copy).not.toContain("两盏心");
    expect(parseWeeklyReportState("nope")).toEqual(emptyWeeklyReportState());
    expect(parseWeeklyReportState({ templateIds: { tone: 3 } }).templateIds).toEqual({});
    expect(formatReportHours(1824)).toBe("30.4");
  });
});

function hoursOfShared(facts: { sharedMinutes: number }) {
  return facts.sharedMinutes / 60;
}
