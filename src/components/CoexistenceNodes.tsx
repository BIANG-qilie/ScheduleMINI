import { useLayoutEffect, useRef, useState } from "react";
import { Diamond } from "lucide-react";
import { choiceIcon } from "@/components/choice-icons";
import {
  addSuggestedCut,
  assessNodes,
  axisDay,
  boundsOf,
  dragCutTo,
  formatAxisClock,
  formatNodeMinutes,
  hiddenAxisCuts,
  moveCut,
  removeCut,
  segmentColor,
  setSegmentText,
  type CoexistenceNodes,
  type NodeRange,
  type NodeSegment,
} from "@/lib/coexistence-nodes";
import { cn } from "@/lib/utils";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const LONG_PRESS_MS = 400;
const HOLD_SLOP = 10;

function minuteOnTrack(track: Element, clientX: number, startMs: number, endMs: number) {
  const rect = track.getBoundingClientRect();
  if (rect.width <= 0 || endMs <= startMs) return null;
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  return startMs + ratio * (endMs - startMs);
}

function CutDiamond({
  index,
  left,
  label,
  pressed,
  startMs,
  endMs,
  onSelect,
  onDrag,
}: {
  index: number;
  left: number;
  label: string;
  pressed: boolean;
  startMs: number;
  endMs: number;
  onSelect: (index: number) => void;
  onDrag?: (index: number, targetMs: number) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const origin = useRef({ x: 0, y: 0 });

  const clearTimer = () => {
    if (timerRef.current == null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  const dragTo = (currentTarget: HTMLElement, clientX: number) => {
    if (!onDrag) return;
    const track = currentTarget.closest(".coex-axis-track");
    if (!track) return;
    const target = minuteOnTrack(track, clientX, startMs, endMs);
    if (target == null) return;
    onDrag(index, target);
  };

  return (
    <button
      type="button"
      className={cn("coex-axis-cut", dragging && "is-dragging")}
      style={{ left: `${left}%` }}
      aria-label={`分割点 ${label}`}
      aria-pressed={pressed}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        origin.current = { x: event.clientX, y: event.clientY };
        dragRef.current = false;
        const target = event.currentTarget;
        if (onDrag) target.setPointerCapture?.(event.pointerId);
        clearTimer();
        if (!onDrag) return;
        const pointerId = event.pointerId;
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          dragRef.current = true;
          setDragging(true);
          onSelect(index);
          target.setPointerCapture?.(pointerId);
        }, LONG_PRESS_MS);
      }}
      onPointerMove={(event) => {
        if (!dragRef.current) {
          const dx = event.clientX - origin.current.x;
          const dy = event.clientY - origin.current.y;
          if (dx * dx + dy * dy > HOLD_SLOP * HOLD_SLOP) clearTimer();
          return;
        }
        dragTo(event.currentTarget, event.clientX);
      }}
      onPointerUp={(event) => {
        clearTimer();
        if (dragRef.current) dragTo(event.currentTarget, event.clientX);
        setDragging(false);
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        if (dragRef.current) window.setTimeout(() => {
          dragRef.current = false;
        }, 30);
      }}
      onPointerCancel={() => {
        clearTimer();
        dragRef.current = false;
        setDragging(false);
      }}
      onClick={(event) => {
        if (dragRef.current) {
          dragRef.current = false;
          event.preventDefault();
          return;
        }
        onSelect(index);
      }}
    >
      <i />
    </button>
  );
}

type LaidSegment = NodeSegment & { left: number; width: number; color: string; light: boolean };

function laySegments(segments: NodeSegment[]): LaidSegment[] {
  if (segments.length === 0) return [];
  const start = segments[0].startMs;
  const end = segments[segments.length - 1].endMs;
  const span = Math.max(1, end - start);
  return segments.map((segment, index) => ({
    ...segment,
    left: ((segment.startMs - start) / span) * 100,
    width: Math.max(0, ((segment.endMs - segment.startMs) / span) * 100),
    color: segmentColor(index, segments.length),
    light: index === segments.length - 1,
  }));
}

function axisSummary(start: string, end: string, segments: { text: string }[]) {
  const names = segments.map((segment) => segment.text.trim()).filter(Boolean);
  const span = `${start} 到 ${end}`;
  return names.length > 0 ? `${span}，${names.join("、")}` : span;
}

function AxisLabels({
  startText,
  endText,
  endIsNow,
  cuts,
}: {
  startText: string;
  endText: string;
  endIsNow: boolean;
  cuts: { index: number; left: number; text: string }[];
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<number[]>([]);
  const signature = `${startText}|${endText}|${cuts.map((cut) => `${cut.index}:${cut.left}:${cut.text}`).join(",")}`;

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () => {
      const startEl = row.querySelector<HTMLElement>("[data-axis='start']");
      const endEl = row.querySelector<HTMLElement>("[data-axis='end']");
      if (!startEl || !endEl) return;
      const startRect = startEl.getBoundingClientRect();
      const endRect = endEl.getBoundingClientRect();
      if (startRect.width === 0 && endRect.width === 0) return;
      const boxes = [...row.querySelectorAll<HTMLElement>("[data-axis='cut']")].map((el) => {
        const rect = el.getBoundingClientRect();
        return { index: Number(el.dataset.index), left: rect.left, right: rect.right };
      });
      const next = hiddenAxisCuts(
        boxes,
        { left: startRect.left, right: startRect.right },
        { left: endRect.left, right: endRect.right },
      );
      setHidden((prev) =>
        prev.length === next.length && prev.every((index, cursor) => index === next[cursor])
          ? prev
          : next,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [signature]);

  return (
    <div ref={rowRef} className="coex-axis-labels">
      <span data-axis="start" className="coex-axis-label is-start font-mono tabular">
        {startText}
      </span>
      {cuts.map((cut) => (
        <span
          key={`${cut.index}-${cut.text}`}
          data-axis="cut"
          data-index={cut.index}
          className={cn(
            "coex-axis-label is-cut font-mono tabular",
            hidden.includes(cut.index) && "is-hidden",
          )}
          style={{ left: `${cut.left}%` }}
          aria-hidden={hidden.includes(cut.index) || undefined}
        >
          {cut.text}
        </span>
      ))}
      <span
        data-axis="end"
        className={cn(
          "coex-axis-label is-end font-mono tabular",
          endIsNow && "is-now",
        )}
      >
        {endText}
      </span>
    </div>
  );
}

export function NodeAxis({
  endLabel,
  endIsNow = false,
  segments,
  selectedCut = null,
  selectedSegment = null,
  onSelectCut,
  onDragCut,
  onSelectSegment,
  showText = false,
  homeDate,
}: {
  startLabel: string;
  endLabel: string;
  endIsNow?: boolean;
  segments: NodeSegment[];
  selectedCut?: number | null;
  selectedSegment?: number | null;
  onSelectCut?: (index: number) => void;
  onDragCut?: (index: number, targetMs: number) => void;
  onSelectSegment?: (index: number) => void;
  showText?: boolean;
  /** 起始日。这一天只写钟点，之后的日期写成「14日 01:47」。 */
  homeDate?: string;
}) {
  const laid = laySegments(segments);
  if (laid.length === 0) return null;
  const startMs = laid[0].startMs;
  const endMs = laid[laid.length - 1].endMs;
  const home = homeDate ?? axisDay(startMs);
  const clock = (ms: number) => formatAxisClock(ms, home);
  const startText = clock(startMs);
  const endText = endIsNow ? endLabel : clock(endMs);
  const cuts = laid.slice(0, -1).map((segment, index) => ({
    label: clock(segment.endMs),
    text: clock(segment.endMs),
    left: segment.left + segment.width,
    index,
  }));
  const segmentLabel = (segment: (typeof laid)[number]) =>
    `${clock(segment.startMs)}–${clock(segment.endMs)}`;
  return (
    <div className="coex-axis" role="group" aria-label={axisSummary(startText, endText, laid)}>
      <AxisLabels startText={startText} endText={endText} endIsNow={endIsNow} cuts={cuts} />
      <div className="coex-axis-track">
        {laid.map((segment, index) => {
          const className = cn(
            "coex-axis-seg",
            index === 0 && "is-first",
            index === laid.length - 1 && "is-last",
            selectedSegment === index && "is-selected",
            segment.light && "is-light",
          );
          const style = {
            left: `${segment.left}%`,
            width: `${segment.width}%`,
            background: segment.color,
          };
          const text = showText ? segment.text.trim() : "";
          if (onSelectSegment) {
            return (
              <button
                key={`${segment.start}-${segment.end}-${index}`}
                type="button"
                className={className}
                style={style}
                aria-pressed={selectedSegment === index}
                aria-label={`${segmentLabel(segment)}${text ? ` ${text}` : ""} ${formatNodeMinutes(segment.minutes)}`}
                onClick={() => onSelectSegment(index)}
              >
                {text ? <span>{text}</span> : null}
              </button>
            );
          }
          return (
            <div
              key={`${segment.start}-${segment.end}-${index}`}
              className={className}
              style={style}
            >
              {text ? <span>{text}</span> : null}
            </div>
          );
        })}
        <span className="coex-axis-dot is-start" aria-hidden />
        {cuts.map((cut) =>
          onSelectCut ? (
            <CutDiamond
              key={`cut-${cut.index}`}
              index={cut.index}
              left={cut.left}
              label={cut.label}
              pressed={selectedCut === cut.index}
              startMs={startMs}
              endMs={endMs}
              onSelect={onSelectCut}
              onDrag={onDragCut}
            />
          ) : (
            <span
              key={`cut-${cut.index}`}
              className="coex-axis-cut"
              style={{ left: `${cut.left}%` }}
              aria-hidden
            >
              <i />
            </span>
          ),
        )}
        <span className={cn("coex-axis-dot is-end", endIsNow && "is-now")} aria-hidden />
      </div>
    </div>
  );
}

function NodesLabel() {
  return (
    <div className="choice-label">
      {choiceIcon(Diamond)}
      <span>节点</span>
    </div>
  );
}

export function CoexistenceNodesEditor({
  range,
  nodes,
  onChange,
}: {
  range: NodeRange;
  nodes?: CoexistenceNodes;
  onChange: (nodes: CoexistenceNodes | undefined) => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const assessed = assessNodes(range, nodes);
  const message =
    notice ??
    (nodes && nodes.cuts.length > 0 && !assessed.ok ? assessed.message : null);
  const bounds = boundsOf(range);

  const applyEdit = (result: ReturnType<typeof moveCut>, hhmm: string) => {
    if (!result.ok) {
      setNotice(result.message);
      return;
    }
    if (result.nodes === nodes) {
      setSelected(result.nodes.cuts.indexOf(hhmm));
      return;
    }
    setNotice(null);
    setSelected(result.nodes.cuts.indexOf(hhmm));
    onChange(result.nodes);
  };

  const changeTime = (index: number, value: string) => {
    if (!nodes || !value) return;
    applyEdit(moveCut(nodes, range, index, value), value);
  };

  const dragPoint = (index: number, targetMs: number) => {
    if (!nodes) return;
    const result = dragCutTo(nodes, range, index, targetMs);
    if (!result.ok) return;
    const hhmm = result.nodes.cuts[index] ?? result.nodes.cuts[result.nodes.cuts.length - 1];
    if (!hhmm) return;
    applyEdit(result, hhmm);
  };

  const dropCut = (index: number) => {
    if (!nodes) return;
    setNotice(null);
    setSelected(null);
    onChange(removeCut(nodes, index));
  };

  const addPoint = () => {
    const result = addSuggestedCut(nodes, range);
    if (!result.ok) {
      setNotice(result.message);
      return;
    }
    const added = result.nodes.cuts.find((cut) => !nodes?.cuts.includes(cut));
    setNotice(null);
    setSelected(added ? result.nodes.cuts.indexOf(added) : null);
    onChange(result.nodes);
  };

  const selectedCut = selected != null ? nodes?.cuts[selected] : undefined;

  return (
    <div className="coex-node-box">
      {assessed.ok ? (
        <NodeAxis
          startLabel={assessed.segments[0]?.start ?? range.start}
          endLabel={assessed.segments[assessed.segments.length - 1]?.end ?? range.end}
          homeDate={range.date}
          segments={assessed.segments}
          selectedCut={selected}
          onSelectCut={setSelected}
          onDragCut={dragPoint}
        />
      ) : bounds ? (
        <NodeAxis
          startLabel={range.start}
          endLabel={range.end}
          homeDate={range.date}
          segments={[
            {
              start: range.start,
              end: range.end,
              text: "",
              minutes: 0,
              startMs: bounds.startAt.getTime(),
              endMs: bounds.endAt.getTime(),
            },
          ]}
        />
      ) : null}

      {message ? (
        <p role="alert" className="coex-node-alert">
          {message}
        </p>
      ) : null}

      {assessed.ok && selected != null && selectedCut ? (
        <div className="coex-node-adjust">
          <div className="relative min-w-0 flex-1">
            <input
              type="time"
              step={60}
              aria-label="分割点时间"
              value={selectedCut}
              className="coex-node-time"
              onChange={(event) => changeTime(selected, event.target.value)}
            />
            <div className="pointer-events-none absolute inset-0 flex items-center px-3 font-mono text-sm tabular" aria-hidden>
              {selectedCut}
            </div>
          </div>
          <button type="button" className="coex-node-remove" onClick={() => dropCut(selected)}>
            去掉
          </button>
        </div>
      ) : null}

      {assessed.ok ? (
        <div className="coex-node-rows">
          {assessed.segments.map((segment, index) => (
            <div key={`${segment.start}-${segment.end}`} className="coex-node-row">
              <span className="coex-node-dot" style={{ background: segmentColor(index, assessed.segments.length) }} />
              <span className="coex-node-when font-mono tabular">
                {segment.start}–{segment.end}
              </span>
              <input
                aria-label={`${segment.start}–${segment.end}`}
                className="coex-node-text"
                value={segment.text}
                maxLength={80}
                onChange={(event) => onChange(setSegmentText(nodes, index, event.target.value))}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="coex-node-rows">
          {(assessed.cuts.length > 0 ? assessed.cuts : (nodes?.cuts ?? []).map((at) => ({ at, status: "none" as const }))).map(
            (cut, index) => (
              <div key={`${cut.at}-${index}`} className="coex-node-row">
                <span className="relative block">
                  <input
                    type="time"
                    step={60}
                    aria-label={`分割点时间 ${cut.at}`}
                    value={TIME_RE.test(cut.at) ? cut.at : ""}
                    className="coex-node-time"
                    onChange={(event) => changeTime(index, event.target.value)}
                  />
                  <span className="coex-node-time-face font-mono tabular" aria-hidden>
                    {cut.at}
                  </span>
                </span>
                {cut.status === "inside" ? (
                  <span className="coex-node-when font-mono tabular">{cut.at}</span>
                ) : (
                  <span className="coex-node-status">
                    {cut.status === "edge-start"
                      ? "落在开始上"
                      : cut.status === "edge-end"
                        ? "落在结束上"
                        : cut.status === "duplicate"
                          ? "重合"
                          : cut.status === "many"
                            ? "对上了不止一个时刻"
                            : cut.status === "order"
                              ? "顺序乱了"
                              : "不在这段时间里"}
                  </span>
                )}
                <button type="button" className="coex-node-remove" onClick={() => dropCut(index)}>
                  去掉
                </button>
              </div>
            ),
          )}
          {(nodes?.texts ?? []).map((text, index) => (
            <input
              key={`text-${index}`}
              aria-label={`第 ${index + 1} 段`}
              className="coex-node-text"
              value={text}
              maxLength={80}
              onChange={(event) => onChange(setSegmentText(nodes, index, event.target.value))}
            />
          ))}
        </div>
      )}

      <button type="button" className="coex-node-add" onClick={addPoint}>
        <span className="coex-cut-plus" aria-hidden>
          +
        </span>
        分割点
      </button>
    </div>
  );
}

export function CoexistenceNodesReview({
  range,
  nodes,
  onChange,
}: {
  range: NodeRange;
  nodes?: CoexistenceNodes;
  onChange?: (nodes: CoexistenceNodes | undefined) => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const assessed = assessNodes(range, nodes);
  if (!nodes) return null;
  if (!assessed.ok && onChange) {
    return (
      <div className="flex flex-col gap-2">
        <NodesLabel />
        <CoexistenceNodesEditor range={range} nodes={nodes} onChange={onChange} />
      </div>
    );
  }
  const segment = selected != null ? assessed.segments[selected] : undefined;
  return (
    <div className="flex flex-col gap-2">
      <NodesLabel />
      <div className="coex-node-box">
        {segment ? (
          <p className="coex-node-pop">
            <span className="font-mono tabular">
              {formatAxisClock(segment.startMs, range.date)}–{formatAxisClock(segment.endMs, range.date)}
            </span>
            {segment.text.trim() ? <strong>{segment.text.trim()}</strong> : null}
            <span>{formatNodeMinutes(segment.minutes)}</span>
          </p>
        ) : null}
        {assessed.ok ? (
          <NodeAxis
            startLabel={assessed.segments[0]?.start ?? range.start}
            endLabel={assessed.segments[assessed.segments.length - 1]?.end ?? range.end}
            homeDate={range.date}
            segments={assessed.segments}
            selectedSegment={selected}
            showText
            onSelectSegment={setSelected}
          />
        ) : (
          <p role="alert" className="coex-node-alert">
            {assessed.message}
          </p>
        )}
      </div>
    </div>
  );
}
