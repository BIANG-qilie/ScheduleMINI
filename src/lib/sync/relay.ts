import { normalizeInviteCode } from "@/lib/sync/crypto";
import type { WeeklyStory } from "@/lib/weekly-report";
import type { WeeklyReportCast } from "@/lib/weekly-report-room";

export type RelayMember = {
  memberId: string;
  /** 与 memberId 相同。旧中继可能只给这个字段 */
  personId?: string;
  name: string;
  color: string;
  payload: string;
  updatedAt: string;
  /**
   * 这个身份换到了另一间房间。普通日程推送不带此字段，中继会保留原值。
   * 这样后写的日程切片不会把「跟去新房间」擦掉。
   */
  redirect?: string | null;
};

/** 房间成员的身份 id。memberId 缺失时用 personId */
export function relayPersonId(member: {
  memberId?: string | null;
  personId?: string | null;
}) {
  return (member.memberId || member.personId || "").trim();
}

export type RelayRoom = {
  code: string;
  updatedAt: string | null;
  /** 有实质写入才加一。0.2.2 客户端忽略此字段 */
  rev?: number;
  members: RelayMember[];
  /** 中继认为本次推送比已存槽位旧而未写入 */
  rejected?: boolean;
  /** 明文指纹未变，中继没有改房间 */
  unchanged?: boolean;
};

/** 0.2.2 的拉取间隔。对方要等下一次轮询才看得见编辑。 */
export const LEGACY_COUPLE_SYNC_POLL_MS = 20_000;
/** 长轮询挂起上限。到点没变化就重新挂起。 */
export const COUPLE_SYNC_WAIT_MS = 25_000;
/** 长轮询连不上时的拉取间隔。 */
export const COUPLE_SYNC_FALLBACK_MS = 2_000;

export function decideAfterRoomWait(
  wait: { ok: true; changed: boolean } | { ok: false; error: string },
): { sync: boolean; delayMs: number } {
  if (!wait.ok) return { sync: true, delayMs: COUPLE_SYNC_FALLBACK_MS };
  if (wait.changed) return { sync: true, delayMs: 0 };
  return { sync: false, delayMs: 0 };
}

/** 0.2.5 及更早写进配置的内置默认。保存成这个地址视为未自定义。 */
export const LEGACY_BUILTIN_SYNC_RELAY_URL =
  "https://schedulemini-production.up.railway.app";

/** 内置默认中继 */
export const BUILTIN_SYNC_RELAY_URL =
  "https://ejdibhezdfvv.sealosgzg.site";

export function normalizeRelayBaseUrl(url: string) {
  return url.trim().replace(/\/+$/, "");
}

/** 正好是旧的 Railway 内置地址（末尾斜杠不算另一条地址） */
export function isLegacyBuiltinRelayUrl(url?: string | null) {
  if (!url?.trim()) return false;
  return normalizeRelayBaseUrl(url) === LEGACY_BUILTIN_SYNC_RELAY_URL;
}

/**
 * 读配置时用。旧 Railway 默认清成空，表示走当前内置默认。
 * 空字符串和用户自己填的其它地址原样保留。
 */
export function migrateSyncRelayUrl(url: string) {
  if (isLegacyBuiltinRelayUrl(url)) return "";
  return url;
}

/**
 * 解析中继基址。优先级：设置页保存值 > VITE_SYNC_RELAY_URL > 内置默认。
 * 空字符串、null、undefined，以及旧 Railway 默认，都跳过设置值。
 */
export function resolveRelayBaseUrl(settingsUrl?: string | null) {
  const fromSettings = settingsUrl?.trim();
  if (fromSettings && !isLegacyBuiltinRelayUrl(fromSettings)) {
    return normalizeRelayBaseUrl(fromSettings);
  }
  const fromEnv = (
    import.meta.env.VITE_SYNC_RELAY_URL as string | undefined
  )?.trim();
  if (fromEnv) return normalizeRelayBaseUrl(fromEnv);
  return BUILTIN_SYNC_RELAY_URL;
}

/** @deprecated 用 resolveRelayBaseUrl；无设置时走 VITE → 内置 */
export function getRelayBaseUrl() {
  return resolveRelayBaseUrl(null);
}

async function request<T>(
  path: string,
  init?: RequestInit,
  baseUrl?: string | null,
): Promise<
  { ok: true; data: T } | { ok: false; error: string; status?: number; code?: string }
> {
  const root = resolveRelayBaseUrl(baseUrl);
  const url = `${root}${path}`;
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    const data = (await res.json().catch(() => ({}))) as T & {
      error?: string;
      message?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: data.message || `中继返回 ${res.status}`,
        code: typeof data.error === "string" ? data.error : undefined,
      };
    }
    return { ok: true, data };
  } catch (e) {
    return {
      ok: false,
      error: `连不上中继（${root.replace(/^https?:\/\//, "")}），请检查网络`,
    };
  }
}

export async function fetchRoom(
  inviteCode: string,
  baseUrl?: string | null,
) {
  const code = normalizeInviteCode(inviteCode);
  return request<RelayRoom>(
    `/v1/rooms/${encodeURIComponent(code)}`,
    undefined,
    baseUrl,
  );
}

export async function pushMemberSlice(args: {
  inviteCode: string;
  memberId: string;
  name: string;
  color: string;
  payload: string;
  /** 明文指纹。旧中继忽略；新中继用来避免无变化推送唤醒对方 */
  docRev?: string;
  updatedAt: string;
  /** 只在换房间时传。省略则中继保留该身份上已有的 redirect */
  redirect?: string | null;
  baseUrl?: string | null;
}) {
  const code = normalizeInviteCode(args.inviteCode);
  return request<RelayRoom>(
    `/v1/rooms/${encodeURIComponent(code)}/members/${encodeURIComponent(args.memberId)}`,
    {
      method: "PUT",
      body: JSON.stringify({
        name: args.name,
        color: args.color,
        payload: args.payload,
        docRev: args.docRev,
        updatedAt: args.updatedAt,
        ...(args.redirect !== undefined ? { redirect: args.redirect } : {}),
      }),
    },
    args.baseUrl,
  );
}

/** 房间代数变化就返回。旧中继没有这条路径时由调用方改走短间隔。 */
export async function waitForRoomChange(args: {
  inviteCode: string;
  sinceRev: number;
  timeoutMs?: number;
  baseUrl?: string | null;
  signal?: AbortSignal;
}) {
  const code = normalizeInviteCode(args.inviteCode);
  const timeoutMs = args.timeoutMs ?? COUPLE_SYNC_WAIT_MS;
  const q = new URLSearchParams({
    sinceRev: String(args.sinceRev),
    timeoutMs: String(timeoutMs),
  });
  const res = await request<{ changed?: boolean; rev?: number }>(
    `/v1/rooms/${encodeURIComponent(code)}/wait?${q}`,
    { signal: args.signal },
    args.baseUrl,
  );
  if (!res.ok) return res;
  return {
    ok: true as const,
    changed: res.data.changed === true,
    rev: typeof res.data.rev === "number" ? res.data.rev : 0,
  };
}

export async function fetchPhotoHashes(
  inviteCode: string,
  baseUrl?: string | null,
) {
  const code = normalizeInviteCode(inviteCode);
  return request<{ hashes?: string[] }>(
    `/v1/rooms/${encodeURIComponent(code)}/blobs`,
    undefined,
    baseUrl,
  );
}

export async function pushPhotoBlob(args: {
  inviteCode: string;
  hash: string;
  payload: string;
  baseUrl?: string | null;
}) {
  const code = normalizeInviteCode(args.inviteCode);
  return request<{ hash: string; stored?: boolean; unchanged?: boolean }>(
    `/v1/rooms/${encodeURIComponent(code)}/blobs/${encodeURIComponent(args.hash)}`,
    {
      method: "PUT",
      body: JSON.stringify({ payload: args.payload }),
    },
    args.baseUrl,
  );
}

export async function fetchPhotoBlob(
  inviteCode: string,
  hash: string,
  baseUrl?: string | null,
) {
  const code = normalizeInviteCode(inviteCode);
  return request<{ hash: string; payload: string }>(
    `/v1/rooms/${encodeURIComponent(code)}/blobs/${encodeURIComponent(hash)}`,
    undefined,
    baseUrl,
  );
}

export type WeeklyReportSummary = {
  weekId: string;
  start: string;
  end: string;
  range: string;
  blurb: string;
  justEnded: boolean;
};

export type FinalizedWeeklyReport = {
  story: WeeklyStory;
  cast: WeeklyReportCast;
  range: string;
  blurb: string;
};

export async function listWeeklyReports(inviteCode: string, baseUrl?: string | null) {
  const code = normalizeInviteCode(inviteCode);
  return request<{ reports?: WeeklyReportSummary[] }>(
    `/v1/rooms/${encodeURIComponent(code)}/weekly-reports`,
    { headers: { "X-Invite-Code": code } },
    baseUrl,
  );
}

export async function fetchWeeklyReport(inviteCode: string, weekId: string, baseUrl?: string | null) {
  const code = normalizeInviteCode(inviteCode);
  return request<FinalizedWeeklyReport>(
    `/v1/rooms/${encodeURIComponent(code)}/weekly-reports/${encodeURIComponent(weekId)}`,
    { headers: { "X-Invite-Code": code } },
    baseUrl,
  );
}

export async function ensureWeeklyReport(inviteCode: string, weekId: string, baseUrl?: string | null) {
  const code = normalizeInviteCode(inviteCode);
  return request<FinalizedWeeklyReport>(
    `/v1/rooms/${encodeURIComponent(code)}/weekly-reports/ensure`,
    {
      method: "POST",
      headers: { "X-Invite-Code": code },
      body: JSON.stringify({ weekId }),
    },
    baseUrl,
  );
}
