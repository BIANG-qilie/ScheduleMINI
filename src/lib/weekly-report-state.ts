/** 本周报告只记这三样。坏掉就当没记过，不动日程配置。 */
export type WeeklyReportState = {
  lastNotifiedWeekId: string;
  lastViewedWeekId: string;
  templateIds: Record<string, string>;
};

export const WEEKLY_REPORT_STATE_KEY = "xiaoricheng-weekly-report";
export const WEEKLY_REPORT_OPEN_KEY = "xiaoricheng-weekly-report-open";

export function emptyWeeklyReportState(): WeeklyReportState {
  return { lastNotifiedWeekId: "", lastViewedWeekId: "", templateIds: {} };
}

export function parseWeeklyReportState(raw: unknown): WeeklyReportState {
  if (!raw || typeof raw !== "object") return emptyWeeklyReportState();
  const value = raw as Partial<WeeklyReportState>;
  const templateIds: Record<string, string> = {};
  if (value.templateIds && typeof value.templateIds === "object") {
    for (const [key, id] of Object.entries(value.templateIds)) {
      if (typeof id === "string" && id) templateIds[key] = id;
    }
  }
  return {
    lastNotifiedWeekId:
      typeof value.lastNotifiedWeekId === "string" ? value.lastNotifiedWeekId : "",
    lastViewedWeekId:
      typeof value.lastViewedWeekId === "string" ? value.lastViewedWeekId : "",
    templateIds,
  };
}

function storage(): Storage | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage;
}

export function readWeeklyReportState(): WeeklyReportState {
  const store = storage();
  if (!store) return emptyWeeklyReportState();
  try {
    const raw = store.getItem(WEEKLY_REPORT_STATE_KEY);
    if (!raw) return emptyWeeklyReportState();
    return parseWeeklyReportState(JSON.parse(raw));
  } catch {
    return emptyWeeklyReportState();
  }
}

export function writeWeeklyReportState(state: WeeklyReportState) {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(WEEKLY_REPORT_STATE_KEY, JSON.stringify(state));
  } catch {
    /* 配额满了就少记一次轮换 */
  }
}

export function requestOpenWeeklyReport(weekId: string) {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(WEEKLY_REPORT_OPEN_KEY, weekId);
  } catch {
    /* ignore */
  }
}

export function takeWeeklyReportOpenRequest(): string | null {
  const store = storage();
  if (!store) return null;
  try {
    const weekId = store.getItem(WEEKLY_REPORT_OPEN_KEY);
    if (weekId) store.removeItem(WEEKLY_REPORT_OPEN_KEY);
    return weekId || null;
  } catch {
    return null;
  }
}
