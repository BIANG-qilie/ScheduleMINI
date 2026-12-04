import { useEffect, useState } from "react";

/** 同步很快结束时不打断课表。超过大约 1 秒才露出「同步中…」。 */
export const SYNC_HINT_AFTER_MS = 1000;

export function syncHintDue(since: number | null, now = Date.now()) {
  return since != null && now - since >= SYNC_HINT_AFTER_MS;
}

export function useSyncHint(since: number | null) {
  const [tick, setTick] = useState(0);
  const due = syncHintDue(since);
  useEffect(() => {
    if (since == null || due) return;
    const wait = SYNC_HINT_AFTER_MS - (Date.now() - since);
    const id = window.setTimeout(() => setTick((n) => n + 1), Math.max(0, wait));
    return () => window.clearTimeout(id);
  }, [since, due]);
  void tick;
  return due;
}
