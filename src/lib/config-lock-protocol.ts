/** 与 `src-tauri/src/config_sync.rs` 共用的锁目录协议。改格式时两边一起改。 */
export const CONFIG_LOCK_DIR_NAME = "config.json.lock";

export type LockOwner = {
  pid: number;
  token: string;
  at: number;
};

export function formatLockOwner(owner: LockOwner): string {
  return `v1\npid=${owner.pid}\ntoken=${owner.token}\nat=${owner.at}\n`;
}

export function parseLockOwner(text: string): LockOwner | null {
  const fields = new Map<string, string>();
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed === "v1") continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) return null;
    fields.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  const pid = Number(fields.get("pid"));
  const token = fields.get("token") ?? "";
  const at = Number(fields.get("at"));
  if (!Number.isInteger(pid) || pid < 0) return null;
  if (!token) return null;
  if (!Number.isFinite(at) || at < 0) return null;
  return { pid, token, at };
}
