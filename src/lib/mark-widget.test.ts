import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { readAnniversary } from "@/lib/anniversary";
import { clockPartsBetween, readCountdown, type CountdownDisplay } from "@/lib/countdown";
import {
  DEFAULT_SHARED_COLOR,
  emptyConfig,
  parseAppConfig,
  type ScheduleItem,
} from "@/lib/config";
import { ensureHolidayData } from "@/lib/holidays";
import {
  MARK_WIDGET_SNAPSHOT_FILE,
  buildMarkWidgetSnapshot,
  markToolsTarget,
  nextMarkBoundary,
  renderMarkPin,
  type MarkFace,
  type MarkPin,
  type MarkWidgetSnapshot,
} from "@/lib/mark-widget";
import { TAG_BAR } from "@/lib/schedule-style";
import { buildWidgetSnapshot } from "@/lib/widget-snapshot";

beforeAll(async () => {
  await ensureHolidayData();
});

function item(partial: Record<string, unknown>): ScheduleItem {
  return parseAppConfig({
    ...emptyConfig(),
    items: [
      {
        id: "item",
        start: "09:00",
        end: "10:00",
        title: "事项",
        weekdays: [1],
        enabled: true,
        recurrence: "weekly",
        tag: "life",
        owner: "self",
        skippedDates: [],
        countdown: true,
        ...partial,
      },
    ],
  }).items[0];
}

function config(options: {
  items?: unknown[];
  anniversaries?: Record<string, unknown>[];
  couple?: Record<string, unknown>;
}) {
  const base = emptyConfig();
  return parseAppConfig({
    ...base,
    couple: { ...base.couple, ...options.couple },
    items: options.items ?? [],
    anniversaries: options.anniversaries ?? [],
  });
}

function faceText(face: MarkFace) {
  return JSON.stringify(face);
}

function expectNoSeconds(face: MarkFace) {
  expect(faceText(face)).not.toContain("秒");
  expect(faceText(face)).not.toContain("还有 0");
  expect(faceText(face)).not.toContain("还要 0");
  expect(faceText(face)).not.toContain("距今 0");
}

describe("mark widget snapshot", () => {
  it("writes a separate file and leaves the home snapshot parser shape alone", async () => {
    expect(MARK_WIDGET_SNAPSHOT_FILE).toBe("mark-widget-snapshot.json");
    const now = new Date(2026, 10, 4, 9, 30, 0);
    const app = config({
      anniversaries: [
        { id: "wed", name: "结婚纪念日", date: "2018-11-04", yearly: true },
      ],
      items: [
        {
          id: "read",
          title: "晨读",
          tag: "study",
          weekdays: [1],
          countdown: true,
          enabled: true,
          start: "09:00",
          end: "10:00",
        },
      ],
    });
    const home = await buildWidgetSnapshot(app, now);
    expect(home.version).toBe(1);
    expect(JSON.stringify(home)).not.toContain("anniversaries");
    expect(JSON.stringify(home)).not.toContain("结婚纪念日");
    const marks = await buildMarkWidgetSnapshot(app, now);
    expect(marks.version).toBe(1);
    expect(marks.untilMs).toBeGreaterThan(now.getTime());
    expect(marks.anniversaries.map((entry) => entry.name)).toEqual(["结婚纪念日"]);
    expect(marks.countdowns.map((entry) => entry.title)).toEqual(["晨读"]);
  });

  it("stores the tools-page title, tag rail, and owner colors", async () => {
    const now = new Date(2026, 10, 4, 8, 0, 0);
    const marks = await buildMarkWidgetSnapshot(
      config({
        couple: { selfColor: "#0f766e", partnerColor: "#a21caf" },
        items: [
          {
            id: "self",
            title: "散步",
            tag: "life",
            owner: "self",
            countdown: true,
            weekdays: [3],
            start: "09:00",
            end: "10:00",
            enabled: true,
          },
          {
            id: "pair",
            title: "晚饭",
            tag: "social",
            owner: "shared",
            countdown: true,
            weekdays: [3],
            start: "09:00",
            end: "10:00",
            enabled: true,
          },
          {
            id: "them",
            title: "课",
            tag: "study",
            owner: "partner",
            countdown: true,
            weekdays: [3],
            start: "09:00",
            end: "10:00",
            enabled: true,
          },
          {
            id: "plain",
            title: "不倒数",
            tag: "life",
            weekdays: [3],
            start: "09:00",
            end: "10:00",
            enabled: true,
          },
        ],
      }),
      now,
    );
    const byId = Object.fromEntries(marks.countdowns.map((entry) => [entry.id, entry]));
    expect(byId.plain).toBeUndefined();
    expect(byId.self).toMatchObject({
      title: "散步",
      tagColor: TAG_BAR.life,
      ownerColor: "#0f766e",
    });
    expect(byId.pair.ownerColor).toBe(DEFAULT_SHARED_COLOR);
    expect(byId.them.ownerColor).toBe("#a21caf");
    expect(byId.them.tagColor).toBe(TAG_BAR.study);
  });
});

describe("mark widget face", () => {
  const anniversary = {
    id: "wed",
    name: "结婚纪念日",
    date: "2018-11-04",
    yearly: true,
  };
  const once = {
    id: "night",
    name: "见面",
    date: "2026-11-04",
    yearly: false,
  };

  function snapshot(partial: Partial<MarkWidgetSnapshot> = {}): MarkWidgetSnapshot {
    return {
      version: 1,
      untilMs: Date.parse("2027-11-01T00:00:00"),
      anniversaries: [anniversary, once],
      countdowns: [],
      ...partial,
    };
  }

  it("shows a day count, and on the day the short rose phrase instead of 0", () => {
    const pin: MarkPin = { kind: "anniversary", id: "wed" };
    const ahead = renderMarkPin(snapshot(), pin, new Date(2026, 4, 10, 12, 0, 0));
    const reading = readAnniversary(
      { name: anniversary.name, date: anniversary.date, yearly: true },
      "2026-05-10",
    );
    expect(ahead).toEqual({
      kind: "anniversary",
      mode: "count",
      days: reading.days,
      title: "第 8 次 结婚纪念日",
    });
    expect(ahead.kind === "anniversary" && ahead.mode === "count" && ahead.days).toBeGreaterThan(0);
    expectNoSeconds(ahead);

    const today = renderMarkPin(snapshot(), pin, new Date(2026, 10, 4, 23, 0, 0));
    expect(today).toEqual({
      kind: "anniversary",
      mode: "today",
      phrase: "今天就是第 8 次",
      title: "结婚纪念日",
    });
    expectNoSeconds(today);
    expect(faceText(today)).not.toContain('"days"');

    const past = renderMarkPin(
      snapshot(),
      { kind: "anniversary", id: "night" },
      new Date(2026, 10, 7, 8, 0, 0),
    );
    expect(past).toEqual({
      kind: "anniversary",
      mode: "count",
      days: 3,
      title: "见面",
    });
    const onDay = renderMarkPin(
      snapshot(),
      { kind: "anniversary", id: "night" },
      new Date(2026, 10, 4, 0, 30, 0),
    );
    expect(onDay).toEqual({
      kind: "anniversary",
      mode: "today",
      phrase: "就是今天",
      title: "见面",
    });
  });

  it("rolls the anniversary count at the next local midnight", () => {
    const pin: MarkPin = { kind: "anniversary", id: "night" };
    const now = new Date(2026, 10, 4, 23, 50, 12);
    const marks = snapshot();
    const boundary = nextMarkBoundary(marks, [pin], now);
    expect(boundary).toBe(new Date(2026, 10, 5, 0, 0, 0, 0).getTime());
    expect(renderMarkPin(marks, pin, now).kind === "anniversary" && renderMarkPin(marks, pin, now)).toMatchObject({
      mode: "today",
      phrase: "就是今天",
    });
    expect(renderMarkPin(marks, pin, new Date(boundary! + 500))).toMatchObject({
      mode: "count",
      days: 1,
      title: "见面",
    });
  });

  it("shows countdown days, then hours and minutes, and never seconds", () => {
    const start = new Date(2026, 10, 8, 12, 0, 8);
    const countdown = {
      id: "trip",
      title: "出发",
      tagColor: TAG_BAR.life,
      ownerColor: "#0f766e",
      continues: false,
      fallbackEndDate: "2026-11-08",
      windows: [
        {
          startDate: "2026-11-08",
          start: "12:00",
          endDate: "2026-11-08",
          end: "13:00",
        },
      ],
    };
    const marks = snapshot({ countdowns: [countdown] });
    const pin: MarkPin = { kind: "countdown", id: "trip" };
    const daysNow = new Date(start.getTime() - (2 * 86_400_000 + 3 * 3_600_000));
    const daysFace = renderMarkPin(marks, pin, daysNow);
    expect(daysFace).toEqual({
      kind: "countdown",
      mode: "days",
      days: 2,
      title: "出发",
      tagColor: TAG_BAR.life,
      ownerColor: "#0f766e",
    });
    expectNoSeconds(daysFace);

    const soon = new Date(start.getTime() - (3 * 3_600_000 + 12 * 60_000 + 8_000));
    const clockFace = renderMarkPin(marks, pin, soon);
    expect(clockFace).toEqual({
      kind: "countdown",
      mode: "clock",
      hours: 3,
      minutes: 12,
      title: "出发",
      tagColor: TAG_BAR.life,
      ownerColor: "#0f766e",
    });
    expectNoSeconds(clockFace);

    const boundary = nextMarkBoundary(marks, [pin], soon);
    const minute = new Date(soon);
    minute.setSeconds(0, 0);
    minute.setMinutes(minute.getMinutes() + 1);
    expect(boundary).toBe(minute.getTime());
  });

  it("keeps 进行中, the day count, and 结束在 off the tile at the same time", () => {
    const weekly = item({ id: "week", title: "晨读", weekdays: [1] });
    const duringNow = new Date(2026, 10, 2, 9, 30, 0);
    const afterNow = new Date(2026, 10, 2, 10, 30, 0);
    const endedItem = item({
      id: "night",
      title: "夜班工作",
      recurrence: "once",
      date: "2026-03-01",
      weekdays: [],
      start: "09:00",
      end: "12:00",
    });
    const endedNow = new Date(2026, 2, 2, 8, 0, 0);

    return Promise.all([
      buildMarkWidgetSnapshot(config({ items: [weekly] }), duringNow),
      buildMarkWidgetSnapshot(config({ items: [endedItem] }), endedNow),
    ]).then(([live, done]) => {
      const during = renderMarkPin(live, { kind: "countdown", id: "week" }, duringNow);
      expect(during).toEqual({ kind: "countdown", mode: "during" });
      expectNoSeconds(during);

      const nextFace = renderMarkPin(live, { kind: "countdown", id: "week" }, afterNow);
      expect(nextFace.kind).toBe("countdown");
      if (nextFace.kind !== "countdown") return;
      expect(nextFace.mode === "during" || nextFace.mode === "ended").toBe(false);
      const reading = readCountdown(weekly, afterNow);
      expect(reading.mode).toBe("before");
      if (reading.mode !== "before") return;
      if (reading.parts.days >= 1) {
        expect(nextFace).toMatchObject({ mode: "days", days: reading.parts.days });
      } else {
        expect(nextFace).toMatchObject({
          mode: "clock",
          hours: reading.parts.hours,
          minutes: reading.parts.minutes,
        });
      }

      const ended = renderMarkPin(done, { kind: "countdown", id: "night" }, endedNow);
      expect(ended).toEqual({
        kind: "countdown",
        mode: "ended",
        sentence: "结束在 2026年3月1日",
        title: "夜班工作",
      });
      expect(faceText(ended)).not.toContain("进行中");
      expectNoSeconds(ended);

      const boundary = nextMarkBoundary(live, [{ kind: "countdown", id: "week" }], duringNow);
      expect(boundary).toBe(new Date(2026, 10, 2, 10, 0, 0, 0).getTime());
      const flipped = renderMarkPin(live, { kind: "countdown", id: "week" }, new Date(boundary! + 500));
      expect(flipped.kind).toBe("countdown");
      if (flipped.kind === "countdown") expect(flipped.mode).not.toBe("during");
    });
  });

  it("moves a weekly countdown to the next occurrence instead of ending it", async () => {
    const weekly = item({ id: "week", title: "晨读", weekdays: [1], start: "09:00", end: "10:00" });
    const now = new Date(2026, 10, 2, 10, 30, 0);
    const marks = await buildMarkWidgetSnapshot(config({ items: [weekly] }), now);
    const face = renderMarkPin(marks, { kind: "countdown", id: "week" }, now);
    const reading = readCountdown(weekly, now);
    expect(reading.mode).toBe("before");
    expect(face.kind).toBe("countdown");
    if (face.kind !== "countdown" || reading.mode !== "before") return;
    expect(face.mode).not.toBe("ended");
    expect(face.mode).not.toBe("during");
    expect(marks.countdowns[0]?.continues).toBe(true);
    if (face.mode === "days") expect(face.days).toBe(reading.parts.days);
    if (face.mode === "clock") {
      expect(face.hours).toBe(reading.parts.hours);
      expect(face.minutes).toBe(reading.parts.minutes);
    }
  });

  it("asks to open the app once a continuing countdown runs past the stored windows", () => {
    const marks = snapshot({
      countdowns: [
        {
          id: "week",
          title: "晨读",
          tagColor: TAG_BAR.study,
          ownerColor: "#0f766e",
          continues: true,
          fallbackEndDate: "2026-11-02",
          windows: [
            {
              startDate: "2026-11-02",
              start: "09:00",
              endDate: "2026-11-02",
              end: "10:00",
            },
          ],
        },
      ],
    });
    const face = renderMarkPin(marks, { kind: "countdown", id: "week" }, new Date(2026, 10, 2, 11, 0, 0));
    expect(face).toEqual({ kind: "empty", message: "打开念念笔记更新" });
  });

  it("fills a missing pin with the short empty sentence", () => {
    expect(renderMarkPin(null, { kind: "anniversary", id: "x" })).toEqual({
      kind: "empty",
      message: "还没有纪念日",
    });
    expect(renderMarkPin(snapshot(), { kind: "countdown", id: "gone" })).toEqual({
      kind: "empty",
      message: "还没有倒数日",
    });
    expect(renderMarkPin(snapshot(), { kind: "anniversary", id: "gone" })).toEqual({
      kind: "empty",
      message: "还没有纪念日",
    });
  });

  it("agrees with the tools page across a countdown's three states", async () => {
    const once = item({
      id: "once",
      title: "夜班工作",
      recurrence: "once",
      date: "2026-03-01",
      weekdays: [],
      start: "09:00",
      end: "12:00",
    });
    const samples = [
      new Date(2026, 1, 26, 8, 0, 0),
      new Date(2026, 2, 1, 8, 30, 0),
      new Date(2026, 2, 1, 10, 0, 0),
      new Date(2026, 2, 1, 12, 0, 0),
    ];
    for (const now of samples) {
      const marks = await buildMarkWidgetSnapshot(config({ items: [once] }), now);
      const face = renderMarkPin(marks, { kind: "countdown", id: "once" }, now);
      expect(faceMatchesTools(face, readCountdown(once, now))).toBe(true);
      expectNoSeconds(face);
    }
  });

  it("drops the day digit on the 24 hour boundary and still wakes at midnight", () => {
    const start = new Date(2026, 10, 8, 18, 0, 0);
    const marks = snapshot({
      countdowns: [
        {
          id: "trip",
          title: "出发",
          tagColor: TAG_BAR.life,
          ownerColor: "#0f766e",
          continues: false,
          fallbackEndDate: "2026-11-08",
          windows: [
            { startDate: "2026-11-08", start: "18:00", endDate: "2026-11-08", end: "19:00" },
          ],
        },
      ],
    });
    const pin: MarkPin = { kind: "countdown", id: "trip" };
    const now = new Date(start.getTime() - (50 * 3_600_000));
    const parts = clockPartsBetween(now, start);
    expect(parts.days).toBe(2);
    const boundary = nextMarkBoundary(marks, [pin], now);
    expect(boundary).toBe(start.getTime() - parts.days * 86_400_000);
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    expect(boundary).not.toBe(midnight.getTime());
    expect(boundary! - now.getTime()).toBeLessThan(86_400_000);
    const pinnedWithAnniversary = nextMarkBoundary(
      snapshot({
        countdowns: marks.countdowns,
      }),
      [pin, { kind: "anniversary", id: "night" }],
      now,
    );
    expect(pinnedWithAnniversary).toBe(Math.min(boundary!, midnight.getTime()));
  });
});

function faceMatchesTools(face: MarkFace, reading: CountdownDisplay) {
  if (reading.mode === "during") return face.kind === "countdown" && face.mode === "during";
  if (reading.mode === "ended") {
    return face.kind === "countdown" && face.mode === "ended" && face.sentence === reading.sentence;
  }
  if (face.kind !== "countdown") return false;
  if (reading.parts.days >= 1) return face.mode === "days" && face.days === reading.parts.days;
  return face.mode === "clock" && face.hours === reading.parts.hours && face.minutes === reading.parts.minutes;
}

describe("mark widget deep link", () => {
  it("opens the anniversary or countdown detail", () => {
    expect(markToolsTarget("anniversary", "wed")).toEqual({ name: "anniversary", id: "wed" });
    expect(markToolsTarget("countdown", "trip")).toEqual({ name: "countdown", id: "trip" });
    expect(markToolsTarget("now", "trip")).toBeNull();
    expect(markToolsTarget("anniversary", "")).toBeNull();
  });
});

describe("mark widget picker", () => {
  const info = readFileSync(
    "src-tauri/gen/android/widget-render/src/main/res/xml/mark_widget_info.xml",
    "utf8",
  );
  const strings = readFileSync(
    "src-tauri/gen/android/widget-render/src/main/res/values/strings.xml",
    "utf8",
  );
  const manifest = readFileSync(
    "src-tauri/gen/android/widget-render/src/main/AndroidManifest.xml",
    "utf8",
  );

  it("is a distinct 2×2 widget with the same update period as 此刻", () => {
    expect(strings).toContain(">此刻<");
    expect(strings).toContain(">纪念日和倒数日<");
    expect(info).toContain('android:targetCellWidth="2"');
    expect(info).toContain('android:targetCellHeight="2"');
    expect(info).toContain('android:resizeMode="none"');
    expect(info).toContain('android:updatePeriodMillis="1800000"');
    expect(info).toContain("@layout/widget_mark");
    expect(manifest).toContain("ScheduleWidgetProvider");
    expect(manifest).toContain("MarkWidgetProvider");
    expect(manifest.match(/USE_EXACT_ALARM/g)).toHaveLength(1);
  });
});
