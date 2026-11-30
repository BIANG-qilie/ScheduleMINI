import { readFileSync } from "node:fs";
import path from "node:path";

export function cliVersion(): string {
  const injected = (globalThis as { __SCHEDULEMINI_VERSION__?: string })
    .__SCHEDULEMINI_VERSION__;
  if (injected) return injected;
  const raw = readFileSync(path.join(process.cwd(), "package.json"), "utf8");
  return (JSON.parse(raw) as { version: string }).version;
}
