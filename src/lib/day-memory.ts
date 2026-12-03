import { yearlyOccurrenceDate } from "@/lib/anniversary";
import {
  formatDateKey,
  itemOccursOnDate,
  parseDateKey,
  shiftDateKey,
  type Anniversary,
  type DayMemory,
  type DayMemoryPhoto,
  type DayOverride,
  type ScheduleItem,
} from "@/lib/config";
import {
  DAY_MEMORY_DAY_MAX_BYTES,
  DAY_MEMORY_FILE_RE,
  DAY_MEMORY_MIME,
  DAY_MEMORY_NOTE_MAX,
  DAY_MEMORY_PHOTO_LIMIT,
  DAY_MEMORY_PHOTO_MAX_BYTES,
  DAY_MEMORY_SYNC_MAX_BYTES,
  type DayMemoryMime,
} from "@/lib/day-memory-limits";
import { digestBytes } from "@/lib/sync/crypto";

export type { DayMemory, DayMemoryPhoto, DayMemoryMime };

export type SyncedDayPhoto = DayMemoryPhoto & {
  /** 0.3.4 把字节放在切片里。新切片不写这个字段。 */
  data?: string;
  /** 明文内容的 SHA-256。字节在房间的加密块里。 */
  hash?: string;
};

/** 加密切片里的一天。只有哈希，不写 config.json，也不再夹带照片字节。 */
export type SyncedDayMemory = Omit<DayMemory, "photos"> & {
  photos: SyncedDayPhoto[];
};

export type MemoryWriteResult =
  | { ok: true; memory: DayMemory }
  | { ok: false; error: string; memory: DayMemory | null };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDayMemoryMime(mime: string): mime is DayMemoryMime {
  return (DAY_MEMORY_MIME as readonly string[]).includes(mime);
}

export function isDateKey(dateKey: string) {
  if (!DATE_RE.test(dateKey)) return false;
  const date = parseDateKey(dateKey);
  return formatDateKey(date) === dateKey;
}

/** 只接受应用目录里的文件名。用户原路径一律拒绝。 */
export function isStoredPhotoFile(file: string) {
  return DAY_MEMORY_FILE_RE.test(file);
}

export function extensionForMime(mime: DayMemoryMime) {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  return "webp";
}

export function photoFileName(id: string, mime: DayMemoryMime) {
  const safe = id.replace(/[^A-Za-z0-9_-]/g, "");
  if (safe.length < 8) return "";
  return `${safe.slice(0, 80)}.${extensionForMime(mime)}`;
}

export function memoryPhotoKey(date: string, file: string) {
  return `${date}/${file}`;
}

export function dayLabel(dateKey: string) {
  const month = Number(dateKey.slice(5, 7));
  const day = Number(dateKey.slice(8, 10));
  return `${month}月${day}日`;
}

export function noteFirstLine(note: string) {
  const line = note.split(/\r?\n/).find((part) => part.trim().length > 0);
  return line?.trim() ?? "";
}

/** 去年同月同日。2 月 29 日的前一年没有这一天时返回 null。 */
export function lastYearDateKey(dateKey: string) {
  if (!isDateKey(dateKey)) return null;
  const year = Number(dateKey.slice(0, 4)) - 1;
  const month = Number(dateKey.slice(5, 7));
  const day = Number(dateKey.slice(8, 10));
  const candidate = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return null;
  }
  return formatDateKey(candidate);
}

export function memoryByDate(
  memories: readonly DayMemory[],
  dateKey: string,
) {
  return memories.find((memory) => memory.date === dateKey) ?? null;
}

export function lastYearMemory(
  memories: readonly DayMemory[],
  dateKey: string,
) {
  const prev = lastYearDateKey(dateKey);
  if (!prev) return null;
  const found = memoryByDate(memories, prev);
  if (!found) return null;
  if (!found.note.trim() && found.photos.length === 0) return null;
  return found;
}

function blankMemory(date: string, now: string): DayMemory {
  return { date, note: "", updatedAt: now, photos: [] };
}

export function upsertDayMemory(
  memories: readonly DayMemory[],
  next: DayMemory,
): DayMemory[] {
  const rest = memories.filter((memory) => memory.date !== next.date);
  if (!next.note.trim() && next.photos.length === 0) return rest;
  return [...rest, next].sort((a, b) => a.date.localeCompare(b.date));
}

export function setDayNote(
  memories: readonly DayMemory[],
  date: string,
  note: string,
  now: string,
): MemoryWriteResult & { memories?: DayMemory[] } {
  if (!isDateKey(date)) {
    return { ok: false, error: "日期无效", memory: memoryByDate(memories, date) };
  }
  const text = note.replace(/\s+$/u, "");
  if (text.trim().length > DAY_MEMORY_NOTE_MAX || text.length > DAY_MEMORY_NOTE_MAX) {
    return {
      ok: false,
      error: "短记太长",
      memory: memoryByDate(memories, date),
    };
  }
  const current = memoryByDate(memories, date) ?? blankMemory(date, now);
  if (current.note === text) {
    return { ok: true, memory: current, memories: [...memories] };
  }
  const next: DayMemory = { ...current, note: text, updatedAt: now };
  return { ok: true, memory: next, memories: upsertDayMemory(memories, next) };
}

export function addPhotoToDay(
  memory: DayMemory | null,
  date: string,
  photo: DayMemoryPhoto & { sourcePath?: string },
  now: string,
): MemoryWriteResult {
  if (!isDateKey(date)) {
    return { ok: false, error: "日期无效", memory };
  }
  if (
    photo.sourcePath ||
    !isStoredPhotoFile(photo.file) ||
    photo.file.includes("/") ||
    photo.file.includes("\\")
  ) {
    return { ok: false, error: "不能引用原来的路径", memory };
  }
  if (!isDayMemoryMime(photo.mime)) {
    return { ok: false, error: "这张照片没法放入", memory };
  }
  if (!(photo.bytes > 0) || photo.bytes > DAY_MEMORY_PHOTO_MAX_BYTES) {
    return { ok: false, error: "这张照片太大", memory };
  }
  const current = memory ?? blankMemory(date, now);
  if (current.date !== date) {
    return { ok: false, error: "日期无效", memory };
  }
  if (current.photos.length >= DAY_MEMORY_PHOTO_LIMIT) {
    return { ok: false, error: "最多 6 张", memory: current };
  }
  if (current.photos.some((item) => item.id === photo.id)) {
    return { ok: false, error: "这张照片已经在了", memory: current };
  }
  const total =
    current.photos.reduce((sum, item) => sum + item.bytes, 0) + photo.bytes;
  if (total > DAY_MEMORY_DAY_MAX_BYTES) {
    return { ok: false, error: "这一天的照片太大", memory: current };
  }
  const stored: DayMemoryPhoto = {
    id: photo.id,
    file: photo.file,
    mime: photo.mime,
    bytes: photo.bytes,
  };
  return {
    ok: true,
    memory: {
      ...current,
      updatedAt: now,
      photos: [...current.photos, stored],
    },
  };
}

export function removePhotoFromDay(
  memory: DayMemory,
  photoId: string,
  now: string,
): DayMemory {
  return {
    ...memory,
    updatedAt: now,
    photos: memory.photos.filter((photo) => photo.id !== photoId),
  };
}

/**
 * 周循环只挂到这一次出现的日期。仅一次用它自己的日期。
 * 不把同一条日程展开成多天的相册。
 */
export function memoryDateForSchedule(
  item: {
    recurrence?: "weekly" | "once";
    date?: string;
    weekdays?: number[];
  },
  occurrenceDate: string | null,
) {
  if ((item.recurrence ?? "weekly") === "once") {
    return item.date && isDateKey(item.date) ? item.date : null;
  }
  if (!occurrenceDate || !isDateKey(occurrenceDate)) return null;
  const weekday = parseDateKey(occurrenceDate).getDay();
  if (item.weekdays && item.weekdays.length > 0 && !item.weekdays.includes(weekday)) {
    return null;
  }
  return occurrenceDate;
}

/** 纪念日详情正在看的那一次。按年循环的不同年份是不同的一天。 */
export function anniversaryFocusDate(
  item: Pick<Anniversary, "date" | "yearly">,
  todayKey: string,
) {
  if (!isDateKey(item.date) || !isDateKey(todayKey)) return null;
  if (!item.yearly) return item.date;
  for (let index = 0; index < 400; index += 1) {
    const date = yearlyOccurrenceDate(item.date, index);
    if (!date) return null;
    if (date >= todayKey) return date;
  }
  return null;
}

export function anniversaryNamesOnDate(
  items: readonly Pick<Anniversary, "name" | "date" | "yearly">[],
  dateKey: string,
) {
  if (!isDateKey(dateKey)) return [];
  const names: string[] = [];
  for (const item of items) {
    const name = item.name.trim();
    if (!name || !isDateKey(item.date)) continue;
    if (!item.yearly) {
      if (item.date === dateKey) names.push(name);
      continue;
    }
    if (item.date.slice(5) !== dateKey.slice(5)) continue;
    if (item.date.slice(5) === "02-29") {
      const year = Number(dateKey.slice(0, 4));
      const probe = new Date(year, 1, 29, 12, 0, 0, 0);
      if (probe.getMonth() !== 1 || probe.getDate() !== 29) continue;
    }
    names.push(name);
  }
  return names;
}

/**
 * 倒数日的日期过了之后，才能记下那一天。
 * 周循环只返回最近一次已经过去的出现，不覆盖以后的星期。
 */
export function countdownMemoryDate(
  item: Pick<
    ScheduleItem,
    "enabled" | "recurrence" | "date" | "weekdays" | "start" | "end"
  > &
    Partial<ScheduleItem>,
  todayKey: string,
  dayOverrides: Record<string, DayOverride> = {},
) {
  if (!isDateKey(todayKey) || item.enabled === false) return null;
  const occurs = (dateKey: string) =>
    itemOccursOnDate(
      item as ScheduleItem,
      dateKey,
      parseDateKey(dateKey).getDay(),
      dayOverrides,
    );
  if ((item.recurrence ?? "weekly") === "once") {
    if (!item.date || !(item.date < todayKey)) return null;
    return occurs(item.date) ? item.date : null;
  }
  for (let offset = 1; offset <= 370; offset += 1) {
    const dateKey = shiftDateKey(todayKey, -offset);
    if (occurs(dateKey)) return dateKey;
  }
  return null;
}

export function encodePhotoData(bytes: Uint8Array) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

export function decodePhotoData(data: string) {
  try {
    const text = atob(data);
    const out = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export type PhotoUpload = {
  hash: string;
  bytes: Uint8Array;
};

export type PreparedSync = {
  memories: SyncedDayMemory[];
  errors: string[];
  /** 房间里还没有的块。已有哈希不在这里。 */
  uploads: PhotoUpload[];
};

/**
 * 短记始终带上。照片按内容哈希列入切片，字节不进切片。
 * 房间里已有的哈希不占这一次的 1.5 MiB，也不进入 uploads。
 * 放不下就报错，不悄悄丢掉本地文件。
 */
export async function prepareSyncMemories(
  memories: readonly DayMemory[],
  read: (date: string, file: string) => Promise<Uint8Array | null> | Uint8Array | null,
  storedHashes?: ReadonlySet<string>,
): Promise<PreparedSync> {
  const stored = storedHashes ?? new Set<string>();
  const ordered = [...memories].sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
    return a.date < b.date ? 1 : -1;
  });
  const errors: string[] = [];
  const uploads: PhotoUpload[] = [];
  const queued = new Set<string>();
  const accepted = new Set<string>();
  let used = 0;
  const packed: SyncedDayMemory[] = [];
  for (const memory of ordered) {
    if (memory.photos.length === 0) {
      packed.push({ ...memory, photos: [] });
      continue;
    }
    const label = dayLabel(memory.date);
    const files: { photo: DayMemoryPhoto; bytes: Uint8Array | null; hash: string }[] = [];
    let missing = false;
    let dayBytes = 0;
    let freshBytes = 0;
    const dayFresh = new Set<string>();
    for (const photo of memory.photos) {
      const bytes = await read(memory.date, photo.file);
      if (!bytes || bytes.byteLength !== photo.bytes) {
        missing = true;
        files.push({ photo, bytes: null, hash: "" });
        continue;
      }
      const hash = await digestBytes(bytes);
      dayBytes += bytes.byteLength;
      if (!stored.has(hash) && !accepted.has(hash) && !dayFresh.has(hash)) {
        freshBytes += bytes.byteLength;
        dayFresh.add(hash);
      }
      files.push({ photo, bytes, hash });
    }
    const over =
      dayBytes > DAY_MEMORY_DAY_MAX_BYTES ||
      used + freshBytes > DAY_MEMORY_SYNC_MAX_BYTES ||
      files.some((item) => (item.bytes?.byteLength ?? 0) > DAY_MEMORY_PHOTO_MAX_BYTES);
    if (missing) {
      errors.push(`「${label}」有照片读不出来，没有传出去`);
    } else if (over) {
      errors.push(`「${label}」的照片超出同步体积，没有传出去`);
    }
    const include = !missing && !over;
    if (include) {
      used += freshBytes;
      for (const hash of dayFresh) accepted.add(hash);
    }
    packed.push({
      ...memory,
      photos: files.map(({ photo, bytes, hash }) => {
        if (include && bytes && hash) {
          if (!stored.has(hash) && !queued.has(hash)) {
            queued.add(hash);
            uploads.push({ hash, bytes });
          }
          return {
            id: photo.id,
            file: photo.file,
            mime: photo.mime,
            bytes: photo.bytes,
            hash,
          };
        }
        return {
          id: photo.id,
          file: photo.file,
          mime: photo.mime,
          bytes: photo.bytes,
        };
      }),
    });
  }
  packed.sort((a, b) => a.date.localeCompare(b.date));
  return { memories: packed, errors, uploads };
}

export type IncomingPhotoBlob = {
  date: string;
  file: string;
  bytes: Uint8Array;
};

export type PendingPhoto = {
  date: string;
  file: string;
  hash: string;
  bytes: number;
};

export type MergedDayMemories = {
  dayMemories: DayMemory[];
  deletedDayMemories: Record<string, string>;
  blobs: IncomingPhotoBlob[];
  /** 切片里只有哈希、字节还没在这次合并里落地的照片。 */
  pending: PendingPhoto[];
  errors: string[];
};

const PHOTO_HASH_RE = /^[0-9a-f]{64}$/;

function memoryUpdatedAt(memory: DayMemory) {
  return memory.updatedAt || "1970-01-01T00:00:00.000Z";
}

export function mergeDayMemoriesLww(
  local: readonly DayMemory[],
  incoming: readonly DayMemory[],
) {
  const map = new Map<string, DayMemory>();
  for (const memory of local) map.set(memory.date, memory);
  for (const memory of incoming) {
    const current = map.get(memory.date);
    if (!current || memoryUpdatedAt(memory) >= memoryUpdatedAt(current)) {
      map.set(memory.date, memory);
    }
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function applyDayMemoryTombstones(
  memories: readonly DayMemory[],
  tombstones: Record<string, string> | undefined,
) {
  return memories.filter((memory) => {
    const at = tombstones?.[memory.date];
    return !at || memoryUpdatedAt(memory) > at;
  });
}

function adoptSyncedDay(memory: SyncedDayMemory): {
  ok: true;
  memory: DayMemory;
  blobs: IncomingPhotoBlob[];
  pending: PendingPhoto[];
} | { ok: false; error: string } {
  if (!isDateKey(memory.date) || memory.photos.length > DAY_MEMORY_PHOTO_LIMIT) {
    return { ok: false, error: `「${memory.date}」的照片数据无效` };
  }
  if (memory.note.length > DAY_MEMORY_NOTE_MAX) {
    return { ok: false, error: `「${dayLabel(memory.date)}」的短记无效` };
  }
  const photos: DayMemoryPhoto[] = [];
  const blobs: IncomingPhotoBlob[] = [];
  const pending: PendingPhoto[] = [];
  let total = 0;
  const ids = new Set<string>();
  for (const photo of memory.photos) {
    if (
      !photo.id ||
      ids.has(photo.id) ||
      !isStoredPhotoFile(photo.file) ||
      !isDayMemoryMime(photo.mime)
    ) {
      return { ok: false, error: `「${dayLabel(memory.date)}」的照片数据无效` };
    }
    ids.add(photo.id);
    if (photo.data) {
      const bytes = decodePhotoData(photo.data);
      if (!bytes || bytes.byteLength !== photo.bytes || bytes.byteLength > DAY_MEMORY_PHOTO_MAX_BYTES) {
        return { ok: false, error: `「${dayLabel(memory.date)}」的照片数据无效` };
      }
      total += bytes.byteLength;
      blobs.push({ date: memory.date, file: photo.file, bytes });
    } else if (photo.hash) {
      if (
        !PHOTO_HASH_RE.test(photo.hash) ||
        !(photo.bytes > 0) ||
        photo.bytes > DAY_MEMORY_PHOTO_MAX_BYTES
      ) {
        return { ok: false, error: `「${dayLabel(memory.date)}」的照片数据无效` };
      }
      total += photo.bytes;
      pending.push({
        date: memory.date,
        file: photo.file,
        hash: photo.hash,
        bytes: photo.bytes,
      });
    } else if (!(photo.bytes > 0) || photo.bytes > DAY_MEMORY_PHOTO_MAX_BYTES) {
      return { ok: false, error: `「${dayLabel(memory.date)}」的照片数据无效` };
    } else {
      total += photo.bytes;
    }
    photos.push({
      id: photo.id,
      file: photo.file,
      mime: photo.mime,
      bytes: photo.bytes,
    });
  }
  if (total > DAY_MEMORY_DAY_MAX_BYTES) {
    return { ok: false, error: `「${dayLabel(memory.date)}」的照片数据无效` };
  }
  return {
    ok: true,
    memory: {
      date: memory.date,
      note: memory.note,
      updatedAt: memory.updatedAt,
      photos,
    },
    blobs,
    pending,
  };
}

/**
 * 切片没带回忆字段时保留本地。带了就按天以后写覆盖。
 * 无效照片不覆盖本地，也不造一张样例图。
 */
export function mergeDayMemorySlice(
  local: readonly DayMemory[],
  localTombstones: Record<string, string> | undefined,
  slice:
    | {
        dayMemories?: SyncedDayMemory[] | null;
        deletedDayMemories?: Record<string, string> | null;
      }
    | null
    | undefined,
): MergedDayMemories {
  if (!slice || (slice.dayMemories == null && slice.deletedDayMemories == null)) {
    return {
      dayMemories: [...local],
      deletedDayMemories: { ...(localTombstones ?? {}) },
      blobs: [],
      pending: [],
      errors: [],
    };
  }
  const deletedDayMemories = { ...(localTombstones ?? {}) };
  for (const [date, at] of Object.entries(slice.deletedDayMemories ?? {})) {
    if (!deletedDayMemories[date] || at > deletedDayMemories[date]) {
      deletedDayMemories[date] = at;
    }
  }
  const errors: string[] = [];
  const incoming: DayMemory[] = [];
  const blobs: IncomingPhotoBlob[] = [];
  const pending: PendingPhoto[] = [];
  for (const raw of slice.dayMemories ?? []) {
    const adopted = adoptSyncedDay(raw);
    if (!adopted.ok) {
      errors.push(adopted.error);
      const kept = local.find((memory) => memory.date === raw.date);
      if (kept) incoming.push(kept);
      continue;
    }
    const current = local.find((memory) => memory.date === adopted.memory.date);
    if (current && memoryUpdatedAt(current) > memoryUpdatedAt(adopted.memory)) {
      incoming.push(current);
      continue;
    }
    const localFiles = new Set(current?.photos.map((photo) => photo.file) ?? []);
    const arrived = new Set(adopted.blobs.map((blob) => blob.file));
    const referenced = new Set(adopted.pending.map((photo) => photo.file));
    if (
      adopted.memory.photos.some(
        (photo) =>
          !arrived.has(photo.file) &&
          !referenced.has(photo.file) &&
          !localFiles.has(photo.file),
      )
    ) {
      errors.push(`「${dayLabel(adopted.memory.date)}」有照片没有传过来`);
    }
    incoming.push(adopted.memory);
    blobs.push(...adopted.blobs);
    pending.push(...adopted.pending);
  }
  const merged = applyDayMemoryTombstones(
    mergeDayMemoriesLww(local, incoming),
    deletedDayMemories,
  );
  const live = new Set(
    merged.flatMap((memory) =>
      memory.photos.map((photo) => memoryPhotoKey(memory.date, photo.file)),
    ),
  );
  return {
    dayMemories: merged,
    deletedDayMemories,
    blobs: blobs.filter((blob) => live.has(memoryPhotoKey(blob.date, blob.file))),
    pending: pending.filter((photo) => live.has(memoryPhotoKey(photo.date, photo.file))),
    errors,
  };
}

export type DayPhotoPort = {
  write(date: string, file: string, bytes: Uint8Array): Promise<void>;
  read(date: string, file: string): Promise<Uint8Array | null>;
  remove?(date: string, file: string): Promise<void>;
};

/** 先写入应用目录，成功才改回忆。失败时原列表不动。 */
export async function commitPhotoBytes(args: {
  memories: readonly DayMemory[];
  date: string;
  photo: DayMemoryPhoto & { sourcePath?: string };
  now: string;
  port: DayPhotoPort;
  bytes: Uint8Array;
}): Promise<{ ok: true; memories: DayMemory[] } | { ok: false; error: string; memories: DayMemory[] }> {
  if (args.bytes.byteLength !== args.photo.bytes) {
    return {
      ok: false,
      error: "这张照片没法放入",
      memories: [...args.memories],
    };
  }
  const current = memoryByDate(args.memories, args.date);
  const added = addPhotoToDay(current, args.date, args.photo, args.now);
  if (!added.ok || !added.memory) {
    return { ok: false, error: added.ok ? "这张照片没法放入" : added.error, memories: [...args.memories] };
  }
  try {
    await args.port.write(args.date, args.photo.file, args.bytes);
  } catch {
    return {
      ok: false,
      error: "照片没有保存下来",
      memories: [...args.memories],
    };
  }
  return { ok: true, memories: upsertDayMemory(args.memories, added.memory) };
}
