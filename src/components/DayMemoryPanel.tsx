import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import {
  WEEKDAY_LABELS,
  parseDateKey,
  type Anniversary,
  type DayMemory,
  type DayOverride,
} from "@/lib/config";
import {
  addPhotoBytes,
  fileToPhotoBytes,
  bytesToBlob,
  readDayPhoto,
  readDesktopPicks,
  removeDayPhoto,
  useAndroidPicker,
} from "@/lib/day-memory-store";
import {
  anniversaryNamesOnDate,
  dayLabel,
  lastYearMemory,
  memoryByDate,
  noteFirstLine,
  removePhotoFromDay,
  setDayNote,
  upsertDayMemory,
} from "@/lib/day-memory";
import { DAY_MEMORY_PHOTO_LIMIT } from "@/lib/day-memory-limits";
import { useConfigStore } from "@/store/config-store";
import { isTauriRuntime } from "@/lib/utils";

export function DayMemoryStrip({
  photoCount,
  photoSrcs,
  note,
  onOpen,
}: {
  photoCount: number;
  photoSrcs: readonly string[];
  note: string;
  onOpen: () => void;
}) {
  if (photoCount <= 0) {
    return (
      <button
        type="button"
        className="day-memory-strip"
        data-memory-strip=""
        onClick={(event) => {
          event.stopPropagation();
          onOpen();
        }}
      >
        添加照片
      </button>
    );
  }
  const line = noteFirstLine(note);
  const shown = photoSrcs.slice(0, DAY_MEMORY_PHOTO_LIMIT);
  const pending = Math.max(0, Math.min(photoCount, DAY_MEMORY_PHOTO_LIMIT) - shown.length);
  return (
    <button
      type="button"
      className="day-memory-strip day-memory-strip-filled"
      data-memory-strip=""
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
    >
      <span className="day-memory-thumbs">
        {shown.map((src) => (
          <img key={src} src={src} alt="" />
        ))}
        {Array.from({ length: pending }, (_, index) => (
          <span key={index} className="day-memory-thumb" />
        ))}
      </span>
      {line ? <span className="day-memory-line">{line}</span> : null}
    </button>
  );
}

export function DayMemoryMark({ src }: { src?: string }) {
  return (
    <span className="day-memory-mark" data-memory-mark="">
      {src ? <img src={src} alt="" /> : <span />}
    </span>
  );
}

export function useDayMemoryThumbs(
  memories: readonly DayMemory[] | undefined,
  dates: readonly string[],
) {
  const [srcs, setSrcs] = useState<Record<string, string[]>>({});
  const signature = (memories ?? [])
    .map((memory) => `${memory.date}:${memory.photos.map((photo) => photo.file).join(",")}`)
    .join("|");
  const dateKey = dates.join("|");
  useEffect(() => {
    const list = memories ?? [];
    if (!list.some((memory) => memory.photos.length > 0)) {
      setSrcs({});
      return;
    }
    let cancelled = false;
    const created: string[] = [];
    void (async () => {
      const next: Record<string, string[]> = {};
      for (const date of dateKey.split("|").filter(Boolean)) {
        const memory = list.find((item) => item.date === date);
        if (!memory?.photos.length) continue;
        const urls: string[] = [];
        for (const photo of memory.photos) {
          const bytes = await readDayPhoto(date, photo.file);
          if (!bytes) continue;
          const url = URL.createObjectURL(bytesToBlob(bytes, photo.mime));
          created.push(url);
          urls.push(url);
        }
        if (urls.length > 0) next[date] = urls;
      }
      if (cancelled) {
        for (const url of created) URL.revokeObjectURL(url);
        return;
      }
      setSrcs(next);
    })();
    return () => {
      cancelled = true;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [signature, dateKey, memories]);
  return srcs;
}

type PanelProps = {
  dateKey: string;
  anniversaryName?: string;
  note: string;
  photos: { id: string; src: string }[];
  lastYear: { date: string; note: string; src?: string } | null;
  error: string | null;
  onClose: () => void;
  onNote: (note: string) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
  onOpenDate: (dateKey: string) => void;
  onSetDayOverride: (dateKey: string, value: DayOverride | null) => void;
};

export function DayMemoryPanel({
  dateKey,
  anniversaryName,
  note,
  photos,
  lastYear,
  error,
  onClose,
  onNote,
  onAdd,
  onDelete,
  onOpenDate,
  onSetDayOverride,
}: PanelProps) {
  const weekday = parseDateKey(dateKey).getDay();
  const title = `${dayLabel(dateKey)} 周${WEEKDAY_LABELS[weekday]}`;
  const [draft, setDraft] = useState(note);
  const [viewer, setViewer] = useState<number | null>(null);
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    setDraft(note);
  }, [note, dateKey]);

  useEffect(() => {
    if (viewer == null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setViewer(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [viewer]);

  const commit = () => {
    if (draft !== note) onNote(draft);
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) {
          commit();
          onClose();
        }
      }}
      title={title}
      eyebrow={anniversaryName || undefined}
      className="day-memory-dialog phone-sheet"
    >
      <div className="day-memory-body" data-memory-panel="">
        {error ? <p className="day-memory-error">{error}</p> : null}
        <textarea
          className="day-memory-note"
          aria-label="这一天"
          rows={2}
          maxLength={80}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
        />
        {photos.length > 0 ? (
          <div className="day-memory-photos">
            {photos.map((photo, index) => (
              <button
                key={photo.id}
                type="button"
                className="day-memory-photo"
                onClick={() => {
                  if (photo.src) setViewer(index);
                }}
              >
                {photo.src ? <img src={photo.src} alt="" /> : <span className="day-memory-thumb" />}
              </button>
            ))}
          </div>
        ) : null}
        {photos.length < DAY_MEMORY_PHOTO_LIMIT ? (
          <button type="button" className="day-memory-add" onClick={onAdd}>
            添加照片
          </button>
        ) : null}
        <div className="day-memory-actions">
          <button type="button" onClick={() => onSetDayOverride(dateKey, "off")}>
            设为放假
          </button>
          <button type="button" onClick={() => onSetDayOverride(dateKey, "work")}>
            设为上班
          </button>
          <button type="button" onClick={() => onSetDayOverride(dateKey, null)}>
            恢复默认
          </button>
        </div>
        {lastYear ? (
          <button
            type="button"
            className="day-memory-last"
            onClick={() => onOpenDate(lastYear.date)}
          >
            <span className="day-memory-kicker">去年今日</span>
            <span className="day-memory-last-row">
              {lastYear.src ? <img src={lastYear.src} alt="" /> : null}
              {lastYear.note ? <span>{noteFirstLine(lastYear.note)}</span> : null}
            </span>
          </button>
        ) : null}
      </div>
      {viewer != null && photos[viewer]?.src ? (
        <div
          className="day-memory-viewer"
          data-memory-viewer=""
          onClick={(event) => {
            if (event.target === event.currentTarget) setViewer(null);
          }}
          onTouchStart={(event) => {
            touchX.current = event.changedTouches[0]?.clientX ?? null;
          }}
          onTouchEnd={(event) => {
            const start = touchX.current;
            const end = event.changedTouches[0]?.clientX ?? start;
            touchX.current = null;
            if (start == null || end == null) return;
            const delta = end - start;
            if (delta < -40) setViewer(Math.min(photos.length - 1, viewer + 1));
            if (delta > 40) setViewer(Math.max(0, viewer - 1));
          }}
        >
          <img src={photos[viewer].src} alt="" />
          <div className="day-memory-viewer-bar">
            <button
              type="button"
              aria-label="上一张"
              disabled={viewer <= 0}
              onClick={() => setViewer(viewer - 1)}
            >
              <ChevronLeft />
            </button>
            <button
              type="button"
              className="day-memory-delete"
              onClick={() => {
                const id = photos[viewer].id;
                const next = viewer >= photos.length - 1 ? viewer - 1 : viewer;
                onDelete(id);
                if (photos.length <= 1) setViewer(null);
                else setViewer(Math.max(0, next));
              }}
            >
              删除
            </button>
            <button
              type="button"
              aria-label="下一张"
              disabled={viewer >= photos.length - 1}
              onClick={() => setViewer(viewer + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}

export function DayMemoryController({
  dateKey,
  anniversaries,
  onClose,
  onOpenDate,
  onSetDayOverride,
}: {
  dateKey: string;
  anniversaries: readonly Anniversary[];
  onClose: () => void;
  onOpenDate: (dateKey: string) => void;
  onSetDayOverride: (dateKey: string, value: DayOverride | null) => void;
}) {
  const memories = useConfigStore((state) => state.config.dayMemories);
  const saveDayMemories = useConfigStore((state) => state.saveDayMemories);
  const syncError = useConfigStore((state) => state.dayMemorySyncError);
  const [localError, setLocalError] = useState<string | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const memory = memoryByDate(memories, dateKey);
  const previous = lastYearMemory(memories, dateKey);
  const names = anniversaryNamesOnDate(anniversaries, dateKey);

  const watched = useMemo(() => {
    const dates = [dateKey];
    if (previous) dates.push(previous.date);
    return dates;
  }, [dateKey, previous]);
  const loaded = useDayMemoryThumbs(memories, watched);

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const [date, srcs] of Object.entries(loaded)) {
      const row = memoryByDate(memories, date);
      row?.photos.forEach((photo, index) => {
        const src = srcs[index];
        if (src) next[`${date}/${photo.file}`] = src;
      });
    }
    setUrls(next);
  }, [loaded, memories]);

  const photos = (memory?.photos ?? []).map((photo) => ({
    id: photo.id,
    src: urls[`${dateKey}/${photo.file}`] ?? "",
  }));
  const lastSrc = previous?.photos[0]
    ? urls[`${previous.date}/${previous.photos[0].file}`]
    : undefined;

  const persist = async (next: DayMemory[]) => {
    try {
      await saveDayMemories(next);
      return true;
    } catch (caught) {
      setLocalError(caught instanceof Error ? caught.message : "没有保存下来");
      return false;
    }
  };

  const onNote = (note: string) => {
    const result = setDayNote(memories, dateKey, note, new Date().toISOString());
    if (!result.ok || !result.memories) {
      setLocalError(result.ok ? null : result.error);
      return;
    }
    const saved = memoryByDate(result.memories, dateKey);
    if ((saved?.note ?? "") === (memory?.note ?? "") && Boolean(saved) === Boolean(memory)) {
      return;
    }
    setLocalError(null);
    void persist(result.memories);
  };

  const addPrepared = async (files: { mime: "image/jpeg" | "image/png" | "image/webp"; bytes: Uint8Array }[]) => {
    let next = memories;
    const errors: string[] = [];
    for (const file of files) {
      const result = await addPhotoBytes({
        memories: next,
        date: dateKey,
        mime: file.mime,
        bytes: file.bytes,
      });
      next = result.memories;
      if (!result.ok) errors.push(result.error);
    }
    if (next !== memories) {
      const saved = await persist(next);
      if (!saved) return;
    }
    setLocalError(errors[0] ?? null);
  };

  const onAdd = () => {
    if ((memory?.photos.length ?? 0) >= DAY_MEMORY_PHOTO_LIMIT) return;
    if (isTauriRuntime() && !useAndroidPicker()) {
      void (async () => {
        const picked = await readDesktopPicks();
        if (!picked.ok) {
          setLocalError(picked.error);
          return;
        }
        if (picked.files.length === 0) return;
        await addPrepared(picked.files);
      })();
      return;
    }
    inputRef.current?.click();
  };

  const onDelete = (id: string) => {
    if (!memory) return;
    const photo = memory.photos.find((item) => item.id === id);
    if (!photo) return;
    void (async () => {
      const next = removePhotoFromDay(memory, id, new Date().toISOString());
      const saved = await persist(upsertDayMemory(memories, next));
      if (!saved) return;
      try {
        const existing = await readDayPhoto(dateKey, photo.file);
        if (existing) await removeDayPhoto(dateKey, photo.file);
      } catch {
        setLocalError("照片没有去掉");
        return;
      }
      setLocalError(null);
    })();
  };

  const error = localError ?? syncError;

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        aria-hidden
        tabIndex={-1}
        onChange={(event) => {
          const list = [...(event.target.files ?? [])];
          event.target.value = "";
          void (async () => {
            const prepared: { mime: "image/jpeg" | "image/png" | "image/webp"; bytes: Uint8Array }[] = [];
            const errors: string[] = [];
            for (const file of list) {
              try {
                prepared.push(await fileToPhotoBytes(file));
              } catch (caught) {
                errors.push(caught instanceof Error ? caught.message : "这张照片没法放入");
              }
            }
            if (prepared.length > 0) await addPrepared(prepared);
            if (errors[0]) setLocalError(errors[0]);
          })();
        }}
      />
      <DayMemoryPanel
        dateKey={dateKey}
        anniversaryName={names[0]}
        note={memory?.note ?? ""}
        photos={photos}
        lastYear={
          previous
            ? { date: previous.date, note: previous.note, src: lastSrc }
            : null
        }
        error={error}
        onClose={onClose}
        onNote={onNote}
        onAdd={onAdd}
        onDelete={onDelete}
        onOpenDate={onOpenDate}
        onSetDayOverride={onSetDayOverride}
      />
    </>
  );
}
