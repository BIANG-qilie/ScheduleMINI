import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import {
  readAppBlocklist,
  writeAppBlocklist,
} from "@/lib/app-blocklist";
import type { KeyValueStore } from "@/lib/call-allowlist";
import {
  collectSeenReplayApps,
  cueDisplayLabel,
  DAY_REPLAY_MAX_OFFSET,
  parseDayReplayRead,
  type SeenReplayApp,
  type UsageEvent,
} from "@/lib/day-replay";
import {
  dayReplayBridge,
  readDayReplay,
  type DayReplayBridge,
} from "@/lib/day-replay-native";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storage?: KeyValueStore;
  bridge?: DayReplayBridge | null;
};

export function AppBlocklistPage({
  open,
  onOpenChange,
  storage,
  bridge,
}: Props) {
  const [blocked, setBlocked] = useState<string[]>([]);
  const [seen, setSeen] = useState<SeenReplayApp[]>([]);
  const [unread, setUnread] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBlocked(readAppBlocklist(storage));
    const resolved = bridge === undefined ? dayReplayBridge() : bridge;
    const canRead =
      typeof resolved?.readDay === "function" ||
      typeof resolved?.readToday === "function";
    if (!resolved || !canRead) {
      setSeen([]);
      setUnread(true);
      return;
    }
    const days: { events: UsageEvent[]; queryTime: number }[] = [];
    for (let offset = 0; offset <= DAY_REPLAY_MAX_OFFSET; offset += 1) {
      try {
        const raw = readDayReplay(resolved, offset);
        if (typeof raw !== "string") continue;
        const parsed = parseDayReplayRead(raw);
        if (!parsed.ok) continue;
        days.push({ events: parsed.events, queryTime: parsed.queryTime });
      } catch {
        /* 某一天读失败时仍用其余几天 */
      }
    }
    setSeen(collectSeenReplayApps(days));
    setUnread(days.length === 0);
  }, [open, storage, bridge]);

  const save = (packages: string[]) => {
    writeAppBlocklist(packages, storage);
    setBlocked(readAppBlocklist(storage));
  };

  const labelFor = (packageName: string) =>
    seen.find((app) => app.packageName === packageName)?.label ??
    cueDisplayLabel("", packageName);

  const blockedSet = new Set(blocked);
  const candidates = seen.filter((app) => !blockedSet.has(app.packageName));

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="应用黑名单"
      className="phone-sheet sm:max-w-lg"
    >
      <div className="space-y-6">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">已加入</h3>
          {blocked.length === 0 ? (
            <p className="text-sm text-[var(--color-ink-muted)]">名单是空的。</p>
          ) : (
            <ul className="space-y-1">
              {blocked.map((packageName) => {
                const label = labelFor(packageName);
                return (
                  <li
                    key={packageName}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <span>{label}</span>
                    <button
                      type="button"
                      className="text-xs text-[var(--color-ink-muted)] underline-offset-2 hover:underline"
                      aria-label={`移除${label}`}
                      onClick={() =>
                        save(blocked.filter((item) => item !== packageName))
                      }
                    >
                      移除
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">近三天</h3>
          {unread ? (
            <p className="text-sm text-[var(--color-ink-muted)]">
              近三天读不到手机记录。
            </p>
          ) : candidates.length === 0 ? (
            <p className="text-sm text-[var(--color-ink-muted)]">
              没有可加入的应用。
            </p>
          ) : (
            <ul className="space-y-1">
              {candidates.map((app) => (
                <li
                  key={app.packageName}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span>{app.label}</span>
                  <button
                    type="button"
                    className="text-xs text-[var(--color-ink-muted)] underline-offset-2 hover:underline"
                    aria-label={`加入${app.label}`}
                    onClick={() => save([...blocked, app.packageName])}
                  >
                    加入
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Dialog>
  );
}
