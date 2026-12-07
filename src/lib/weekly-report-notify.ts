import type { PluginListener } from "@tauri-apps/api/core";
import type { AppConfig } from "@/lib/config";
import { isTauriRuntime } from "@/lib/utils";
import {
  buildWeeklyStory,
  notifyWeek,
  previewWeek,
  shouldNotifyWeek,
  toastCopy,
} from "@/lib/weekly-report";
import {
  readWeeklyReportState,
  requestOpenWeeklyReport,
  writeWeeklyReportState,
} from "@/lib/weekly-report-state";

const POLL_MS = 30_000;

async function sendToast(title: string, body: string) {
  const { isPermissionGranted, requestPermission, sendNotification } = await import(
    "@tauri-apps/plugin-notification"
  );
  let granted = await isPermissionGranted();
  if (!granted) {
    const permission = await requestPermission();
    granted = permission === "granted";
  }
  if (!granted) return false;
  sendNotification({ title, body });
  return true;
}

/** 周一 08:00 起，这一周只发一次。看过报告，或已经发过，就不再发。 */
export async function tickWeeklyReport(config: AppConfig, now = new Date()) {
  if (!isTauriRuntime()) return;
  const state = readWeeklyReportState();
  const week = shouldNotifyWeek(now, state);
  if (!week) return;
  const story = buildWeeklyStory(
    config.items,
    week,
    config.dayOverrides,
    state,
    config.gridStartHour,
  );
  const copy = toastCopy(story);
  writeWeeklyReportState({ ...readWeeklyReportState(), lastNotifiedWeekId: week.id });
  try {
    const sent = await sendToast(copy.title, copy.body);
    if (!sent) {
      const current = readWeeklyReportState();
      if (current.lastNotifiedWeekId === week.id) {
        writeWeeklyReportState({ ...current, lastNotifiedWeekId: "" });
      }
    }
  } catch {
    const current = readWeeklyReportState();
    if (current.lastNotifiedWeekId === week.id) {
      writeWeeklyReportState({ ...current, lastNotifiedWeekId: "" });
    }
  }
}

export function startWeeklyReportLoop(getConfig: () => AppConfig): () => void {
  if (!isTauriRuntime()) return () => undefined;
  const run = () => {
    void tickWeeklyReport(getConfig());
  };
  run();
  const id = window.setInterval(run, POLL_MS);
  return () => window.clearInterval(id);
}

export async function listenForWeeklyReportOpen(onOpen: (weekId: string) => void): Promise<() => void> {
  if (!isTauriRuntime()) return () => undefined;
  const { onAction } = await import("@tauri-apps/plugin-notification");
  const listener: PluginListener = await onAction(() => {
    const weekId = readWeeklyReportState().lastNotifiedWeekId || notifyWeek(new Date()).id;
    requestOpenWeeklyReport(weekId);
    onOpen(weekId);
  });
  return () => {
    void listener.unregister();
  };
}

export function reportWeekForPreview(now = new Date()) {
  return previewWeek(now);
}
