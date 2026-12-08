import type { WeeklyReportRow } from "@/components/WeeklyReportList";
import { normalizeInviteCode } from "@/lib/sync/crypto";
import {
  ensureWeeklyReport,
  fetchWeeklyReport,
  listWeeklyReports,
  resolveRelayBaseUrl,
  type FinalizedWeeklyReport,
} from "@/lib/sync/relay";
import { notifyWeek, previewWeek, type WeeklyStory } from "@/lib/weekly-report";
import type { WeeklyReportCast } from "@/lib/weekly-report-room";
import { weeklyReportErrorMessage } from "@/lib/weekly-report-errors";

type Args = {
  inviteCode: string;
  baseUrl?: string | null;
  fetchImpl?: typeof fetch;
};

type StoryOk = { ok: true; story: WeeklyStory; cast: WeeklyReportCast };
type Fail = { ok: false; message: string };

function failOf(status: number | undefined, code: string | undefined): Fail {
  return { ok: false, message: weeklyReportErrorMessage({ status, code }) };
}

async function viaFetch(args: Args, path: string, init?: RequestInit): Promise<
  { ok: true; data: FinalizedWeeklyReport & { reports?: WeeklyReportRow[] } } | { ok: false; status?: number; code?: string }
> {
  const code = normalizeInviteCode(args.inviteCode);
  const res = await args.fetchImpl!(`${resolveRelayBaseUrl(args.baseUrl)}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-Invite-Code": code,
    },
  });
  const data = (await res.json().catch(() => ({}))) as FinalizedWeeklyReport & {
    error?: string;
    reports?: WeeklyReportRow[];
  };
  if (!res.ok) return { ok: false, status: res.status, code: data.error };
  return { ok: true, data };
}

async function ensure(args: Args, weekId: string): Promise<StoryOk | Fail> {
  const code = normalizeInviteCode(args.inviteCode);
  const path = `/v1/rooms/${encodeURIComponent(code)}/weekly-reports/ensure`;
  if (args.fetchImpl) {
    const res = await viaFetch(args, path, { method: "POST", body: JSON.stringify({ weekId }) });
    if (!res.ok) return failOf(res.status, res.code);
    return { ok: true, story: res.data.story, cast: res.data.cast };
  }
  const res = await ensureWeeklyReport(args.inviteCode, weekId, args.baseUrl);
  if (!res.ok) return failOf(res.status, res.code);
  return { ok: true, story: res.data.story, cast: res.data.cast };
}

export async function loadWeeklyReportList(
  args: Args & { now: Date },
): Promise<{ ok: true; rows: WeeklyReportRow[] } | Fail> {
  const preview = previewWeek(args.now);
  const notify = notifyWeek(args.now);
  const first = await ensure(args, preview.id);
  if (!first.ok) return first;
  if (notify.id !== preview.id) {
    const second = await ensure(args, notify.id);
    if (!second.ok) return second;
  }
  const code = normalizeInviteCode(args.inviteCode);
  const path = `/v1/rooms/${encodeURIComponent(code)}/weekly-reports`;
  if (args.fetchImpl) {
    const res = await viaFetch(args, path);
    if (!res.ok) return failOf(res.status, res.code);
    return {
      ok: true,
      rows: (res.data.reports ?? []).map((row) => ({
        weekId: row.weekId,
        range: row.range,
        blurb: row.blurb,
        justEnded: row.justEnded,
      })),
    };
  }
  const res = await listWeeklyReports(args.inviteCode, args.baseUrl);
  if (!res.ok) return failOf(res.status, res.code);
  return {
    ok: true,
    rows: (res.data.reports ?? []).map((row) => ({
      weekId: row.weekId,
      range: row.range,
      blurb: row.blurb,
      justEnded: row.justEnded,
    })),
  };
}

export async function loadWeeklyReportStory(args: Args & { weekId: string }): Promise<StoryOk | Fail> {
  const code = normalizeInviteCode(args.inviteCode);
  const path = `/v1/rooms/${encodeURIComponent(code)}/weekly-reports/${encodeURIComponent(args.weekId)}`;
  if (args.fetchImpl) {
    const got = await viaFetch(args, path);
    if (got.ok) return { ok: true, story: got.data.story, cast: got.data.cast };
    if (weeklyReportErrorMessage({ status: got.status, code: got.code }) !== "这一周还没有定稿") {
      return failOf(got.status, got.code);
    }
  } else {
    const got = await fetchWeeklyReport(args.inviteCode, args.weekId, args.baseUrl);
    if (got.ok) return { ok: true, story: got.data.story, cast: got.data.cast };
    if (weeklyReportErrorMessage({ status: got.status, code: got.code }) !== "这一周还没有定稿") {
      return failOf(got.status, got.code);
    }
  }
  return ensure(args, args.weekId);
}
