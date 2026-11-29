#!/usr/bin/env node
/**
 * 两个更新清单的短缓存。安装包不走这里。
 * header：打印上传时写入的 Cache-Control。
 * check <publicBase>：请求公共地址，头不对就失败。
 */
import { pathToFileURL } from "node:url";

export const MANIFEST_CACHE_CONTROL = "public, max-age=0, must-revalidate";

export const LIVE_MANIFEST_PATHS = [
  "schedulemini/latest.json",
  "schedulemini/android-latest.json",
];

const MAX_FRESH_MS = 5 * 60 * 1000;

function readHeader(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") {
    const value = headers.get(name);
    return value == null ? "" : String(value).trim();
  }
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name);
  return key ? String(headers[key] ?? "").trim() : "";
}

function directives(cacheControl) {
  return cacheControl
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

function ageDirective(directive) {
  const match = /^(max-age|s-maxage)\s*=\s*(\d+)\s*$/.exec(directive);
  if (!match) return null;
  return { name: match[1], value: Number(match[2]) };
}

/**
 * 短缓存返回 null。十年 max-age、缺 must-revalidate、或 Expires 在 2037 都返回原因。
 */
export function liveManifestCacheRejection(headers, now = new Date()) {
  const cacheControl = readHeader(headers, "cache-control");
  const expires = readHeader(headers, "expires");
  const parts = directives(cacheControl);
  const long = parts.map(ageDirective).find((age) => age && age.value > 0);
  if (!cacheControl) return "cache-control is missing";
  if (long) return `${long.name} ${long.value} is too long`;
  const noCache = parts.includes("no-cache") || parts.includes("no-store");
  const revalidate = parts.includes("max-age=0") && parts.includes("must-revalidate");
  if (!noCache && !revalidate) {
    return "cache-control is not no-cache or max-age=0, must-revalidate";
  }
  if (expires) {
    const date = new Date(expires);
    if (Number.isNaN(date.getTime()) || date.getTime() > now.getTime() + MAX_FRESH_MS) {
      return `expires ${expires} is not a short lifetime`;
    }
  }
  return null;
}

function sameManifestUrl(expected, actual) {
  const left = new URL(expected);
  const right = new URL(actual);
  return left.origin === right.origin && left.pathname === right.pathname;
}

/**
 * 核对两个清单的最终响应。status、跳转和缓存头都要过。
 * fetchImpl 便于测试；默认就是全局 fetch。
 */
export async function checkLiveManifestHeaders(publicBase, fetchImpl = globalThis.fetch, now = new Date()) {
  const base = String(publicBase ?? "").trim().replace(/\/+$/, "");
  if (!base.startsWith("https://")) throw new Error("镜像根地址必须是 https");
  const lines = [];
  const observed = [];
  for (const path of LIVE_MANIFEST_PATHS) {
    const url = `${base}/${path}`;
    let res;
    try {
      res = await fetchImpl(url, { cache: "no-store", redirect: "follow" });
    } catch (err) {
      lines.push(`${url} ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    const cacheControl = readHeader(res.headers, "cache-control");
    const expires = readHeader(res.headers, "expires");
    const described = `cache-control=${cacheControl || "(missing)"} expires=${expires || "(missing)"}`;
    const finalUrl = String(res.url ?? "").trim();
    let offManifest = !finalUrl;
    if (!offManifest) {
      try {
        offManifest = !sameManifestUrl(url, finalUrl);
      } catch {
        offManifest = true;
      }
    }
    if (offManifest) {
      lines.push(`${url} redirected to ${finalUrl || "(missing)"} (${described})`);
      continue;
    }
    if (res.status !== 200) {
      lines.push(`${url} status ${res.status} (${described})`);
      continue;
    }
    const rejection = liveManifestCacheRejection(res.headers, now);
    if (rejection) lines.push(`${url} ${rejection} (${described})`);
    else observed.push({ url, cacheControl, expires });
  }
  if (lines.length) throw new Error(lines.join("\n"));
  return observed;
}

const invokedDirectly =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const command = process.argv[2];
  if (command === "header") {
    process.stdout.write(`${MANIFEST_CACHE_CONTROL}\n`);
  } else if (command === "check") {
    const base = process.argv[3];
    if (!base) {
      console.error("usage: node scripts/mirror-cache.mjs check <publicBase>");
      process.exit(2);
    }
    checkLiveManifestHeaders(base).then(
      (observed) => {
        for (const item of observed) {
          console.log(
            `${item.url} cache-control=${item.cacheControl} expires=${item.expires || "(missing)"}`,
          );
        }
        console.log("live manifest cache headers are short");
      },
      (err) => {
        console.error(err instanceof Error ? err.message : String(err));
        process.exit(1);
      },
    );
  } else {
    console.error("usage: node scripts/mirror-cache.mjs header | check <publicBase>");
    process.exit(2);
  }
}
