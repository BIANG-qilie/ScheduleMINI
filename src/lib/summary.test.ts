import { beforeAll, describe, expect, it } from "vitest";
import {
  defaultConfig,
  emptyConfig,
  type AppConfig,
  type ScheduleItem,
} from "@/lib/config";
import { ensureHolidayData } from "@/lib/holidays";
import { summarizeWeek } from "@/lib/weekly-report";
import {
  computeSummary,
  computeSummaryFromUnknown,
  formatDeltaHours,
  hidesPartner,
  listHappenedOccurrences,
  rangeMinutes,
  readSummaryConfig,
  resolveSummarySpan,
  SummaryConfigError,
  type SummaryQuery,
} from "@/lib/summary";

beforeAll(async () => {
  await ensureHolidayData();
});

function item(partial: Partial<ScheduleItem> & Pick<ScheduleItem, "id" | "title">): ScheduleItem {
  return {
    start: "09:00",
    end: "10:00",
    weekdays: [1, 3],
    enabled: true,
    recurrence: "weekly",
    tag: "life",
    skippedDates: [],
    owner: "self",
    ...partial,
  } as ScheduleItem;
}

function configWith(items: ScheduleItem[], extra: Partial<AppConfig> = {}): AppConfig {
  const base = emptyConfig();
  return {
    ...base,
    couple: {
      ...base.couple,
      memberId: "self-1",
      partnerMemberId: "partner-1",
      inviteCode: "INVITE",
      pairedAt: "2026-01-01T00:00:00.000Z",
    },
    items,
    ...extra,
  };
}

const now = new Date(2026, 11, 27, 23, 0, 0, 0); // 周日晚上，本周已过完大半且当日日程已开始
const weekQuery = (partial: Partial<SummaryQuery> = {}): SummaryQuery => ({
  view: "overview",
  person: "all",
  tag: "all",
  range: "week",
  offset: 0,
  now,
  ...partial,
});

describe("汇总配置", () => {
  it("坏配置报错，不回退样例日程", () => {
    expect(() => readSummaryConfig({ version: 1 })).toThrow(SummaryConfigError);
    expect(() => computeSummaryFromUnknown({ items: "nope" }, weekQuery())).toThrow(
      SummaryConfigError,
    );
    const sampleTitles = defaultConfig().items.map((row) => row.title);
    try {
      computeSummaryFromUnknown("broken", weekQuery());
    } catch (error) {
      expect(error).toBeInstanceOf(SummaryConfigError);
    }
    const empty = computeSummary(emptyConfig(), weekQuery());
    expect(empty.overview?.happenedCount).toBe(0);
    expect(sampleTitles.length).toBeGreaterThan(0);
  });
});

describe("出现次数与周报小时", () => {
  it("每周一、三在一周内算两次", () => {
    const config = configWith([
      item({ id: "mw", title: "例会", weekdays: [1, 3], start: "09:00", end: "10:00" }),
    ]);
    const span = resolveSummarySpan(config, "week", 0, now);
    expect(span.start).toBe("2026-12-21");
    expect(span.end).toBe("2026-12-27");
    const happened = listHappenedOccurrences(config, span, "all", "all", now);
    expect(happened).toHaveLength(2);
    const overview = computeSummary(config, weekQuery()).overview!;
    expect(overview.happenedCount).toBe(2);
    expect(overview.totalMinutes).toBe(120);
  });

  it("同一周自己、对方、共同小时数与周报一致", () => {
    const items = [
      item({ id: "s", title: "自己的课", owner: "self", weekdays: [1, 2], start: "09:00", end: "12:00", tag: "work", workKind: "class", workPrimary: "数学" }),
      item({ id: "p", title: "对方加班", owner: "partner", weekdays: [3], start: "19:00", end: "21:00", tag: "work", workKind: "other" }),
      item({ id: "h", title: "一起吃饭", owner: "shared", weekdays: [5], start: "18:00", end: "20:00", tag: "life" }),
    ];
    const config = configWith(items);
    const span = { id: "2026-12-21", start: "2026-12-21", end: "2026-12-27", label: "本周" };
    const facts = summarizeWeek(items, span, {}, 7);
    const pastNow = new Date(2026, 11, 28, 8, 0, 0, 0);
    expect(rangeMinutes(config, span, "self", "all", pastNow, true)).toBe(facts.selfMinutes);
    expect(rangeMinutes(config, span, "partner", "all", pastNow, true)).toBe(facts.partnerMinutes);
    expect(rangeMinutes(config, span, "shared", "all", pastNow, true)).toBe(facts.sharedMinutes);
    expect(rangeMinutes(config, span, "all", "all", pastNow, true)).toBe(facts.totalMinutes);
  });
});

describe("排除规则", () => {
  it("跳过、停用、假日和手动放假不计入已发生", () => {
    const config = configWith(
      [
        item({
          id: "skip",
          title: "周一课",
          tag: "work",
          workKind: "class",
          workPrimary: "语文",
          weekdays: [1],
          skippedDates: ["2026-12-21"],
        }),
        item({
          id: "off",
          title: "已停",
          enabled: false,
          weekdays: [2],
        }),
        item({
          id: "holiday",
          title: "周五班",
          tag: "work",
          workKind: "other",
          weekdays: [5],
          start: "09:00",
          end: "12:00",
        }),
        item({
          id: "manual",
          title: "周二班",
          tag: "work",
          workKind: "other",
          weekdays: [2],
        }),
        item({
          id: "life",
          title: "散步",
          tag: "life",
          weekdays: [5],
          start: "18:00",
          end: "19:00",
        }),
      ],
      { dayOverrides: { "2026-12-22": "off", "2026-12-25": "off" } },
    );
    const overview = computeSummary(config, weekQuery()).overview!;
    expect(overview.happenedCount).toBe(1);
    expect(overview.skipCancelCount).toBeGreaterThanOrEqual(3);
    const pending = computeSummary(config, weekQuery({ view: "pending" })).pending!;
    expect(pending.skippedCount).toBe(1);
    expect(pending.holidayOffCount).toBeGreaterThanOrEqual(2);
    expect(pending.disabledCount).toBe(1);
  });

  it("法定假日免除工作周循环", () => {
    const holidayNow = new Date(2026, 8, 27, 23, 0, 0, 0);
    const config = configWith([
      item({
        id: "mid",
        title: "中秋课",
        tag: "work",
        workKind: "class",
        workPrimary: "科学",
        weekdays: [5],
        start: "09:00",
        end: "12:00",
      }),
    ]);
    const overview = computeSummary(
      config,
      weekQuery({ now: holidayNow }),
    ).overview!;
    expect(overview.happenedCount).toBe(0);
    expect(overview.skipCancelCount).toBe(1);
  });

  it("尚未到来的日程不算已发生", () => {
    const morning = new Date(2026, 11, 23, 8, 0, 0, 0);
    const config = configWith([
      item({ id: "later", title: "晚饭", weekdays: [3], start: "19:00", end: "20:00" }),
      item({
        id: "done",
        title: "早饭",
        recurrence: "once",
        date: "2026-12-23",
        weekdays: [],
        start: "07:00",
        end: "07:30",
      }),
    ]);
    const overview = computeSummary(config, weekQuery({ now: morning })).overview!;
    expect(overview.happenedCount).toBe(1);
    expect(overview.upcomingCount).toBe(1);
  });
});

describe("跨午夜与跨多天", () => {
  it("跨午夜按起止计时长，并记一次跨午夜", () => {
    const config = configWith([
      item({
        id: "night",
        title: "夜班",
        recurrence: "once",
        date: "2026-12-22",
        weekdays: [],
        start: "22:00",
        end: "06:00",
        tag: "work",
        workKind: "other",
      }),
    ]);
    const pastNow = new Date(2026, 11, 23, 8, 0, 0, 0);
    const overview = computeSummary(config, weekQuery({ now: pastNow })).overview!;
    expect(overview.happenedCount).toBe(1);
    expect(overview.totalMinutes).toBe(8 * 60);
    const time = computeSummary(config, weekQuery({ view: "time", now: pastNow })).time!;
    expect(time.overnightCount).toBe(1);
  });

  it("跨多天仅一次按一条计，并累计跨越天数", () => {
    const config = configWith([
      item({
        id: "trip",
        title: "出差",
        recurrence: "once",
        date: "2026-12-21",
        endDate: "2026-12-23",
        durationMinutes: 2 * 24 * 60 + 3 * 60,
        weekdays: [],
        start: "09:00",
        end: "12:00",
        tag: "work",
        workKind: "other",
      }),
    ]);
    const pastNow = new Date(2026, 11, 24, 8, 0, 0, 0);
    const overview = computeSummary(config, weekQuery({ now: pastNow })).overview!;
    expect(overview.happenedCount).toBe(1);
    expect(overview.totalMinutes).toBe(2 * 24 * 60 + 3 * 60);
    const time = computeSummary(config, weekQuery({ view: "time", now: pastNow })).time!;
    expect(time.multiDayCount).toBe(1);
    expect(time.multiDaySpanDays).toBe(3);
  });
});

describe("两人重叠与空档", () => {
  it("统计各忙各的重叠、共同空档和同一人重叠", () => {
    const config = configWith([
      item({
        id: "s1",
        title: "自己上午",
        owner: "self",
        recurrence: "once",
        date: "2026-12-21",
        weekdays: [],
        start: "09:00",
        end: "12:00",
      }),
      item({
        id: "s2",
        title: "自己重叠",
        owner: "self",
        recurrence: "once",
        date: "2026-12-21",
        weekdays: [],
        start: "11:00",
        end: "13:00",
      }),
      item({
        id: "p1",
        title: "对方上午",
        owner: "partner",
        recurrence: "once",
        date: "2026-12-21",
        weekdays: [],
        start: "10:00",
        end: "11:30",
      }),
    ]);
    const compare = computeSummary(config, weekQuery({ view: "compare" })).compare!;
    expect(compare.self.count).toBe(2);
    expect(compare.partner?.count).toBe(1);
    expect(compare.apartMinutes).toBe(120);
    expect(compare.selfOverlap.count).toBe(1);
    expect(compare.selfOverlap.minutes).toBe(60);
    expect(compare.emptyMinutes).toBeGreaterThan(0);
    expect(compare.busier).toBe("self");
  });

  it("单人模式不显示对方列", () => {
    const config = configWith(
      [item({ id: "s", title: "自己", owner: "self", weekdays: [1] })],
      { soloMode: true },
    );
    expect(hidesPartner(config)).toBe(true);
    const compare = computeSummary(config, weekQuery({ view: "compare" })).compare!;
    expect(compare.showPartner).toBe(false);
    expect(compare.partner).toBeNull();
    expect(compare.partnerOverlap).toBeNull();
  });
});

describe("标签细项", () => {
  it("工作拆出上课带读编程，并统计换课", () => {
    const config = configWith([
      item({
        id: "c1",
        title: "数学",
        tag: "work",
        workKind: "class",
        workPrimary: "数学",
        workSecondary: "高一 1 班",
        weekdays: [1],
        start: "08:00",
        end: "09:00",
      }),
      item({
        id: "swap",
        title: "代课",
        tag: "work",
        workKind: "class",
        workPrimary: "英语",
        recurrence: "once",
        date: "2026-12-22",
        weekdays: [],
        isCourseSwap: true,
        start: "10:00",
        end: "11:00",
      }),
      item({
        id: "t1",
        title: "带读",
        tag: "work",
        workKind: "tutoring",
        workSecondary: "二年级",
        weekdays: [3],
        start: "16:00",
        end: "17:00",
      }),
      item({
        id: "k1",
        title: "写代码",
        tag: "work",
        workKind: "coding",
        workPrimary: "念念笔记",
        weekdays: [4],
        start: "20:00",
        end: "22:00",
      }),
    ]);
    const category = computeSummary(
      config,
      weekQuery({ view: "category", tag: "work" }),
    ).category!;
    expect(category.mode).toBe("tag");
    if (category.mode !== "tag") return;
    expect(category.workKinds?.find((row) => row.key === "class")?.count).toBe(2);
    expect(category.courseSwapCount).toBe(1);
    expect(category.classSubjects?.some((row) => row.label.includes("数学"))).toBe(true);
    expect(category.tutoringTargets?.[0]?.label).toBe("二年级");
    expect(category.codingProjects?.[0]?.label).toBe("念念笔记");
    expect(category.classAverageMinutes).toBe(60);
  });

  it("交通、通话、娱乐按真实字段拆分", () => {
    const config = configWith([
      item({
        id: "go",
        title: "去学校",
        tag: "commute",
        origin: "家",
        destination: "学校",
        weekdays: [1],
        start: "07:30",
        end: "08:00",
      }),
      item({
        id: "call",
        title: "通话",
        tag: "call",
        callChannel: "wechat",
        weekdays: [2],
        start: "21:00",
        end: "21:30",
      }),
      item({
        id: "game",
        title: "开黑",
        tag: "game",
        gamePlatform: "pc",
        weekdays: [3],
        start: "20:00",
        end: "22:00",
      }),
    ]);
    const commute = computeSummary(config, weekQuery({ view: "category", tag: "commute" })).category!;
    const call = computeSummary(config, weekQuery({ view: "category", tag: "call" })).category!;
    const game = computeSummary(config, weekQuery({ view: "category", tag: "game" })).category!;
    expect(commute.mode === "tag" && commute.commuteRoutes?.[0]?.label).toBe("家 → 学校");
    expect(call.mode === "tag" && call.callChannels?.find((row) => row.key === "wechat")?.count).toBe(1);
    expect(game.mode === "tag" && game.gamePlatforms?.find((row) => row.key === "pc")?.count).toBe(1);
    expect(game.mode === "tag" && game.gamePlatforms?.find((row) => row.key === "switch")?.count).toBe(0);
  });

  it("全部标签列出九类和标题排行", () => {
    const config = configWith([
      item({ id: "a", title: "自习", tag: "study", weekdays: [1, 3], start: "19:00", end: "21:00" }),
      item({ id: "b", title: "晚饭", tag: "life", weekdays: [1], start: "18:00", end: "19:00" }),
    ]);
    const category = computeSummary(config, weekQuery({ view: "category" })).category!;
    expect(category.mode).toBe("all");
    if (category.mode !== "all") return;
    expect(category.tags).toHaveLength(9);
    expect(category.titles[0]?.title).toBe("自习");
    expect(category.longest?.title).toBe("自习");
  });
});

describe("共处、未到与日程以外", () => {
  it("共处分段、暂停和间隔按真实字段计算", () => {
    const config = configWith(
      [
        item({
          id: "cx1",
          title: "共处",
          owner: "shared",
          tag: "life",
          recurrence: "once",
          date: "2026-12-21",
          weekdays: [],
          start: "19:00",
          end: "21:00",
          note: "净时长 1 小时 30 分钟",
          coexistenceNodes: { cuts: ["20:00"], texts: ["吃饭", "散步"] },
        }),
        item({
          id: "cx2",
          title: "共处",
          owner: "shared",
          tag: "life",
          recurrence: "once",
          date: "2026-12-23",
          weekdays: [],
          start: "19:00",
          end: "20:00",
          note: "净时长 1 小时",
        }),
      ],
      {
        coexistence: {
          current: null,
          updatedAt: "",
          log: [
            {
              id: "log1",
              startedAt: new Date(2026, 11, 21, 19, 0, 0).toISOString(),
              endedAt: new Date(2026, 11, 21, 21, 0, 0).toISOString(),
              pauses: [
                {
                  pausedAt: new Date(2026, 11, 21, 20, 0, 0).toISOString(),
                  resumedAt: new Date(2026, 11, 21, 20, 30, 0).toISOString(),
                },
              ],
            },
          ],
        },
      },
    );
    const together = computeSummary(config, weekQuery({ view: "together" })).together!;
    expect(together.count).toBe(2);
    expect(together.totalMinutes).toBe(150);
    expect(together.pauseCount).toBeGreaterThanOrEqual(1);
    expect(together.pauseMinutes).toBeGreaterThan(0);
    expect(together.segmentedCount).toBe(1);
    expect(together.segmentCount).toBe(2);
    expect(together.segmentTexts.map((row) => row.label).sort()).toEqual(["吃饭", "散步"]);
    expect(together.gapDays).toEqual([2]);
    expect(together.lastDate).toBe("2026-12-23");
  });

  it("未到日程响应人和标签，并列出明细", () => {
    const morning = new Date(2026, 11, 23, 8, 0, 0, 0);
    const config = configWith([
      item({
        id: "later",
        title: "晚课",
        owner: "self",
        tag: "study",
        weekdays: [3],
        start: "19:00",
        end: "20:00",
      }),
      item({
        id: "partner",
        title: "对方的事",
        owner: "partner",
        tag: "life",
        weekdays: [3],
        start: "18:00",
        end: "19:00",
      }),
    ]);
    const pending = computeSummary(
      config,
      weekQuery({ view: "pending", person: "self", tag: "study", now: morning }),
    ).pending!;
    expect(pending.upcomingCount).toBe(1);
    expect(pending.upcoming[0]?.title).toBe("晚课");
    expect(pending.byTag.find((row) => row.tag === "study")?.count).toBe(1);
  });

  it("日程以外统计短记、照片、纪念日、倒数、备注和记录册", () => {
    const config = configWith(
      [
        item({
          id: "n",
          title: "带备注",
          note: "记得带伞",
          countdown: true,
          weekdays: [1],
        }),
      ],
      {
        dayMemories: [
          {
            date: "2026-12-21",
            note: "下雨",
            updatedAt: "2026-12-21T12:00:00.000Z",
            photos: [
              {
                id: "p1",
                file: "abcdefgh.jpg",
                mime: "image/jpeg",
                bytes: 1200,
              },
            ],
          },
        ],
        anniversaries: [
          { id: "a1", name: "相识", date: "2026-12-22", yearly: false },
        ],
        activity: [
          {
            id: "e1",
            at: "2026-12-21T10:00:00.000Z",
            memberId: "self-1",
            type: "item.create",
            date: "2026-12-21",
          },
          {
            id: "e2",
            at: "2026-12-22T10:00:00.000Z",
            memberId: "partner-1",
            type: "item.skip",
            date: "2026-12-22",
          },
        ],
      },
    );
    const beyond = computeSummary(config, weekQuery({ view: "beyond" })).beyond!;
    expect(beyond.noteDays).toBe(1);
    expect(beyond.photoCount).toBe(1);
    expect(beyond.anniversaryCount).toBe(1);
    expect(beyond.countdownCount).toBe(1);
    expect(beyond.notedItemCount).toBe(1);
    expect(beyond.created).toBe(1);
    expect(beyond.skipped).toBe(1);
    expect(beyond.byPerson.self).toBe(1);
    expect(beyond.byPerson.partner).toBe(1);
  });
});

describe("对比文案", () => {
  it("上一段对比写出多少小时", () => {
    expect(formatDeltaHours(120, 0)).toBe("多 2 小时");
    expect(formatDeltaHours(60, 180)).toBe("少 2 小时");
    expect(formatDeltaHours(90, 90)).toBe("持平");
  });
});
