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

const WORKER_DOWN = "photo-worker-unavailable";

type FitResult = { mime: "image/jpeg"; bytes: Uint8Array };

let photoWorker: Worker | null = null;
let photoWorkerSeq = 0;
const photoWorkerWaiters = new Map<
  number,
  { resolve: (value: FitResult) => void; reject: (error: Error) => void }
>();

function canUsePhotoWorker() {
  return (
    typeof Worker === "function" &&
    typeof OffscreenCanvas === "function" &&
    typeof createImageBitmap === "function"
  );
}

function rejectPhotoWaiters(error: Error) {
  for (const waiter of photoWorkerWaiters.values()) waiter.reject(error);
  photoWorkerWaiters.clear();
}

function photoFitWorker() {
  if (photoWorker) return photoWorker;
  const worker = new Worker(new URL("./photo-fit.worker.ts", import.meta.url), {
    type: "module",
  });
  worker.onmessage = (event: MessageEvent<
    | { id: number; ok: true; mime: "image/jpeg"; bytes: ArrayBuffer }
    | { id: number; ok: false; error: string }
  >) => {
    const waiter = photoWorkerWaiters.get(event.data.id);
    if (!waiter) return;
    photoWorkerWaiters.delete(event.data.id);
    if (event.data.ok) {
      waiter.resolve({ mime: "image/jpeg", bytes: new Uint8Array(event.data.bytes) });
      return;
    }
    waiter.reject(new Error(event.data.error));
  };
  worker.onerror = () => {
    photoWorker = null;
    rejectPhotoWaiters(new Error(WORKER_DOWN));
  };
  photoWorker = worker;
  return worker;
}

function fitInWorker(bytes: Uint8Array, mime: string) {
  const id = ++photoWorkerSeq;
  const copy = bytes.slice();
  const buffer = copy.buffer;
  return new Promise<FitResult>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = photoFitWorker();
    } catch {
      reject(new Error(WORKER_DOWN));
      return;
    }
    photoWorkerWaiters.set(id, { resolve, reject });
    try {
      worker.postMessage({ id, mime, bytes: buffer }, [buffer]);
    } catch {
      photoWorkerWaiters.delete(id);
      reject(new Error(WORKER_DOWN));
    }
  });
}

async function fitPhotoBytes(bytes: Uint8Array, mime: string): Promise<FitResult> {
  if (canUsePhotoWorker()) {
    try {
      return await fitInWorker(bytes, mime);
    } catch (error) {
      // 压完仍超过单张上限时，主线程再压一次也过不了，而且会卡住动画。
      if (error instanceof Error && error.message === "这张照片太大") throw error;
    }
  }
  return {
    mime: "image/jpeg",
    bytes: await downscale(bytesToBlob(bytes, mime || "application/octet-stream")),
  };
}

/** 已经够小的 jpg / png / webp 原样留下。更大的在界面线程之外缩放、转成 jpeg。 */
export async function bytesToPhotoBytes(bytes: Uint8Array, mime: string) {
  if (
    isDayMemoryMime(mime) &&
    bytes.byteLength > 0 &&
    bytes.byteLength <= DAY_MEMORY_PHOTO_MAX_BYTES
  ) {
    return { mime, bytes: bytes.slice() };
  }
  return fitPhotoBytes(bytes, mime);
}

/** 选图得到的字节。不保留原路径。已经够小的 jpg / png / webp 原样拷贝。 */
export async function fileToPhotoBytes(file: Blob & { type?: string }) {
  return bytesToPhotoBytes(await blobToBytes(file), file.type ?? "");
}

function mimeFromName(name: string): DayMemoryMime | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return null;
}

/**
 * 只打开系统选择框。选完再读，调用方可以先占一格。
 * 选不中时把原因交回去，不静默跳过。
 */
export async function pickDesktopPhotoPaths(): Promise<
  { ok: true; paths: string[] } | { ok: false; error: string }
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
  if (!picked) return { ok: true, paths: [] };
  return { ok: true, paths: Array.isArray(picked) ? picked : [picked] };
}

export async function readOneDesktopPhoto(path: string): Promise<
  { ok: true; mime: DayMemoryMime; bytes: Uint8Array } | { ok: false; error: string }
> {
  const mime = mimeFromName(path);
  if (!mime) return { ok: false, error: "这张照片没法放入" };
  try {
    const raw = await readFile(path);
    return { ok: true, ...(await bytesToPhotoBytes(raw, mime)) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "照片没有读出来";
    return { ok: false, error: message };
  }
}

/**
 * 桌面用系统文件选择。读完即丢路径，只把字节拷进应用目录。
 * 选不中或读失败时把原因交回去，不静默跳过。
 */
export async function readDesktopPicks(): Promise<
  { ok: true; files: { mime: DayMemoryMime; bytes: Uint8Array }[] } | { ok: false; error: string } | { ok: true; files: [] }
> {
  const picked = await pickDesktopPhotoPaths();
  if (!picked.ok) return picked;
  if (picked.paths.length === 0) return { ok: true, files: [] };
  const files: { mime: DayMemoryMime; bytes: Uint8Array }[] = [];
  for (const path of picked.paths) {
    const one = await readOneDesktopPhoto(path);
    if (!one.ok) return one;
    files.push({ mime: one.mime, bytes: one.bytes });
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
