import type { KeyValueStore } from "@/lib/call-allowlist";

/** 补录短清单黑名单。只在这台设备上，按包名记。不进日程配置，也不进同步。 */
export const APP_BLOCKLIST_STORAGE_KEY =
  "desktop-schedule-widget:app-blocklist";

function browserStore(): KeyValueStore | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage;
}

function normalizePackages(packages: readonly string[]) {
  const next: string[] = [];
  const seen = new Set<string>();
  for (const item of packages) {
    if (typeof item !== "string") continue;
    const packageName = item.trim();
    if (!packageName || seen.has(packageName)) continue;
    seen.add(packageName);
    next.push(packageName);
  }
  return next;
}

export function readAppBlocklist(storage?: KeyValueStore): string[] {
  const store = storage ?? browserStore();
  if (!store) return [];
  try {
    const raw = store.getItem(APP_BLOCKLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return normalizePackages(
      parsed.filter((item): item is string => typeof item === "string"),
    );
  } catch {
    return [];
  }
}

export function writeAppBlocklist(
  packages: readonly string[],
  storage?: KeyValueStore,
) {
  const store = storage ?? browserStore();
  if (!store) return;
  store.setItem(
    APP_BLOCKLIST_STORAGE_KEY,
    JSON.stringify(normalizePackages(packages)),
  );
}
