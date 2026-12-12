import {
  GamePlatformSchema,
  ScheduleTagSchema,
  type GamePlatform,
  type ItemOwner,
  type ScheduleTag,
} from "@/lib/config";
import type { KeyValueStore } from "@/lib/call-allowlist";

/** 本机应用 → 分类、归属、娱乐平台。不进同步。 */
export const APP_TAG_MEMORY_KEY = "desktop-schedule-widget:app-tag-memory";

const OWNERS = new Set<ItemOwner>(["self", "partner", "shared"]);

export type RememberedAppCue = {
  tag: ScheduleTag;
  owner: ItemOwner;
  gamePlatform?: GamePlatform;
};

function browserStore(): KeyValueStore | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage;
}

function parseOwner(value: unknown): ItemOwner {
  return typeof value === "string" && OWNERS.has(value as ItemOwner)
    ? (value as ItemOwner)
    : "self";
}

function parseRemembered(value: unknown): RememberedAppCue | null {
  if (typeof value === "string") {
    const tag = ScheduleTagSchema.safeParse(value);
    if (!tag.success) return null;
    return { tag: tag.data, owner: "self" };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const tag = ScheduleTagSchema.safeParse(row.tag);
  if (!tag.success) return null;
  const remembered: RememberedAppCue = {
    tag: tag.data,
    owner: parseOwner(row.owner),
  };
  if (tag.data === "game") {
    const platform = GamePlatformSchema.safeParse(row.gamePlatform);
    if (platform.success) remembered.gamePlatform = platform.data;
  }
  return remembered;
}

export function readAppCueMemory(
  storage?: KeyValueStore,
): Record<string, RememberedAppCue> {
  const store = storage ?? browserStore();
  if (!store) return {};
  try {
    const raw = store.getItem(APP_TAG_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, RememberedAppCue> = {};
    for (const [packageName, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      const key = packageName.trim();
      if (!key) continue;
      const remembered = parseRemembered(value);
      if (remembered) out[key] = remembered;
    }
    return out;
  } catch {
    return {};
  }
}

export function readAppTagMemory(
  storage?: KeyValueStore,
): Record<string, ScheduleTag> {
  const out: Record<string, ScheduleTag> = {};
  for (const [packageName, cue] of Object.entries(readAppCueMemory(storage))) {
    out[packageName] = cue.tag;
  }
  return out;
}

export function rememberedAppCue(
  packageName: string,
  storage?: KeyValueStore,
): RememberedAppCue {
  const key = packageName.trim();
  if (!key) return { tag: "other", owner: "self" };
  return readAppCueMemory(storage)[key] ?? { tag: "other", owner: "self" };
}

export function defaultTagForApp(
  packageName: string,
  storage?: KeyValueStore,
): ScheduleTag {
  return rememberedAppCue(packageName, storage).tag;
}

function storedCue(cue: RememberedAppCue) {
  const next: RememberedAppCue = { tag: cue.tag, owner: cue.owner };
  if (cue.tag === "game" && cue.gamePlatform) next.gamePlatform = cue.gamePlatform;
  return next;
}

/** 仅在写入日程成功后调用；失败或取消不要调用。 */
export function rememberAppCues(
  entries: readonly {
    packageName: string;
    tag: ScheduleTag;
    owner: ItemOwner;
    gamePlatform?: GamePlatform;
  }[],
  storage?: KeyValueStore,
) {
  if (entries.length === 0) return;
  const store = storage ?? browserStore();
  if (!store) return;
  const next = { ...readAppCueMemory(store) };
  let touched = false;
  for (const entry of entries) {
    const key = entry.packageName.trim();
    if (!key) continue;
    const tag = ScheduleTagSchema.safeParse(entry.tag);
    if (!tag.success) continue;
    const remembered: RememberedAppCue = {
      tag: tag.data,
      owner: parseOwner(entry.owner),
    };
    if (tag.data === "game" && entry.gamePlatform) {
      const platform = GamePlatformSchema.safeParse(entry.gamePlatform);
      if (platform.success) remembered.gamePlatform = platform.data;
    }
    next[key] = storedCue(remembered);
    touched = true;
  }
  if (!touched) return;
  store.setItem(APP_TAG_MEMORY_KEY, JSON.stringify(next));
}

/** 仅在写入日程成功后调用；失败或取消不要调用。 */
export function rememberAppTags(
  entries: readonly { packageName: string; tag: ScheduleTag }[],
  storage?: KeyValueStore,
) {
  if (entries.length === 0) return;
  const current = readAppCueMemory(storage);
  rememberAppCues(
    entries.flatMap((entry) => {
      const key = entry.packageName.trim();
      if (!key) return [];
      const previous = current[key];
      return [
        {
          packageName: key,
          tag: entry.tag,
          owner: previous?.owner ?? "self",
          gamePlatform: entry.tag === "game" ? previous?.gamePlatform : undefined,
        },
      ];
    }),
    storage,
  );
}
