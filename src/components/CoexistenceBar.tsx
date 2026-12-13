import { useEffect, useState } from "react";
import { CoexistenceEndSheet } from "@/components/CoexistenceEndSheet";
import { NodeAxis } from "@/components/CoexistenceNodes";
import {
  coexistenceElapsedMs,
  coexistenceIsPaused,
  formatDurationCompact,
} from "@/lib/config";
import {
  previewCoexistenceDraft,
  validateCoexistenceItemDraft,
  type CoexistenceItemDraft,
} from "@/lib/coexistence-draft";
import { addOpenCut, describeLive } from "@/lib/coexistence-nodes";
import type { CoexistenceNodes } from "@/lib/coexistence-nodes";
import { useConfigStore } from "@/store/config-store";
import { cn } from "@/lib/utils";

type Props = {
  className?: string;
  compact?: boolean;
  /** 此刻卡片上的时间轴。顶栏和小组件保持原来的胶囊。 */
  timeline?: boolean;
};

function clockFace(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function TwinHearts({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex h-3.5 w-[1.15rem] shrink-0 items-center",
        className,
      )}
    >
      <svg
        viewBox="0 0 20 14"
        className="h-3.5 w-[1.15rem]"
        fill="currentColor"
      >
        <path
          d="M5.2 1.2c-1.4 0-2.5 1.15-2.5 2.55 0 2.2 2.35 3.95 4.7 5.85 2.35-1.9 4.7-3.65 4.7-5.85 0-1.4-1.1-2.55-2.5-2.55-0.85 0-1.6.45-2.05 1.15C6.8 1.65 6.05 1.2 5.2 1.2z"
          opacity="0.95"
        />
        <path
          d="M12.4 1.2c-1.4 0-2.5 1.15-2.5 2.55 0 2.2 2.35 3.95 4.7 5.85 2.35-1.9 4.7-3.65 4.7-5.85 0-1.4-1.1-2.55-2.5-2.55-0.85 0-1.6.45-2.05 1.15-.45-.7-1.2-1.15-2.05-1.15z"
          opacity="0.72"
        />
      </svg>
    </span>
  );
}

export function CoexistenceBar({ className, compact, timeline }: Props) {
  const {
    config,
    startCoexistence,
    pauseCoexistence,
    resumeCoexistence,
    stopCoexistence,
    setCoexistenceNodes,
  } = useConfigStore();
  const current = config.coexistence.current;
  const paused = coexistenceIsPaused(current);
  const [now, setNow] = useState(() => new Date());
  const [sheet, setSheet] = useState<{
    draft: CoexistenceItemDraft;
    netLabel: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [cutError, setCutError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!current) return;
    const id = window.setInterval(() => setNow(new Date()), 1_000);
    return () => window.clearInterval(id);
  }, [current?.id]);

  useEffect(() => {
    if (current) return;
    setSheet(null);
    setFormError(null);
    setBusy(false);
  }, [current]);

  const elapsed = current
    ? formatDurationCompact(coexistenceElapsedMs(current, now))
    : null;
  const minute = clockFace(now);

  useEffect(() => {
    setCutError(null);
  }, [minute, current?.id]);

  const keepNodes = (nodes: CoexistenceNodes | undefined) => {
    setSheet((prev) =>
      prev ? { ...prev, draft: { ...prev.draft, nodes } } : prev,
    );
    void setCoexistenceNodes(nodes);
  };

  const cutNow = () => {
    if (!current) return;
    const result = addOpenCut(
      current.coexistenceNodes,
      new Date(current.startedAt),
      new Date(),
    );
    if (!result.ok) {
      setCutError(result.message);
      return;
    }
    setCutError(null);
    void setCoexistenceNodes(result.nodes);
  };

  const openEndSheet = () => {
    if (!current || busy) return;
    setFormError(null);
    setSheet(previewCoexistenceDraft(current, new Date()));
  };

  const dismissEndSheet = () => {
    if (busy) return;
    setSheet(null);
    setFormError(null);
  };

  const discardCoexistence = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await stopCoexistence({ createSharedItem: false });
      setSheet(null);
      setFormError(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "没能结束");
    } finally {
      setBusy(false);
    }
  };

  const commitCoexistence = async () => {
    if (!sheet || busy) return;
    const message = validateCoexistenceItemDraft(sheet.draft);
    if (message) {
      setFormError(message);
      return;
    }
    setBusy(true);
    try {
      await stopCoexistence({ createSharedItem: true, item: sheet.draft });
      setSheet(null);
      setFormError(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "没能填入");
    } finally {
      setBusy(false);
    }
  };

  if (!current) {
    return (
      <div
        className={cn(
          "flex items-center gap-2",
          compact && "h-full w-full justify-center",
          className,
        )}
      >
        <button
          type="button"
          onClick={() => void startCoexistence()}
          className={cn(
            "group inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold tracking-wide",
            "transition-[transform,filter,box-shadow] duration-200 ease-out",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-coex)]/50",
            "hover:-translate-y-px active:translate-y-0",
            compact
              ? "coex-start-compact bg-[linear-gradient(135deg,#f7a8bc_0%,#e8799a_55%,#d65a82_100%)] text-white hover:brightness-110"
              : "coex-start-main border border-[#f0c4ce] bg-[linear-gradient(160deg,#fff8f6_0%,#f8d5de_100%)] text-[#5c2433] hover:brightness-[1.02]",
          )}
        >
          <TwinHearts
            className={cn(
              "transition-transform duration-300 group-hover:scale-110",
              compact ? "text-white" : "text-[#e891a6]",
            )}
          />
          开启共处
        </button>
      </div>
    );
  }

  const showTimeline = Boolean(timeline && !compact);
  const live = current
    ? describeLive(new Date(current.startedAt), now, current.coexistenceNodes)
    : null;

  return (
    <div
      className={cn(
        "coex-running flex flex-wrap items-center gap-2 rounded-full border px-2.5 py-1.5",
        showTimeline && "coex-timeline",
        compact
          ? "border-[rgba(255,180,200,0.28)] bg-[linear-gradient(135deg,rgba(244,164,184,0.16),rgba(214,98,132,0.12))]"
          : "border-[#f0c0cc] bg-[linear-gradient(135deg,#fff7f9_0%,#fde8ee_100%)] shadow-[0_2px_10px_-4px_rgba(196,84,120,0.28)]",
        className,
      )}
    >
      <div className={cn(showTimeline ? "coex-run-head" : "inline-flex items-center gap-2")}>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 text-xs font-medium",
            compact ? "text-[#ffe4ec]" : "text-[#5a2438]",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "h-1.5 w-1.5 shrink-0 rounded-full",
              paused
                ? compact
                  ? "bg-[#ffd0a8]"
                  : "bg-[#d97706]"
                : cn(
                    "bg-[#e891a6]",
                    !paused && "coex-pulse",
                    compact && "bg-[#ffb0c4]",
                  ),
            )}
          />
          共处中{paused ? " · 暂停" : ""} · {elapsed}
        </span>
        <span className="inline-flex items-center gap-1.5">
          {paused ? (
            <button
              type="button"
              className={cn(
                "coex-chip",
                compact ? "coex-chip-compact" : "coex-chip-light",
              )}
              onClick={() => void resumeCoexistence()}
            >
              继续
            </button>
          ) : (
            <button
              type="button"
              className={cn(
                "coex-chip",
                compact ? "coex-chip-compact" : "coex-chip-light",
              )}
              onClick={() => void pauseCoexistence()}
            >
              暂停
            </button>
          )}
          <button
            type="button"
            className={cn(
              "coex-chip",
              compact ? "coex-chip-compact" : "coex-chip-light",
            )}
            onClick={openEndSheet}
          >
            结束
          </button>
        </span>
      </div>
      {showTimeline && live?.ok ? (
        <NodeAxis
          startLabel={live.startLabel}
          endLabel="现在"
          endIsNow
          segments={live.segments}
          showText
        />
      ) : null}
      {showTimeline && live && !live.ok ? (
        <p role="alert" className="coex-node-alert">
          {live.message}
        </p>
      ) : null}
      {showTimeline ? (
        <button type="button" className="coex-cut-btn" aria-label={`截断 ${minute}`} onClick={cutNow}>
          <span className="coex-cut-plus" aria-hidden>
            +
          </span>
          截断
          <time dateTime={minute}>{minute}</time>
        </button>
      ) : null}
      {showTimeline && cutError ? (
        <p role="alert" className="coex-node-alert">
          {cutError}
        </p>
      ) : null}
      {sheet ? (
        <CoexistenceEndSheet
          draft={sheet.draft}
          netLabel={sheet.netLabel}
          error={formError}
          busy={busy}
          onChange={(draft) => setSheet((prev) => (prev ? { ...prev, draft } : prev))}
          onNodes={keepNodes}
          onDismiss={dismissEndSheet}
          onDiscard={() => void discardCoexistence()}
          onCommit={() => void commitCoexistence()}
        />
      ) : null}
    </div>
  );
}
