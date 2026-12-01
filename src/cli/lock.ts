import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  CONFIG_LOCK_DIR_NAME,
  formatLockOwner,
  parseLockOwner,
  type LockOwner,
} from "@/lib/config-lock-protocol";

export class ConfigLockError extends Error {
  constructor(message = "配置文件正被占用") {
    super(message);
    this.name = "ConfigLockError";
  }
}

export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function ownerPath(dir: string) {
  return path.join(dir, "owner");
}

function readOwner(dir: string): LockOwner | null {
  try {
    return parseLockOwner(readFileSync(ownerPath(dir), "utf8"));
  } catch {
    return null;
  }
}

function isStale(dir: string, alive: (pid: number) => boolean): boolean {
  const owner = readOwner(dir);
  if (!owner) {
    try {
      return Date.now() - statSync(dir).mtimeMs > 2_000;
    } catch {
      return true;
    }
  }
  return !alive(owner.pid);
}

export async function withConfigLock<T>(
  configDir: string,
  fn: () => Promise<T>,
  options?: {
    timeoutMs?: number;
    sleepMs?: number;
    pidAlive?: (pid: number) => boolean;
  },
): Promise<T> {
  const timeoutMs = options?.timeoutMs ?? 8_000;
  const sleepMs = options?.sleepMs ?? 40;
  const alive = options?.pidAlive ?? pidAlive;
  const dir = path.join(configDir, CONFIG_LOCK_DIR_NAME);
  const token = randomUUID();
  const deadline = Date.now() + timeoutMs;
  let held = false;

  while (!held) {
    try {
      mkdirSync(dir);
      writeFileSync(
        ownerPath(dir),
        formatLockOwner({ pid: process.pid, token, at: Date.now() }),
      );
      held = true;
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw error;
    }
    if (isStale(dir, alive)) {
      rmSync(dir, { recursive: true, force: true });
      continue;
    }
    if (Date.now() >= deadline) throw new ConfigLockError();
    await delay(sleepMs);
  }

  try {
    return await fn();
  } finally {
    const owner = readOwner(dir);
    if (owner?.token === token) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
