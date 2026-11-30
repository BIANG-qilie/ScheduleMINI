import { open } from "@tauri-apps/plugin-dialog";
import {
  BaseDirectory,
  mkdir,
  readFile,
  remove,
  writeFile,
} from "@tauri-apps/plugin-fs";
import { createId, isTauriRuntime } from "@/lib/utils";
import {
  commitPhotoBytes,
  extensionForMime,
  isDateKey,
  isDayMemoryMime,
  isStoredPhotoFile,
  photoFileName,
  type DayPhotoPort,
} from "@/lib/day-memory";
import {
  DAY_MEMORY_PHOTO_MAX_BYTES,
  type DayMemoryMime,
} from "@/lib/day-memory-limits";
import type { DayMemory, DayMemoryPhoto } from "@/lib/config";

const DB_NAME = "schedulemini-day-memories";
const STORE = "photos";

function assertAppPhoto(date: string, file: string) {
  if (!isDateKey(date) || !isStoredPhotoFile(file)) {
    throw new Error("照片路径无效");
  }
}

function appPath(date: string, file: string) {
  assertAppPhoto(date, file);
  return `memories/${date}/${file}`;
}

export function bytesToBlob(bytes: Uint8Array, type: string) {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return new Blob([copy], { type });
}

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("照片没有保存下来"));
  });
}

async function idbOp<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("照片没有保存下来"));
    });
  } finally {
    db.close();
  }
}

export async function writeDayPhoto(date: string, file: string, bytes: Uint8Array) {
  assertAppPhoto(date, file);
  if (bytes.byteLength > DAY_MEMORY_PHOTO_MAX_BYTES) {
    throw new Error("这张照片太大");
  }
  const copy = bytes.slice();
  if (isTauriRuntime()) {
    await mkdir(`memories/${date}`, {
      baseDir: BaseDirectory.AppConfig,
      recursive: true,
    });
    await writeFile(appPath(date, file), copy, { baseDir: BaseDirectory.AppConfig });
    return;
  }
  await idbOp("readwrite", (store) => store.put(copy, `${date}/${file}`));
}

export async function readDayPhoto(date: string, file: string) {
  try {
    assertAppPhoto(date, file);
  } catch {
    return null;
  }
  try {
    if (isTauriRuntime()) {
      return await readFile(appPath(date, file), { baseDir: BaseDirectory.AppConfig });
    }
    const stored = await idbOp<Uint8Array | undefined>("readonly", (store) =>
      store.get(`${date}/${file}`),
    );
    return stored ?? null;
  } catch {
    return null;
  }
}

export async function removeDayPhoto(date: string, file: string) {
  assertAppPhoto(date, file);
  if (isTauriRuntime()) {
    await remove(appPath(date, file), { baseDir: BaseDirectory.AppConfig });
    return;
  }
  await idbOp("readwrite", (store) => store.delete(`${date}/${file}`));
}

export function dayPhotoPort(): DayPhotoPort {
  return {
    write: writeDayPhoto,
    read: readDayPhoto,
    remove: removeDayPhoto,
  };
}

async function blobToBytes(blob: Blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

async function downscale(file: Blob): Promise<Uint8Array> {
  if (typeof createImageBitmap !== "function") {
    throw new Error("这张照片太大");
  }
  const bitmap = await createImageBitmap(file);
  const maxEdge = 1600;
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height, 1));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("这张照片没法放入");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  for (const quality of [0.72, 0.5, 0.35]) {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", quality);
    });
    if (!blob) continue;
    if (blob.size <= DAY_MEMORY_PHOTO_MAX_BYTES) return blobToBytes(blob);
  }
  throw new Error("这张照片太大");
}

/** 选图得到的字节。不保留原路径。已经够小的 jpg / png / webp 原样拷贝。 */
export async function fileToPhotoBytes(file: Blob & { type?: string }) {
  const mime = file.type ?? "";
  if (
    isDayMemoryMime(mime) &&
    file.size > 0 &&
    file.size <= DAY_MEMORY_PHOTO_MAX_BYTES
  ) {
    return { mime, bytes: await blobToBytes(file) };
  }
  const bytes = await downscale(file);
  return { mime: "image/jpeg" as const, bytes };
}

function mimeFromName(name: string): DayMemoryMime | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return null;
}

/**
 * 桌面用系统文件选择。读完即丢路径，只把字节拷进应用目录。
 * 选不中或读失败时把原因交回去，不静默跳过。
 */
export async function readDesktopPicks(): Promise<
  { ok: true; files: { mime: DayMemoryMime; bytes: Uint8Array }[] } | { ok: false; error: string } | { ok: true; files: [] }
> {
  let picked: string | string[] | null;
  try {
    picked = await open({
      multiple: true,
      filters: [{ name: "图片", extensions: ["jpg", "jpeg", "png", "webp"] }],
    });
  } catch {
    return { ok: false, error: "照片没有读出来" };
  }
  if (!picked) return { ok: true, files: [] };
  const paths = Array.isArray(picked) ? picked : [picked];
  const files: { mime: DayMemoryMime; bytes: Uint8Array }[] = [];
  for (const path of paths) {
    const mime = mimeFromName(path);
    if (!mime) return { ok: false, error: "这张照片没法放入" };
    try {
      const raw = await readFile(path);
      const prepared = await fileToPhotoBytes(bytesToBlob(raw, mime));
      files.push(prepared);
    } catch (error) {
      const message = error instanceof Error ? error.message : "照片没有读出来";
      return { ok: false, error: message };
    }
  }
  return { ok: true, files };
}

export function useAndroidPicker() {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent);
}

export async function addPhotoBytes(args: {
  memories: readonly DayMemory[];
  date: string;
  mime: DayMemoryMime;
  bytes: Uint8Array;
  now?: string;
}) {
  const id = createId().replace(/-/g, "");
  const file = photoFileName(id, args.mime);
  if (!file || file !== `${id}.${extensionForMime(args.mime)}`) {
    return {
      ok: false as const,
      error: "这张照片没法放入",
      memories: [...args.memories],
    };
  }
  const photo: DayMemoryPhoto = {
    id,
    file,
    mime: args.mime,
    bytes: args.bytes.byteLength,
  };
  return commitPhotoBytes({
    memories: args.memories,
    date: args.date,
    photo,
    now: args.now ?? new Date().toISOString(),
    port: dayPhotoPort(),
    bytes: args.bytes,
  });
}
