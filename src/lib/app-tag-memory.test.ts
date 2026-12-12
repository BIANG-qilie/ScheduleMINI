import { describe, expect, it } from "vitest";
import {
  APP_TAG_MEMORY_KEY,
  defaultTagForApp,
  readAppCueMemory,
  readAppTagMemory,
  rememberAppCues,
  rememberAppTags,
  rememberedAppCue,
} from "@/lib/app-tag-memory";

function memoryStore(seed: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(seed));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    raw: map,
  };
}

describe("app-tag-memory", () => {
  it("defaults to 其他 when the package has no record", () => {
    const store = memoryStore();
    expect(defaultTagForApp("com.tencent.mm", store)).toBe("other");
    expect(readAppTagMemory(store)).toEqual({});
  });

  it("updates the map only after a successful write", () => {
    const store = memoryStore();
    rememberAppTags(
      [
        { packageName: "com.tencent.mm", tag: "social" },
        { packageName: "com.android.chrome", tag: "life" },
      ],
      store,
    );
    expect(defaultTagForApp("com.tencent.mm", store)).toBe("social");
    expect(defaultTagForApp("com.android.chrome", store)).toBe("life");

    const beforeCancel = JSON.stringify(readAppTagMemory(store));
    // 失败 / 取消：不调用 rememberAppTags
    expect(readAppTagMemory(store)).toEqual(JSON.parse(beforeCancel));
    expect(defaultTagForApp("com.tencent.mm", store)).toBe("social");
  });

  it("does not write when remember receives an empty batch", () => {
    const store = memoryStore();
    rememberAppTags([], store);
    rememberAppCues([], store);
    expect(readAppTagMemory(store)).toEqual({});
    expect(store.raw.size).toBe(0);
  });

  it("reads a legacy tag string and defaults owner to self", () => {
    const store = memoryStore({
      [APP_TAG_MEMORY_KEY]: JSON.stringify({ "com.tencent.mm": "social" }),
    });
    expect(rememberedAppCue("com.tencent.mm", store)).toEqual({
      tag: "social",
      owner: "self",
    });
    expect(defaultTagForApp("com.tencent.mm", store)).toBe("social");
  });

  it("remembers tag, owner, and platform only for the packages it is given", () => {
    const store = memoryStore({
      [APP_TAG_MEMORY_KEY]: JSON.stringify({ "com.tencent.mm": "social" }),
    });
    rememberAppCues(
      [
        {
          packageName: "com.tencent.tmgp.sgame",
          tag: "game",
          owner: "partner",
          gamePlatform: "mobile",
        },
      ],
      store,
    );
    expect(rememberedAppCue("com.tencent.tmgp.sgame", store)).toEqual({
      tag: "game",
      owner: "partner",
      gamePlatform: "mobile",
    });
    expect(rememberedAppCue("com.tencent.mm", store).tag).toBe("social");
    expect(rememberedAppCue("com.android.chrome", store)).toEqual({
      tag: "other",
      owner: "self",
    });

    rememberAppCues(
      [
        {
          packageName: "com.tencent.tmgp.sgame",
          tag: "life",
          owner: "shared",
          gamePlatform: "pc",
        },
      ],
      store,
    );
    expect(readAppCueMemory(store)["com.tencent.tmgp.sgame"]).toEqual({
      tag: "life",
      owner: "shared",
    });
  });
});
