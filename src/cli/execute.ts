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
      default:
        return fail(io, globals.json, timezone, EXIT_USAGE, `没有这个命令：${command}`);
    }
  } catch (error) {
    if (error instanceof ConfigLockError) {
      return fail(io, globals.json, timezone, EXIT_IO, error.message);
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return fail(io, globals.json, timezone, EXIT_UNINITIALIZED, "还没有日程配置。先打开一次小日程。");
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
    const nextRaw = { ...raw, items };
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
    const nextRaw = { ...raw, items };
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
      return fail(io, globals.json, timezone, EXIT_UNINITIALIZED, "还没有日程配置。先打开一次小日程。");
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
      code: fail(io, json, timezone, EXIT_UNINITIALIZED, "还没有日程配置。先打开一次小日程。"),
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
  flags: Map<string, string | true>,
  fallback: ItemOwner,
): { ok: true; owner: ItemOwner } | { ok: false; error: string };
function readOwner(
  flags: Map<string, string | true>,
  fallback: ItemOwner,
  allowAll: true,
): { ok: true; owner: ItemOwner | "all" } | { ok: false; error: string };
function readOwner(
  flags: Map<string, string | true>,
  fallback: ItemOwner,
  allowAll = false,
): { ok: true; owner: ItemOwner | "all" } | { ok: false; error: string } {
  const raw = flags.get("owner");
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
  flags: Map<string, string | true>,
  fallback: ScheduleTag,
): { ok: true; tag: ScheduleTag } | { ok: false; error: string } {
  const raw = flags.get("tag");
  if (raw == null) return { ok: true, tag: fallback };
  if (raw === true || !isTag(raw)) return { ok: false, error: "标签不正确" };
  return { ok: true, tag: raw };
}

function isTag(value: string): value is ScheduleTag {
  return (ScheduleTagValues as readonly string[]).includes(value);
}

function flagString(flags: Map<string, string | true>, name: string) {
  const value = flags.get(name);
  return typeof value === "string" ? value : "";
}

function parseArgs(
  args: string[],
  booleans: Set<string>,
): { ok: true; positionals: string[]; flags: Map<string, string | true> } | { ok: false; error: string } {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();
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
    if (eq >= 0) {
      flags.set(name, body.slice(eq + 1));
      continue;
    }
    if (booleans.has(name)) {
      flags.set(name, true);
      continue;
    }
    const next = args[index + 1];
    if (next == null || next.startsWith("-")) {
      return { ok: false, error: `请给 --${name} 一个值` };
    }
    flags.set(name, next);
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
