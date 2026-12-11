import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { save } from "@tauri-apps/plugin-dialog";
import { isTauriRuntime } from "@/lib/utils";
import { startWeeklyReportMusic, type WeeklyMusic } from "@/lib/weekly-report-audio";
import {
  REPORT_SHARED_COLOR,
  formatReportHours,
  hoursOf,
  type ReportPageId,
  type StoryPage,
  type WeeklyStory,
} from "@/lib/weekly-report";
import type { WeeklyReportCast } from "@/lib/weekly-report-room";
import { FLIP_CLICK_MS, FLIP_RELEASE_MS, flipCommit } from "@/lib/weekly-report-flip";
import { WeeklyLamps } from "@/components/WeeklyLamps";
import "./weekly-report.css";

const ART: Partial<Record<ReportPageId, string>> = {
  cover: "/weekly/cover.jpg",
  tone: "/weekly/shared-table.jpg",
  shared: "/weekly/cups.jpg",
  signature: "/weekly/monday-light.jpg",
  share: "/weekly/cover.jpg",
};

function PageArt({ page }: { page: StoryPage }) {
  if (page.id === "lamps") return null;
  const src = ART[page.id];
  if (!src) return null;
  return <img className="report-art" src={src} alt="" />;
}

function StorySheet({
  page,
  story,
  selfName,
  partnerName,
  selfColor,
  partnerColor,
  onSave,
}: {
  page: StoryPage;
  story: WeeklyStory;
  selfName: string;
  partnerName: string;
  selfColor: string;
  partnerColor: string;
  onSave: () => void;
}) {
  const sub = page.line.sub;
  if (page.id === "cover") {
    return (
      <div className="report-page">
        <PageArt page={page} />
        <div className="report-veil" />
        <div className="report-copy report-cover">
          <p className="report-brand">{page.line.brand || "念念笔记"}</p>
          <h2 className="report-title">{page.line.main}</h2>
          <div className="report-seal" />
          <p className="report-date">{sub}</p>
        </div>
      </div>
    );
  }
  if (page.id === "lamps") {
    const selfHours = hoursOf(story.facts.selfMinutes);
    const partnerHours = hoursOf(story.facts.partnerMinutes);
    const sharedHours = hoursOf(story.facts.sharedMinutes);
    return (
      <div className="report-page">
        <WeeklyLamps
          selfColor={selfColor}
          partnerColor={partnerColor}
          sharedColor={REPORT_SHARED_COLOR}
          selfHours={selfHours}
          partnerHours={partnerHours}
          sharedHours={sharedHours}
        />
        <div className="report-veil" />
        <div className="report-copy report-lamps-copy">
          <p className="report-kicker">各自的一周</p>
          <div className="report-duo">
            <div className="report-self">
              <p className="report-who">{selfName}</p>
              <p className="report-num">{formatReportHours(story.facts.selfMinutes)}</p>
              <p className="report-unit">小时</p>
            </div>
            <div className="report-partner">
              <p className="report-who">{partnerName}</p>
              <p className="report-num">{formatReportHours(story.facts.partnerMinutes)}</p>
              <p className="report-unit">小时</p>
            </div>
          </div>
          <p className="report-title">{page.line.main}</p>
          {sub ? <p className="report-sub">{sub}</p> : null}
        </div>
      </div>
    );
  }
  if (page.id === "share") {
    return (
      <div className="report-page">
        <PageArt page={page} />
        <div className="report-veil report-veil-paper" />
        <div className="report-copy report-share">
          <p className="report-kicker report-kicker-ink">可分享</p>
          <div className="report-poster">
            <p className="report-kicker">念念笔记 · 我们的一周</p>
            <h2 className="report-title">{page.line.main}</h2>
            {sub ? <p className="report-sub">{sub}</p> : null}
            <div className="report-bar" />
            <p className="report-brand">念念笔记</p>
            <button type="button" className="report-save" onClick={onSave}>
              保存
            </button>
          </div>
        </div>
      </div>
    );
  }
  const kicker = page.id === "shared" ? "共同" : page.id === "signature" ? page.line.main : "这一周";
  const title = page.id === "signature" ? sub.split("\n")[0] : page.line.main;
  const body = page.id === "signature" ? sub.split("\n").slice(1).join("\n") : sub;
  return (
    <div className="report-page">
      <PageArt page={page} />
      <div className="report-veil" />
      <div className="report-copy">
        <p className="report-kicker">{kicker}</p>
        <h2 className="report-title">{title}</h2>
        {page.chips.length > 0 ? (
          <div className="report-chips">
            {page.chips.map((chip) => (
              <span key={chip}>{chip}</span>
            ))}
          </div>
        ) : null}
        {body ? <p className="report-sub">{body}</p> : null}
      </div>
    </div>
  );
}

async function savePoster(page: StoryPage) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1440;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#fbf6ee";
  ctx.fillRect(0, 0, 1080, 1440);
  ctx.fillStyle = "#9a8d7e";
  ctx.font = "500 36px 'Noto Sans SC', sans-serif";
  ctx.fillText("念念笔记 · 我们的一周", 96, 280);
  ctx.fillStyle = "#1c1612";
  ctx.font = "600 64px 'Noto Serif SC', serif";
  wrapText(ctx, page.line.main, 96, 420, 880, 84);
  ctx.fillStyle = "#5c5348";
  ctx.font = "400 36px 'Noto Sans SC', sans-serif";
  const lines = page.line.sub.split("\n").filter(Boolean);
  lines.forEach((line, index) => ctx.fillText(line, 96, 760 + index * 56));
  ctx.fillStyle = "#8f3d2e";
  ctx.fillRect(96, 980, 72, 6);
  ctx.fillStyle = "#1c1612";
  ctx.font = "600 40px 'Noto Serif SC', serif";
  ctx.fillText("念念笔记", 96, 1060);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const file = new File([blob], "念念笔记-周报.png", { type: "image/png" });
  if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: "念念笔记" });
    return;
  }
  if (isTauriRuntime()) {
    const path = await save({
      defaultPath: "念念笔记-周报.png",
      filters: [{ name: "PNG", extensions: ["png"] }],
    });
    if (!path) return;
    const { writeFile } = await import("@tauri-apps/plugin-fs");
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "念念笔记-周报.png";
  link.click();
  URL.revokeObjectURL(url);
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
) {
  let line = "";
  let top = y;
  for (const char of text) {
    const next = line + char;
    if (ctx.measureText(next).width > maxWidth && line) {
      ctx.fillText(line, x, top);
      line = char;
      top += lineHeight;
    } else {
      line = next;
    }
  }
  if (line) ctx.fillText(line, x, top);
}

export function WeeklyReportStory({
  story,
  cast,
  onClose,
}: {
  story: WeeklyStory;
  cast: WeeklyReportCast;
  onClose: () => void;
}) {
  const pages = story.pages;
  const [index, setIndex] = useState(0);
  const [turn, setTurn] = useState<{ from: number; to: number; angle: number } | null>(null);
  const [muted, setMuted] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const leafRef = useRef<HTMLDivElement>(null);
  const turnRef = useRef<{ from: number; to: number; angle: number } | null>(null);
  const drag = useRef<{ x: number; y: number; pointer: number; from: number; active: boolean } | null>(null);
  const frame = useRef(0);
  const detachDrag = useRef<(() => void) | null>(null);
  const musicRef = useRef<WeeklyMusic | null>(null);
  const mutedRef = useRef(false);
  const selfName = cast.selfName || "我";
  const partnerName = cast.partnerName || "对方";
  const safeIndex = Math.min(index, Math.max(0, pages.length - 1));
  const current = pages[safeIndex];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowDown" || event.key === "ArrowRight") go(safeIndex + 1);
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") go(safeIndex - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const go = (to: number) => {
    if (to < 0 || to >= pages.length || to === safeIndex || turnRef.current) return;
    const forward = to > safeIndex;
    const fromAngle = forward ? 180 : 0;
    const toAngle = forward ? 0 : 180;
    turnRef.current = { from: safeIndex, to, angle: fromAngle };
    setTurn(turnRef.current);
    const started = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / FLIP_CLICK_MS);
      const eased = 1 - (1 - t) ** 3;
      const angle = fromAngle + (toAngle - fromAngle) * eased;
      if (leafRef.current) leafRef.current.style.transform = `rotateX(${angle}deg)`;
      if (t < 1) {
        frame.current = requestAnimationFrame(tick);
        return;
      }
      turnRef.current = null;
      setIndex(to);
      setTurn(null);
    };
    frame.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    const music = startWeeklyReportMusic(story.facts);
    musicRef.current = music;
    if (mutedRef.current) music.setMuted(true);
    return () => {
      music.stop();
      if (musicRef.current === music) musicRef.current = null;
    };
  }, [story]);

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      detachDrag.current?.();
    },
    [],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (turnRef.current || drag.current) return;
    if ((event.target as HTMLElement).closest("button")) return;
    const pointer = event.pointerId;
    const stage = event.currentTarget;
    drag.current = { x: event.clientX, y: event.clientY, pointer, from: safeIndex, active: false };
    try {
      stage.setPointerCapture(pointer);
    } catch {
      /* WebView 拒绝捕获时，document 上的监听仍在 */
    }
    const releaseCapture = () => {
      try {
        if (typeof stage.hasPointerCapture !== "function" || stage.hasPointerCapture(pointer)) {
          stage.releasePointerCapture(pointer);
        }
      } catch {
        /* 没捕获到时有的实现会抛 */
      }
    };
    const move = (ev: PointerEvent) => {
      const state = drag.current;
      if (!state || ev.pointerId !== state.pointer) return;
      const dx = ev.clientX - state.x;
      const dy = ev.clientY - state.y;
      if (!state.active) {
        if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
        state.active = true;
      }
      if (ev.cancelable) ev.preventDefault();
      const vertical = Math.abs(dy) >= Math.abs(dx);
      const forward = vertical ? dy < 0 : dx < 0;
      const distance = vertical ? Math.abs(dy) : Math.abs(dx);
      const to = forward ? state.from + 1 : state.from - 1;
      if (to < 0 || to >= pages.length) {
        if (turnRef.current) {
          turnRef.current = null;
          setTurn(null);
          if (leafRef.current) leafRef.current.style.transform = "";
        }
        return;
      }
      const progress = Math.min(1, distance / 280);
      const angle = forward ? (1 - progress) * 180 : progress * 180;
      const next = { from: state.from, to, angle };
      const mounted = turnRef.current?.from === state.from && turnRef.current.to === to;
      turnRef.current = next;
      if (!mounted) setTurn(next);
      if (leafRef.current) leafRef.current.style.transform = `rotateX(${angle}deg)`;
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      const state = drag.current;
      detach();
      drag.current = null;
      const currentTurn = turnRef.current;
      if (!state?.active || !currentTurn || currentTurn.from !== state.from) {
        turnRef.current = null;
        setTurn(null);
        return;
      }
      const forward = currentTurn.to > currentTurn.from;
      const commit = flipCommit(currentTurn.angle, forward);
      const fromAngle = currentTurn.angle;
      const toAngle = commit ? (forward ? 0 : 180) : forward ? 180 : 0;
      const commitTo = commit ? currentTurn.to : null;
      cancelAnimationFrame(frame.current);
      const started = performance.now();
      const release = (now: number) => {
        const t = Math.min(1, (now - started) / FLIP_RELEASE_MS);
        const eased = 1 - (1 - t) ** 3;
        const angle = fromAngle + (toAngle - fromAngle) * eased;
        if (leafRef.current) leafRef.current.style.transform = `rotateX(${angle}deg)`;
        if (t < 1) {
          frame.current = requestAnimationFrame(release);
          return;
        }
        turnRef.current = null;
        if (commitTo != null) setIndex(commitTo);
        setTurn(null);
      };
      frame.current = requestAnimationFrame(release);
    };
    const detach = () => {
      releaseCapture();
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      if (detachDrag.current === detach) detachDrag.current = null;
    };
    detachDrag.current = detach;
    document.addEventListener("pointermove", move, { passive: false });
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  };

  if (!current) return null;
  const leafIsDestination = turn ? turn.to > turn.from : false;
  const leafPage = turn ? pages[leafIsDestination ? turn.to : turn.from] : null;
  const underPage = turn ? pages[leafIsDestination ? turn.from : turn.to] : null;
  const share = pages.find((page) => page.id === "share") ?? current;

  const sheetProps = {
    story,
    selfName,
    partnerName,
    selfColor: cast.selfColor,
    partnerColor: cast.partnerColor,
    onSave: () => {
      void savePoster(share);
    },
  };

  return (
    <div
      className="report-shell"
      role="dialog"
      aria-label="周报"
      style={{
        ["--self-color" as string]: cast.selfColor,
        ["--partner-color" as string]: cast.partnerColor,
        ["--shared-color" as string]: REPORT_SHARED_COLOR,
      }}
    >
      <button type="button" className="report-close" onClick={onClose}>
        关闭
      </button>
      <button
        type="button"
        className="report-mute"
        aria-label={muted ? "开声音" : "静音"}
        aria-pressed={muted}
        onClick={() => {
          const next = !mutedRef.current;
          mutedRef.current = next;
          setMuted(next);
          musicRef.current?.setMuted(next);
        }}
      >
        {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
      </button>
      <div ref={stageRef} className="report-stage" onPointerDown={onPointerDown}>
        <div className={turn ? "report-rest report-rest-quiet" : "report-rest"}>
          <StorySheet page={current} {...sheetProps} />
        </div>
        {turn && underPage && leafPage ? (
          <>
            <div className="report-under" data-report-sheet="under">
              <StorySheet page={underPage} {...sheetProps} />
            </div>
            <div className="report-tilt">
              <div
                ref={leafRef}
                className="report-leaf"
                data-report-sheet="leaf"
                style={{ transform: `rotateX(${turn.angle}deg)` }}
              >
                <div className="report-face report-face-front">
                  <StorySheet page={leafPage} {...sheetProps} />
                </div>
                <div className="report-face report-face-back" />
              </div>
            </div>
          </>
        ) : null}
      </div>
      <div className={current.id === "share" ? "report-dots report-dots-ink" : "report-dots"}>
        {pages.map((page, pageIndex) => (
          <button
            key={page.id}
            type="button"
            aria-label={pageLabel(page.id)}
            aria-current={pageIndex === safeIndex ? "true" : undefined}
            onClick={() => go(pageIndex)}
          />
        ))}
      </div>
    </div>
  );
}

function pageLabel(id: ReportPageId) {
  if (id === "cover") return "封面";
  if (id === "tone") return "定调";
  if (id === "shared") return "共同";
  if (id === "lamps") return "双灯";
  if (id === "signature") return "签名瞬间";
  return "分享卡";
}
