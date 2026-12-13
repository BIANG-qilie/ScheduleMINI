import type { DayMemory } from "@/lib/config";
import {
  isDateKey,
  isDayMemoryMime,
  isStoredPhotoFile,
} from "@/lib/day-memory";
import { DAY_MEMORY_PHOTO_LIMIT, DAY_MEMORY_PHOTO_MAX_BYTES } from "@/lib/day-memory-limits";
import { readDayPhoto, writeDayPhoto } from "@/lib/day-memory-store";
import { decryptBytes, decryptPayload, digestBytes, normalizeInviteCode } from "@/lib/sync/crypto";
import { fetchPhotoBlob, fetchRoom } from "@/lib/sync/relay";
import { flipCommit } from "@/lib/weekly-report-flip";
import type { StoryPage } from "@/lib/weekly-report";

const HASH_RE = /^[0-9a-f]{64}$/;

export type WeekPhotoRef = {
  date: string;
  id: string;
  file: string;
  mime: string;
  bytes: number;
  hash?: string;
};

export type RemotePhotoDay = {
  date: string;
  updatedAt: string;
  photos: WeekPhotoRef[];
};

export type ResolvedWeekPhoto = {
  id: string;
  date: string;
  file: string;
  mime: string;
  bytes: Uint8Array;
};

export type StoryView =
  | { key: string; kind: "story"; page: StoryPage }
  | { key: "photos"; kind: "photos" };

/** 复盘页只加在观看时：签名瞬间之后、分享卡之前。没有照片就不加。 */
export function storyViews(pages: readonly StoryPage[], includePhotos: boolean): StoryView[] {
  const views: StoryView[] = pages.map((page) => ({ key: page.id, kind: "story" as const, page }));
  if (!includePhotos) return views;
  const photo: StoryView = { key: "photos", kind: "photos" };
  const shareAt = views.findIndex((view) => view.kind === "story" && view.page.id === "share");
  if (shareAt < 0) return [...views, photo];
  return [...views.slice(0, shareAt), photo, ...views.slice(shareAt)];
}

/** 页内还有照片就留在这一页，到头才交给相邻故事页。 */
export function reviewStep(args: {
  direction: 1 | -1;
  photoIndex: number;
  photoCount: number;
}): { kind: "photo"; index: number } | { kind: "leave" } {
  const next = args.photoIndex + args.direction;
  if (args.photoCount > 0 && next >= 0 && next < args.photoCount) {
    return { kind: "photo", index: next };
  }
  return { kind: "leave" };
}

/** 和故事翻页同一段距离，短拖不算换到下一张。 */
export function photoGestureCommit(distance: number) {
  const progress = Math.min(1, Math.max(0, distance) / 280);
  const angle = (1 - progress) * 180;
  return flipCommit(angle, true);
}

function inWeek(date: string, span: { start: string; end: string }) {
  return date >= span.start && date <= span.end;
}

/**
 * 周一到周日，按日期，再按这一天里的保存顺序。
 * 本地这份更新，就用本地顺序；大小一致时才带上服务器哈希。
 * 服务器那份更新，就用服务器上的顺序。
 */
function stillSaved(date: string, updatedAt: string, tombstones: Record<string, string>) {
  const removedAt = tombstones[date];
  return !removedAt || updatedAt > removedAt;
}

export function collectWeekPhotoRefs(
  memories: readonly DayMemory[],
  remoteDays: readonly RemotePhotoDay[],
  span: { start: string; end: string },
  tombstones: Record<string, string> = {},
): WeekPhotoRef[] {
  const localByDate = new Map<string, DayMemory>();
  for (const memory of memories) {
    if (!inWeek(memory.date, span) || !stillSaved(memory.date, memory.updatedAt, tombstones)) continue;
    const prev = localByDate.get(memory.date);
    if (!prev || memory.updatedAt >= prev.updatedAt) localByDate.set(memory.date, memory);
  }
  const remoteByDate = new Map<string, RemotePhotoDay>();
  for (const day of remoteDays) {
    if (!inWeek(day.date, span) || !stillSaved(day.date, day.updatedAt, tombstones)) continue;
    const prev = remoteByDate.get(day.date);
    if (!prev || day.updatedAt >= prev.updatedAt) remoteByDate.set(day.date, day);
  }
  const dates = [...new Set([...localByDate.keys(), ...remoteByDate.keys()])].sort((a, b) =>
    a.localeCompare(b),
  );
  const refs: WeekPhotoRef[] = [];
  for (const date of dates) {
    const local = localByDate.get(date);
    const remote = remoteByDate.get(date);
    if (remote && (!local || remote.updatedAt > local.updatedAt)) {
      refs.push(...remote.photos.map((photo) => ({ ...photo, date })));
      continue;
    }
    if (!local) continue;
    const remoteByFile = new Map(remote?.photos.map((photo) => [photo.file, photo]) ?? []);
    for (const photo of local.photos) {
      const match = remoteByFile.get(photo.file);
      refs.push({
        date,
        id: photo.id,
        file: photo.file,
        mime: photo.mime,
        bytes: photo.bytes,
        hash: match && match.bytes === photo.bytes ? match.hash : undefined,
      });
    }
  }
  return refs;
}

function remotePhotoDaysFromSlice(slice: unknown): RemotePhotoDay[] {
  if (!slice || typeof slice !== "object") return [];
  const memories = (slice as { dayMemories?: unknown }).dayMemories;
  if (!Array.isArray(memories)) return [];
  const days: RemotePhotoDay[] = [];
  for (const memory of memories) {
    if (!memory || typeof memory !== "object") continue;
    const row = memory as { date?: unknown; updatedAt?: unknown; photos?: unknown };
    if (typeof row.date !== "string" || !isDateKey(row.date) || !Array.isArray(row.photos)) continue;
    const updatedAt = typeof row.updatedAt === "string" ? row.updatedAt : "";
    const photos: WeekPhotoRef[] = [];
    for (const photo of row.photos) {
      if (!photo || typeof photo !== "object") continue;
      const item = photo as {
        id?: unknown;
        file?: unknown;
        mime?: unknown;
        bytes?: unknown;
        hash?: unknown;
      };
      if (typeof item.id !== "string" || !item.id) continue;
      if (typeof item.file !== "string" || !isStoredPhotoFile(item.file)) continue;
      if (typeof item.mime !== "string" || !isDayMemoryMime(item.mime)) continue;
      if (typeof item.bytes !== "number" || !Number.isInteger(item.bytes) || item.bytes <= 0) continue;
      if (item.bytes > DAY_MEMORY_PHOTO_MAX_BYTES) continue;
      if (typeof item.hash !== "string" || !HASH_RE.test(item.hash)) continue;
      photos.push({
        date: row.date,
        id: item.id,
        file: item.file,
        mime: item.mime,
        bytes: item.bytes,
        hash: item.hash,
      });
      if (photos.length >= DAY_MEMORY_PHOTO_LIMIT) break;
    }
    if (photos.length > 0) days.push({ date: row.date, updatedAt, photos });
  }
  return days;
}

function tombstonesFrom(value: unknown) {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, string> = {};
  for (const [date, at] of Object.entries(value)) {
    if (isDateKey(date) && typeof at === "string" && at) out[date] = at;
  }
  return out;
}

async function remotePhotoDaysFromPayloads(
  inviteCode: string,
  payloads: readonly string[],
  tombstones: Record<string, string>,
) {
  const days: RemotePhotoDay[] = [];
  const removed = { ...tombstones };
  for (const payload of payloads) {
    if (!payload) continue;
    try {
      const slice = await decryptPayload<unknown>(inviteCode, payload);
      days.push(...remotePhotoDaysFromSlice(slice));
      const deleted = tombstonesFrom(
        slice && typeof slice === "object"
          ? (slice as { deletedDayMemories?: unknown }).deletedDayMemories
          : undefined,
      );
      for (const [date, at] of Object.entries(deleted)) {
        if (!removed[date] || at > removed[date]) removed[date] = at;
      }
    } catch {
      continue;
    }
  }
  return { days, tombstones: removed };
}

type BlobResult = { ok: true; payload: string } | { ok: false };

/** 本地对得上就用本地。对不上再取房间里的块，核对长度和 SHA-256，然后写回。失败的张跳过。 */
export async function resolveWeekPhotoBytes(args: {
  refs: readonly WeekPhotoRef[];
  inviteCode: string;
  read: (date: string, file: string) => Promise<Uint8Array | null>;
  write: (date: string, file: string, bytes: Uint8Array) => Promise<void>;
  fetchBlob: (hash: string) => Promise<BlobResult>;
}): Promise<ResolvedWeekPhoto[]> {
  const photos: ResolvedWeekPhoto[] = [];
  for (const ref of args.refs) {
    const bytes = (await readLocal(args, ref)) ?? (await downloadPhoto(args, ref));
    if (!bytes) continue;
    photos.push({
      id: ref.id,
      date: ref.date,
      file: ref.file,
      mime: ref.mime,
      bytes,
    });
  }
  return photos;
}

async function readLocal(
  args: { read: (date: string, file: string) => Promise<Uint8Array | null> },
  ref: WeekPhotoRef,
) {
  try {
    const bytes = await args.read(ref.date, ref.file);
    if (!bytes || bytes.byteLength !== ref.bytes) return null;
    if (ref.hash && (await digestBytes(bytes)) !== ref.hash) return null;
    return bytes;
  } catch {
    return null;
  }
}

async function downloadPhoto(
  args: {
    inviteCode: string;
    write: (date: string, file: string, bytes: Uint8Array) => Promise<void>;
    fetchBlob: (hash: string) => Promise<BlobResult>;
  },
  ref: WeekPhotoRef,
) {
  if (!ref.hash) return null;
  let fetched: BlobResult;
  try {
    fetched = await args.fetchBlob(ref.hash);
  } catch {
    return null;
  }
  if (!fetched.ok || !fetched.payload) return null;
  let plain: Uint8Array;
  try {
    plain = await decryptBytes(args.inviteCode, fetched.payload);
  } catch {
    return null;
  }
  if (plain.byteLength !== ref.bytes || (await digestBytes(plain)) !== ref.hash) return null;
  try {
    await args.write(ref.date, ref.file, plain);
  } catch {
    return plain;
  }
  return plain;
}

async function roomPayloads(inviteCode: string, baseUrl?: string | null) {
  const room = await fetchRoom(inviteCode, baseUrl);
  if (!room.ok) return [];
  return (room.data.members ?? [])
    .map((member) => member.payload)
    .filter((payload): payload is string => typeof payload === "string" && payload.length > 0);
}

export async function loadWeekReviewPhotos(args: {
  span: { start: string; end: string };
  memories: readonly DayMemory[];
  deletedDayMemories?: Record<string, string>;
  inviteCode: string;
  baseUrl?: string | null;
  read?: (date: string, file: string) => Promise<Uint8Array | null>;
  write?: (date: string, file: string, bytes: Uint8Array) => Promise<void>;
  fetchBlob?: (hash: string) => Promise<BlobResult>;
  fetchPayloads?: () => Promise<readonly string[]>;
}): Promise<ResolvedWeekPhoto[]> {
  const read = args.read ?? readDayPhoto;
  const write = args.write ?? writeDayPhoto;
  const fetchBlob =
    args.fetchBlob ??
    (async (hash: string) => {
      const got = await fetchPhotoBlob(args.inviteCode, hash, args.baseUrl);
      if (!got.ok) return { ok: false as const };
      return { ok: true as const, payload: got.data.payload };
    });
  let remote: RemotePhotoDay[] = [];
  let tombstones = { ...(args.deletedDayMemories ?? {}) };
  if (normalizeInviteCode(args.inviteCode)) {
    try {
      const payloads = args.fetchPayloads
        ? await args.fetchPayloads()
        : await roomPayloads(args.inviteCode, args.baseUrl);
      const synced = await remotePhotoDaysFromPayloads(args.inviteCode, payloads, tombstones);
      remote = synced.days;
      tombstones = synced.tombstones;
    } catch {
      remote = [];
    }
  }
  const refs = collectWeekPhotoRefs(args.memories, remote, args.span, tombstones);
  try {
    return await resolveWeekPhotoBytes({
      refs,
      inviteCode: args.inviteCode,
      read,
      write,
      fetchBlob,
    });
  } catch {
    return [];
  }
}
