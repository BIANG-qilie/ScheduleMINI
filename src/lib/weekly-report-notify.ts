import type { PluginListener } from "@tauri-apps/api/core";
import { isPaired, type AppConfig } from "@/lib/config";
import { ensureWeeklyReport } from "@/lib/sync/relay";
import { isTauriRuntime } from "@/lib/utils";
import { notifyWeek, previewWeek, shouldNotifyWeek, toastCopy, type WeeklyStory } from "@/lib/weekly-report";
import { weeklyReportErrorMessage } from "@/lib/weekly-report-errors";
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
export async function tickWeeklyReport(
  config: AppConfig,
  now = new Date(),
  deps?: {
    ensure: (weekId: string) => Promise<{ ok: true; story: WeeklyStory } | { ok: false; message: string }>;
    toast: (title: string, body: string) => void;
    isDesktop: boolean;
  },
) {
  const desktop = deps?.isDesktop ?? isTauriRuntime();
  if (!desktop) return;
  if (!isPaired(config.couple) || !config.couple.inviteCode) return;
  const state = readWeeklyReportState();
  const week = shouldNotifyWeek(now, state);
  if (!week) return;
  const ensure = deps?.ensure ?? ((weekId: string) =>
    ensureWeeklyReport(config.couple.inviteCode as string, weekId, config.syncRelayUrl).then((res) => {
      if (!res.ok) {
        return { ok: false as const, message: weeklyReportErrorMessage({ status: res.status, code: res.code }) };
      }
      return { ok: true as const, story: res.data.story };
    }));
  const result = await ensure(week.id);
  if (!result.ok) return;
  const copy = toastCopy(result.story);
  if (deps) {
    writeWeeklyReportState({ ...readWeeklyReportState(), lastNotifiedWeekId: week.id });
    deps.toast(copy.title, copy.body);
    return;
  }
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
