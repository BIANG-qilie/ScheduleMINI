import { z } from "zod";
import { fetchAndroidMirror } from "@/lib/update/mirror";
import { parseVersion } from "@/lib/update/version";

export const UPDATE_REPO = "BIANG-qilie/ScheduleMINI";

export const RELEASE_FEED_URL =
  (import.meta.env.VITE_UPDATE_FEED_URL as string | undefined)?.trim() ||
  `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;

const releaseSchema = z.object({
  tag_name: z.string(),
  name: z.string().nullable().optional(),
  body: z.string().nullable().optional(),
  html_url: z.string(),
  published_at: z.string().nullable().optional(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
  assets: z.array(
    z.object({
      name: z.string(),
      size: z.number(),
      browser_download_url: z.string(),
    }),
  ),
});

export type ReleaseAsset = {
  name: string;
  size: number;
  url: string;
  /** 镜像清单提供。有值时下载后必须核对，通过才安装。 */
  sha256?: string;
};

export type ReleaseInfo = {
  version: string;
  notes: string;
  htmlUrl: string;
  publishedAt: string | null;
  assets: ReleaseAsset[];
};

/** GitHub `releases/latest` 响应 → 版本信息；tag 不是 semver 时返回 null */
export function parseRelease(json: unknown): ReleaseInfo | null {
  const r = releaseSchema.parse(json);
  const version = r.tag_name.replace(/^v/i, "");
  if (r.draft || !parseVersion(version)) return null;
  return {
    version,
    notes: r.body ?? "",
    htmlUrl: r.html_url,
    publishedAt: r.published_at ?? null,
    assets: r.assets.map((a) => ({
      name: a.name,
      size: a.size,
      url: a.browser_download_url,
    })),
  };
}

/** 优先通用包（universal），否则取第一个 .apk */
export function pickApk(assets: ReleaseAsset[]) {
  const apks = assets.filter((a) => a.name.toLowerCase().endsWith(".apk"));
  return apks.find((a) => /universal/i.test(a.name)) ?? apks[0] ?? null;
}

export type ReleaseNotes = {
  /** 清洗后的全部要点，供应用内展开阅读 */
  lines: string[];
  /** 对话框里先展示的前几条 */
  preview: string[];
  /** preview 之外还能展开的条数 */
  hidden: number;
};

/** Markdown 发布说明 → 纯文本要点。超出 maxLines 只做预览，完整列表仍在 lines。 */
export function summarizeNotes(markdown: string, maxLines = 4): ReleaseNotes {
  const lines = markdown
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/^#{1,6}\s+/, "")
        .replace(/^\s*[-*+]\s+/, "")
        .replace(/^\s*\d+\.\s+/, "")
        .replace(/\*\*(.+?)\*\*/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .trim(),
    )
    .filter((l) => l && !/^full changelog/i.test(l));
  const preview = lines.slice(0, Math.max(0, maxLines));
  return { lines, preview, hidden: lines.length - preview.length };
}

function hasUpdateFeedOverride() {
  return Boolean((import.meta.env.VITE_UPDATE_FEED_URL as string | undefined)?.trim());
}

/** GitHub Releases API。镜像清单失败时用它。 */
export async function fetchGithubLatestRelease(fetchImpl: typeof fetch = fetch) {
  const res = await fetchImpl(RELEASE_FEED_URL, {
    cache: "no-store",
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(`检查更新失败（${res.status}）`);
  return parseRelease(await res.json());
}

/**
 * 先读镜像 android-latest.json（5 秒），失败或不合法再读 GitHub。
 * 设置了 VITE_UPDATE_FEED_URL 时只走该地址，方便本地替换。
 */
export async function fetchLatestRelease(fetchImpl: typeof fetch = fetch) {
  if (!hasUpdateFeedOverride()) {
    const mirrored = await fetchAndroidMirror(fetchImpl);
    if (mirrored) return mirrored;
  }
  return fetchGithubLatestRelease(fetchImpl);
}
