import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execute, EXIT_INVALID, EXIT_NOT_FOUND, EXIT_OK, EXIT_UNINITIALIZED, EXIT_USAGE } from "@/cli/execute";
import { withConfigLock } from "@/cli/lock";
import { resolveAppConfigDir } from "@/cli/paths";
import { formatDateKey, parseDateKey } from "@/lib/config";
import { ensureHolidayData, isDayOff } from "@/lib/holidays";
import { formatLockOwner, parseLockOwner } from "@/lib/config-lock-protocol";

const SECRET = "INVITE-SECRET-9";
const RELAY = "https://relay.example.test";

function configText(items: unknown[], extra: Record<string, unknown> = {}) {
  return `${JSON.stringify(
    {
      version: 1,
      showHolidays: true,
      widgetVisible: true,
      dayOverrides: {},
      syncRelayUrl: RELAY,
      couple: {
        memberId: "member-self",
        inviteCode: SECRET,
        selfName: "我",
        partnerName: "对方",
      },
      items,
      ...extra,
    },
    null,
    2,
  )}\n`;
}

describe("schedulemini", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "schedulemini-"));
    file = path.join(dir, "config.json");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  async function run(args: string[], now?: Date, lockTimeoutMs?: number) {
    let stdout = "";
    let stderr = "";
    const code = await execute(args, {
      stdout: (text) => {
        stdout += text;
      },
      stderr: (text) => {
        stderr += text;
      },
      configDir: dir,
      now,
      lockTimeoutMs,
    });
    return { code, stdout, stderr };
  }

  function seed(items: unknown[] = [], extra?: Record<string, unknown>) {
    writeFileSync(file, configText(items, extra));
  }

  it("prints version and help", async () => {
    const version = await run(["--version"]);
    expect(version.code).toBe(EXIT_OK);
    expect(version.stdout).toMatch(/^schedulemini \d+\.\d+\.\d+\n$/);
    const json = await run(["--version", "--json"]);
    expect(json.code).toBe(EXIT_OK);
    expect(JSON.parse(json.stdout).version).toMatch(/^\d+\.\d+\.\d+$/);
    const help = await run(["--help"]);
    expect(help.code).toBe(EXIT_OK);
    expect(help.stdout).toContain("schedulemini add");
    const missing = await run([]);
    expect(missing.code).toBe(EXIT_USAGE);
  });

  it("refuses to create a config and leaves a bad file untouched", async () => {
    const missing = await run([
      "add",
      "--title",
      "下午会议",
      "--date",
      "2026-12-01",
      "--start",
      "14:00",
      "--end",
      "15:00",
      "--json",
    ]);
    expect(missing.code).toBe(EXIT_UNINITIALIZED);
    expect(missing.stderr).toContain("先打开一次念念笔记");
    expect(() => readFileSync(file)).toThrow();

    seed();
    const before = readFileSync(file);
    const bad = await run([
      "add",
      "--title",
      "坏",
      "--date",
      "2026-02-31",
      "--start",
      "09:00",
      "--end",
      "10:00",
    ]);
    expect(bad.code).toBe(EXIT_USAGE);
    expect(readFileSync(file)).toEqual(before);

    const sameClock = await run([
      "add",
      "--title",
      "坏",
      "--date",
      "2026-12-01",
      "--start",
      "09:00",
      "--end",
      "09:00",
      "--json",
    ]);
    expect(sameClock.code).toBe(EXIT_INVALID);
    expect(JSON.parse(sameClock.stderr).ok).toBe(false);
    expect(readFileSync(file)).toEqual(before);

    writeFileSync(file, "{");
    const corrupt = await run(["list", "--json"]);
    expect(corrupt.code).toBe(EXIT_INVALID);
    expect(readFileSync(file, "utf8")).toBe("{");
  });

  it("adds, lists, and keeps secrets out of stdout", async () => {
    const day = new Date();
    day.setDate(day.getDate() + 7);
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    seed([
      {
        id: "partner-1",
        title: "对方的事",
        start: "08:00",
        end: "09:00",
        weekdays: [],
        enabled: true,
        recurrence: "once",
        date,
        tag: "life",
        owner: "partner",
        ownerId: "member-partner",
        updatedAt: "2026-11-01T00:00:00.000Z",
        skippedDates: [],
      },
    ]);
    const added = await run([
      "add",
      "--title",
      "下午会议",
      "--date",
      date,
      "--start",
      "14:00",
      "--end",
      "15:00",
      "--json",
    ]);
    expect(added.code).toBe(EXIT_OK);
    expect(added.stderr).toBe("");
    const body = JSON.parse(added.stdout);
    expect(body.ok).toBe(true);
    expect(body.created).toBe(true);
    expect(body.item.tag).toBe("life");
    expect(body.item.owner).toBe("self");
    expect(body.item.timezone).toBe(body.timezone);
    expect(added.stdout).not.toContain(SECRET);
    expect(added.stdout).not.toContain(RELAY);
    expect(added.stdout).not.toContain("member-self");

    const again = await run([
      "add",
      "--title",
      "下午会议",
      "--date",
      date,
      "--start",
      "14:00",
      "--end",
      "15:00",
      "--json",
    ]);
    expect(again.code).toBe(EXIT_OK);
    expect(JSON.parse(again.stdout).id).toBe(body.id);
    expect(JSON.parse(again.stdout).duplicate).toBe(true);

    const forced = await run([
      "add",
      "--force",
      "--title",
      "下午会议",
      "--date",
      date,
      "--start",
      "14:00",
      "--end",
      "15:00",
      "--json",
    ]);
    expect(JSON.parse(forced.stdout).created).toBe(true);
    expect(JSON.parse(forced.stdout).id).not.toBe(body.id);

    const listed = await run(["list", "--json"]);
    const listBody = JSON.parse(listed.stdout);
    expect(listBody.items.map((item: { title: string }) => item.title)).toEqual(["下午会议", "下午会议"]);
    expect(listBody.owner).toBe("self");
    const all = JSON.parse((await run(["list", "--owner", "all", "--date", date, "--json"])).stdout);
    expect(all.items.map((item: { owner: string }) => item.owner).sort()).toEqual([
      "partner",
      "self",
      "self",
    ]);

    const shown = JSON.parse((await run(["show", body.id, "--json"])).stdout);
    expect(shown.item.title).toBe("下午会议");
    expect((await run(["show", "missing", "--json"])).code).toBe(EXIT_NOT_FOUND);

    const disk = JSON.parse(readFileSync(file, "utf8"));
    expect(disk.couple.inviteCode).toBe(SECRET);
    expect(disk.syncRelayUrl).toBe(RELAY);
    const snapshot = JSON.parse(readFileSync(path.join(dir, "widget-snapshot.json"), "utf8"));
    expect(snapshot.version).toBe(1);
    expect(JSON.stringify(snapshot)).toContain("下午会议");
    expect(JSON.stringify(snapshot)).not.toContain(SECRET);
  });

  it("dry-run prints the item and does not touch the file", async () => {
    seed();
    const before = readFileSync(file);
    const result = await run([
      "add",
      "--title",
      "站会",
      "--weekly",
      "1,2,3,4,5",
      "--start",
      "09:30",
      "--end",
      "10:00",
      "--dry-run",
      "--json",
    ]);
    expect(result.code).toBe(EXIT_OK);
    const body = JSON.parse(result.stdout);
    expect(body.dryRun).toBe(true);
    expect(body.created).toBe(false);
    expect(body.item.weekdays).toEqual([1, 2, 3, 4, 5]);
    expect(body.item.tag).toBe("life");
    expect(readFileSync(file)).toEqual(before);
    expect(result.stdout).not.toContain("\u001b");
  });

  it("stores one-night spans without endDate and longer spans with it", async () => {
    seed();
    await run([
      "add",
      "--title",
      "值夜",
      "--date",
      "2026-12-01",
      "--start",
      "22:00",
      "--end",
      "06:00",
      "--json",
    ]);
    await run([
      "add",
      "--title",
      "连开",
      "--date",
      "2026-12-01",
      "--start",
      "10:00",
      "--end",
      "12:00",
      "--end-date",
      "2026-12-03",
      "--json",
    ]);
    const disk = JSON.parse(readFileSync(file, "utf8"));
    const night = disk.items.find((item: { title: string }) => item.title === "值夜");
    const span = disk.items.find((item: { title: string }) => item.title === "连开");
    expect(night.endDate).toBeUndefined();
    expect(span.endDate).toBe("2026-12-03");
    const now = new Date(2026, 11, 2, 15, 0, 0);
    const current = JSON.parse(
      (await run(["now", "--json"], now)).stdout,
    );
    expect(current.item.title).toBe("连开");
  });

  it("matches the app on holidays, overrides, and overnight items", async () => {
    await ensureHolidayData();
    expect(isDayOff("2026-09-25", {})).toBe(true);
    seed(
      [
        {
          id: "work-weekly",
          title: "周会",
          start: "09:00",
          end: "11:00",
          weekdays: [5],
          enabled: true,
          recurrence: "weekly",
          tag: "work",
          owner: "self",
          ownerId: "member-self",
          updatedAt: "2026-09-01T00:00:00.000Z",
          skippedDates: [],
        },
        {
          id: "life-weekly",
          title: "买菜",
          start: "09:30",
          end: "10:00",
          weekdays: [5],
          enabled: true,
          recurrence: "weekly",
          tag: "life",
          owner: "self",
          ownerId: "member-self",
          updatedAt: "2026-09-01T00:00:00.000Z",
          skippedDates: [],
        },
        {
          id: "work-once",
          title: "放假值班",
          start: "09:00",
          end: "10:00",
          weekdays: [],
          enabled: true,
          recurrence: "once",
          date: "2026-09-25",
          tag: "work",
          owner: "self",
          ownerId: "member-self",
          updatedAt: "2026-09-01T00:00:00.000Z",
          skippedDates: [],
        },
        {
          id: "night",
          title: "值夜",
          start: "22:00",
          end: "06:00",
          weekdays: [4],
          enabled: true,
          recurrence: "weekly",
          tag: "work",
          owner: "self",
          ownerId: "member-self",
          updatedAt: "2026-09-01T00:00:00.000Z",
          skippedDates: [],
        },
      ],
      { dayOverrides: { "2026-09-22": "off" } },
    );
    const holidayMorning = new Date(2026, 8, 25, 9, 30, 0);
    const now = JSON.parse((await run(["now", "--owner", "all", "--json"], holidayMorning)).stdout);
    expect(now.item?.id).not.toBe("work-weekly");
    const titles = JSON.parse(
      (await run(["list", "--date", "2026-09-25", "--owner", "all", "--json"], holidayMorning)).stdout,
    ).items.map((item: { id: string }) => item.id);
    expect(titles).toContain("life-weekly");
    expect(titles).toContain("work-once");
    expect(titles).not.toContain("work-weekly");

    const thursdayNight = new Date(2026, 8, 24, 23, 0, 0);
    expect(JSON.parse((await run(["now", "--json"], thursdayNight)).stdout).item.id).toBe("night");
    const fridayDawn = new Date(2026, 8, 25, 5, 0, 0);
    expect(JSON.parse((await run(["now", "--json"], fridayDawn)).stdout).item).toBeNull();

    seed([
      {
        id: "tue",
        title: "周二例会",
        start: "09:00",
        end: "10:00",
        weekdays: [2],
        enabled: true,
        recurrence: "weekly",
        tag: "work",
        owner: "self",
        ownerId: "member-self",
        updatedAt: "2026-09-01T00:00:00.000Z",
        skippedDates: [],
      },
    ], { dayOverrides: { "2026-09-22": "off" } });
    const tuesday = new Date(2026, 8, 22, 9, 30, 0);
    expect(JSON.parse((await run(["now", "--json"], tuesday)).stdout).item).toBeNull();
  });

  it("skips one weekly occurrence and is idempotent", async () => {
    seed([
      {
        id: "stand",
        title: "站会",
        start: "09:30",
        end: "10:00",
        weekdays: [1, 2, 3, 4, 5],
        enabled: true,
        recurrence: "weekly",
        tag: "life",
        owner: "self",
        ownerId: "member-self",
        updatedAt: "2026-11-01T00:00:00.000Z",
        skippedDates: [],
      },
    ]);
    const date = "2026-12-01";
    expect(parseDateKey(date).getDay()).toBe(2);
    const skipped = await run(["skip", "stand", "--date", date, "--json"]);
    expect(skipped.code).toBe(EXIT_OK);
    expect(JSON.parse(skipped.stdout).date).toBe(date);
    const disk = JSON.parse(readFileSync(file, "utf8"));
    expect(disk.items[0].skippedDates).toEqual([date]);
    expect(disk.couple.inviteCode).toBe(SECRET);
    const second = await run(["skip", "stand", "--date", date, "--json"]);
    expect(second.code).toBe(EXIT_OK);
    expect(JSON.parse(second.stdout).already).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8")).items[0].skippedDates).toEqual([date]);
    const listed = JSON.parse((await run(["list", "--date", date, "--json"])).stdout);
    expect(listed.items).toEqual([]);
    expect((await run(["skip", "missing", "--date", date, "--json"])).code).toBe(EXIT_NOT_FOUND);
  });

  it("waits out a held lock and steals a dead one", async () => {
    seed();
    const held = await withConfigLock(
      dir,
      () =>
        run(
          ["add", "--title", "锁", "--date", "2026-12-02", "--start", "10:00", "--end", "11:00"],
          undefined,
          80,
        ),
      { timeoutMs: 2_000 },
    );
    expect(held.code).toBe(5);
    expect(JSON.parse(readFileSync(file, "utf8")).items).toEqual([]);

    const lockDir = path.join(dir, "config.json.lock");
    mkdirSync(lockDir);
    writeFileSync(
      path.join(lockDir, "owner"),
      formatLockOwner({ pid: 2_000_000_000, token: "stale", at: 1 }),
    );
    const stolen = await run([
      "add",
      "--title",
      "接手",
      "--date",
      "2026-12-02",
      "--start",
      "10:00",
      "--end",
      "11:00",
      "--json",
    ]);
    expect(stolen.code).toBe(EXIT_OK);
    expect(JSON.parse(stolen.stdout).item.title).toBe("接手");
  });

  it("resolves the same config directory Tauri uses", () => {
    expect(
      resolveAppConfigDir({
        platform: "win32",
        env: { APPDATA: "C:\\Users\\a\\AppData\\Roaming" },
      }),
    ).toBe(path.win32.join("C:\\Users\\a\\AppData\\Roaming", "com.desktop.schedule"));
    expect(
      resolveAppConfigDir({
        platform: "darwin",
        homedir: "/Users/a",
        env: {},
      }),
    ).toBe("/Users/a/Library/Application Support/com.desktop.schedule");
    expect(
      resolveAppConfigDir({
        platform: "linux",
        homedir: "/home/a",
        env: {},
      }),
    ).toBe("/home/a/.config/com.desktop.schedule");
    expect(parseLockOwner(formatLockOwner({ pid: 4, token: "abc", at: 9 }))).toEqual({
      pid: 4,
      token: "abc",
      at: 9,
    });
    expect(formatDateKey(new Date(2026, 11, 1))).toBe("2026-12-01");
  });

  it("edits, deletes with a tombstone, and restores a skipped week", async () => {
    seed([
      {
        id: "meet",
        title: "下午会议",
        start: "14:00",
        end: "15:00",
        date: "2026-12-01",
        weekdays: [],
        enabled: true,
        recurrence: "once",
        tag: "life",
        owner: "self",
        ownerId: "member-self",
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
      {
        id: "stand",
        title: "站会",
        start: "09:30",
        end: "10:00",
        weekdays: [2],
        enabled: true,
        recurrence: "weekly",
        tag: "life",
        owner: "self",
        ownerId: "member-self",
        skippedDates: ["2026-12-01"],
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
    ]);
    const edited = await run(["edit", "meet", "--title", "看病", "--owner", "partner", "--json"]);
    expect(edited.code).toBe(EXIT_OK);
    expect(JSON.parse(edited.stdout).item.title).toBe("看病");
    const disk = JSON.parse(readFileSync(file, "utf8"));
    expect(disk.activity.some((event: { type: string; memberId: string }) => event.type === "item.update" && event.memberId === "member-self")).toBe(true);
    expect(JSON.stringify(disk.activity)).not.toContain(SECRET);

    const removed = await run(["delete", "meet", "--json"]);
    expect(removed.code).toBe(EXIT_OK);
    const afterDelete = JSON.parse(readFileSync(file, "utf8"));
    expect(afterDelete.items.map((item: { id: string }) => item.id)).toEqual(["stand"]);
    expect(afterDelete.deletedItems.meet).toBeTruthy();
    expect(afterDelete.activity.some((event: { type: string }) => event.type === "item.delete")).toBe(true);

    const restored = await run(["unskip", "stand", "--date", "2026-12-01", "--json"]);
    expect(restored.code).toBe(EXIT_OK);
    expect(JSON.parse(readFileSync(file, "utf8")).items[0].skippedDates).toEqual([]);
    const listed = JSON.parse((await run(["activity", "--json"])).stdout);
    expect(listed.events.some((event: { text: string }) => event.text.includes("我改了对方的「看病」"))).toBe(true);
    expect(listed.events.some((event: { text: string }) => event.text.includes("我删了"))).toBe(true);
    expect(JSON.stringify(listed)).not.toContain(SECRET);

    const missing = await run(["edit", "nope", "--title", "无", "--json"]);
    expect(missing.code).toBe(EXIT_NOT_FOUND);
    const dry = await run(["delete", "stand", "--dry-run", "--json"]);
    expect(dry.code).toBe(EXIT_OK);
    expect(JSON.parse(readFileSync(file, "utf8")).items).toHaveLength(1);
  });

  it("writes a day note and photo metadata without pixels", async () => {
    seed();
    const note = await run([
      "day",
      "note",
      "--date",
      "2026-03-02",
      "--text",
      "汕大附一 就医",
      "--json",
    ]);
    expect(note.code).toBe(EXIT_OK);
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const photo = path.join(dir, "tiny.png");
    writeFileSync(photo, png);
    const added = await run([
      "day",
      "add-photo",
      "--date",
      "2026-03-02",
      "--file",
      photo,
      "--json",
    ]);
    expect(added.code).toBe(EXIT_OK);
    const body = JSON.parse(added.stdout);
    expect(body.photoCount).toBe(1);
    expect(body.photos[0].id).toBeTruthy();
    expect(body.photos[0].bytes).toBe(png.byteLength);
    expect(added.stdout).not.toContain(png.toString("base64"));
    const shown = JSON.parse((await run(["day", "show", "--date", "2026-03-02", "--json"])).stdout);
    expect(shown.note).toBe("汕大附一 就医");
    expect(shown.photos[0]).not.toHaveProperty("data");
    const ledger = JSON.parse((await run(["activity", "--json"])).stdout);
    expect(ledger.events.some((event: { text: string }) => event.text.includes("汕大附一 就医"))).toBe(true);

    const huge = path.join(dir, "huge.bin");
    writeFileSync(huge, Buffer.alloc(400 * 1024, 7));
    const before = readFileSync(file);
    const rejected = await run(["day", "add-photo", "--date", "2026-03-02", "--file", huge, "--json"]);
    expect(rejected.code).toBe(EXIT_INVALID);
    expect(readFileSync(file)).toEqual(before);

    const cleared = await run(["day", "delete", "--date", "2026-03-02", "--json"]);
    expect(cleared.code).toBe(EXIT_OK);
    const gone = JSON.parse((await run(["day", "show", "--date", "2026-03-02", "--json"])).stdout);
    expect(gone.photoCount).toBe(0);
    expect(gone.note).toBe("");
  });

  it("lists and edits anniversaries and countdowns without creating a sample config", async () => {
    const missing = await run(["anniversary", "list", "--json"]);
    expect(missing.code).toBe(EXIT_UNINITIALIZED);
    expect(() => readFileSync(file)).toThrow();

    seed([
      {
        id: "trip",
        title: "出门",
        start: "08:00",
        end: "09:00",
        date: "2026-12-20",
        weekdays: [],
        enabled: true,
        recurrence: "once",
        tag: "life",
        owner: "self",
        ownerId: "member-self",
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
    ]);
    const added = await run([
      "anniversary",
      "add",
      "--name",
      "在一起",
      "--date",
      "2020-05-20",
      "--yearly",
      "--json",
    ]);
    expect(added.code).toBe(EXIT_OK);
    const id = JSON.parse(added.stdout).id as string;
    const listed = JSON.parse((await run(["anniversary", "list", "--json"])).stdout);
    expect(listed.anniversaries[0].name).toBe("在一起");
    const edited = await run(["anniversary", "edit", id, "--name", "我们", "--json"]);
    expect(edited.code).toBe(EXIT_OK);

    const set = await run(["countdown", "set", "trip", "--json"]);
    expect(set.code).toBe(EXIT_OK);
    const countdowns = JSON.parse((await run(["countdown", "list", "--json"])).stdout);
    expect(countdowns.items.map((item: { id: string }) => item.id)).toEqual(["trip"]);
    const cleared = await run(["countdown", "clear", "trip", "--json"]);
    expect(cleared.code).toBe(EXIT_OK);
    expect(JSON.parse(readFileSync(file, "utf8")).items[0].countdown).toBeUndefined();

    const ledger = JSON.parse((await run(["activity", "--json"])).stdout);
    expect(ledger.events.map((event: { type: string }) => event.type)).toEqual(
      expect.arrayContaining(["anniversary.create", "countdown.set", "countdown.clear"]),
    );
    expect(ledger.events.every((event: { by: string }) => event.by === "self")).toBe(true);
  });
});
