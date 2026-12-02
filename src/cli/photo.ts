import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  DAY_MEMORY_PHOTO_MAX_BYTES,
  type DayMemoryMime,
} from "@/lib/day-memory-limits";

const require = createRequire(import.meta.url);

type Rgba = { data: Uint8Array; width: number; height: number };

type JpegModule = {
  decode: (
    buffer: Buffer,
    options?: { useTArray?: boolean; formatAsRGBA?: boolean; maxMemoryUsageInMB?: number },
  ) => { data: Uint8Array; width: number; height: number };
  encode: (
    image: { data: Uint8Array | Buffer; width: number; height: number },
    quality: number,
  ) => { data: Uint8Array | Buffer };
};

type PngModule = {
  PNG: {
    sync: {
      read: (buffer: Buffer) => { width: number; height: number; data: Buffer };
    };
  };
};

export function sniffMime(bytes: Uint8Array): DayMemoryMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function scaleRgba(image: Rgba, maxEdge: number): Rgba {
  const scale = Math.min(1, maxEdge / Math.max(image.width, image.height, 1));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  if (width === image.width && height === image.height) return image;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(image.height - 1, Math.floor((y * image.height) / height));
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(image.width - 1, Math.floor((x * image.width) / width));
      const from = (sy * image.width + sx) * 4;
      const to = (y * width + x) * 4;
      data[to] = image.data[from];
      data[to + 1] = image.data[from + 1];
      data[to + 2] = image.data[from + 2];
      data[to + 3] = image.data[from + 3];
    }
  }
  return { data, width, height };
}

function encodeJpeg(image: Rgba, quality: number) {
  const jpeg = require("jpeg-js") as JpegModule;
  const encoded = jpeg.encode(
    { data: image.data, width: image.width, height: image.height },
    quality,
  );
  return encoded.data instanceof Uint8Array ? encoded.data : new Uint8Array(encoded.data);
}

function decodeImage(bytes: Buffer, mime: DayMemoryMime): Rgba {
  if (mime === "image/png") {
    const { PNG } = require("pngjs") as PngModule;
    const png = PNG.sync.read(bytes);
    return { data: new Uint8Array(png.data), width: png.width, height: png.height };
  }
  const jpeg = require("jpeg-js") as JpegModule;
  const decoded = jpeg.decode(bytes, {
    useTArray: true,
    formatAsRGBA: true,
    maxMemoryUsageInMB: 256,
  });
  return { data: decoded.data, width: decoded.width, height: decoded.height };
}

/** 和界面一样：够小的 jpg / png / webp 原样留下，更大的压成 320 KiB 以内的 jpeg。 */
export function fitPhotoBytes(bytes: Uint8Array, mime: DayMemoryMime): {
  mime: DayMemoryMime;
  bytes: Uint8Array;
} {
  if (bytes.byteLength > 0 && bytes.byteLength <= DAY_MEMORY_PHOTO_MAX_BYTES) {
    return { mime, bytes };
  }
  if (mime === "image/webp") {
    throw new Error("这张照片太大");
  }
  let image = decodeImage(Buffer.from(bytes), mime);
  let edge = 1600;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    image = scaleRgba(image, edge);
    for (const quality of [72, 50, 35]) {
      const encoded = encodeJpeg(image, quality);
      if (encoded.byteLength > 0 && encoded.byteLength <= DAY_MEMORY_PHOTO_MAX_BYTES) {
        return { mime: "image/jpeg", bytes: encoded };
      }
    }
    edge = Math.round(edge * 0.7);
  }
  throw new Error("这张照片太大");
}

export function fitPhotoFile(filePath: string): { mime: DayMemoryMime; bytes: Uint8Array } {
  let raw: Buffer;
  try {
    raw = readFileSync(filePath);
  } catch {
    const error = new Error("照片没有读出来") as NodeJS.ErrnoException;
    error.code = "ENOENT";
    throw error;
  }
  if (raw.byteLength === 0) throw new Error("这张照片没法放入");
  const mime = sniffMime(raw);
  if (!mime) throw new Error("这张照片没法放入");
  try {
    return fitPhotoBytes(new Uint8Array(raw), mime);
  } catch (error) {
    if (error instanceof Error && error.message === "这张照片太大") throw error;
    throw new Error("这张照片没法放入");
  }
}
