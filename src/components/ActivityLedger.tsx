import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from "react";
import {
  Ban,
  Calendar,
  ChevronDown,
  ChevronUp,
  FileText,
  Heart,
  Image,
  UserRound,
  Users,
} from "lucide-react";
import { ACTIVITY_EMPTY, type ActivityTarget } from "@/lib/activity";
import type { ActivityEvent, Anniversary, DayMemory, ScheduleItem } from "@/lib/config";
import { dayLabel } from "@/lib/day-memory";
import { bytesToBlob, readDayPhoto } from "@/lib/day-memory-store";
import {
  buildLedgerBook,
  shanghaiStamp,
  upwardFlipAngle,
  upwardFlipFaceOpacity,
  type LedgerCard,
  type LedgerPage,
  type LedgerPhoto,
} from "@/lib/ledger-book";
import { useNarrow } from "@/lib/use-narrow";
import { cn } from "@/lib/utils";

const FLIP_MS = 720;

function useReducedMotion(forced?: boolean) {
  const [reduced, setReduced] = useState(() => {
    if (forced != null) return forced;
    if (typeof matchMedia !== "function") return false;
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  useEffect(() => {
    if (forced != null) {
      setReduced(forced);
      return;
    }
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [forced]);
  return reduced;
}

function usePhotoThumbs(date: string | undefined, photos: LedgerPhoto[]) {
  const key = photos.map((photo) => photo.file).join("|");
  const [srcs, setSrcs] = useState<{ id: string; src: string }[]>([]);
  useEffect(() => {
    if (!date || photos.length === 0) {
      setSrcs([]);
      return;
    }
    let dead = false;
    const created: string[] = [];
    void (async () => {
      const next: { id: string; src: string }[] = [];
      for (const photo of photos) {
        try {
          const bytes = await readDayPhoto(date, photo.file);
          if (!bytes || dead) continue;
          const src = URL.createObjectURL(bytesToBlob(bytes, photo.mime));
          created.push(src);
          next.push({ id: photo.id, src });
        } catch {
          /* 读不到的照片只留文字 */
        }
      }
      if (!dead) setSrcs(next);
    })();
    return () => {
      dead = true;
      for (const src of created) URL.revokeObjectURL(src);
    };
    // key 已覆盖照片名单
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, key]);
  return srcs;
}

function CardIcon({ kind, kicker }: { kind: LedgerCard["kind"]; kicker?: string }) {
  if (kind === "photo") return <Image aria-hidden />;
  if (kind === "note") return <FileText aria-hidden />;
  if (kind === "anniv") return <Heart aria-hidden />;
  if (kind === "coex") return <Users aria-hidden />;
  if (kind === "profile") return <UserRound aria-hidden />;
  if (kicker?.includes("跳过") || kicker?.includes("恢复")) return <Ban aria-hidden />;
  return <Calendar aria-hidden />;
}

function LedgerCardView({
  card,
  onOpen,
}: {
  card: LedgerCard;
  onOpen: (target: ActivityTarget) => void;
}) {
  const thumbs = usePhotoThumbs(card.memoryDate, card.photos);
  const body = (
    <>
      <span className={`ledger-mark ledger-mark-${card.kind}`} aria-hidden>
        <CardIcon kind={card.kind} kicker={card.kicker} />
      </span>
      <span className="ledger-card-body">
        {card.kicker ? <span className="ledger-kicker">{card.kicker}</span> : null}
        {card.object ? <span className="ledger-object">{card.object}</span> : null}
        {card.quote ? <span className="ledger-quote">{card.quote}</span> : null}
        {card.chip ? <span className="ledger-chip">{card.chip}</span> : null}
        {thumbs.length > 0 ? (
          <span className="ledger-thumbs">
            {thumbs.map((thumb) => (
              <img key={thumb.id} src={thumb.src} alt="" />
            ))}
          </span>
        ) : null}
        <span className="ledger-meta">{card.meta}</span>
      </span>
    </>
  );
  const className = `ledger-card ledger-card-${card.kind}`;
  if (card.target && card.kind !== "gone") {
    return (
      <button type="button" className={className} data-kind={card.kind} onClick={() => onOpen(card.target!)}>
        {body}
      </button>
    );
  }
  return (
    <div className={className} data-kind={card.kind}>
      {body}
    </div>
  );
}

function SheetBody({
  page,
  empty,
  onOpen,
  scrolling,
  bodyRef,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  page: LedgerPage | null;
  empty: boolean;
  onOpen: (target: ActivityTarget) => void;
  scrolling: boolean;
  bodyRef?: Ref<HTMLDivElement>;
  onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (event: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      ref={bodyRef}
      className={cn("ledger-page-body", !scrolling && "ledger-page-body-still")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {empty ? <p className="ledger-empty">{ACTIVITY_EMPTY}</p> : null}
      {page?.cards.map((card) => (
        <LedgerCardView key={card.id} card={card} onOpen={onOpen} />
      ))}
    </div>
  );
}

function Sheet({
  page,
  empty,
  side,
  foot,
  onOpen,
  scrolling,
  bodyRef,
  onBodyPointerDown,
  onBodyPointerMove,
  onBodyPointerUp,
}: {
  page: LedgerPage | null;
  empty?: boolean;
  side?: "verso" | "recto";
  foot?: ReactNode;
  onOpen: (target: ActivityTarget) => void;
  scrolling: boolean;
  bodyRef?: Ref<HTMLDivElement>;
  onBodyPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onBodyPointerMove?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onBodyPointerUp?: (event: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  const blank = !page && !empty;
  return (
    <article
      className={cn("ledger-page", side && `ledger-page-${side}`, blank && "ledger-page-blank")}
      data-ledger-day={page?.dayKey}
      aria-hidden={blank ? true : undefined}
    >
      {page || empty ? (
        <header className="ledger-page-head">
          <h2 className="ledger-page-date">{page?.label}</h2>
          <p className="ledger-page-wday">{page?.weekday}</p>
        </header>
      ) : null}
      {blank ? null : (
        <SheetBody
          page={page}
          empty={Boolean(empty)}
          onOpen={onOpen}
          scrolling={scrolling}
          bodyRef={bodyRef}
          onPointerDown={onBodyPointerDown}
          onPointerMove={onBodyPointerMove}
          onPointerUp={onBodyPointerUp}
        />
      )}
      {blank || !foot ? null : <footer className="ledger-page-foot">{foot}</footer>}
    </article>
  );
}

function Binding({
  todayTab,
}: {
  todayTab: { onFlip: () => void } | null;
}) {
  return (
    <div className="ledger-binding">
      <span className="ledger-stitches" aria-hidden>
        {Array.from({ length: 11 }, (_, index) => (
          <i key={index} />
        ))}
      </span>
      {todayTab ? (
        <button type="button" className="ledger-today-tab" onClick={todayTab.onFlip}>
          今天
          <ChevronDown aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

function PaperFaces({
  page,
  empty,
  onOpen,
  opacity,
  fade,
}: {
  page: LedgerPage | null;
  empty?: boolean;
  onOpen: (target: ActivityTarget) => void;
  opacity: number;
  fade?: "on" | "off" | null;
}) {
  const fadeClass = fade === "on" ? "ledger-face-on" : fade === "off" ? "ledger-face-off" : "";
  return (
    <>
      <div className={cn("ledger-face ledger-face-front", fadeClass)} style={fade ? undefined : { opacity }}>
        <Sheet page={page} empty={empty} onOpen={onOpen} scrolling={false} />
      </div>
      <div
        className={cn("ledger-face ledger-face-back", fadeClass)}
        style={{ transform: "rotateX(180deg)", opacity: fade ? undefined : opacity }}
      />
    </>
  );
}

export function ActivityLedger({
  events,
  selfMemberId,
  items,
  anniversaries,
  dayMemories,
  onOpen,
  now,
  layout,
  reducedMotion,
}: {
  events: ActivityEvent[];
  selfMemberId: string;
  items: readonly ScheduleItem[];
  anniversaries: readonly Anniversary[];
  dayMemories: readonly DayMemory[];
  onOpen: (target: ActivityTarget) => void;
  now?: Date;
  layout?: "phone" | "desk";
  reducedMotion?: boolean;
}) {
  const narrow = useNarrow();
  const phone = layout ? layout === "phone" : narrow;
  const reduced = useReducedMotion(reducedMotion);
  const clock = now ?? new Date();
  const today = shanghaiStamp(clock);
  const pages = useMemo(
    () =>
      buildLedgerBook(events, selfMemberId, {
        items,
        anniversaries,
        dayMemories,
      }),
    [events, selfMemberId, items, anniversaries, dayMemories],
  );
  const newestKey = pages[pages.length - 1]?.dayKey ?? "";
  const [index, setIndex] = useState(() => Math.max(0, pages.length - 1));
  const seenNewest = useRef(newestKey);
  const [turn, setTurn] = useState<{ from: number; to: number; animate: boolean } | null>(null);
  const [angle, setAngle] = useState(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    y: number;
    dir: "earlier" | "newer" | "undecided" | "scroll";
    pointer: number;
  } | null>(null);

  useEffect(() => {
    if (seenNewest.current !== newestKey) {
      seenNewest.current = newestKey;
      setIndex(Math.max(0, pages.length - 1));
      return;
    }
    setIndex((current) => Math.min(current, Math.max(0, pages.length - 1)));
  }, [newestKey, pages.length]);

  useEffect(() => {
    if (!turn?.animate) return;
    const id = window.setTimeout(() => {
      setIndex(turn.to);
      setTurn(null);
      setAngle(0);
    }, FLIP_MS + 40);
    return () => window.clearTimeout(id);
  }, [turn]);

  const safeIndex = Math.min(index, Math.max(0, pages.length - 1));
  const current = pages[safeIndex] ?? null;
  const earlierPage = safeIndex > 0 ? pages[safeIndex - 1] : null;
  const newerExists = safeIndex < pages.length - 1;

  const go = (to: number) => {
    if (to < 0 || to >= pages.length || to === safeIndex || turn) return;
    if (reduced || !phone) {
      setIndex(to);
      return;
    }
    const from = safeIndex;
    setAngle(to < from ? 0 : 180);
    setTurn({ from, to, animate: true });
  };

  const onBodyPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (turn || reduced) return;
    if ((event.target as HTMLElement).closest("button")) return;
    const scroller = bodyRef.current;
    drag.current = { y: event.clientY, dir: "undecided", pointer: event.pointerId };
    if (!scroller) return;
  };

  const onBodyPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || state.dir === "scroll" || turn?.animate) return;
    const scroller = bodyRef.current;
    const dy = event.clientY - state.y;
    if (state.dir === "undecided") {
      if (Math.abs(dy) < 12) return;
      const atTop = !scroller || scroller.scrollTop <= 0;
      const atBottom =
        !scroller || scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      if (dy > 0 && atTop && newerExists) state.dir = "newer";
      else if (dy < 0 && atBottom && earlierPage) state.dir = "earlier";
      else {
        state.dir = "scroll";
        return;
      }
      event.currentTarget.setPointerCapture(state.pointer);
    }
    const distance = state.dir === "earlier" ? -dy : dy;
    const progress = state.dir === "earlier" ? distance / 280 : 1 - distance / 280;
    const next = upwardFlipAngle(state.dir === "earlier" ? distance / 280 : progress);
    const to = state.dir === "earlier" ? safeIndex - 1 : safeIndex + 1;
    setTurn({ from: safeIndex, to, animate: false });
    setAngle(next);
  };

  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const onBodyPointerUp = () => {
    const state = drag.current;
    drag.current = null;
    if (!state || state.dir === "undecided" || state.dir === "scroll") return;
    const dir = state.dir;
    const commit = dir === "earlier" ? angle > 70 : angle < 110;
    const toAngle = commit ? (dir === "earlier" ? 180 : 0) : dir === "earlier" ? 0 : 180;
    const commitTo = commit ? (dir === "earlier" ? safeIndex - 1 : safeIndex + 1) : null;
    const fromAngle = angle;
    const started = performance.now();
    const tick = (nowTime: number) => {
      const t = Math.min(1, (nowTime - started) / 260);
      const eased = 1 - (1 - t) ** 3;
      setAngle(Math.min(180, Math.max(0, fromAngle + (toAngle - fromAngle) * eased)));
      if (t < 1) {
        frame.current = requestAnimationFrame(tick);
        return;
      }
      if (commitTo != null) setIndex(commitTo);
      setTurn(null);
      setAngle(0);
    };
    frame.current = requestAnimationFrame(tick);
  };

  const emptyToday: LedgerPage | null = today
    ? { dayKey: today.dayKey, label: dayLabel(today.dayKey), weekday: today.weekday, cards: [] }
    : null;

  if (!phone) {
    const right = current ?? (pages.length === 0 ? emptyToday : null);
    const left = pages.length === 0 ? null : earlierPage;
    const atEnd = pages.length === 0 || safeIndex >= pages.length - 1;
    return (
      <div className="ledger-spread" data-ledger="desk" data-reduced={reduced ? "true" : "false"}>
        <Sheet
          page={left}
          side="verso"
          onOpen={onOpen}
          scrolling
          foot={
            safeIndex > 1 ? (
              <button type="button" className="ledger-foot-link" onClick={() => go(safeIndex - 1)}>
                更早
              </button>
            ) : null
          }
        />
        <div className="ledger-gutter" aria-hidden />
        <Sheet
          page={right}
          empty={pages.length === 0}
          side="recto"
          onOpen={onOpen}
          scrolling
          foot={
            atEnd ? (
              <span className="ledger-foot-now">今天</span>
            ) : (
              <button type="button" className="ledger-foot-link" onClick={() => go(pages.length - 1)}>
                今天
              </button>
            )
          }
        />
      </div>
    );
  }

  const shown = current ?? emptyToday;
  const leafNewer = turn ? turn.to > turn.from : false;
  const leafPage = turn ? pages[leafNewer ? turn.to : turn.from] ?? null : null;
  const underPage = turn ? pages[leafNewer ? turn.from : turn.to] ?? null : null;
  const faceOpacity = upwardFlipFaceOpacity(angle);

  const phoneFoot = (
    <>
      {earlierPage ? (
        <button
          type="button"
          className="ledger-peek"
          aria-label={`翻到${earlierPage.label}`}
          onClick={() => go(safeIndex - 1)}
        >
          <ChevronUp aria-hidden />
          {earlierPage.label}
        </button>
      ) : (
        <span />
      )}
      {shown && today && shown.dayKey === today.dayKey ? (
        <span className="ledger-foot-now">今天</span>
      ) : (
        <span />
      )}
    </>
  );

  return (
    <div className="ledger-phone" data-ledger="phone" data-reduced={reduced ? "true" : "false"}>
      <Binding todayTab={newerExists ? { onFlip: () => go(safeIndex + 1) } : null} />
      <div className={cn("ledger-rest", turn && "ledger-rest-quiet")}>
        <Sheet
          page={shown}
          empty={pages.length === 0}
          onOpen={onOpen}
          scrolling={!turn}
          bodyRef={bodyRef}
          foot={pages.length === 0 ? <span className="ledger-foot-now">今天</span> : phoneFoot}
          onBodyPointerDown={onBodyPointerDown}
          onBodyPointerMove={onBodyPointerMove}
          onBodyPointerUp={onBodyPointerUp}
        />
      </div>
      {turn && shown ? (
        <div className="ledger-stage">
          <div className="ledger-under">
            <div
              className="ledger-under-shade"
              style={{ opacity: Math.sin((angle * Math.PI) / 180) * 0.45 }}
            />
            <Sheet page={underPage} onOpen={onOpen} scrolling={false} />
          </div>
          <div
            className={cn(
              "ledger-leaf",
              turn.animate && (leafNewer ? "ledger-leaf-on" : "ledger-leaf-off"),
            )}
            data-ledger-leaf=""
            data-flip={leafNewer ? "on" : "off"}
            style={{
              transformOrigin: "50% 0",
              transform: turn.animate ? undefined : `rotateX(${upwardFlipAngle(angle / 180)}deg)`,
            }}
          >
            <PaperFaces
              page={leafPage}
              onOpen={onOpen}
              opacity={faceOpacity}
              fade={turn.animate ? (leafNewer ? "on" : "off") : null}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

