import { describe, expect, it } from "vitest";
import { AppConfigSchema, ScheduleItemSchema } from "@/lib/config";
import {
  APP_BLOCKLIST_STORAGE_KEY,
  readAppBlocklist,
  writeAppBlocklist,
} from "@/lib/app-blocklist";

function memoryStore() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    raw: map,
  };
}

describe("app blocklist", () => {
  it("stays in its own store, outside the schedule schema", () => {
    const storage = memoryStore();
    writeAppBlocklist(
      [" com.tencent.tmgp.sgame ", "com.tencent.mm", "com.tencent.mm", ""],
      storage,
    );
    expect(readAppBlocklist(storage)).toEqual([
      "com.tencent.tmgp.sgame",
      "com.tencent.mm",
    ]);
    expect(APP_BLOCKLIST_STORAGE_KEY).toBe(
      "desktop-schedule-widget:app-blocklist",
    );
    expect(Object.keys(AppConfigSchema.shape)).not.toContain("appBlocklist");
    expect(Object.keys(ScheduleItemSchema.shape)).not.toContain("packageName");
    expect(storage.raw.has("desktop-schedule-widget:config")).toBe(false);
  });

  it("returns an empty list when the stored value is unusable", () => {
    const storage = memoryStore();
    storage.setItem(APP_BLOCKLIST_STORAGE_KEY, "{");
    expect(readAppBlocklist(storage)).toEqual([]);
    storage.setItem(APP_BLOCKLIST_STORAGE_KEY, JSON.stringify({ app: true }));
    expect(readAppBlocklist(storage)).toEqual([]);
  });
});
