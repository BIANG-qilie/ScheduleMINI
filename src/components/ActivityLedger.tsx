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
  const [settledKey, setSettledKey] = useState<string | null>(null);
  useEffect(() => {
    if (!date || photos.length === 0) {
      setSrcs([]);
      setSettledKey(key);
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
      if (!dead) {
        setSrcs(next);
        setSettledKey(key);
      }
    })();
    return () => {
      dead = true;
      for (const src of created) URL.revokeObjectURL(src);
    };
    // key 已覆盖照片名单
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, key]);
  return { thumbs: srcs, reading: photos.length > 0 && settledKey !== key };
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
  const { thumbs, reading } = usePhotoThumbs(card.memoryDate, card.photos);
  const photoIds = card.photos.map((photo) => photo.id).join(" ");
  const photoNodes = card.photos.flatMap((photo) => {
    const thumb = thumbs.find((item) => item.id === photo.id);
    if (thumb) return [<img key={photo.id} src={thumb.src} alt="" />];
    if (!reading) return [];
    return [<span key={photo.id} className="ledger-thumb memory-pending" />];
  });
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
        {photoNodes.length > 0 ? <span className="ledger-thumbs">{photoNodes}</span> : null}
        <span className="ledger-meta">{card.meta}</span>
      </span>
    </>
  );
  const className = `ledger-card ledger-card-${card.kind}`;
  if (card.target && card.kind !== "gone") {
    return (
      <button
        type="button"
        className={className}
        data-kind={card.kind}
        data-photo-ids={photoIds || undefined}
        onClick={() => onOpen(card.target!)}
      >
        {body}
      </button>
    );
  }
  return (
    <div className={className} data-kind={card.kind} data-photo-ids={photoIds || undefined}>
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
}: {
  page: LedgerPage | null;
  empty: boolean;
  onOpen: (target: ActivityTarget) => void;
  scrolling: boolean;
  bodyRef?: Ref<HTMLDivElement>;
  onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      ref={bodyRef}
      className={cn("ledger-page-body", !scrolling && "ledger-page-body-still")}
      onPointerDown={onPointerDown}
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
}: {
  page: LedgerPage | null;
  empty?: boolean;
  side?: "verso" | "recto";
  foot?: ReactNode;
  onOpen: (target: ActivityTarget) => void;
  scrolling: boolean;
  bodyRef?: Ref<HTMLDivElement>;
  onBodyPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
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
        />
      )}
      {blank || !foot ? null : <footer className="ledger-page-foot">{foot}</footer>}
    </article>
  );
}

function Stitches({ count }: { count: number }) {
  return (
    <span className="ledger-stitches" aria-hidden>
      {Array.from({ length: count }, (_, index) => (
        <i key={index} />
      ))}
    </span>
  );
}

function WeekTab({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="ledger-week-tab" onClick={onOpen}>
      周报
    </button>
  );
}

function Binding({
  todayTab,
  onWeekly,
}: {
  todayTab: { onFlip: () => void } | null;
  onWeekly?: () => void;
}) {
  return (
    <div className="ledger-binding">
      <Stitches count={11} />
      {todayTab ? (
        <button type="button" className="ledger-today-tab" onClick={todayTab.onFlip}>
          今天
          <ChevronDown aria-hidden />
        </button>
      ) : null}
      {onWeekly ? <WeekTab onOpen={onWeekly} /> : null}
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
      <article
        className={cn("ledger-face ledger-face-back", fadeClass)}
        style={{ transform: "rotateX(180deg)", ...(fade ? {} : { opacity }) }}
      >
        <p className="back-mark">{page?.label}</p>
        <i className="back-rule" />
      </article>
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
  onOpenWeekly,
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
  onOpenWeekly?: () => void;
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
  const angleRef = useRef(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const [phoneTurn, setPhoneTurn] = useState(false);
  const drag = useRef<{
    y: number;
    dir: "earlier" | "newer" | "undecided" | "scroll";
    pointer: number;
    from: number;
  } | null>(null);
  const detachDrag = useRef<(() => void) | null>(null);
  const gesture = useRef({ safeIndex: 0, newer: false, earlier: false, reduced: false, busy: false });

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
      angleRef.current = 0;
      setAngle(0);
    }, FLIP_MS + 40);
    return () => window.clearTimeout(id);
  }, [turn]);

  const safeIndex = Math.min(index, Math.max(0, pages.length - 1));
  const current = pages[safeIndex] ?? null;
  const earlierPage = safeIndex > 0 ? pages[safeIndex - 1] : null;
  const newerExists = safeIndex < pages.length - 1;
  gesture.current = {
    safeIndex,
    newer: newerExists,
    earlier: Boolean(earlierPage),
    reduced,
    busy: Boolean(turn?.animate),
  };

  const publishAngle = (value: number) => {
    angleRef.current = value;
    setAngle(value);
  };

  const go = (to: number) => {
    if (to < 0 || to >= pages.length || to === safeIndex || turn) return;
    if (reduced || !phone) {
      setIndex(to);
      return;
    }
    const from = safeIndex;
    publishAngle(to < from ? 0 : 180);
    setTurn({ from, to, animate: true });
  };

  const frame = useRef(0);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      detachDrag.current?.();
    },
    [],
  );

  const onBodyPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (gesture.current.busy || gesture.current.reduced || drag.current) return;
    if ((event.target as HTMLElement).closest("button")) return;
    const pointer = event.pointerId;
    drag.current = { y: event.clientY, dir: "undecided", pointer, from: gesture.current.safeIndex };
    const release = () => {
      const phone = phoneRef.current;
      const id = drag.current?.pointer;
      if (phone && id != null) {
        try {
          if (typeof phone.hasPointerCapture !== "function" || phone.hasPointerCapture(id)) {
            phone.releasePointerCapture(id);
          }
        } catch {
          /* 没捕获到时有的实现会抛 */
        }
      }
      phone?.classList.remove("ledger-phone-turn");
      setPhoneTurn(false);
    };
    const move = (ev: PointerEvent) => {
      const state = drag.current;
      if (!state || ev.pointerId !== state.pointer || state.dir === "scroll" || gesture.current.busy) return;
      const scroller = bodyRef.current;
      const dy = ev.clientY - state.y;
      if (state.dir === "undecided") {
        if (Math.abs(dy) < 12) return;
        const atTop = !scroller || scroller.scrollTop <= 0;
        const atBottom =
          !scroller || scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
        const here = gesture.current;
        if (dy > 0 && atTop && here.newer) state.dir = "newer";
        else if (dy < 0 && atBottom && here.earlier) state.dir = "earlier";
        else {
          state.dir = "scroll";
          detach();
          drag.current = null;
          return;
        }
        state.from = here.safeIndex;
        const phone = phoneRef.current;
        if (phone) {
          try {
            phone.setPointerCapture(state.pointer);
          } catch {
            /* 合成事件或 WebView 拒绝时，document 上的监听仍在 */
          }
          phone.classList.add("ledger-phone-turn");
          setPhoneTurn(true);
        }
      }
      if (ev.cancelable) ev.preventDefault();
      const distance = state.dir === "earlier" ? -dy : dy;
      const progress = state.dir === "earlier" ? distance / 280 : 1 - distance / 280;
      const next = upwardFlipAngle(state.dir === "earlier" ? distance / 280 : progress);
      const to = state.dir === "earlier" ? state.from - 1 : state.from + 1;
      setTurn({ from: state.from, to, animate: false });
      publishAngle(next);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      const state = drag.current;
      detach();
      drag.current = null;
      if (!state || state.dir === "undecided" || state.dir === "scroll") return;
      const dir = state.dir;
      const fromAngle = angleRef.current;
      const commit = dir === "earlier" ? fromAngle > 70 : fromAngle < 110;
      const toAngle = commit ? (dir === "earlier" ? 180 : 0) : dir === "earlier" ? 0 : 180;
      const commitTo = commit ? (dir === "earlier" ? state.from - 1 : state.from + 1) : null;
      const started = performance.now();
      const tick = (nowTime: number) => {
        const t = Math.min(1, (nowTime - started) / 260);
        const eased = 1 - (1 - t) ** 3;
        publishAngle(Math.min(180, Math.max(0, fromAngle + (toAngle - fromAngle) * eased)));
        if (t < 1) {
          frame.current = requestAnimationFrame(tick);
          return;
        }
        if (commitTo != null) setIndex(commitTo);
        setTurn(null);
        publishAngle(0);
      };
      frame.current = requestAnimationFrame(tick);
    };
    const detach = () => {
      release();
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      detachDrag.current = null;
    };
    detachDrag.current = detach;
    document.addEventListener("pointermove", move, { passive: false });
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  };

  const emptyToday: LedgerPage | null = today
    ? { dayKey: today.dayKey, label: dayLabel(today.dayKey), weekday: today.weekday, cards: [] }
    : null;

  if (!phone) {
    const right = current ?? (pages.length === 0 ? emptyToday : null);
    const left = pages.length === 0 ? null : earlierPage;
    const atEnd = pages.length === 0 || safeIndex >= pages.length - 1;
    return (
      <div className="ledger-desk" data-ledger="desk" data-reduced={reduced ? "true" : "false"}>
        <div className="ledger-bind-row">
          <Stitches count={13} />
          {onOpenWeekly ? <WeekTab onOpen={onOpenWeekly} /> : null}
        </div>
        <div className="ledger-spread">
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
    <div
      ref={phoneRef}
      className={cn("ledger-phone", phoneTurn && "ledger-phone-turn")}
      data-ledger="phone"
      data-reduced={reduced ? "true" : "false"}
    >
      <Binding
        todayTab={newerExists ? { onFlip: () => go(pages.length - 1) } : null}
        onWeekly={onOpenWeekly}
      />
      <div className={cn("ledger-rest", turn && "ledger-rest-quiet")}>
        <Sheet
          page={shown}
          empty={pages.length === 0}
          onOpen={onOpen}
          scrolling={!turn}
          bodyRef={bodyRef}
          foot={pages.length === 0 ? <span className="ledger-foot-now">今天</span> : phoneFoot}
          onBodyPointerDown={onBodyPointerDown}
        />
      </div>
      {turn && shown ? (
        <div className="ledger-stage">
          <div className="ledger-under" data-curl="under">
            <div
              className="ledger-under-shade"
              style={{ opacity: Math.sin((angle * Math.PI) / 180) * 0.45 }}
            />
            <Sheet page={underPage} onOpen={onOpen} scrolling={false} />
          </div>
          <div className="ledger-tilt">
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
        </div>
      ) : null}
    </div>
  );
}

