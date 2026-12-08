import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import {
  CONFIG_FILE_NAME,
  ScheduleTagValues,
  formatDateKey,
  getCurrentItem,
  getUpcomingItem,
  itemOccursOnDate,
  occurrenceAnchorDate,
  parseAppConfig,
  parseDateKey,
  type AppConfig,
  type ItemOwner,
  type ScheduleItem,
  type ScheduleTag,
} from "@/lib/config";
import {
  ACTIVITY_EMPTY,
  anniversaryChangeDraft,
  commitActivity,
  itemChangeDrafts,
  memoryChangeDrafts,
  presentActivity,
  type ActivityDraft,
} from "@/lib/activity";
import {
  addPhotoToDay,
  memoryByDate,
  photoFileName,
  removePhotoFromDay,
  setDayNote,
} from "@/lib/day-memory";
import { fitPhotoFile } from "@/cli/photo";
import { ensureHolidayData } from "@/lib/holidays";
import {
  MARK_WIDGET_SNAPSHOT_FILE,
  buildMarkWidgetSnapshot,
} from "@/lib/mark-widget";
import {
  WIDGET_SNAPSHOT_FILE,
  buildWidgetSnapshot,
} from "@/lib/widget-snapshot";
import { atomicWriteFile, readTextIfExists } from "@/cli/disk";
import { ConfigLockError, withConfigLock } from "@/cli/lock";
import {
  HELP,
  formatHumanItem,
  localTimezone,
  toPublicItem,
} from "@/cli/present";
import { cliVersion } from "@/cli/version";

export const EXIT_OK = 0;
export const EXIT_USAGE = 2;
export const EXIT_INVALID = 3;
export const EXIT_NOT_FOUND = 4;
export const EXIT_IO = 5;
export const EXIT_UNINITIALIZED = 6;

const OWNERS = ["self", "partner", "shared"] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export type CliIo = {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  configDir: string;
  now?: Date;
  lockTimeoutMs?: number;
};

type Globals = {
  json: boolean;
  dryRun: boolean;
  help: boolean;
  version: boolean;
  rest: string[];
};

export async function execute(argv: string[], io: CliIo): Promise<number> {
  const globals = splitGlobals(argv);
  const timezone = localTimezone();
  if (globals.help) {
    io.stdout(HELP);
    return EXIT_OK;
  }
  if (globals.version) {
    return succeed(
      io,
      globals.json,
      timezone,
      { command: "version", version: cliVersion() },
      `schedulemini ${cliVersion()}\n`,
    );
  }
  const command = globals.rest[0];
  if (!command) {
    io.stderr(HELP);
    return EXIT_USAGE;
  }
  const args = globals.rest.slice(1);
  try {
    switch (command) {
      case "add":
        return await cmdAdd(args, io, globals, timezone);
      case "list":
        return await cmdList(args, io, globals, timezone);
      case "now":
        return await cmdNow(args, io, globals, timezone);
      case "next":
        return await cmdNext(args, io, globals, timezone);
      case "show":
        return await cmdShow(args, io, globals, timezone);
      case "skip":
        return await cmdSkip(args, io, globals, timezone);
      case "edit":
        return await cmdEdit(args, io, globals, timezone);
      case "delete":
        return await cmdDelete(args, io, globals, timezone);
      case "unskip":
        return await cmdUnskip(args, io, globals, timezone);
      case "day":
        return await cmdDay(args, io, globals, timezone);
      case "anniversary":
        return await cmdAnniversary(args, io, globals, timezone);
      case "countdown":
        return await cmdCountdown(args, io, globals, timezone);
      case "activity":
        return await cmdActivity(args, io, globals, timezone);
      default:
        return fail(io, globals.json, timezone, EXIT_USAGE, `没有这个命令：${command}`);
    }
  } catch (error) {
    if (error instanceof ConfigLockError) {
      return fail(io, globals.json, timezone, EXIT_IO, error.message);
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return fail(io, globals.json, timezone, EXIT_UNINITIALIZED, "还没有日程配置。先打开一次念念笔记。");
    }
    if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
      return fail(io, globals.json, timezone, EXIT_IO, "没法读写日程配置");
    }
    const message = error instanceof Error ? error.message : String(error);
    return fail(io, globals.json, timezone, EXIT_IO, message);
  }
}

async function cmdAdd(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set(["force"]));
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  if (parsed.positionals.length > 0) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "add 不接收位置参数");
  }
  const flags = parsed.flags;
  const title = flagString(flags, "title").trim();
  const start = flagString(flags, "start");
  const end = flagString(flags, "end");
  const date = flagString(flags, "date");
  const weekly = flagString(flags, "weekly");
  const endDateFlag = flagString(flags, "end-date");
  const note = flagString(flags, "note").trim();
  const force = flags.get("force") === true || flags.get("force") === "true";
  if (!title) return fail(io, globals.json, timezone, EXIT_USAGE, "请填写 --title");
  if (!start || !end) return fail(io, globals.json, timezone, EXIT_USAGE, "请填写 --start 和 --end");
  if (!TIME_RE.test(start) || !TIME_RE.test(end)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "时间格式应为 HH:mm");
  }
  if (start === end) {
    return fail(io, globals.json, timezone, EXIT_INVALID, "结束时间不能与开始时间相同");
  }
  if (Boolean(date) === Boolean(weekly)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "请写 --date，或写 --weekly");
  }
  if (endDateFlag && !date) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "跨日结束日期要和 --date 一起写");
  }
  if (date && !isRealDate(date)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "日期格式应为 YYYY-MM-DD");
  }
  if (endDateFlag && !isRealDate(endDateFlag)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "日期格式应为 YYYY-MM-DD");
  }
  let weekdays: number[] = [];
  if (weekly) {
    const days = parseWeekdays(weekly);
    if (!days) return fail(io, globals.json, timezone, EXIT_USAGE, "--weekly 用逗号分隔的 0–6");
    weekdays = days;
  }
  const ownerResult = readOwner(flags, "self");
  if (!ownerResult.ok) return fail(io, globals.json, timezone, EXIT_USAGE, ownerResult.error);
  const tagResult = readTag(flags, "life");
  if (!tagResult.ok) return fail(io, globals.json, timezone, EXIT_USAGE, tagResult.error);

  let endDate: string | undefined;
  if (date) {
    const resolved = resolveEndDate(date, start, end, endDateFlag || undefined);
    if ("error" in resolved) {
      return fail(io, globals.json, timezone, EXIT_INVALID, resolved.error);
    }
    endDate = resolved.endDate;
  }

  const now = io.now ?? new Date();
  return mutate(io, globals, timezone, (raw, config) => {
    const draft: ScheduleItem = {
      id: randomUUID(),
      title,
      start,
      end,
      weekdays: date ? [] : weekdays,
      enabled: true,
      recurrence: date ? "once" : "weekly",
      tag: tagResult.tag,
      skippedDates: [],
      owner: ownerResult.owner,
      ownerId: config.couple.memberId,
      updatedAt: now.toISOString(),
    };
    if (date) draft.date = date;
    if (endDate) draft.endDate = endDate;
    if (note) draft.note = note;
    if (tagResult.tag === "work") draft.workKind = "other";

    const existing = config.items.find((item) => sameIdentity(item, draft));
    if (existing && !force) {
      const item = toPublicItem(existing, timezone);
      return {
        code: EXIT_OK,
        payload: {
          command: "add",
          created: false,
          duplicate: true,
          dryRun: globals.dryRun,
          id: existing.id,
          item,
        },
        human: `${globals.dryRun ? "不会写入  " : ""}已有这条日程  ${formatHumanItem(item)}\n`,
        nextRaw: null,
      };
    }

    const items = Array.isArray(raw.items) ? [...raw.items] : [];
    items.push(publicDraft(draft));
    const at = now.toISOString();
    const nextRaw = withLedger(
      { ...raw, items },
      config,
      itemChangeDrafts(null, draft, config.couple.memberId),
      at,
    );
    const validated = validateRaw(nextRaw);
    if (!validated.ok) {
      return { code: EXIT_INVALID, error: validated.error };
    }
    const stored = validated.config.items.find((item) => item.id === draft.id) ?? draft;
    const item = toPublicItem(stored, timezone);
    return {
      code: EXIT_OK,
      payload: {
        command: "add",
        created: !globals.dryRun,
        duplicate: false,
        dryRun: globals.dryRun,
        id: item.id,
        item,
      },
      human: `${globals.dryRun ? "不会写入  " : ""}已添加  ${formatHumanItem(item)}\n`,
      nextRaw: globals.dryRun ? null : nextRaw,
      config: validated.config,
    };
  });
}

async function cmdList(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set());
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  if (parsed.positionals.length > 0) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "list 不接收位置参数");
  }
  const date = flagString(parsed.flags, "date");
  if (date && !isRealDate(date)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "日期格式应为 YYYY-MM-DD");
  }
  const ownerResult = readOwner(parsed.flags, "self", true);
  if (!ownerResult.ok) return fail(io, globals.json, timezone, EXIT_USAGE, ownerResult.error);
  const tagRaw = flagString(parsed.flags, "tag");
  let tag: ScheduleTag | null = null;
  if (tagRaw) {
    if (!isTag(tagRaw)) return fail(io, globals.json, timezone, EXIT_USAGE, "标签不正确");
    tag = tagRaw;
  }
  const loaded = await loadExisting(io, globals.json, timezone);
  if (loaded.kind !== "ok") return loaded.code;
  if (date) await ensureHolidayData();
  const items = loaded.config.items
    .filter((item) => {
      const owner = item.owner ?? "self";
      if (ownerResult.owner !== "all" && owner !== ownerResult.owner) return false;
      if (tag && (item.tag ?? "work") !== tag) return false;
      if (
        date &&
        !itemOccursOnDate(item, date, parseDateKey(date).getDay(), loaded.config.dayOverrides)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, "zh-CN"));
  const publicItems = items.map((item) => toPublicItem(item, timezone));
  const human =
    publicItems.length === 0
      ? "没有日程\n"
      : `${publicItems.map((item) => formatHumanItem(item)).join("\n")}\n`;
  return succeed(
    io,
    globals.json,
    timezone,
    {
      command: "list",
      owner: ownerResult.owner,
      date: date || null,
      items: publicItems,
    },
    human,
  );
}

async function cmdNow(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  return cmdClock("now", args, io, globals, timezone);
}

async function cmdNext(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  return cmdClock("next", args, io, globals, timezone);
}

async function cmdClock(
  command: "now" | "next",
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set());
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  if (parsed.positionals.length > 0) {
    return fail(io, globals.json, timezone, EXIT_USAGE, `${command} 不接收位置参数`);
  }
  const ownerResult = readOwner(parsed.flags, "self", true);
  if (!ownerResult.ok) return fail(io, globals.json, timezone, EXIT_USAGE, ownerResult.error);
  const loaded = await loadExisting(io, globals.json, timezone);
  if (loaded.kind !== "ok") return loaded.code;
  await ensureHolidayData();
  const now = io.now ?? new Date();
  const pool = filterOwner(loaded.config.items, ownerResult.owner);
  const overrides = loaded.config.dayOverrides;
  if (command === "now") {
    const found = getCurrentItem(pool, now, overrides);
    const item = found ? toPublicItem(found, timezone) : null;
    return succeed(
      io,
      globals.json,
      timezone,
      { command, owner: ownerResult.owner, date: formatDateKey(now), item },
      item ? `现在  ${formatHumanItem(item)}\n` : "现在没有日程\n",
    );
  }
  const found = getUpcomingItem(pool, now, 7, overrides);
  const item = found ? toPublicItem(found.item, timezone) : null;
  const human = item
    ? `下一程  ${formatHumanItem(item)}${item.recurrence === "weekly" ? `  ${found?.dateKey ?? ""}` : ""}\n`
    : "接下来 7 天没有日程\n";
  return succeed(
    io,
    globals.json,
    timezone,
    {
      command,
      owner: ownerResult.owner,
      date: found?.dateKey ?? null,
      item,
    },
    human,
  );
}

async function cmdShow(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set());
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  const id = parsed.positionals[0];
  if (!id || parsed.positionals.length !== 1) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini show <id>");
  }
  const loaded = await loadExisting(io, globals.json, timezone);
  if (loaded.kind !== "ok") return loaded.code;
  const found = loaded.config.items.find((item) => item.id === id);
  if (!found) return fail(io, globals.json, timezone, EXIT_NOT_FOUND, "没有这条日程");
  const item = toPublicItem(found, timezone);
  const human = item.note
    ? `${formatHumanItem(item)}\n${item.note}\n`
    : `${formatHumanItem(item)}\n`;
  return succeed(io, globals.json, timezone, { command: "show", item }, human);
}

async function cmdSkip(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set());
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  const id = parsed.positionals[0];
  if (!id || parsed.positionals.length !== 1) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini skip <id> --date YYYY-MM-DD");
  }
  const date = flagString(parsed.flags, "date");
  if (!date || !isRealDate(date)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "日期格式应为 YYYY-MM-DD");
  }
  const now = io.now ?? new Date();
  return mutate(io, globals, timezone, (raw, config) => {
    const current = config.items.find((item) => item.id === id);
    if (!current) return { code: EXIT_NOT_FOUND, error: "没有这条日程" };
    if ((current.recurrence ?? "weekly") !== "weekly") {
      return { code: EXIT_INVALID, error: "取消单次只用于周循环" };
    }
    const anchor = occurrenceAnchorDate(current, date);
    if (!isRealDate(anchor)) {
      return { code: EXIT_INVALID, error: "这一天不是这条日程的出现日" };
    }
    const anchorWeekday = parseDateKey(anchor).getDay();
    if (!current.weekdays.includes(anchorWeekday)) {
      return { code: EXIT_INVALID, error: "这一天不是这条日程的出现日" };
    }
    const items = Array.isArray(raw.items) ? raw.items.map((item) => ({ ...(item as object) })) : [];
    const index = items.findIndex((item) => String((item as { id?: string }).id) === id);
    if (index < 0) return { code: EXIT_NOT_FOUND, error: "没有这条日程" };
    const record = items[index] as Record<string, unknown>;
    const skipped = Array.isArray(record.skippedDates)
      ? record.skippedDates.map(String)
      : [...(current.skippedDates ?? [])];
    const already = skipped.includes(anchor);
    if (!already) {
      skipped.push(anchor);
      skipped.sort();
    }
    record.skippedDates = skipped;
    record.updatedAt = now.toISOString();
    record.ownerId = config.couple.memberId;
    const after = {
      ...current,
      skippedDates: [...skipped],
      updatedAt: now.toISOString(),
      ownerId: config.couple.memberId,
    };
    const nextRaw = already
      ? { ...raw, items }
      : withLedger(
          { ...raw, items },
          config,
          itemChangeDrafts(current, after, config.couple.memberId),
          now.toISOString(),
        );
    const validated = validateRaw(nextRaw);
    if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
    const stored = validated.config.items.find((item) => item.id === id) ?? current;
    const item = toPublicItem(stored, timezone);
    const human = already
      ? `${globals.dryRun ? "不会写入  " : ""}这一次已经取消  ${formatHumanItem(item)}\n`
      : `${globals.dryRun ? "不会写入  " : ""}已取消 ${anchor} 这一次  ${formatHumanItem(item)}\n`;
    return {
      code: EXIT_OK,
      payload: {
        command: "skip",
        dryRun: globals.dryRun,
        id,
        date: anchor,
        already,
        item,
      },
      human,
      nextRaw: globals.dryRun || already ? null : nextRaw,
      config: validated.config,
    };
  });
}

function withLedger(
  raw: Record<string, unknown>,
  config: AppConfig,
  drafts: ActivityDraft[],
  at: string,
) {
  if (drafts.length === 0) return raw;
  return { ...raw, activity: commitActivity(config.activity, drafts, at) };
}

function replaceItem(raw: Record<string, unknown>, id: string, next: ScheduleItem) {
  const items = Array.isArray(raw.items)
    ? raw.items.map((item) => ({ ...(item as object) }))
    : [];
  const index = items.findIndex((item) => String((item as { id?: string }).id) === id);
  if (index < 0) return null;
  const record = items[index] as Record<string, unknown>;
  record.title = next.title;
  record.start = next.start;
  record.end = next.end;
  record.weekdays = next.weekdays;
  record.enabled = next.enabled;
  record.recurrence = next.recurrence ?? "weekly";
  record.tag = next.tag;
  record.skippedDates = next.skippedDates ?? [];
  record.owner = next.owner ?? "self";
  record.ownerId = next.ownerId;
  record.updatedAt = next.updatedAt;
  if (next.date) record.date = next.date;
  else delete record.date;
  if (next.endDate) record.endDate = next.endDate;
  else delete record.endDate;
  if (next.note) record.note = next.note;
  else delete record.note;
  if (next.countdown) record.countdown = true;
  else delete record.countdown;
  if (next.durationMinutes) record.durationMinutes = next.durationMinutes;
  else delete record.durationMinutes;
  if (next.workKind) record.workKind = next.workKind;
  return items;
}

async function cmdEdit(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set(["clear-note"]));
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  const id = parsed.positionals[0];
  if (!id || parsed.positionals.length !== 1) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini edit <id> [--title] [--start] [--end] [--date | --weekly] [--tag] [--owner] [--note]");
  }
  const flags = parsed.flags;
  const touched = ["title", "start", "end", "date", "weekly", "end-date", "tag", "owner", "note", "clear-note"].some(
    (name) => flags.has(name),
  );
  if (!touched) return fail(io, globals.json, timezone, EXIT_USAGE, "请写要改的内容");
  if (flags.has("date") && flags.has("weekly")) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "请写 --date，或写 --weekly");
  }
  if (flags.has("note") && flags.has("clear-note")) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "--note 和 --clear-note 只能写一个");
  }
  const now = io.now ?? new Date();
  return mutate(io, globals, timezone, (raw, config) => {
    const current = config.items.find((item) => item.id === id);
    if (!current) return { code: EXIT_NOT_FOUND, error: "没有这条日程" };
    const next: ScheduleItem = { ...current, ownerId: config.couple.memberId, updatedAt: now.toISOString() };
    if (flags.has("title")) {
      const title = flagString(flags, "title").trim();
      if (!title) return { code: EXIT_USAGE, error: "请填写 --title" };
      next.title = title;
    }
    if (flags.has("start") || flags.has("end")) {
      const start = flags.has("start") ? flagString(flags, "start") : next.start;
      const end = flags.has("end") ? flagString(flags, "end") : next.end;
      if (!TIME_RE.test(start) || !TIME_RE.test(end)) {
        return { code: EXIT_USAGE, error: "时间格式应为 HH:mm" };
      }
      if (start === end && !next.durationMinutes) {
        return { code: EXIT_INVALID, error: "结束时间不能与开始时间相同" };
      }
      next.start = start;
      next.end = end;
    }
    if (flags.has("weekly")) {
      const days = parseWeekdays(flagString(flags, "weekly"));
      if (!days) return { code: EXIT_USAGE, error: "--weekly 用逗号分隔的 0–6" };
      next.recurrence = "weekly";
      next.weekdays = days;
      next.date = undefined;
      next.endDate = undefined;
      next.durationMinutes = undefined;
    }
    if (flags.has("date")) {
      const date = flagString(flags, "date");
      if (!isRealDate(date)) return { code: EXIT_USAGE, error: "日期格式应为 YYYY-MM-DD" };
      next.recurrence = "once";
      next.date = date;
      next.weekdays = [];
    }
    if (flags.has("end-date")) {
      if ((next.recurrence ?? "weekly") !== "once" || !next.date) {
        return { code: EXIT_USAGE, error: "跨日结束日期要和 --date 一起写" };
      }
      const endDate = flagString(flags, "end-date");
      if (!isRealDate(endDate)) return { code: EXIT_USAGE, error: "日期格式应为 YYYY-MM-DD" };
      const resolved = resolveEndDate(next.date, next.start, next.end, endDate);
      if ("error" in resolved) return { code: EXIT_INVALID, error: resolved.error };
      next.endDate = resolved.endDate;
    }
    if (flags.has("owner")) {
      const ownerResult = readOwner(flags, ownerOf(current));
      if (!ownerResult.ok) return { code: EXIT_USAGE, error: ownerResult.error };
      next.owner = ownerResult.owner;
    }
    if (flags.has("tag")) {
      const tagResult = readTag(flags, (current.tag ?? "life") as ScheduleTag);
      if (!tagResult.ok) return { code: EXIT_USAGE, error: tagResult.error };
      next.tag = tagResult.tag;
      if (tagResult.tag === "work" && !next.workKind) next.workKind = "other";
    }
    if (flags.has("clear-note")) next.note = undefined;
    if (flags.has("note")) {
      const note = flagString(flags, "note").trim();
      next.note = note || undefined;
    }
    const drafts = itemChangeDrafts(current, next, config.couple.memberId);
    const items = replaceItem(raw, id, next);
    if (!items) return { code: EXIT_NOT_FOUND, error: "没有这条日程" };
    const nextRaw = withLedger({ ...raw, items }, config, drafts, now.toISOString());
    const validated = validateRaw(nextRaw);
    if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
    const stored = validated.config.items.find((item) => item.id === id) ?? next;
    const item = toPublicItem(stored, timezone);
    const changed = drafts.length > 0;
    return {
      code: EXIT_OK,
      payload: { command: "edit", dryRun: globals.dryRun, changed, id, item },
      human: `${globals.dryRun ? "不会写入  " : ""}${changed ? "已修改  " : "没有改动  "}${formatHumanItem(item)}\n`,
      nextRaw: globals.dryRun || !changed ? null : nextRaw,
      config: validated.config,
    };
  });
}

function ownerOf(item: ScheduleItem): ItemOwner {
  return item.owner ?? "self";
}

async function cmdDelete(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set());
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  const id = parsed.positionals[0];
  if (!id || parsed.positionals.length !== 1) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini delete <id>");
  }
  const now = io.now ?? new Date();
  return mutate(io, globals, timezone, (raw, config) => {
    const current = config.items.find((item) => item.id === id);
    if (!current) return { code: EXIT_NOT_FOUND, error: "没有这条日程" };
    const at = now.toISOString();
    const items = (Array.isArray(raw.items) ? raw.items : []).filter(
      (item) => String((item as { id?: string }).id) !== id,
    );
    const deletedItems = {
      ...(raw.deletedItems && typeof raw.deletedItems === "object" ? raw.deletedItems : {}),
      [id]: at,
    };
    const nextRaw = withLedger(
      { ...raw, items, deletedItems },
      config,
      itemChangeDrafts(current, null, config.couple.memberId),
      at,
    );
    const validated = validateRaw(nextRaw);
    if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
    return {
      code: EXIT_OK,
      payload: {
        command: "delete",
        dryRun: globals.dryRun,
        id,
        title: current.title,
      },
      human: `${globals.dryRun ? "不会写入  " : ""}已删除  ${current.title}\n`,
      nextRaw: globals.dryRun ? null : nextRaw,
      config: validated.config,
    };
  });
}

async function cmdUnskip(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set());
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  const id = parsed.positionals[0];
  if (!id || parsed.positionals.length !== 1) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini unskip <id> --date YYYY-MM-DD");
  }
  const date = flagString(parsed.flags, "date");
  if (!date || !isRealDate(date)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "日期格式应为 YYYY-MM-DD");
  }
  const now = io.now ?? new Date();
  return mutate(io, globals, timezone, (raw, config) => {
    const current = config.items.find((item) => item.id === id);
    if (!current) return { code: EXIT_NOT_FOUND, error: "没有这条日程" };
    if ((current.recurrence ?? "weekly") !== "weekly") {
      return { code: EXIT_INVALID, error: "恢复单次只用于周循环" };
    }
    const skipped = [...(current.skippedDates ?? [])];
    if (!skipped.includes(date)) {
      const item = toPublicItem(current, timezone);
      return {
        code: EXIT_OK,
        payload: { command: "unskip", dryRun: globals.dryRun, id, date, already: true, item },
        human: `这一次没有取消  ${formatHumanItem(item)}\n`,
        nextRaw: null,
      };
    }
    const nextSkipped = skipped.filter((day) => day !== date);
    const after = {
      ...current,
      skippedDates: nextSkipped,
      updatedAt: now.toISOString(),
      ownerId: config.couple.memberId,
    };
    const items = replaceItem(raw, id, after);
    if (!items) return { code: EXIT_NOT_FOUND, error: "没有这条日程" };
    const nextRaw = withLedger(
      { ...raw, items },
      config,
      itemChangeDrafts(current, after, config.couple.memberId),
      now.toISOString(),
    );
    const validated = validateRaw(nextRaw);
    if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
    const stored = validated.config.items.find((item) => item.id === id) ?? after;
    const item = toPublicItem(stored, timezone);
    return {
      code: EXIT_OK,
      payload: { command: "unskip", dryRun: globals.dryRun, id, date, already: false, item },
      human: `${globals.dryRun ? "不会写入  " : ""}已恢复 ${date} 这一次  ${formatHumanItem(item)}\n`,
      nextRaw: globals.dryRun ? null : nextRaw,
      config: validated.config,
    };
  });
}

function dayPayload(config: AppConfig, date: string) {
  const memory = memoryByDate(config.dayMemories, date);
  return {
    date,
    note: memory?.note ?? "",
    photoCount: memory?.photos.length ?? 0,
    photos: (memory?.photos ?? []).map((photo) => ({
      id: photo.id,
      mime: photo.mime,
      bytes: photo.bytes,
    })),
  };
}

async function cmdDay(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set(), new Set(["file"]));
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  const sub = parsed.positionals[0] || "show";
  if (!["show", "note", "add-photo", "remove-photo", "delete"].includes(sub) || parsed.positionals.length > 1) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini day show|note|add-photo|remove-photo|delete --date YYYY-MM-DD");
  }
  const date = flagString(parsed.flags, "date");
  if (!date || !isRealDate(date)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "日期格式应为 YYYY-MM-DD");
  }
  if (sub === "show") {
    const loaded = await loadExisting(io, globals.json, timezone);
    if (loaded.kind !== "ok") return loaded.code;
    const body = dayPayload(loaded.config, date);
    const human = body.note
      ? `${date}\n${body.note}\n照片 ${body.photoCount} 张\n`
      : `${date}\n照片 ${body.photoCount} 张\n`;
    return succeed(io, globals.json, timezone, { command: "day", action: "show", ...body }, human);
  }
  const now = io.now ?? new Date();
  if (sub === "note") {
    if (!parsed.flags.has("text")) {
      return fail(io, globals.json, timezone, EXIT_USAGE, "请写 --text");
    }
    const text = flagString(parsed.flags, "text");
    return mutate(io, globals, timezone, (raw, config) => {
      const result = setDayNote(config.dayMemories, date, text, now.toISOString());
      if (!result.ok || !result.memories) {
        return { code: EXIT_INVALID, error: result.ok ? "没有写下来" : result.error };
      }
      const drafts = memoryChangeDrafts(config.dayMemories, result.memories, config.couple.memberId);
      const deleted = { ...(config.deletedDayMemories) };
      delete deleted[date];
      const nextRaw = withLedger(
        { ...raw, dayMemories: result.memories, deletedDayMemories: deleted },
        config,
        drafts,
        now.toISOString(),
      );
      const validated = validateRaw(nextRaw);
      if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
      const body = dayPayload(validated.config, date);
      return {
        code: EXIT_OK,
        payload: { command: "day", action: "note", dryRun: globals.dryRun, changed: drafts.length > 0, ...body },
        human: `${globals.dryRun ? "不会写入  " : ""}${body.note ? body.note : "已清掉短记"}\n`,
        nextRaw: globals.dryRun || drafts.length === 0 ? null : nextRaw,
        config: validated.config,
      };
    });
  }
  if (sub === "add-photo") {
    const files = flagList(parsed.flags, "file");
    if (files.length === 0) return fail(io, globals.json, timezone, EXIT_USAGE, "请写 --file");
    let prepared: { mime: "image/jpeg" | "image/png" | "image/webp"; bytes: Uint8Array }[];
    try {
      prepared = files.map((file) => fitPhotoFile(file));
    } catch (error) {
      const message = error instanceof Error ? error.message : "照片没有读出来";
      const missing = message === "照片没有读出来";
      return fail(io, globals.json, timezone, missing ? EXIT_IO : EXIT_INVALID, message);
    }
    const written: string[] = [];
    return mutate(io, globals, timezone, (raw, config) => {
      let memories = config.dayMemories;
      const stored: { id: string; file: string; mime: "image/jpeg" | "image/png" | "image/webp"; bytes: Uint8Array }[] = [];
      for (const photo of prepared) {
        const id = randomUUID();
        const file = photoFileName(id, photo.mime);
        const current = memoryByDate(memories, date);
        const added = addPhotoToDay(
          current,
          date,
          { id, file, mime: photo.mime, bytes: photo.bytes.byteLength },
          now.toISOString(),
        );
        if (!added.ok || !added.memory) {
          return { code: EXIT_INVALID, error: added.ok ? "这张照片没法放入" : added.error };
        }
        memories = memories.filter((memory) => memory.date !== date).concat(added.memory);
        stored.push({ id, file, mime: photo.mime, bytes: photo.bytes });
      }
      const drafts = memoryChangeDrafts(config.dayMemories, memories, config.couple.memberId);
      const deleted = { ...config.deletedDayMemories };
      delete deleted[date];
      const nextRaw = withLedger(
        { ...raw, dayMemories: memories, deletedDayMemories: deleted },
        config,
        drafts,
        now.toISOString(),
      );
      const validated = validateRaw(nextRaw);
      if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
      if (!globals.dryRun) {
        const dir = path.join(io.configDir, "memories", date);
        mkdirSync(dir, { recursive: true });
        for (const photo of stored) {
          const dest = path.join(dir, photo.file);
          writeFileSync(dest, photo.bytes);
          written.push(dest);
        }
      }
      const body = dayPayload(validated.config, date);
      return {
        code: EXIT_OK,
        payload: {
          command: "day",
          action: "add-photo",
          dryRun: globals.dryRun,
          added: stored.map((photo) => ({ id: photo.id, mime: photo.mime, bytes: photo.bytes.byteLength })),
          ...body,
        },
        human: `${globals.dryRun ? "不会写入  " : ""}已添加 ${stored.length} 张照片\n`,
        nextRaw: globals.dryRun ? null : nextRaw,
        config: validated.config,
      };
    }).then((code) => {
      if (code !== EXIT_OK && written.length > 0) {
        for (const file of written) rmSync(file, { force: true });
      }
      return code;
    });
  }
  if (sub === "remove-photo") {
    const photoId = flagString(parsed.flags, "photo");
    if (!photoId) return fail(io, globals.json, timezone, EXIT_USAGE, "请写 --photo");
    return mutate(io, globals, timezone, (raw, config) => {
      const memory = memoryByDate(config.dayMemories, date);
      const photo = memory?.photos.find((item) => item.id === photoId);
      if (!memory || !photo) return { code: EXIT_NOT_FOUND, error: "没有这张照片" };
      const next = removePhotoFromDay(memory, photoId, now.toISOString());
      const memories = config.dayMemories.map((item) => (item.date === date ? next : item));
      const drafts = memoryChangeDrafts(config.dayMemories, memories, config.couple.memberId);
      const nextRaw = withLedger({ ...raw, dayMemories: memories }, config, drafts, now.toISOString());
      const validated = validateRaw(nextRaw);
      if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
      if (!globals.dryRun) {
        rmSync(path.join(io.configDir, "memories", date, photo.file), { force: true });
      }
      return {
        code: EXIT_OK,
        payload: {
          command: "day",
          action: "remove-photo",
          dryRun: globals.dryRun,
          removed: photoId,
          ...dayPayload(validated.config, date),
        },
        human: `${globals.dryRun ? "不会写入  " : ""}已拿走一张照片\n`,
        nextRaw: globals.dryRun ? null : nextRaw,
        config: validated.config,
      };
    });
  }
  return mutate(io, globals, timezone, (raw, config) => {
    const memory = memoryByDate(config.dayMemories, date);
    if (!memory) return { code: EXIT_NOT_FOUND, error: "没有这一天的回忆" };
    const memories = config.dayMemories.filter((item) => item.date !== date);
    const deletedDayMemories = { ...config.deletedDayMemories, [date]: now.toISOString() };
    const drafts = memoryChangeDrafts(config.dayMemories, memories, config.couple.memberId);
    const nextRaw = withLedger(
      { ...raw, dayMemories: memories, deletedDayMemories },
      config,
      drafts,
      now.toISOString(),
    );
    const validated = validateRaw(nextRaw);
    if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
    if (!globals.dryRun) {
      for (const photo of memory.photos) {
        rmSync(path.join(io.configDir, "memories", date, photo.file), { force: true });
      }
    }
    return {
      code: EXIT_OK,
      payload: { command: "day", action: "delete", dryRun: globals.dryRun, date },
      human: `${globals.dryRun ? "不会写入  " : ""}已删掉 ${date} 的回忆\n`,
      nextRaw: globals.dryRun ? null : nextRaw,
      config: validated.config,
    };
  });
}

async function cmdAnniversary(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set(["yearly"]));
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  const sub = parsed.positionals[0];
  if (!sub || !["list", "add", "edit", "delete"].includes(sub)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini anniversary list|add|edit|delete");
  }
  if (sub === "list") {
    if (parsed.positionals.length !== 1) {
      return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini anniversary list");
    }
    const loaded = await loadExisting(io, globals.json, timezone);
    if (loaded.kind !== "ok") return loaded.code;
    const anniversaries = loaded.config.anniversaries.map((item) => ({
      id: item.id,
      name: item.name,
      date: item.date,
      yearly: Boolean(item.yearly),
      ...(item.note?.trim() ? { note: item.note.trim() } : {}),
    }));
    const human = anniversaries.length
      ? `${anniversaries.map((item) => `${item.name}  ${item.date}  ${item.id}`).join("\n")}\n`
      : "还没有纪念日\n";
    return succeed(io, globals.json, timezone, { command: "anniversary", action: "list", anniversaries }, human);
  }
  const now = io.now ?? new Date();
  if (sub === "add") {
    if (parsed.positionals.length !== 1) {
      return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini anniversary add --name 名称 --date YYYY-MM-DD");
    }
    const name = flagString(parsed.flags, "name").trim();
    const date = flagString(parsed.flags, "date");
    if (!name) return fail(io, globals.json, timezone, EXIT_USAGE, "请填写 --name");
    if (!isRealDate(date)) return fail(io, globals.json, timezone, EXIT_USAGE, "日期格式应为 YYYY-MM-DD");
    const note = flagString(parsed.flags, "note").trim();
    return mutate(io, globals, timezone, (raw, config) => {
      const created = {
        id: randomUUID(),
        name,
        date,
        yearly: parsed.flags.has("yearly"),
        ...(note ? { note } : {}),
        updatedAt: now.toISOString(),
      };
      const draft = anniversaryChangeDraft(null, created, config.couple.memberId);
      const nextRaw = withLedger(
        { ...raw, anniversaries: [...config.anniversaries, created] },
        config,
        draft ? [draft] : [],
        now.toISOString(),
      );
      const validated = validateRaw(nextRaw);
      if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
      return {
        code: EXIT_OK,
        payload: { command: "anniversary", action: "add", dryRun: globals.dryRun, id: created.id, name, date },
        human: `${globals.dryRun ? "不会写入  " : ""}已记下  ${name}\n`,
        nextRaw: globals.dryRun ? null : nextRaw,
        config: validated.config,
      };
    });
  }
  const id = parsed.positionals[1];
  if (!id || parsed.positionals.length !== 2) {
    return fail(io, globals.json, timezone, EXIT_USAGE, `用法：schedulemini anniversary ${sub} <id>`);
  }
  return mutate(io, globals, timezone, (raw, config) => {
    const current = config.anniversaries.find((item) => item.id === id);
    if (!current) return { code: EXIT_NOT_FOUND, error: "没有这个纪念日" };
    if (sub === "delete") {
      const at = now.toISOString();
      const draft = anniversaryChangeDraft(current, null, config.couple.memberId);
      const deletedAnniversaries = { ...config.deletedAnniversaries, [id]: at };
      const nextRaw = withLedger(
        {
          ...raw,
          anniversaries: config.anniversaries.filter((item) => item.id !== id),
          deletedAnniversaries,
        },
        config,
        draft ? [draft] : [],
        at,
      );
      const validated = validateRaw(nextRaw);
      if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
      return {
        code: EXIT_OK,
        payload: { command: "anniversary", action: "delete", dryRun: globals.dryRun, id, name: current.name },
        human: `${globals.dryRun ? "不会写入  " : ""}已删除  ${current.name}\n`,
        nextRaw: globals.dryRun ? null : nextRaw,
        config: validated.config,
      };
    }
    const next = {
      ...current,
      ...(parsed.flags.has("name") ? { name: flagString(parsed.flags, "name").trim() } : {}),
      ...(parsed.flags.has("date") ? { date: flagString(parsed.flags, "date") } : {}),
      ...(parsed.flags.has("note") ? { note: flagString(parsed.flags, "note").trim() || undefined } : {}),
      ...(parsed.flags.has("yearly") ? { yearly: true } : {}),
      updatedAt: now.toISOString(),
    };
    if (!next.name) return { code: EXIT_USAGE, error: "请填写 --name" };
    if (!isRealDate(next.date)) return { code: EXIT_USAGE, error: "日期格式应为 YYYY-MM-DD" };
    const draft = anniversaryChangeDraft(current, next, config.couple.memberId);
    const nextRaw = withLedger(
      {
        ...raw,
        anniversaries: config.anniversaries.map((item) => (item.id === id ? next : item)),
      },
      config,
      draft ? [draft] : [],
      now.toISOString(),
    );
    const validated = validateRaw(nextRaw);
    if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
    return {
      code: EXIT_OK,
      payload: {
        command: "anniversary",
        action: "edit",
        dryRun: globals.dryRun,
        changed: Boolean(draft),
        id,
        name: next.name,
        date: next.date,
      },
      human: `${globals.dryRun ? "不会写入  " : ""}已修改  ${next.name}\n`,
      nextRaw: globals.dryRun || !draft ? null : nextRaw,
      config: validated.config,
    };
  });
}

async function cmdCountdown(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set());
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  const sub = parsed.positionals[0];
  if (!sub || !["list", "set", "clear"].includes(sub)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini countdown list|set|clear");
  }
  if (sub === "list") {
    const loaded = await loadExisting(io, globals.json, timezone);
    if (loaded.kind !== "ok") return loaded.code;
    const items = loaded.config.items.filter((item) => item.countdown).map((item) => toPublicItem(item, timezone));
    const human = items.length
      ? `${items.map((item) => formatHumanItem(item)).join("\n")}\n`
      : "还没有倒数日\n";
    return succeed(io, globals.json, timezone, { command: "countdown", action: "list", items }, human);
  }
  const id = parsed.positionals[1];
  if (!id || parsed.positionals.length !== 2) {
    return fail(io, globals.json, timezone, EXIT_USAGE, `用法：schedulemini countdown ${sub} <id>`);
  }
  const now = io.now ?? new Date();
  return mutate(io, globals, timezone, (raw, config) => {
    const current = config.items.find((item) => item.id === id);
    if (!current) return { code: EXIT_NOT_FOUND, error: "没有这条日程" };
    const on = sub === "set";
    if (Boolean(current.countdown) === on) {
      const item = toPublicItem(current, timezone);
      return {
        code: EXIT_OK,
        payload: { command: "countdown", action: sub, dryRun: globals.dryRun, already: true, id, item },
        human: on ? `已经是倒数日  ${formatHumanItem(item)}\n` : `不是倒数日  ${formatHumanItem(item)}\n`,
        nextRaw: null,
      };
    }
    const after: ScheduleItem = { ...current, updatedAt: now.toISOString(), ownerId: config.couple.memberId };
    if (on) after.countdown = true;
    else delete after.countdown;
    const items = replaceItem(raw, id, after);
    if (!items) return { code: EXIT_NOT_FOUND, error: "没有这条日程" };
    const nextRaw = withLedger(
      { ...raw, items },
      config,
      itemChangeDrafts(current, after, config.couple.memberId),
      now.toISOString(),
    );
    const validated = validateRaw(nextRaw);
    if (!validated.ok) return { code: EXIT_INVALID, error: validated.error };
    const stored = validated.config.items.find((item) => item.id === id) ?? after;
    return {
      code: EXIT_OK,
      payload: {
        command: "countdown",
        action: sub,
        dryRun: globals.dryRun,
        already: false,
        id,
        item: toPublicItem(stored, timezone),
      },
      human: `${globals.dryRun ? "不会写入  " : ""}${on ? "已设为倒数日  " : "已取消倒数日  "}${formatHumanItem(toPublicItem(stored, timezone))}\n`,
      nextRaw: globals.dryRun ? null : nextRaw,
      config: validated.config,
    };
  });
}

async function cmdActivity(
  args: string[],
  io: CliIo,
  globals: Globals,
  timezone: string,
): Promise<number> {
  const parsed = parseArgs(args, new Set());
  if (!parsed.ok) return fail(io, globals.json, timezone, EXIT_USAGE, parsed.error);
  if (parsed.positionals.length > 0) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "用法：schedulemini activity");
  }
  const loaded = await loadExisting(io, globals.json, timezone);
  if (loaded.kind !== "ok") return loaded.code;
  const limitRaw = flagString(parsed.flags, "limit");
  const limit = limitRaw ? Number(limitRaw) : 0;
  if (limitRaw && (!Number.isInteger(limit) || limit < 1)) {
    return fail(io, globals.json, timezone, EXIT_USAGE, "--limit 应为正整数");
  }
  const rows = presentActivity(loaded.config.activity, loaded.config.couple.memberId, {
    items: loaded.config.items,
    anniversaries: loaded.config.anniversaries,
    dayMemories: loaded.config.dayMemories,
  });
  const shown = limit > 0 ? rows.slice(0, limit) : rows;
  const events = shown.map((row) => ({
    id: row.id,
    at: row.at,
    type: row.type,
    by: row.by,
    text: row.text,
    target: row.target,
  }));
  const human = events.length ? `${events.map((event) => event.text).join("\n")}\n` : `${ACTIVITY_EMPTY}\n`;
  return succeed(io, globals.json, timezone, { command: "activity", events }, human);
}

type Mutation =
  | { code: number; error: string }
  | {
      code: number;
      payload: Record<string, unknown>;
      human: string;
      nextRaw: Record<string, unknown> | null;
      config?: AppConfig;
    };

async function mutate(
  io: CliIo,
  globals: Globals,
  timezone: string,
  change: (raw: Record<string, unknown>, config: AppConfig) => Mutation,
): Promise<number> {
  const file = configFile(io);
  const run = async () => {
    const text = readTextIfExists(file);
    if (text == null) {
      return fail(io, globals.json, timezone, EXIT_UNINITIALIZED, "还没有日程配置。先打开一次念念笔记。");
    }
    let raw: Record<string, unknown>;
    try {
      const parsed = JSON.parse(text) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return fail(io, globals.json, timezone, EXIT_INVALID, "配置不是合法 JSON");
      }
      raw = parsed as Record<string, unknown>;
    } catch {
      return fail(io, globals.json, timezone, EXIT_INVALID, "配置不是合法 JSON");
    }
    const validated = validateRaw(raw);
    if (!validated.ok) {
      return fail(io, globals.json, timezone, EXIT_INVALID, validated.error);
    }
    const result = change(raw, validated.config);
    if ("error" in result) {
      return fail(io, globals.json, timezone, result.code, result.error);
    }
    if (result.nextRaw) {
      atomicWriteFile(file, `${JSON.stringify(result.nextRaw, null, 2)}\n`);
      if (result.config) {
        try {
          await writeSnapshots(io.configDir, result.config, io.now ?? new Date());
        } catch {
          // 日程已经落盘。快照下次写入或打开应用时再算。
        }
      }
    }
    return succeed(io, globals.json, timezone, result.payload, result.human);
  };
  if (globals.dryRun) return run();
  return withConfigLock(io.configDir, run, { timeoutMs: io.lockTimeoutMs });
}

async function loadExisting(
  io: CliIo,
  json: boolean,
  timezone: string,
): Promise<{ kind: "ok"; config: AppConfig } | { kind: "err"; code: number }> {
  const text = readTextIfExists(configFile(io));
  if (text == null) {
    return {
      kind: "err",
      code: fail(io, json, timezone, EXIT_UNINITIALIZED, "还没有日程配置。先打开一次念念笔记。"),
    };
  }
  try {
    const raw = JSON.parse(text) as unknown;
    const validated = validateRaw(raw);
    if (!validated.ok) {
      return { kind: "err", code: fail(io, json, timezone, EXIT_INVALID, validated.error) };
    }
    return { kind: "ok", config: validated.config };
  } catch {
    return { kind: "err", code: fail(io, json, timezone, EXIT_INVALID, "配置不是合法 JSON") };
  }
}

async function writeSnapshots(configDir: string, config: AppConfig, now: Date) {
  await ensureHolidayData();
  const snapshot = await buildWidgetSnapshot(config, now);
  atomicWriteFile(
    path.join(configDir, WIDGET_SNAPSHOT_FILE),
    `${JSON.stringify(snapshot)}\n`,
  );
  try {
    const marks = await buildMarkWidgetSnapshot(config, now);
    atomicWriteFile(
      path.join(configDir, MARK_WIDGET_SNAPSHOT_FILE),
      `${JSON.stringify(marks)}\n`,
    );
  } catch {
    // 日程已经落盘。纪念日快照下次打开应用时再写。
  }
}

function configFile(io: CliIo) {
  return path.join(io.configDir, CONFIG_FILE_NAME);
}

function validateRaw(raw: unknown): { ok: true; config: AppConfig } | { ok: false; error: string } {
  try {
    return { ok: true, config: parseAppConfig(raw) };
  } catch (error) {
    if (error instanceof ZodError) {
      const detail = error.issues
        .slice(0, 5)
        .map((issue) => {
          const where = issue.path.filter(Boolean).join(".");
          return where ? `${where}：${issue.message}` : issue.message;
        })
        .join("；");
      return { ok: false, error: `配置内容无效：${detail}` };
    }
    return { ok: false, error: "配置内容无效" };
  }
}

function publicDraft(item: ScheduleItem): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: item.id,
    title: item.title,
    start: item.start,
    end: item.end,
    weekdays: item.weekdays,
    enabled: item.enabled,
    recurrence: item.recurrence,
    tag: item.tag,
    skippedDates: item.skippedDates ?? [],
    owner: item.owner,
    ownerId: item.ownerId,
    updatedAt: item.updatedAt,
  };
  if (item.date) out.date = item.date;
  if (item.endDate) out.endDate = item.endDate;
  if (item.note) out.note = item.note;
  if (item.workKind) out.workKind = item.workKind;
  return out;
}

function sameIdentity(item: ScheduleItem, draft: ScheduleItem) {
  if (item.title.trim() !== draft.title.trim()) return false;
  if (item.start !== draft.start || item.end !== draft.end) return false;
  if ((item.owner ?? "self") !== (draft.owner ?? "self")) return false;
  const recurrence = item.recurrence === "once" ? "once" : "weekly";
  if (recurrence !== draft.recurrence) return false;
  if (recurrence === "once") return (item.date ?? "") === (draft.date ?? "");
  return weekdayKey(item.weekdays) === weekdayKey(draft.weekdays);
}

function weekdayKey(days: number[]) {
  return [...new Set(days)].sort((a, b) => a - b).join(",");
}

function filterOwner(items: ScheduleItem[], owner: ItemOwner | "all") {
  if (owner === "all") return items;
  return items.filter((item) => (item.owner ?? "self") === owner);
}

function resolveEndDate(
  date: string,
  start: string,
  end: string,
  endDate: string | undefined,
): { endDate?: string } | { error: string } {
  if (!endDate) return {};
  if (endDate < date) return { error: "结束日期不能早于开始日期" };
  if (endDate === date) {
    if (end <= start) return { error: "跨夜不要把结束日期写成同一天" };
    return {};
  }
  const next = shiftDay(date, 1);
  if (endDate === next && end < start) return {};
  return { endDate };
}

function shiftDay(date: string, days: number) {
  const next = parseDateKey(date);
  next.setDate(next.getDate() + days);
  return formatDateKey(next);
}

function isRealDate(value: string) {
  if (!DATE_RE.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function parseWeekdays(value: string) {
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const days: number[] = [];
  for (const part of parts) {
    if (!/^\d$/.test(part)) return null;
    const day = Number(part);
    if (day > 6) return null;
    days.push(day);
  }
  return [...new Set(days)].sort((a, b) => a - b);
}

function readOwner(
  flags: Map<string, string | true | string[]>,
  fallback: ItemOwner,
): { ok: true; owner: ItemOwner } | { ok: false; error: string };
function readOwner(
  flags: Map<string, string | true | string[]>,
  fallback: ItemOwner,
  allowAll: true,
): { ok: true; owner: ItemOwner | "all" } | { ok: false; error: string };
function readOwner(
  flags: Map<string, string | true | string[]>,
  fallback: ItemOwner,
  allowAll = false,
): { ok: true; owner: ItemOwner | "all" } | { ok: false; error: string } {
  const raw = flagScalar(flags, "owner");
  if (raw == null || raw === true) {
    if (raw === true) {
      return {
        ok: false,
        error: allowAll
          ? "--owner 应为 self、partner、shared 或 all"
          : "--owner 应为 self、partner 或 shared",
      };
    }
    return { ok: true, owner: fallback };
  }
  if (allowAll && raw === "all") return { ok: true, owner: "all" };
  if ((OWNERS as readonly string[]).includes(raw)) {
    return { ok: true, owner: raw as ItemOwner };
  }
  return {
    ok: false,
    error: allowAll
      ? "--owner 应为 self、partner、shared 或 all"
      : "--owner 应为 self、partner 或 shared",
  };
}

function readTag(
  flags: Map<string, string | true | string[]>,
  fallback: ScheduleTag,
): { ok: true; tag: ScheduleTag } | { ok: false; error: string } {
  const raw = flagScalar(flags, "tag");
  if (raw == null) return { ok: true, tag: fallback };
  if (raw === true || !isTag(raw)) return { ok: false, error: "标签不正确" };
  return { ok: true, tag: raw };
}

function isTag(value: string): value is ScheduleTag {
  return (ScheduleTagValues as readonly string[]).includes(value);
}

function flagScalar(flags: Map<string, string | true | string[]>, name: string) {
  const value = flags.get(name);
  if (value == null || value === true) return value;
  if (Array.isArray(value)) return value[value.length - 1] ?? "";
  return value;
}

function flagString(flags: Map<string, string | true | string[]>, name: string) {
  const value = flags.get(name);
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[value.length - 1] ?? "";
  return "";
}

function flagList(flags: Map<string, string | true | string[]>, name: string) {
  const value = flags.get(name);
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value;
  return [];
}

function parseArgs(
  args: string[],
  booleans: Set<string>,
  repeat: Set<string> = new Set(),
): { ok: true; positionals: string[]; flags: Map<string, string | true | string[]> } | { ok: false; error: string } {
  const positionals: string[] = [];
  const flags = new Map<string, string | true | string[]>();
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--") {
      positionals.push(...args.slice(index + 1));
      break;
    }
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const body = arg.slice(2);
    const eq = body.indexOf("=");
    const name = eq >= 0 ? body.slice(0, eq) : body;
    if (!name) return { ok: false, error: "用法不正确" };
    const store = (value: string | true) => {
      const prev = flags.get(name);
      if (typeof value === "string" && repeat.has(name)) {
        if (typeof prev === "string") flags.set(name, [prev, value]);
        else if (Array.isArray(prev)) flags.set(name, [...prev, value]);
        else flags.set(name, value);
        return;
      }
      flags.set(name, value);
    };
    if (eq >= 0) {
      store(body.slice(eq + 1));
      continue;
    }
    if (booleans.has(name)) {
      store(true);
      continue;
    }
    const next = args[index + 1];
    if (next == null || next.startsWith("-")) {
      return { ok: false, error: `请给 --${name} 一个值` };
    }
    store(next);
    index += 1;
  }
  return { ok: true, positionals, flags };
}

function splitGlobals(argv: string[]): Globals {
  const rest: string[] = [];
  const globals: Globals = { json: false, dryRun: false, help: false, version: false, rest };
  for (const arg of argv) {
    if (arg === "--json") globals.json = true;
    else if (arg === "--dry-run") globals.dryRun = true;
    else if (arg === "--help" || arg === "-h") globals.help = true;
    else if (arg === "--version" || arg === "-V") globals.version = true;
    else rest.push(arg);
  }
  return globals;
}

function succeed(
  io: CliIo,
  json: boolean,
  timezone: string,
  payload: Record<string, unknown>,
  human: string,
) {
  if (json) {
    io.stdout(`${JSON.stringify({ ok: true, timezone, ...payload }, null, 2)}\n`);
  } else {
    io.stdout(human);
  }
  return EXIT_OK;
}

function fail(io: CliIo, json: boolean, timezone: string, code: number, message: string) {
  if (json) {
    io.stderr(`${JSON.stringify({ ok: false, timezone, error: message, exitCode: code })}\n`);
  } else {
    io.stderr(`${message}\n`);
  }
  return code;
}
