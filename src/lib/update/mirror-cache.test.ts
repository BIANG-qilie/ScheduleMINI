import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MANIFEST_CACHE_CONTROL,
  checkLiveManifestHeaders,
  liveManifestCacheRejection,
} from "../../../scripts/mirror-cache.mjs";

const PUBLIC_BASE = "https://static-host-e3n8jbll-schedulemini.sealosgzg.site";
const NOW = new Date("2026-11-29T00:00:00Z");
const FOREVER = "Thu, 31 Dec 2037 23:55:55 GMT";

function headers(input: Record<string, string>) {
  return new Headers(input);
}

function manifestResponse(
  url: string,
  status: number,
  input: Record<string, string>,
) {
  return {
    status,
    url,
    headers: headers(input),
  };
}

describe("清单短缓存", () => {
  it("写入已在公共地址生效的 Cache-Control", () => {
    expect(MANIFEST_CACHE_CONTROL).toBe("public, max-age=0, must-revalidate");
    expect(execFileSync(process.execPath, ["scripts/mirror-cache.mjs", "header"], { encoding: "utf8" })).toBe(
      `${MANIFEST_CACHE_CONTROL}\n`,
    );
  });

  it("接受 no-cache、no-store，以及 max-age=0 加 must-revalidate", () => {
    for (const cacheControl of [
      "no-cache",
      "No-Cache",
      "public, no-cache",
      "no-store",
      "public, max-age=0, must-revalidate",
      "must-revalidate, max-age=0",
    ]) {
      expect(liveManifestCacheRejection(headers({ "cache-control": cacheControl }), NOW)).toBeNull();
    }
  });

  it("拒绝十年 max-age、缺指令，以及 2037 的 Expires", () => {
    expect(
      liveManifestCacheRejection(headers({ "cache-control": "public, max-age=315360000" }), NOW),
    ).toMatch(/max-age/);
    expect(
      liveManifestCacheRejection(
        headers({ "cache-control": "public, max-age=31536000, immutable" }),
        NOW,
      ),
    ).toMatch(/max-age/);
    expect(
      liveManifestCacheRejection(headers({ "cache-control": "public, max-age=0" }), NOW),
    ).toMatch(/must-revalidate/);
    expect(liveManifestCacheRejection(headers({}), NOW)).toMatch(/cache-control/);
    expect(
      liveManifestCacheRejection(
        headers({
          "cache-control": "public, max-age=0, must-revalidate",
          expires: FOREVER,
        }),
        NOW,
      ),
    ).toMatch(/2037/);
    expect(
      liveManifestCacheRejection(
        headers({
          "cache-control": "no-cache",
          expires: FOREVER,
        }),
        NOW,
      ),
    ).toMatch(/2037/);
    expect(
      liveManifestCacheRejection(
        headers({
          "cache-control": "no-cache, max-age=315360000",
          expires: FOREVER,
        }),
        NOW,
      ),
    ).toMatch(/max-age/);
  });

  it("s-maxage 大于 0 时拒绝", () => {
    expect(
      liveManifestCacheRejection(
        headers({ "cache-control": "public, max-age=0, must-revalidate, s-maxage=31536000" }),
        NOW,
      ),
    ).toMatch(/s-maxage/);
  });

  it("已过期的 Expires 仍算短缓存", () => {
    expect(
      liveManifestCacheRejection(
        headers({
          "cache-control": "no-cache",
          expires: "Thu, 01 Jan 1970 00:00:00 GMT",
        }),
        NOW,
      ),
    ).toBeNull();
  });
});

describe("上传后核对两个公共清单", () => {
  it("两个地址都是短缓存才通过", async () => {
    const seen: string[] = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      seen.push(url);
      expect(init?.cache).toBe("no-store");
      return manifestResponse(url, 200, { "cache-control": MANIFEST_CACHE_CONTROL });
    };
    await checkLiveManifestHeaders(PUBLIC_BASE, fetchImpl as typeof fetch, NOW);
    expect(seen).toEqual([
      `${PUBLIC_BASE}/schedulemini/latest.json`,
      `${PUBLIC_BASE}/schedulemini/android-latest.json`,
    ]);
  });

  it("任一地址是长缓存、2037 Expires 或非 200 时失败，并带上两个结果", async () => {
    const fetchImpl = async (url: string) => {
      if (url.endsWith("/schedulemini/latest.json")) {
        return manifestResponse(url, 200, {
          "cache-control": "public, max-age=315360000",
          expires: FOREVER,
        });
      }
      return manifestResponse(url, 404, { "cache-control": "no-cache" });
    };
    await expect(
      checkLiveManifestHeaders(`${PUBLIC_BASE}/`, fetchImpl as typeof fetch, NOW),
    ).rejects.toThrow(/latest\.json[\s\S]*max-age[\s\S]*android-latest\.json[\s\S]*404/);
  });

  it("跳到别的地址时失败", async () => {
    const fetchImpl = async () =>
      manifestResponse("https://example.invalid/schedulemini/latest.json", 200, {
        "cache-control": "no-cache",
      });
    await expect(
      checkLiveManifestHeaders(PUBLIC_BASE, fetchImpl as unknown as typeof fetch, NOW),
    ).rejects.toThrow(/example\.invalid/);
  });
});

describe("工作流会写入短缓存并在上传后核对公共头", () => {
  const releaseYml = readFileSync(".github/workflows/release.yml", "utf8");
  const refreshYml = readFileSync(".github/workflows/desktop-refresh.yml", "utf8");
  const probe = readFileSync("scripts/mirror-probe.sh", "utf8");

  it("正式镜像同步用脚本给出的清单头，安装包仍是一年不可变", () => {
    expect(releaseYml).toContain("node scripts/mirror-cache.mjs header");
    expect(releaseYml).toContain('"$manifest_cache"');
    expect(releaseYml).toContain("node scripts/mirror-cache.mjs check");
    expect(releaseYml).toContain("public, max-age=31536000, immutable");
    expect(releaseYml).not.toMatch(/android-latest\.json"[\s\S]{0,120}no-cache/);
    expect(releaseYml).not.toMatch(/schedulemini\/latest\.json"[\s\S]{0,120}"no-cache"/);
  });

  it("探测不只看 HTTP 200，还会核对两个清单的公共头", () => {
    expect(probe).toContain("node scripts/mirror-cache.mjs check");
    expect(probe).toContain('test "$code" = "200"');
  });

  it("手动覆盖桌面安装包时，清单仍写短缓存并核对公共头", () => {
    expect(refreshYml).toContain("mirror-cache.mjs");
    expect(refreshYml).toContain("public, max-age=31536000, immutable");
    expect(refreshYml).not.toMatch(/schedulemini\/latest\.json"[\s\S]{0,160}"no-cache"/);
  });
});
