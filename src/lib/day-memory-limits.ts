/** 一天一份短记，照片有张数和体积上限。同步只带上限内的字节，不是网盘。 */

export const DAY_MEMORY_PHOTO_LIMIT = 6;
export const DAY_MEMORY_NOTE_MAX = 80;
/** 单张拷进应用目录之后的上限。 */
export const DAY_MEMORY_PHOTO_MAX_BYTES = 320 * 1024;
export const DAY_MEMORY_DAY_MAX_BYTES =
  DAY_MEMORY_PHOTO_LIMIT * DAY_MEMORY_PHOTO_MAX_BYTES;
/** 一次加密推送里全部照片字节的上限。放不下的那天不带照片字节，并明确报错。 */
export const DAY_MEMORY_SYNC_MAX_BYTES = 1536 * 1024;

export const DAY_MEMORY_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
export type DayMemoryMime = (typeof DAY_MEMORY_MIME)[number];

export const DAY_MEMORY_FILE_RE = /^[A-Za-z0-9_-]{8,80}\.(jpg|png|webp)$/;
