import { Fragment, Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  CalendarRange,
  Check,
  ChevronLeft,
  LayoutGrid,
  Pencil,
  Plus,
  Settings,
  Sun,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { BootScreen } from "@/components/BootScreen";
import { SettingsDialog, type SettingsGroupId } from "@/components/settings/SettingsDialog";
import { WeekGrid } from "@/components/WeekGrid";
import { PhoneGlance } from "@/components/PhoneGlance";
import { CoexistenceBar } from "@/components/CoexistenceBar";
import { CreateActionSheet } from "@/components/CreateActionSheet";
import { AppBlocklistPage } from "@/components/AppBlocklistPage";
import { DayReplayEntry } from "@/components/DayReplayEntry";
import { DayMemoryController } from "@/components/DayMemoryPanel";
import { hasDayReplayBridge } from "@/lib/day-replay-native";
import { ownerThemeStyle } from "@/lib/owner-theme";
import type { Draft } from "@/components/ScheduleEditor";
import {
  readTagLabelOverrides,
  setTagLabelOverride,
  type TagLabelOverrides,
} from "@/lib/tag-label-overrides";
import {
  callBackfillTitle,
  describeCallBackfill,
  isBackfillCallItem,
  isCallBackfillPreset,
  reconstructCallBackfill,
  toDatetimeLocalValue,
} from "@/lib/call-backfill";
import { markBootReady } from "@/lib/boot-native";
import { useSyncHint } from "@/lib/sync-hint";

const ScheduleEditor = lazy(() =>
  import("@/components/ScheduleEditor").then((m) => ({ default: m.ScheduleEditor })),
);
import {
  APP_DISPLAY_NAME,
  DEFAULT_CALL_CHANNEL,
  DEFAULT_WORK_KIND,
  SCHEDULE_TAG_OPTIONS,
  WORK_KIND_META,
  formatDateKey,
  formatItemSpan,
  formatScheduleScope,
  formatTagLabel,
  isPaired,
  itemCallChannel,
  itemDisplayTitle,
  itemGamePlatform,
  itemIsCourseSwap,
  itemSkippedDates,
  onceEndDate,
  resolveOnceSpan,
  itemWorkKind,
  ownerColor,
  ownerLabel,
  partnerFacingName,
  workKindRequiredField,
  type ItemOwner,
  type ScheduleItem,
  type ScheduleTag,
} from "@/lib/config";
import { memoryDateForSchedule } from "@/lib/day-memory";
import { assessNodes, normalizeCoexistenceNodes } from "@/lib/coexistence-nodes";
import { ensureHolidayData, getTodayLabel, onHolidayData } from "@/lib/holidays";
import { startReminderLoop } from "@/lib/reminders";
import {
  formatItemSubline,
  itemHoverText,
  ownerChipStyle,
  ownerRailStyle,
  scheduleChipClass,
} from "@/lib/schedule-style";
import {
  DEFAULT_LIST_FILTERS,
  queryListItems,
  type ListFilters,
} from "@/lib/list-query";
import { syncAutostart, syncWidgetPresentedFlag } from "@/lib/widget-chrome";
import {
  setWidgetVisible,
  subscribeWidgetVisibility,
} from "@/lib/windows";
import { subscribeConfigDisk } from "@/lib/config-disk";
import {
  startCoupleSyncLoop,
  subscribeConfigChanges,
  useConfigStore,
} from "@/store/config-store";
import { useNarrow } from "@/lib/use-narrow";
import { ToolsPages, type ToolsRoute } from "@/components/ToolsPages";
import { ActivityLedger } from "@/components/ActivityLedger";
import { WeeklyReportList, type WeeklyReportRow } from "@/components/WeeklyReportList";
import { WeeklyReportStory } from "@/components/WeeklyReportStory";
import { startWeeklyReportLoop, listenForWeeklyReportOpen } from "@/lib/weekly-report-notify";
import { loadWeeklyReportList, loadWeeklyReportStory } from "@/lib/weekly-report-client";
import { loadWeekReviewPhotos, type ResolvedWeekPhoto } from "@/lib/weekly-report-photos";
import { unlockWeeklyReportAudio } from "@/lib/weekly-report-audio";
import type { WeeklyStory } from "@/lib/weekly-report";
import type { WeeklyReportCast } from "@/lib/weekly-report-room";
import {
  readWeeklyReportState,
  takeWeeklyReportOpenRequest,
  writeWeeklyReportState,
  WEEKLY_REPORT_OPEN_KEY,
} from "@/lib/weekly-report-state";
import {
  activityReadCursor,
  markActivityRead,
  newestActivityAt,
  unreadActivityCount,
  type ActivityTarget,
} from "@/lib/activity";
import {
  isCountdownItem,
  scheduleDeleteMessage,
  schedulesDeleteMessage,
} from "@/lib/countdown";
import { markToolsTarget } from "@/lib/mark-widget";
import { cn } from "@/lib/utils";

const emptyDraft = (): Draft => {
  const today = formatDateKey(new Date());
  return {
    start: "09:00",
    end: "10:00",
    title: "",
    note: "",
    weekdays: [1, 2, 3, 4, 5],
    enabled: true,
    recurrence: "weekly",
    date: today,
    endDate: today,
    activeFrom: "",
    activeUntil: "",
    tag: "work",
    origin: "",
    destination: "",
    callChannel: DEFAULT_CALL_CHANNEL,
    gamePlatform: "",
    workKind: DEFAULT_WORK_KIND,
    workPrimary: "",
    workSecondary: "",
    isCourseSwap: false,
    owner: "self",
    callEntry: "plan",
    backfillEnd: toDatetimeLocalValue(new Date()),
    backfillPreset: null,
    backfillCustom: "",
    backfillSeeded: false,
  };
};

function itemToDraft(item: ScheduleItem): Draft {
  const today = formatDateKey(new Date());
  const workKind = itemWorkKind(item) ?? DEFAULT_WORK_KIND;
  const backfill = isBackfillCallItem(item);
  const rebuilt =
    backfill && item.date
      ? reconstructCallBackfill({
          start: item.start,
          end: item.end,
          date: item.date,
          durationMinutes: item.durationMinutes,
        })
      : null;
  const preset =
    rebuilt && isCallBackfillPreset(rebuilt.durationMinutes)
      ? rebuilt.durationMinutes
      : null;
  return {
    id: item.id,
    start: item.start,
    end: item.end,
    title: item.title,
    note: item.note ?? "",
    weekdays: [...item.weekdays],
    enabled: item.enabled,
    recurrence: item.recurrence ?? "weekly",
    date: item.date ?? today,
    endDate: onceEndDate(item) || today,
    activeFrom: item.activeFrom ?? "",
    activeUntil: item.activeUntil ?? "",
    tag: item.tag ?? "work",
    origin: item.origin ?? "",
    destination: item.destination ?? "",
    callChannel: itemCallChannel(item) ?? DEFAULT_CALL_CHANNEL,
    gamePlatform: itemGamePlatform(item) ?? "",
    workKind,
    workPrimary: item.workPrimary ?? "",
    workSecondary: item.workSecondary ?? "",
    isCourseSwap: itemIsCourseSwap(item),
    owner: item.owner ?? "self",
    callEntry: backfill ? "backfill" : "plan",
    backfillEnd: rebuilt?.backfillEnd ?? toDatetimeLocalValue(new Date()),
    backfillPreset: preset,
    backfillCustom:
      rebuilt && preset == null ? String(rebuilt.durationMinutes) : "",
    backfillSeeded: backfill,
    durationMinutes: item.durationMinutes,
    ...(item.coexistenceNodes ? { coexistenceNodes: item.coexistenceNodes } : {}),
  };
}

export function SettingsPage() {
  const {
    config,
    loading,
    error,
    bootWarning,
    hydrated,
    diskSettled,
    init,
    upsertItem,
    deleteItem,
    deleteItems,
    setItemCountdown,
    upsertAnniversary,
    deleteAnniversary,
    patchItems,
    skipOccurrence,
    unskipOccurrence,
    setShowHolidays,
    setWidgetVisible: setWidgetVisibleFlag,
    setWidgetMode,
    setAutostart,
    setRemindersEnabled,
    setReminderMinutesBefore,
    setWidgetOpacity,
    setGridHours,
    setDayOverride,
    setCoupleIdentity,
    setSoloMode,
    setSyncRelayUrl,
    createInvite,
    joinWithCode,
    ensureDeviceSyncCode,
    joinWithDeviceCode,
    unpair,
    stopRoomSync,
    syncNow,
    syncStatus,
    syncingSince,
    dayMemorySyncError,
    activitySyncWarning,
    exportConfig,
    importConfig,
    setConfig,
  } = useConfigStore();

  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [occurrenceDate, setOccurrenceDate] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [heartBurst, setHeartBurst] = useState(0);
  const [busy, setBusy] = useState(false);
  const [hold, setHold] = useState<null | "import" | "export" | "join" | "device">(null);
  const holdRef = useRef(false);
  const syncHint = useSyncHint(syncingSince);
  const [status, setStatus] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [deviceJoinCode, setDeviceJoinCode] = useState("");
  const [deviceSyncCode, setDeviceSyncCode] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const clearSelection = () => setSelectedIds(new Set());
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [blocklistOpen, setBlocklistOpen] = useState(false);
  const [tagLabelOverrides, setTagLabelOverrides] = useState<TagLabelOverrides>(
    {},
  );
  const [settingsNav, setSettingsNav] = useState<{
    focus: SettingsGroupId | null;
    token: number;
  }>({ focus: "us", token: 0 });
  const narrow = useNarrow();
  const openSettings = (focus: SettingsGroupId | null) => {
    setSettingsNav((current) => ({ focus, token: current.token + 1 }));
    setTagLabelOverrides(readTagLabelOverrides());
    setPrefsOpen(true);
  };
  const [phoneTab, setPhoneTab] = useState<"now" | "week" | "ledger" | "tools">("now");
  const [desktopPane, setDesktopPane] = useState<"week" | "ledger">("week");
  const [activitySeen, setActivitySeen] = useState(0);
  const [toolsRoute, setToolsRoute] = useState<ToolsRoute>({ name: "hub" });
  const [memoryDate, setMemoryDate] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportWeekId, setReportWeekId] = useState<string | null>(null);
  const [reportListOpen, setReportListOpen] = useState(false);
  const [reportRows, setReportRows] = useState<WeeklyReportRow[]>([]);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportStory, setReportStory] = useState<WeeklyStory | null>(null);
  const [reportCast, setReportCast] = useState<WeeklyReportCast | null>(null);
  const [reportPhotos, setReportPhotos] = useState<ResolvedWeekPhoto[]>([]);
  const openReport = async (weekId: string) => {
    unlockWeeklyReportAudio();
    const current = useConfigStore.getState().config;
    if (!isPaired(current.couple)) return;
    const result = await loadWeeklyReportStory({
      inviteCode: current.couple.inviteCode || "",
      weekId,
      baseUrl: current.syncRelayUrl,
    });
    if (!result.ok) {
      setReportError(result.message);
      setReportOpen(false);
      setReportListOpen(true);
      return;
    }
    let photos: ResolvedWeekPhoto[] = [];
    try {
      photos = await loadWeekReviewPhotos({
        span: result.story.span,
        memories: current.dayMemories ?? [],
        deletedDayMemories: current.deletedDayMemories ?? {},
        inviteCode: current.couple.inviteCode || "",
        baseUrl: current.syncRelayUrl,
      });
    } catch {
      photos = [];
    }
    setReportPhotos(photos);
    setReportStory(result.story);
    setReportCast(result.cast);
    setReportWeekId(weekId);
    setReportError(null);
    setReportOpen(true);
    writeWeeklyReportState({
      ...readWeeklyReportState(),
      lastViewedWeekId: weekId,
    });
  };
  useEffect(() => {
    if (!reportListOpen) return;
    const current = useConfigStore.getState().config;
    if (!isPaired(current.couple)) return;
    let dead = false;
    void loadWeeklyReportList({
      inviteCode: current.couple.inviteCode || "",
      now: new Date(),
      baseUrl: current.syncRelayUrl,
    }).then((result) => {
      if (dead) return;
      if (result.ok) {
        setReportRows(result.rows);
        setReportError(null);
      } else {
        setReportRows([]);
        setReportError(result.message);
      }
    });
    return () => {
      dead = true;
    };
  }, [reportListOpen]);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsVisible = narrow ? phoneTab === "tools" : toolsOpen;
  const listVisible = toolsVisible && toolsRoute.name === "list";
  const ledgerVisible =
    !toolsVisible && (narrow ? phoneTab === "ledger" : desktopPane === "ledger");
  const weekVisible =
    !toolsVisible && (narrow ? phoneTab === "week" : desktopPane === "week");
  const unread = useMemo(() => {
    if (ledgerVisible) return 0;
    return unreadActivityCount(
      config.activity,
      config.couple.memberId,
      activityReadCursor(),
    );
  }, [ledgerVisible, config.activity, config.couple.memberId, activitySeen]);
  useEffect(() => {
    if (!ledgerVisible) return;
    markActivityRead(newestActivityAt(config.activity));
    setActivitySeen((count) => count + 1);
  }, [ledgerVisible, config.activity]);
  const openActivityTarget = (target: ActivityTarget) => {
    if (target.kind === "item") {
      const found = config.items.find((item) => item.id === target.id);
      if (found) openEdit(found);
      return;
    }
    if (target.kind === "day") {
      setMemoryDate(target.date);
      return;
    }
    if (target.kind === "anniversary") {
      setToolsRoute({ name: "anniversary", id: target.id });
      if (narrow) setPhoneTab("tools");
      else setToolsOpen(true);
      return;
    }
    const found = config.items.find((item) => item.id === target.id);
    if (found) openCountdown(found);
  };
  const openCountdown = (item: ScheduleItem) => {
    setToolsRoute({ name: "countdown", id: item.id });
    if (narrow) setPhoneTab("tools");
    else setToolsOpen(true);
  };
  const [listFilters, setListFilters] =
    useState<ListFilters>(DEFAULT_LIST_FILTERS);
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const [replayOpen, setReplayOpen] = useState(false);
  const canReplay = narrow && hasDayReplayBridge();

  useEffect(() => {
    const openNow = () => setPhoneTab("now");
    const openMark = (kind: string, id: string) => {
      const target = markToolsTarget(kind, id);
      if (!target) return;
      setToolsRoute(target);
      setPhoneTab("tools");
      setToolsOpen(true);
    };
    window.__scheduleOpenNow = openNow;
    window.__scheduleOpenMark = openMark;
    if (window.SmWidget?.consumeOpenNow?.()) openNow();
    const pending = window.SmWidget?.consumeOpenMark?.() ?? "";
    if (pending) {
      const cut = pending.indexOf("\t");
      if (cut > 0) openMark(pending.slice(0, cut), pending.slice(cut + 1));
    }
    return () => {
      if (window.__scheduleOpenNow === openNow) {
        window.__scheduleOpenNow = undefined;
      }
      if (window.__scheduleOpenMark === openMark) {
        window.__scheduleOpenMark = undefined;
      }
    };
  }, []);

  useEffect(() => {
    void init();
  }, [init]);

  const alertStatus =
    !!status &&
    (status.startsWith("导入失败") || status.startsWith("配置加载"));

  useEffect(() => {
    if (!narrow || !status || alertStatus) return;
    const id = window.setTimeout(() => setStatus(null), 2600);
    return () => window.clearTimeout(id);
  }, [narrow, status, alertStatus]);

  const [holidayTick, setHolidayTick] = useState(0);
  useEffect(() => onHolidayData(() => setHolidayTick((n) => n + 1)), []);

  // 首屏先画出来再拉节假日。提醒和同步要等磁盘读完，避免拿缓存去改房间。
  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    const start = () => {
      if (!cancelled) void ensureHolidayData();
    };
    const ric =
      "requestIdleCallback" in window ? window.requestIdleCallback : null;
    const handle = ric
      ? ric(start, { timeout: 700 })
      : window.setTimeout(start, 350);
    return () => {
      cancelled = true;
      if (ric) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, [hydrated]);

  useEffect(() => {
    if (!diskSettled) return;
    const stops: Array<() => void> = [];
    let cancelled = false;
    const start = () => {
      if (cancelled) return;
      stops.push(startReminderLoop(() => useConfigStore.getState().config));
      stops.push(startWeeklyReportLoop(() => useConfigStore.getState().config));
      stops.push(startCoupleSyncLoop(() => useConfigStore.getState().config));
    };
    const ric =
      "requestIdleCallback" in window ? window.requestIdleCallback : null;
    const handle = ric
      ? ric(start, { timeout: 700 })
      : window.setTimeout(start, 350);
    return () => {
      cancelled = true;
      if (ric) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
      for (const stop of stops) stop();
    };
  }, [diskSettled]);

  useEffect(() => {
    if (!diskSettled) return;
    let stop = () => {};
    let dead = false;
    const open = (weekId: string) => {
      if (dead) return;
      void openReport(weekId);
    };
    void listenForWeeklyReportOpen(open).then((unlisten) => {
      if (dead) unlisten();
      else stop = unlisten;
    });
    const pending = takeWeeklyReportOpenRequest();
    if (pending) open(pending);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== WEEKLY_REPORT_OPEN_KEY) return;
      const weekId = takeWeeklyReportOpenRequest();
      if (weekId) open(weekId);
    };
    window.addEventListener("storage", onStorage);
    return () => {
      dead = true;
      stop();
      window.removeEventListener("storage", onStorage);
    };
  }, [diskSettled]);

  useEffect(() => {
    if (!diskSettled) return;
    void syncAutostart(config.autostart);
  }, [diskSettled, config.autostart]);

  useEffect(() => {
    if (!hydrated || loading) return;
    markBootReady();
  }, [hydrated, loading]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void subscribeConfigDisk((next) => {
      void setConfig(next, false);
    }).then((fn) => {
      if (!active) {
        fn();
        return;
      }
      unlisten = fn;
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [setConfig]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void subscribeConfigChanges((next) => {
      void setConfig(next, false);
    }).then((fn) => {
      if (!active) {
        fn();
        return;
      }
      unlisten = fn;
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [setConfig]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void subscribeWidgetVisibility((visible) => {
      const current = useConfigStore.getState().config.widgetVisible;
      if (current === visible) return;
      void setWidgetVisibleFlag(visible);
    }).then((fn) => {
      if (!active) {
        fn();
        return;
      }
      unlisten = fn;
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [setWidgetVisibleFlag]);

  useEffect(() => {
    if (!hydrated || !diskSettled) return;
    let cancelled = false;
    const sync = () => {
      const current = useConfigStore.getState().config.widgetVisible;
      void syncWidgetPresentedFlag(current, async (visible) => {
        if (cancelled) return;
        await setWidgetVisibleFlag(visible);
      });
    };
    sync();
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const win = getCurrentWindow();
        if (win.label !== "settings") return;
        unlisten = await win.onFocusChanged(({ payload: focused }) => {
          if (focused) sync();
        });
      } catch {
        // 浏览器预览没有原生窗口
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [hydrated, diskSettled, setWidgetVisibleFlag]);

  const todayLabel = useMemo(
    () => getTodayLabel(new Date(), config.dayOverrides),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config.dayOverrides, holidayTick],
  );
  const sortedItems = useMemo(
    () =>
      [...config.items].sort((a, b) =>
        a.start === b.start
          ? a.title.localeCompare(b.title, "zh-CN")
          : a.start.localeCompare(b.start),
      ),
    [config.items],
  );
  const listItems = useMemo(
    () => queryListItems(config.items, listFilters),
    [config.items, listFilters],
  );
  const listShowingFilters =
    listFilters.tag !== "all" ||
    listFilters.owner !== "all" ||
    listFilters.recurrence !== "all";

  const openCreate = () => {
    setDraft(emptyDraft());
    setOccurrenceDate(null);
    setFormError(null);
    setEditorOpen(true);
  };

  const openCreateAt = (
    weekday: number,
    dateKey: string,
    start: string,
    end: string,
  ) => {
    setDraft({
      ...emptyDraft(),
      start,
      end,
      weekdays: [weekday],
      date: dateKey,
      endDate: dateKey,
      recurrence: "weekly",
      tag: "work",
    });
    setOccurrenceDate(dateKey);
    setFormError(null);
    setEditorOpen(true);
  };

  const openEdit = (item: ScheduleItem, dateKey?: string) => {
    setDraft(itemToDraft(item));
    setOccurrenceDate(
      (item.recurrence ?? "weekly") === "weekly" ? (dateKey ?? null) : null,
    );
    setFormError(null);
    setEditorOpen(true);
  };

  const toggleWeekday = (day: number) => {
    setDraft((prev) => {
      const has = prev.weekdays.includes(day);
      const weekdays = has
        ? prev.weekdays.filter((d) => d !== day)
        : [...prev.weekdays, day].sort((a, b) => a - b);
      return { ...prev, weekdays };
    });
  };

  const saveDraft = async () => {
    setFormError(null);
    const structuredWork =
      draft.tag === "work" && draft.workKind !== "other";
    const courseSwap =
      draft.tag === "work" &&
      draft.workKind === "class" &&
      draft.isCourseSwap;
    const backfill = draft.tag === "call" && draft.callEntry === "backfill";
    const described = backfill
      ? describeCallBackfill({
          backfillEnd: draft.backfillEnd,
          preset: draft.backfillPreset,
          custom: draft.backfillCustom,
        })
      : null;
    if (described && described.state !== "ready") {
      setFormError(described.message);
      return;
    }
    const recurrence = courseSwap || backfill ? "once" : draft.recurrence;
    let start = draft.start;
    let end = draft.end;
    let date = draft.date;
    let endDate: string | undefined;
    let durationMinutes: number | undefined;
    if (described?.state === "ready") {
      start = described.resolved.start;
      end = described.resolved.end;
      date = described.resolved.date;
      durationMinutes = described.resolved.durationMinutes;
    } else if (recurrence === "once") {
      const span = resolveOnceSpan({
        date: draft.date,
        start: draft.start,
        endDate: draft.endDate || draft.date,
        end: draft.end,
      });
      if (!span.ok) {
        setFormError(span.message);
        return;
      }
      start = span.start;
      end = span.end;
      date = span.date;
      endDate = span.endDate;
      durationMinutes = span.durationMinutes;
    } else if (start === end) {
      setFormError("结束时间不能与开始时间相同");
      return;
    }
    const title =
      described?.state === "ready"
        ? callBackfillTitle(draft.callChannel || DEFAULT_CALL_CHANNEL)
        : draft.title;
    if (structuredWork) {
      const required = workKindRequiredField(draft.workKind);
      if (required === "primary" && !draft.workPrimary.trim()) {
        setFormError(`请填写${WORK_KIND_META[draft.workKind].primaryLabel}`);
        return;
      }
      if (required === "secondary" && !draft.workSecondary.trim()) {
        setFormError(`请填写${WORK_KIND_META[draft.workKind].secondaryLabel}`);
        return;
      }
    } else if (!title.trim()) {
      setFormError("请填写标题");
      return;
    }
    if (recurrence === "weekly" && draft.weekdays.length === 0) {
      setFormError("请至少选择一个星期几");
      return;
    }
    if (recurrence === "once" && !date) {
      setFormError("请选择日期");
      return;
    }
    if (
      recurrence === "weekly" &&
      draft.activeFrom &&
      draft.activeUntil &&
      draft.activeUntil < draft.activeFrom
    ) {
      setFormError("失效日不能早于生效日");
      return;
    }
    const nodes = normalizeCoexistenceNodes(draft.coexistenceNodes);
    if (nodes && recurrence !== "once") {
      setFormError("节点只记在仅一次");
      return;
    }
    if (nodes) {
      const assessed = assessNodes(
        { date, start, end, ...(endDate ? { endDate } : {}) },
        nodes,
      );
      if (!assessed.ok) {
        setFormError(assessed.message ?? "分割点不在这段时间里");
        return;
      }
    }
    setBusy(true);
    try {
      const existing = draft.id
        ? config.items.find((it) => it.id === draft.id)
        : undefined;
      const workTitle = structuredWork
        ? draft.workPrimary.trim() ||
          draft.workSecondary.trim() ||
          title.trim()
        : title.trim();
      await upsertItem({
        id: draft.id,
        start,
        end,
        title: workTitle,
        note: draft.note,
        weekdays: recurrence === "weekly" ? draft.weekdays : [],
        enabled: draft.enabled,
        recurrence,
        date: recurrence === "once" ? date : undefined,
        endDate: recurrence === "once" ? endDate : undefined,
        tag: draft.tag,
        owner: config.soloMode ? "self" : draft.owner,
        activeFrom:
          recurrence === "weekly" && draft.activeFrom
            ? draft.activeFrom
            : undefined,
        activeUntil:
          recurrence === "weekly" && draft.activeUntil
            ? draft.activeUntil
            : undefined,
        skippedDates:
          recurrence === "weekly" && existing
            ? itemSkippedDates(existing)
            : [],
        origin: draft.tag === "commute" ? draft.origin : undefined,
        destination: draft.tag === "commute" ? draft.destination : undefined,
        callChannel:
          draft.tag === "call"
            ? draft.callChannel || DEFAULT_CALL_CHANNEL
            : undefined,
        gamePlatform:
          draft.tag === "game" && draft.gamePlatform
            ? draft.gamePlatform
            : undefined,
        workKind: draft.tag === "work" ? draft.workKind : undefined,
        workPrimary:
          draft.tag === "work" && draft.workKind !== "other"
            ? draft.workPrimary
            : undefined,
        workSecondary:
          draft.tag === "work" && draft.workKind !== "other"
            ? draft.workSecondary
            : undefined,
        isCourseSwap: courseSwap || undefined,
        durationMinutes,
        ...(nodes ? { coexistenceNodes: nodes } : {}),
      });
      setEditorOpen(false);
      setOccurrenceDate(null);
      setStatus(draft.id ? "已更新日程" : "已添加日程");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runHeld = async (
    action: "import" | "export" | "join" | "device",
    task: () => Promise<void>,
  ) => {
    if (holdRef.current) return;
    holdRef.current = true;
    setHold(action);
    setBusy(true);
    try {
      await task();
    } finally {
      holdRef.current = false;
      setHold(null);
      setBusy(false);
    }
  };

  const handleImport = () => {
    void runHeld("import", async () => {
      setStatus(null);
      try {
        const ok = await importConfig();
        if (ok) {
          setPrefsOpen(false);
          setStatus("配置已导入并替换");
          if (useConfigStore.getState().config.widgetVisible) {
            await setWidgetVisible(true);
          }
        }
      } catch (err) {
        setPrefsOpen(false);
        setStatus(
          `导入失败：${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });
  };

  const handleExport = () => {
    void runHeld("export", async () => {
      try {
        await exportConfig();
        setStatus("配置已导出");
      } catch (err) {
        setStatus(err instanceof Error ? err.message : String(err));
      }
    });
  };

  const handleToggleWidget = async (visible: boolean) => {
    setBusy(true);
    try {
      // 先改原生窗；成功后再写配置。托盘路径靠 widget-visibility-changed 回写按钮。
      await setWidgetVisible(visible);
      await setWidgetVisibleFlag(visible);
      setStatus(visible ? "已打开悬浮窗" : "已关闭悬浮窗");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!hydrated || loading) {
    return <BootScreen />;
  }


  return (
    <div className={cn("flex h-full min-h-full flex-col", narrow && "phone-shell")}>
      {narrow ? (
        <header className={cn("phone-top", phoneTab === "tools" && "phone-top-stack")}>
          <h1>{APP_DISPLAY_NAME}</h1>
          {phoneTab === "tools" ? null : (
          <p>
            {phoneTab === "now"
              ? config.soloMode
                ? "一个人"
                : `${config.couple.selfName} · ${partnerFacingName(config.couple)}`
              : phoneTab === "ledger"
                ? "最近的改动"
                : `共 ${sortedItems.length} 条`}
          </p>
          )}
        </header>
      ) : null}
      {!narrow ? (
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-[var(--color-line)] px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="kicker">双人日程</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="font-display text-[2rem] font-medium leading-none tracking-tight text-[var(--color-ink)]">
              {APP_DISPLAY_NAME}
            </h1>
            <p className="text-sm text-[var(--color-ink-muted)]">
              共 {sortedItems.length} 条
              {todayLabel.kind !== "none" ? ` · ${todayLabel.name}` : ""}
            </p>
          </div>
          {!config.soloMode ? (
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[var(--color-ink-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: config.couple.selfColor }}
                />
                {config.couple.selfName}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: config.couple.partnerColor }}
                />
                {partnerFacingName(config.couple)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: "#f3a6a0" }}
                />
                共同
              </span>
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-[var(--color-line)] bg-[color-mix(in_oklab,var(--color-surface)_80%,white)] p-1">
            <button
              type="button"
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs tracking-wide",
                desktopPane === "week" && !toolsOpen
                  ? "bg-[var(--color-ink)] text-[var(--color-surface)]"
                  : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]",
              )}
              onClick={() => {
                setToolsOpen(false);
                setDesktopPane("week");
              }}
            >
              <CalendarRange className="h-3.5 w-3.5" />
              周视图
            </button>
            <button
              type="button"
              aria-label="记录册"
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs tracking-wide",
                desktopPane === "ledger" && !toolsOpen
                  ? "bg-[var(--color-ink)] text-[var(--color-surface)]"
                  : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]",
              )}
              onClick={() => {
                setToolsOpen(false);
                setDesktopPane("ledger");
              }}
            >
              <BookOpen className="h-3.5 w-3.5" />
              记录册
              {unread > 0 ? (
                <span aria-hidden className="tabular">
                  {unread}
                </span>
              ) : null}
            </button>
          </div>
          {dayMemorySyncError ? (
            <p role="status" className="max-w-72 text-left text-xs leading-snug text-red-700">
              {dayMemorySyncError}
            </p>
          ) : null}
          {activitySyncWarning ? (
            <p role="status" className="max-w-72 text-left text-xs leading-snug text-red-700">
              {activitySyncWarning}
            </p>
          ) : null}
          {syncHint ? (
            <p role="status" className="text-xs text-[var(--color-ink-muted)]">
              同步中…
            </p>
          ) : null}
          {syncStatus?.startsWith("同步失败") ? (
            <button
              type="button"
              role="status"
              className="max-w-72 whitespace-normal break-words text-left text-xs leading-snug text-red-700 underline-offset-2 hover:underline"
              onClick={() => openSettings("sync")}
            >
              {syncStatus}
            </button>
          ) : null}
          <CoexistenceBar />
          <Button
            type="button"
            variant={toolsOpen ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setToolsRoute({ name: "hub" });
              setToolsOpen((open) => !open);
            }}
          >
            <LayoutGrid className="h-4 w-4" />
            小工具
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openSettings(narrow ? null : "us")}
          >
            <Settings className="h-4 w-4" />
            设置
          </Button>
          <Button type="button" onClick={openCreate} disabled={busy}>
            <Plus className="h-4 w-4" />
            新建日程
          </Button>
        </div>
      </header>
      ) : null}

      {bootWarning ? (
        <div
          role="status"
          className="mx-4 mt-3 rounded-2xl border border-[color-mix(in_oklab,var(--color-warn)_35%,white)] bg-[color-mix(in_oklab,var(--color-warn)_8%,white)] px-4 py-3 text-sm text-[var(--color-warn)] sm:mx-6"
        >
          {bootWarning}
        </div>
      ) : null}

      {error ? (
        <div className="mx-4 mt-3 rounded-2xl border border-[color-mix(in_oklab,var(--color-danger)_35%,white)] bg-[color-mix(in_oklab,var(--color-danger)_8%,white)] px-4 py-3 text-sm text-[var(--color-danger)] sm:mx-6">
          配置加载失败：{error}。已使用空日程，请修复配置文件或重新导入。
        </div>
      ) : null}

      {status ? (
        <div
          role={alertStatus ? "alert" : "status"}
          className={cn(
            "mx-4 mt-3 rounded-2xl border px-4 py-2.5 text-sm sm:mx-6",
            narrow && !alertStatus && "phone-toast",
            alertStatus
              ? "border-[color-mix(in_oklab,var(--color-danger)_35%,white)] bg-[color-mix(in_oklab,var(--color-danger)_8%,white)] text-[var(--color-danger)]"
              : "border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink)]",
          )}
        >
          {status}
        </div>
      ) : null}

      <section
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-3 px-4 py-4 sm:px-6",
          narrow &&
            "phone-main px-3 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-2",
          narrow && ledgerVisible && "phone-main-ledger",
        )}
      >
          {narrow && activitySyncWarning ? (
            <p role="status" className="px-1 text-xs leading-snug text-red-700">
              {activitySyncWarning}
            </p>
          ) : null}
          {narrow && phoneTab === "now" ? (
            <PhoneGlance
              couple={config.couple}
              soloMode={config.soloMode}
              showHolidays={config.showHolidays}
            />
          ) : null}

          {selectedIds.size > 0 && (listVisible || weekVisible) ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-full border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-1.5 text-sm shadow-[0_8px_24px_-18px_rgba(28,22,18,0.45)]">
              <span className="tabular px-1 text-xs tracking-wide text-[var(--color-ink-muted)]">
                已选 {selectedIds.size}
              </span>
              <Button
                type="button"
                size="sm"
                variant="danger"
                onClick={() => {
                  if (
                    window.confirm(
                      schedulesDeleteMessage(
                        selectedIds.size,
                        config.items.some(
                          (item) => selectedIds.has(item.id) && isCountdownItem(item),
                        ),
                      ),
                    )
                  ) {
                    void deleteItems([...selectedIds]).then(clearSelection);
                  }
                }}
              >
                删除
              </Button>
              <select
                className="h-8 rounded-full border border-[var(--color-line)] bg-[var(--color-bg)] px-3 text-xs"
                aria-label="改标签"
                defaultValue=""
                onChange={(e) => {
                  const tag = e.target.value as ScheduleTag;
                  if (!tag) return;
                  void patchItems([...selectedIds], { tag }).then(clearSelection);
                  e.target.value = "";
                }}
              >
                <option value="" disabled>
                  改标签
                </option>
                {SCHEDULE_TAG_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {formatTagLabel(o.id, tagLabelOverrides)}
                  </option>
                ))}
              </select>
              <select
                className="h-8 rounded-full border border-[var(--color-line)] bg-[var(--color-bg)] px-3 text-xs"
                aria-label="改归属"
                defaultValue=""
                onChange={(e) => {
                  const owner = e.target.value as ItemOwner;
                  if (!owner) return;
                  void patchItems([...selectedIds], { owner }).then(
                    clearSelection,
                  );
                  e.target.value = "";
                }}
              >
                <option value="" disabled>
                  改归属
                </option>
                <option value="self">自己</option>
                <option value="partner">对方</option>
                <option value="shared">共同</option>
              </select>
              <Button type="button" size="sm" variant="ghost" onClick={clearSelection}>
                取消选择
              </Button>
            </div>
          ) : null}

          {toolsVisible && !listVisible ? (
            <ToolsPages
              route={toolsRoute}
              onRoute={setToolsRoute}
              anniversaries={config.anniversaries}
              items={config.items}
              onSaveAnniversary={(item) => void upsertAnniversary(item)}
              onDeleteAnniversary={(id) => void deleteAnniversary(id)}
              onSetCountdown={(id, on) => void setItemCountdown(id, on)}
              dayOverrides={config.dayOverrides}
              config={config}
              onOpenDay={(dateKey) => setMemoryDate(dateKey)}
              onOpenSettings={() => openSettings(narrow ? null : "us")}
            />
          ) : ledgerVisible ? (
            <ActivityLedger
              events={config.activity}
              selfMemberId={config.couple.memberId}
              items={config.items}
              anniversaries={config.anniversaries}
              dayMemories={config.dayMemories}
              onOpen={openActivityTarget}
              onOpenWeekly={
                isPaired(config.couple)
                  ? () => {
                      setReportError(null);
                      setReportListOpen(true);
                    }
                  : undefined
              }
            />
          ) : weekVisible ? (
            <>
            {narrow && dayMemorySyncError ? (
              <p role="status" className="px-1 pb-2 text-xs leading-snug text-red-700">
                {dayMemorySyncError}
              </p>
            ) : null}
            <WeekGrid
              layout={narrow ? "day" : "board"}
              items={config.items}
              couple={config.couple}
              showHolidays={config.showHolidays}
              dayOverrides={config.dayOverrides}
              gridStartHour={config.gridStartHour}
              gridEndHour={config.gridEndHour}
              selectedIds={selectedIds}
              onToggleSelect={toggleSelect}
              onCreateAt={openCreateAt}
              onEditItem={openEdit}
              onSkipOccurrence={(item, dateKey) => {
                void skipOccurrence(item.id, dateKey).then(() => {
                  setStatus(`已取消「${item.title}」该次`);
                });
              }}
              onOpenCountdown={openCountdown}
              onDeleteItem={(item) => {
                if (!window.confirm(scheduleDeleteMessage(item.title, isCountdownItem(item)))) return;
                void deleteItem(item.id).then(() => {
                  setSelectedIds((prev) => {
                    if (!prev.has(item.id)) return prev;
                    const next = new Set(prev);
                    next.delete(item.id);
                    return next;
                  });
                  if (draft.id === item.id) {
                    setEditorOpen(false);
                    setOccurrenceDate(null);
                  }
                });
              }}
              onSetDayOverride={(dateKey, value) =>
                void setDayOverride(dateKey, value)
              }
              dayMemories={config.dayMemories}
              anniversaries={config.anniversaries}
              onOpenDay={(dateKey) => setMemoryDate(dateKey)}
            />
            </>
          ) : !listVisible ? null : sortedItems.length === 0 ? (
            <div className={cn("flex flex-1 flex-col items-center justify-center rounded-3xl border border-dashed border-[var(--color-line)] px-6 py-16 text-center", narrow && "phone-list-empty")}>
              <button
                type="button"
                className="mb-6 inline-flex items-center gap-1 self-start font-display text-2xl text-[var(--color-ink)]"
                onClick={() => setToolsRoute({ name: "hub" })}
              >
                <ChevronLeft className="h-6 w-6" />
                列表
              </button>
              <p className="font-display text-2xl text-[var(--color-ink)]">
                还没有安排
              </p>
              {narrow ? (
                <Button type="button" className="mt-5" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  写下第一条
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <button
                type="button"
                className="inline-flex items-center gap-1 self-start font-display text-[1.7rem] leading-none text-[var(--color-ink)]"
                onClick={() => setToolsRoute({ name: "hub" })}
              >
                <ChevronLeft className="h-6 w-6" />
                列表
              </button>
              <div
                className={cn(
                  "flex shrink-0 flex-wrap items-end gap-2 border-b border-[var(--color-line)] pb-3",
                  narrow && "phone-list-filters px-0.5",
                )}
              >
                <label className="space-y-1 text-xs text-[var(--color-ink-muted)]">
                  <span>标签</span>
                  <select
                    className="block h-9 min-w-[6.5rem] rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] px-2 text-sm text-[var(--color-ink)]"
                    aria-label="按标签筛选"
                    value={listFilters.tag}
                    onChange={(e) =>
                      setListFilters((prev) => ({
                        ...prev,
                        tag: e.target.value as ListFilters["tag"],
                      }))
                    }
                  >
                    <option value="all">全部</option>
                    {SCHEDULE_TAG_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {formatTagLabel(opt.id)}
                      </option>
                    ))}
                  </select>
                </label>
                {!config.soloMode ? (
                  <label className="space-y-1 text-xs text-[var(--color-ink-muted)]">
                    <span>归属</span>
                    <select
                      className="block h-9 min-w-[5.5rem] rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] px-2 text-sm text-[var(--color-ink)]"
                      aria-label="按归属筛选"
                      value={listFilters.owner}
                      onChange={(e) =>
                        setListFilters((prev) => ({
                          ...prev,
                          owner: e.target.value as ListFilters["owner"],
                        }))
                      }
                    >
                      <option value="all">全部</option>
                      <option value="self">{config.couple.selfName}</option>
                      <option value="partner">
                        {partnerFacingName(config.couple)}
                      </option>
                      <option value="shared">共同</option>
                    </select>
                  </label>
                ) : null}
                <label className="space-y-1 text-xs text-[var(--color-ink-muted)]">
                  <span>重复</span>
                  <select
                    className="block h-9 min-w-[6.5rem] rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] px-2 text-sm text-[var(--color-ink)]"
                    aria-label="按仅一次或重复筛选"
                    value={listFilters.recurrence}
                    onChange={(e) =>
                      setListFilters((prev) => ({
                        ...prev,
                        recurrence: e.target.value as ListFilters["recurrence"],
                      }))
                    }
                  >
                    <option value="all">全部</option>
                    <option value="once">仅一次</option>
                    <option value="weekly">会重复</option>
                  </select>
                </label>
                {listShowingFilters ? (
                  <button
                    type="button"
                    className="mb-0.5 text-xs text-[var(--color-ink-muted)] underline-offset-2 hover:underline"
                    onClick={() => setListFilters(DEFAULT_LIST_FILTERS)}
                  >
                    清除筛选
                  </button>
                ) : null}
                <p className="ml-auto self-center text-xs text-[var(--color-ink-muted)]">
                  {listShowingFilters
                    ? `${listItems.length} / ${sortedItems.length} 条`
                    : `${listItems.length} 条`}
                </p>
              </div>
              {listItems.length === 0 ? (
                <div className={cn("flex flex-1 flex-col items-center justify-center rounded-3xl border border-dashed border-[var(--color-line)] px-6 py-12 text-center", narrow && "phone-list-empty")}>
                  <p className="font-display text-xl text-[var(--color-ink)]">
                    没有符合的安排
                  </p>
                  <button
                    type="button"
                    className="mt-3 text-sm text-[var(--color-ink-muted)] underline-offset-2 hover:underline"
                    onClick={() => setListFilters(DEFAULT_LIST_FILTERS)}
                  >
                    清除筛选
                  </button>
                </div>
              ) : (
            <ul className={cn("min-h-0 flex-1 space-y-2 overflow-auto pr-1", narrow && "phone-list")}>
              {(() => {
                const pinned = listItems.filter((item) => isCountdownItem(item));
                const rest = listItems.filter((item) => !isCountdownItem(item));
                return [...pinned, ...rest];
              })().map((item, index, ordered) => {
                const pinnedCount = ordered.filter((entry) => isCountdownItem(entry)).length;
                const tag = item.tag ?? "work";
                const subline = formatItemSubline(item);
                const once = (item.recurrence ?? "weekly") === "once";
                const courseSwap = itemIsCourseSwap(item);
                const color = ownerColor(item, config.couple);
                return (
                  <Fragment key={item.id}>
                  {index === pinnedCount && pinnedCount > 0 ? (
                    <li className="countdown-divider">倒数日</li>
                  ) : null}
                  <li
                    title={itemHoverText(item)}
                    className={cn(
                      narrow && "phone-card phone-list-row",
                      "group relative flex flex-col gap-3 rounded-2xl border p-4 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-px hover:shadow-[0_14px_30px_-22px_rgba(28,22,18,0.55)] sm:flex-row sm:items-start sm:justify-between",
                      (once || courseSwap) && "border-dashed border-[#d7b15a]",
                      selectedIds.has(item.id) &&
                        "ring-2 ring-[var(--color-ink)] ring-offset-2 ring-offset-[var(--color-bg)]",
                    )}
                    style={ownerRailStyle(color)}
                  >
                    <label className="absolute left-2 top-4 flex items-center">
                      <input
                        type="checkbox"
                        className={cn("h-3.5 w-3.5", narrow && "h-6 w-6")}
                        checked={selectedIds.has(item.id)}
                        onChange={() => toggleSelect(item.id)}
                      />
                    </label>
                    <div className="min-w-0 space-y-1 pl-7">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular font-mono text-sm tracking-tight text-[var(--color-ink)]">
                          {formatItemSpan(item)}
                        </span>
                        <span
                          className="inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium tracking-wide"
                          style={ownerChipStyle(color)}
                        >
                          {ownerLabel(item, config.couple)}
                        </span>
                        <span className={scheduleChipClass(tag)}>
                          {formatTagLabel(tag)}
                        </span>
                        {courseSwap ? (
                          <span className="rounded-full border border-[#e4c98a] bg-[#fbf6ea] px-2 py-0.5 text-[10px] text-[#7a5a22]">
                            换课
                          </span>
                        ) : once ? (
                          <span className="rounded-full border border-[#e4c98a] bg-[#fbf6ea] px-2 py-0.5 text-[10px] text-[#7a5a22]">
                            仅一次
                          </span>
                        ) : null}
                        {!item.enabled ? (
                          <span className="text-xs opacity-60">已停用</span>
                        ) : null}
                        {isCountdownItem(item) ? (
                          <button
                            type="button"
                            className="countdown-ing"
                            onClick={() => openCountdown(item)}
                          >
                            倒数ing
                          </button>
                        ) : null}
                      </div>
                      <p
                        className={cn(
                          "font-display text-lg leading-snug",
                          narrow
                            ? "phone-list-title line-clamp-2 whitespace-normal break-words"
                            : "truncate",
                        )}
                      >
                        {itemDisplayTitle(item)}
                      </p>
                      {subline ? (
                        <p className="text-sm font-medium opacity-80">{subline}</p>
                      ) : null}
                      <p className="text-xs opacity-60">
                        {formatScheduleScope(item)}
                      </p>
                      {item.note?.trim() ? (
                        <p className="text-sm leading-snug text-[var(--color-ink-muted)]">
                          {item.note.trim()}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openEdit(item)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        编辑
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          if (window.confirm(scheduleDeleteMessage(item.title, isCountdownItem(item)))) {
                            void deleteItem(item.id);
                          }
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除
                      </Button>
                    </div>
                  </li>
                  </Fragment>
                );
              })}
            </ul>
              )}
            </div>
          )}
        </section>

      {narrow ? (
        <nav className="phone-dock" aria-label="主导航">
          <div className="phone-dock-inner">
            {(
              [
                ["now", "此刻", Sun],
                ["week", "周", CalendarRange],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-current={phoneTab === id ? "page" : undefined}
                className={cn("phone-tab", phoneTab === id && "phone-tab-on")}
                onClick={() => setPhoneTab(id)}
              >
                <Icon aria-hidden />
                {label}
              </button>
            ))}
            <button
              type="button"
              className="phone-create"
              onClick={() => setCreateSheetOpen(true)}
              disabled={busy}
            >
              <Plus aria-hidden />
              新建
            </button>
            <button
              type="button"
              aria-label="记录册"
              aria-current={phoneTab === "ledger" ? "page" : undefined}
              className={cn("phone-tab", phoneTab === "ledger" && "phone-tab-on")}
              onClick={() => setPhoneTab("ledger")}
            >
              <BookOpen aria-hidden />
              记录册
              {unread > 0 ? (
                <span aria-hidden className="phone-tab-count">
                  {unread}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              aria-current={phoneTab === "tools" ? "page" : undefined}
              className={cn("phone-tab", phoneTab === "tools" && "phone-tab-on")}
              onClick={() => {
                setToolsRoute({ name: "hub" });
                setPhoneTab("tools");
              }}
            >
              <LayoutGrid aria-hidden />
              小工具
            </button>
          </div>
        </nav>
      ) : null}

      <SettingsDialog
        open={prefsOpen}
        onOpenChange={(open) => {
          setPrefsOpen(open);
          if (open) setTagLabelOverrides(readTagLabelOverrides());
        }}
        narrow={narrow}
        focus={settingsNav.focus}
        navToken={settingsNav.token}
        config={config}
        busy={busy}
        syncHint={syncHint}
        hold={hold}
        joinCode={joinCode}
        onJoinCode={setJoinCode}
        deviceJoinCode={deviceJoinCode}
        onDeviceJoinCode={setDeviceJoinCode}
        deviceSyncCode={deviceSyncCode}
        syncStatus={syncStatus}
        todayLabel={todayLabel}
        tagLabelOverrides={tagLabelOverrides}
        onTagLabel={(id, next) => {
          setTagLabelOverrides((prev) => ({ ...prev, [id]: next }));
          setTagLabelOverride(id, next);
        }}
        onSoloMode={(value) => void setSoloMode(value)}
        onSyncNow={() => void syncNow()}
        onCouple={(patch) => void setCoupleIdentity(patch)}
        onRelay={(url) => void setSyncRelayUrl(url)}
        onUnpair={() => void unpair()}
        onCreateInvite={() => {
          void (async () => {
            setBusy(true);
            try {
              await createInvite();
            } catch (err) {
              setStatus(err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(false);
            }
          })();
        }}
        onJoin={() => {
          void runHeld("join", async () => {
            try {
              await joinWithCode(joinCode);
              setJoinCode("");
              setStatus("已加入对方房间");
            } catch (err) {
              setStatus(err instanceof Error ? err.message : String(err));
            }
          });
        }}
        onCopyDeviceCode={() => {
          void (async () => {
            setBusy(true);
            try {
              const code = await ensureDeviceSyncCode();
              setDeviceSyncCode(code);
              try {
                await navigator.clipboard.writeText(code);
                setStatus("设备同步码已复制");
              } catch {
                setStatus("已生成设备同步码");
              }
            } catch (err) {
              setStatus(err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(false);
            }
          })();
        }}
        onStopSync={() => {
          void stopRoomSync().then(() => {
            setDeviceSyncCode(null);
          });
        }}
        onJoinDevice={() => {
          void runHeld("device", async () => {
            try {
              await joinWithDeviceCode(deviceJoinCode);
              setDeviceJoinCode("");
              setStatus("已接入多端同步");
            } catch (err) {
              setStatus(err instanceof Error ? err.message : String(err));
            }
          });
        }}
        onHolidays={(value) => void setShowHolidays(value)}
        onWidgetMode={(mode) => void setWidgetMode(mode)}
        onAutostart={(value) => void setAutostart(value)}
        onReminders={(value) => void setRemindersEnabled(value)}
        onReminderMinutes={(minutes) => void setReminderMinutesBefore(minutes)}
        onOpacity={(value) => void setWidgetOpacity(value)}
        onGridHours={(start, end) => void setGridHours(start, end)}
        onToggleWidget={() => void handleToggleWidget(!config.widgetVisible)}
        onExport={() => void handleExport()}
        onImport={() => void handleImport()}
        onOpenBlocklist={() => setBlocklistOpen(true)}
      />
      <AppBlocklistPage
        open={blocklistOpen}
        onOpenChange={setBlocklistOpen}
      />

      <CreateActionSheet
        open={createSheetOpen}
        onOpenChange={setCreateSheetOpen}
        onCreate={openCreate}
        onDay={() => setMemoryDate(formatDateKey())}
        onReplay={
          canReplay
            ? () => {
                setReplayOpen(true);
              }
            : undefined
        }
      />
      <DayReplayEntry
        open={replayOpen}
        onOpenChange={setReplayOpen}
        trigger={null}
        scheduleItems={config.items}
        couple={config.couple}
        onCommit={async (drafts) => {
          for (const draft of drafts) await upsertItem(draft);
          setStatus(`已记下 ${drafts.length} 条`);
        }}
      />

      <Dialog
        open={editorOpen}
        onOpenChange={(open) => {
          setEditorOpen(open);
          if (!open) setOccurrenceDate(null);
        }}
        panel
        className={cn("owner-theme", narrow && "phone-sheet")}
        style={ownerThemeStyle(
          config.soloMode ? "self" : draft.owner,
          config.couple,
        )}
        eyebrow="安排"
        title={draft.id ? "编辑日程" : "新建日程"}
        footer={
          <>
            <div className="mr-auto flex flex-wrap gap-2">
            {draft.id &&
            draft.recurrence === "weekly" &&
            !draft.isCourseSwap &&
            occurrenceDate ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  void (async () => {
                    setBusy(true);
                    try {
                      await skipOccurrence(draft.id!, occurrenceDate);
                      setEditorOpen(false);
                      setOccurrenceDate(null);
                      setStatus("已取消本次");
                    } catch (err) {
                      setFormError(
                        err instanceof Error ? err.message : String(err),
                      );
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              >
                取消本次
              </Button>
            ) : null}
            {draft.id ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  const on = !config.items.some(
                    (item) => item.id === draft.id && isCountdownItem(item),
                  );
                  void setItemCountdown(draft.id!, on);
                }}
              >
                {config.items.some((item) => item.id === draft.id && isCountdownItem(item))
                  ? "取消倒数日"
                  : "设为倒数日"}
              </Button>
            ) : null}
            {draft.id &&
            config.items.some((item) => item.id === draft.id && isCountdownItem(item)) ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const current = config.items.find((item) => item.id === draft.id);
                  if (!current) return;
                  setEditorOpen(false);
                  setOccurrenceDate(null);
                  openCountdown(current);
                }}
              >
                看倒数
              </Button>
            ) : null}
            {memoryDateForSchedule(
              {
                recurrence: draft.recurrence,
                date: draft.date,
                weekdays: draft.weekdays,
              },
              draft.recurrence === "weekly" ? occurrenceDate : null,
            ) ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const date = memoryDateForSchedule(
                    {
                      recurrence: draft.recurrence,
                      date: draft.date,
                      weekdays: draft.weekdays,
                    },
                    draft.recurrence === "weekly" ? occurrenceDate : null,
                  );
                  if (!date) return;
                  setMemoryDate(date);
                }}
              >
                给这一天添加照片
              </Button>
            ) : null}
            {draft.id ? (
              <Button
                type="button"
                variant="danger"
                disabled={busy}
                onClick={() => {
                  const title = draft.title.trim() || "此日程";
                  const countdown = config.items.some(
                    (item) => item.id === draft.id && isCountdownItem(item),
                  );
                  if (!window.confirm(scheduleDeleteMessage(title, countdown))) return;
                  void deleteItem(draft.id!).then(() => {
                    setEditorOpen(false);
                    setOccurrenceDate(null);
                    setSelectedIds((prev) => {
                      if (!draft.id || !prev.has(draft.id)) return prev;
                      const next = new Set(prev);
                      next.delete(draft.id);
                      return next;
                    });
                  });
                }}
              >
                删除
              </Button>
            ) : null}
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditorOpen(false);
                setOccurrenceDate(null);
              }}
            >
              关闭
            </Button>
            <Button
              type="button"
              className="owner-save"
              style={{
                backgroundColor: "var(--owner-theme)",
                color: "#fff",
                borderColor: "transparent",
              }}
              disabled={busy}
              onClick={() => void saveDraft()}
            >
              <Check className="h-4 w-4" aria-hidden />
              保存
            </Button>
          </>
        }
      >
        <Suspense fallback={<p className="editor-loading">正在打开…</p>}>
        <ScheduleEditor
            key={draft.id ?? "new"}
            draft={draft}
            setDraft={setDraft}
            soloMode={config.soloMode}
            couple={config.couple}
            items={config.items}
            heartBurst={heartBurst}
            onHeart={() => setHeartBurst((n) => n + 1)}
            formError={formError}
            onToggleWeekday={toggleWeekday}
            onUnskip={(id, date) => void unskipOccurrence(id, date)}
          />
        </Suspense>
      </Dialog>
      {reportListOpen ? (
        <WeeklyReportList
          rows={reportRows}
          selfColor={config.couple.selfColor}
          partnerColor={config.couple.partnerColor}
          error={reportError}
          layout={narrow ? "phone" : "desk"}
          onClose={() => setReportListOpen(false)}
          onOpenWeek={openReport}
        />
      ) : null}
      {reportOpen && reportStory && reportCast ? (
        <WeeklyReportStory
          key={reportWeekId ?? reportStory.span.id}
          story={reportStory}
          cast={reportCast}
          photos={reportPhotos}
          onClose={() => setReportOpen(false)}
        />
      ) : null}
      {memoryDate ? (
        <DayMemoryController
          dateKey={memoryDate}
          anniversaries={config.anniversaries}
          onClose={() => setMemoryDate(null)}
          onOpenDate={setMemoryDate}
          onSetDayOverride={(dateKey, value) => void setDayOverride(dateKey, value)}
        />
      ) : null}
    </div>
  );

}
