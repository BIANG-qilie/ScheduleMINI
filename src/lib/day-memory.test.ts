import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  emptyConfig,
  parseAppConfig,
  safeParseAppConfig,
  type DayMemory,
  type DayMemoryPhoto,
  type ScheduleItem,
} from "@/lib/config";
import {
  ConfigLoadError,
  loadConfigWithIo,
  type ConfigIo,
} from "@/lib/persistence";
import { encryptPayload, decryptPayload } from "@/lib/sync/crypto";
import {
  addPhotoToDay,
  anniversaryFocusDate,
  anniversaryNamesOnDate,
  commitPhotoBytes,
  encodePhotoData,
  countdownMemoryDate,
  lastYearDateKey,
  lastYearMemory,
  memoryByDate,
  memoryDateForSchedule,
  mergeDayMemorySlice,
  prepareSyncMemories,
  removePhotoFromDay,
  upsertDayMemory,
  type DayPhotoPort,
} from "@/lib/day-memory";
import { DAY_MEMORY_PHOTO_LIMIT, DAY_MEMORY_PHOTO_MAX_BYTES, DAY_MEMORY_SYNC_MAX_BYTES } from "@/lib/day-memory-limits";

const NOW = "2026-09-18T03:00:00.000Z";
const DAY = "2026-09-17";

function photo(id: string, bytes = 12): DayMemoryPhoto {
  return {
    id,
    file: `${id}.jpg`,
    mime: "image/jpeg",
    bytes,
  };
}

function memory(date: string, photos: DayMemoryPhoto[] = [], note = ""): DayMemory {
  return { date, note, updatedAt: NOW, photos };
}

function onceItem(date: string): ScheduleItem {
  return {
    id: "once",
    start: "18:30",
    end: "20:00",
    title: "晚饭",
    weekdays: [],
    enabled: true,
    recurrence: "once",
    date,
    tag: "life",
    skippedDates: [],
  };
}

function weeklyItem(): ScheduleItem {
  return {
    id: "weekly",
    start: "09:00",
    end: "10:00",
    title: "早餐或开工",
    weekdays: [4],
    enabled: true,
    recurrence: "weekly",
    tag: "life",
    skippedDates: [],
  };
}

function memoryPort(seed?: Map<string, Uint8Array>): DayPhotoPort & {
  files: Map<string, Uint8Array>;
} {
  const files = seed ?? new Map<string, Uint8Array>();
  return {
    files,
    async write(date, file, bytes) {
      files.set(`${date}/${file}`, bytes);
    },
    async read(date, file) {
      return files.get(`${date}/${file}`) ?? null;
    },
    async remove(date, file) {
      files.delete(`${date}/${file}`);
    },
  };
}

describe("去年今日", () => {
  it("跨年仍取同月同日，闰日的前一年没有这一天", () => {
    expect(lastYearDateKey("2026-01-01")).toBe("2025-01-01");
    expect(lastYearDateKey("2026-09-17")).toBe("2025-09-17");
    expect(lastYearDateKey("2025-03-01")).toBe("2024-03-01");
    expect(lastYearDateKey("2024-02-29")).toBeNull();
    const memories = [
      memory("2025-09-17", [photo("lastyear01")], "小区附近吃了面。"),
      memory("2024-09-17", [photo("older0001")], "更早"),
    ];
    expect(lastYearMemory(memories, "2026-09-17")?.note).toBe("小区附近吃了面。");
    expect(lastYearMemory(memories, "2024-02-29")).toBeNull();
    expect(lastYearMemory([memory("2025-09-17")], "2026-09-17")).toBeNull();
  });
});

describe("单日上限", () => {
  it("第 7 张放不进去，原来的 6 张还在", () => {
    let current = memory(DAY);
    for (let i = 0; i < DAY_MEMORY_PHOTO_LIMIT; i += 1) {
      const added = addPhotoToDay(current, DAY, photo(`photo000${i}`), NOW);
      expect(added.ok).toBe(true);
      if (added.ok) current = added.memory;
    }
    expect(current.photos).toHaveLength(6);
    const rejected = addPhotoToDay(current, DAY, photo("photo0007"), NOW);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error).toBe("最多 6 张");
    expect(rejected.memory?.photos).toHaveLength(6);
    expect(rejected.memory?.photos.some((item) => item.id === "photo0007")).toBe(false);
  });

  it("超过单张体积或用户路径时不写入", async () => {
    const port = memoryPort();
    const huge = addPhotoToDay(
      null,
      DAY,
      photo("toobig001", DAY_MEMORY_PHOTO_MAX_BYTES + 1),
      NOW,
    );
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.error).toBe("这张照片太大");

    const path = addPhotoToDay(
      null,
      DAY,
      {
        ...photo("pathfile1"),
        file: "home-user.jpg",
        sourcePath: "/home/biang/Desktop/a.jpg",
      },
      NOW,
    );
    expect(path.ok).toBe(false);
    if (!path.ok) expect(path.error).toBe("不能引用原来的路径");
    expect(JSON.stringify(path)).not.toContain("/home/biang");

    const bytes = new Uint8Array([1, 2, 3, 4]);
    const failed = await commitPhotoBytes({
      memories: [],
      date: DAY,
      photo: { ...photo("saved0001"), bytes: bytes.byteLength },
      now: NOW,
      port: {
        ...port,
        async write() {
          throw new Error("disk");
        },
      },
      bytes,
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error).toBe("照片没有保存下来");
    expect(failed.memories).toEqual([]);
    expect(port.files.size).toBe(0);
  });
});

describe("校验失败不写样例", () => {
  it("样例日程不含样例回忆，损坏的回忆不会落成样例", async () => {
    const samples = parseAppConfig({
      version: 1,
      showHolidays: true,
      widgetVisible: true,
      items: emptyConfig().items,
    });
    expect(samples.dayMemories).toEqual([]);
    const fresh = parseAppConfig({
      version: 1,
      showHolidays: true,
      widgetVisible: true,
      dayOverrides: {},
      items: [
        {
          id: "sample-morning",
          start: "09:00",
          end: "10:00",
          title: "早餐或开工",
          weekdays: [1, 2, 3, 4, 5],
          enabled: true,
          recurrence: "weekly",
          tag: "life",
          skippedDates: [],
        },
      ],
    });
    expect(fresh.dayMemories).toEqual([]);
    expect(fresh.items.map((item) => item.title)).toEqual(["早餐或开工"]);

    const broken = safeParseAppConfig({
      version: 1,
      showHolidays: true,
      widgetVisible: true,
      items: [],
      dayMemories: [
        {
          date: DAY,
          note: "晚饭后去海边走了走",
          updatedAt: NOW,
          photos: [{ id: "x", file: "/home/biang/a.jpg", mime: "image/jpeg", bytes: 4 }],
        },
      ],
    });
    expect(broken.success).toBe(false);

    let writes = 0;
    const io: ConfigIo = {
      mkdir: async () => undefined,
      exists: async () => true,
      readText: async () => JSON.stringify({ version: 1, items: [], dayMemories: "bad" }),
      writeText: async () => {
        writes += 1;
      },
    };
    await expect(loadConfigWithIo(io)).rejects.toBeInstanceOf(ConfigLoadError);
    expect(writes).toBe(0);
    expect(emptyConfig().items).toEqual([]);
    expect(emptyConfig().dayMemories).toEqual([]);
  });
});

describe("同一天多入口共用一份", () => {
  it("日程、纪念日、倒数日和今天的快捷入口看到同一份", () => {
    const today = "2026-09-18";
    const scheduleDate = memoryDateForSchedule(onceItem(DAY), "2026-09-18");
    const weeklyDate = memoryDateForSchedule(weeklyItem(), DAY);
    const otherThursday = memoryDateForSchedule(weeklyItem(), "2026-09-24");
    const anniversaryDate = anniversaryFocusDate({ date: DAY, yearly: false }, today);
    const yearlyDate = anniversaryFocusDate({ date: "2020-09-17", yearly: true }, DAY);
    const countdownDate = countdownMemoryDate(onceItem(DAY), today);
    const stillToday = countdownMemoryDate(onceItem(DAY), DAY);
    expect(scheduleDate).toBe(DAY);
    expect(weeklyDate).toBe(DAY);
    expect(otherThursday).toBe("2026-09-24");
    expect(anniversaryDate).toBe(DAY);
    expect(yearlyDate).toBe(DAY);
    expect(yearlyDate).not.toBe("2020-09-17");
    expect(countdownDate).toBe(DAY);
    expect(stillToday).toBeNull();
    expect(memoryDateForSchedule(weeklyItem(), null)).toBeNull();

    const added = addPhotoToDay(null, DAY, photo("shared001"), NOW);
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const withNote = {
      ...added.memory,
      note: "晚饭后去海边走了走",
    };
    let memories = upsertDayMemory([], withNote);
    const removed = removePhotoFromDay(
      memoryByDate(memories, scheduleDate!)!,
      "shared001",
      NOW,
    );
    memories = upsertDayMemory(memories, { ...removed, note: "只剩短记" });
    expect(memoryByDate(memories, anniversaryDate!)?.note).toBe("只剩短记");
    expect(memoryByDate(memories, countdownDate!)?.photos).toEqual([]);
    expect(memoryByDate(memories, otherThursday!)).toBeNull();
    expect(anniversaryNamesOnDate(
      [{ name: "在一起", date: "2020-09-17", yearly: true }],
      DAY,
    )).toEqual(["在一起"]);
    expect(anniversaryNamesOnDate(
      [{ name: "在一起", date: "2020-09-17", yearly: true }],
      "2026-09-18",
    )).toEqual([]);
  });
});

describe("同步上限", () => {
  it("邀请码通道带得走上限内的照片，超限和缺文件都报错且不造图", async () => {
    const bytes = new Uint8Array([9, 8, 7, 6]);
    const local = memory(DAY, [{ ...photo("syncpic01"), bytes: bytes.byteLength }], "在一起");
    const files = new Map<string, Uint8Array>([[`${DAY}/syncpic01.jpg`, bytes]]);
    const prepared = await prepareSyncMemories(local ? [local] : [], async (date, file) => {
      return files.get(`${date}/${file}`) ?? null;
    });
    expect(prepared.errors).toEqual([]);
    expect(prepared.uploads).toHaveLength(1);
    expect(prepared.memories[0]?.photos[0]?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(prepared.memories[0]?.photos[0]?.data).toBeUndefined();
    expect(JSON.stringify(prepared.memories)).not.toContain(
      Buffer.from(bytes).toString("base64"),
    );

    const code = "ABC234";
    const payload = await encryptPayload(code, {
      items: [],
      dayMemories: prepared.memories,
      deletedDayMemories: {},
    });
    const decoded = await decryptPayload<{ dayMemories: typeof prepared.memories }>(code, payload);
    const merged = mergeDayMemorySlice([], {}, {
      dayMemories: decoded.dayMemories,
      deletedDayMemories: {},
    });
    expect(merged.errors).toEqual([]);
    expect(merged.dayMemories[0]?.note).toBe("在一起");
    expect(merged.blobs).toEqual([]);
    expect(merged.pending[0]?.hash).toBe(prepared.memories[0]?.photos[0]?.hash);
    expect(JSON.stringify(payload)).not.toContain(Buffer.from(bytes).toString("base64"));
    expect(JSON.stringify(merged.dayMemories)).not.toContain("data");

    const held = await prepareSyncMemories(
      local ? [local] : [],
      async (date, file) => files.get(`${date}/${file}`) ?? null,
      new Set([prepared.memories[0]?.photos[0]?.hash ?? ""]),
    );
    expect(held.uploads).toEqual([]);
    expect(held.memories[0]?.photos[0]?.hash).toBe(prepared.memories[0]?.photos[0]?.hash);

    const legacy = mergeDayMemorySlice([], {}, {
      dayMemories: [
        {
          ...local,
          photos: [{ ...local.photos[0], data: encodePhotoData(bytes) }],
        },
      ],
      deletedDayMemories: {},
    });
    expect(legacy.errors).toEqual([]);
    expect(legacy.blobs[0]?.bytes).toEqual(bytes);

    const kept = mergeDayMemorySlice([local], {}, {});
    expect(kept.dayMemories).toEqual([local]);
    expect(kept.blobs).toEqual([]);

    const many: DayMemory[] = [];
    const bulkyFiles = new Map<string, Uint8Array>();
    for (let index = 0; index < 8; index += 1) {
      const date = `2026-09-${String(10 + index).padStart(2, "0")}`;
      const bulky = new Uint8Array(DAY_MEMORY_PHOTO_MAX_BYTES);
      bulky[0] = index;
      const item = photo(`bulk0000${index}`, bulky.byteLength);
      many.push(memory(date, [item], "短记"));
      bulkyFiles.set(`${date}/${item.file}`, bulky);
    }
    const over = await prepareSyncMemories(many, async (date, file) => {
      return bulkyFiles.get(`${date}/${file}`) ?? null;
    });
    const sent = over.memories.filter((item) => item.photos.some((pic) => pic.hash));
    const skipped = over.memories.filter((item) => item.photos.every((pic) => !pic.hash));
    expect(sent.length).toBeGreaterThan(0);
    expect(skipped.length).toBeGreaterThan(0);
    expect(over.errors.length).toBe(skipped.length);
    expect(over.errors[0]).toContain("没有传出去");
    const sentBytes = sent.reduce(
      (sum, item) => sum + item.photos.reduce((inner, pic) => inner + pic.bytes, 0),
      0,
    );
    expect(sentBytes).toBeLessThanOrEqual(DAY_MEMORY_SYNC_MAX_BYTES);
    expect(many).toHaveLength(8);
    const stored = new Set(
      sent.flatMap((item) =>
        item.photos.flatMap((pic) => (pic.hash ? [pic.hash] : [])),
      ),
    );
    const rest = await prepareSyncMemories(many, async (date, file) => {
      return bulkyFiles.get(`${date}/${file}`) ?? null;
    }, stored);
    expect(rest.errors).toEqual([]);
    expect(rest.memories.every((item) => item.photos[0]?.hash)).toBe(true);
    expect(rest.uploads).toHaveLength(many.length - sent.length);

    const missing = await prepareSyncMemories([local], async () => null);
    expect(missing.errors[0]).toContain("读不出来");
    expect(missing.memories[0]?.photos[0]?.hash).toBeUndefined();
    expect(missing.uploads).toEqual([]);
    expect(local.photos).toHaveLength(1);

    const invalid = mergeDayMemorySlice([local], {}, {
      dayMemories: [
        {
          ...local,
          updatedAt: "2026-09-19T00:00:00.000Z",
          photos: [{ ...local.photos[0], data: "!!!!" }],
        },
      ],
      deletedDayMemories: {},
    });
    expect(invalid.errors[0]).toContain("无效");
    expect(invalid.dayMemories[0]?.photos[0]?.file).toBe("syncpic01.jpg");
    expect(invalid.blobs).toEqual([]);

    const missingBytes = mergeDayMemorySlice([], {}, {
      dayMemories: [
        {
          date: DAY,
          note: "在一起",
          updatedAt: NOW,
          photos: [photo("syncpic01", 4)],
        },
      ],
      deletedDayMemories: {},
    });
    expect(missingBytes.errors[0]).toContain("没有传过来");
    expect(missingBytes.blobs).toEqual([]);
    expect(missingBytes.dayMemories[0]?.photos).toHaveLength(1);
    expect(missingBytes.dayMemories[0]?.photos[0]?.file).toBe("syncpic01.jpg");
  });
});

describe("照片不进此刻和悬浮窗，权限不扩到主目录", () => {
  it("glance、widget 和 fs:scope 保持原边界", () => {
    const root = new URL("../../", import.meta.url);
    const read = (path: string) => readFileSync(new URL(path, root), "utf8");
    expect(read("src/components/PhoneGlance.tsx")).not.toContain("dayMemories");
    expect(read("src/pages/WidgetPage.tsx")).not.toContain("dayMemories");
    expect(read("src/lib/widget-snapshot.ts")).not.toContain("dayMemories");
    const scope = read("src-tauri/capabilities/default.json");
    expect(scope).not.toContain("$HOME");
    expect(scope).toContain("$APPCONFIG");
  });
});
