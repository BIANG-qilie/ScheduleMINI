export const MANIFEST_CACHE_CONTROL: string;

export const LIVE_MANIFEST_PATHS: readonly string[];

export function liveManifestCacheRejection(
  headers: { get(name: string): string | null },
  now?: Date,
): string | null;

export function checkLiveManifestHeaders(
  publicBase: string,
  fetchImpl?: typeof fetch,
  now?: Date,
): Promise<Array<{ url: string; cacheControl: string; expires: string }>>;
