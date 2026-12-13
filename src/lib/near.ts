import { normalizeInviteCode } from "@/lib/sync/crypto";

/** 连续看见同一短标识这么久，才算这次靠近。 */
export const NEAR_HOLD_MS = 4_000;
/** 中间断一两拍不算走开。 */
export const NEAR_DROPOUT_MS = 3_000;
/** 这么久没再看见，这次靠近结束，下次还可以再问。 */
export const NEAR_LOST_MS = 20_000;
export const NEAR_POLL_MS = 1_000;
/** 大约一臂之内。再弱就当还没靠近。 */
export const NEAR_RSSI_MIN = -78;

/** 只在这台手机上。不进同步的配置。 */
export const NEAR_AUTO_CONFIRM_KEY = "schedulemini:near-auto-confirm";

const NEAR_DOMAIN = "schedulemini-near-v1:";

export type NearPhase =
  | "away"
  | "approaching"
  | "prompted"
  | "dismissed"
  | "started";

export type NearSession = {
  phase: NearPhase;
  nearSince: number | null;
  lastNearAt: number | null;
};

export type ProximityAction = "none" | "prompt" | "start";

export type ProximityTickInput = {
  now: number;
  near: boolean;
  eligible: boolean;
  inCoexistence: boolean;
  autoConfirm: boolean;
};

export function awaySession(): NearSession {
  return { phase: "away", nearSince: null, lastNearAt: null };
}

/**
 * 邀请码推出 4 字节短标识。广播里只有这 8 个十六进制字符，没有邀请码。
 * 和加密用的派生分开，截出来的字节不能当密钥用。
 */
export async function nearBeaconToken(
  inviteCode: string | null | undefined,
): Promise<string | null> {
  const code = normalizeInviteCode(inviteCode ?? "");
  if (code.length < 4) return null;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${NEAR_DOMAIN}${code}`),
  );
  return [...new Uint8Array(digest).subarray(0, 4)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function isNearReading(rssi: number | null): boolean {
  return rssi != null && rssi >= NEAR_RSSI_MIN && rssi < 0;
}

export function parseNearSnapshot(raw: string): {
  bluetooth: boolean;
  rssi: number | null;
} {
  try {
    const data = JSON.parse(raw) as { bluetooth?: unknown; rssi?: unknown };
    const bluetooth = data.bluetooth === true;
    const rssi =
      typeof data.rssi === "number" && Number.isFinite(data.rssi)
        ? data.rssi
        : null;
    return { bluetooth, rssi };
  } catch {
    return { bluetooth: false, rssi: null };
  }
}

type PrefStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

export function readNearAutoConfirm(storage: PrefStorage | null): boolean {
  try {
    return storage?.getItem(NEAR_AUTO_CONFIRM_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeNearAutoConfirm(storage: PrefStorage | null, on: boolean) {
  if (!storage) return;
  try {
    if (on) storage.setItem(NEAR_AUTO_CONFIRM_KEY, "1");
    else storage.removeItem(NEAR_AUTO_CONFIRM_KEY);
  } catch {
    // 无痕模式没有本地存储时，这次只是不记住
  }
}

export function declineProximity(session: NearSession): NearSession {
  return { ...session, phase: "dismissed" };
}

export function acceptProximity(session: NearSession): NearSession {
  return { ...session, phase: "started" };
}

function latched(session: NearSession, now: number, near: boolean): NearSession {
  return {
    phase: "started",
    nearSince: session.nearSince ?? now,
    lastNearAt: near ? now : session.lastNearAt,
  };
}

export function tickProximity(
  session: NearSession,
  input: ProximityTickInput,
): { session: NearSession; action: ProximityAction } {
  if (!input.eligible) return { session: awaySession(), action: "none" };

  if (input.inCoexistence) {
    const stale =
      !input.near &&
      (session.lastNearAt == null ||
        input.now - session.lastNearAt >= NEAR_LOST_MS);
    if (stale) return { session: awaySession(), action: "none" };
    return { session: latched(session, input.now, input.near), action: "none" };
  }

  if (!input.near) {
    if (
      session.lastNearAt == null ||
      input.now - session.lastNearAt >= NEAR_LOST_MS
    ) {
      return { session: awaySession(), action: "none" };
    }
    return { session, action: "none" };
  }

  const sinceLast =
    session.lastNearAt == null ? Infinity : input.now - session.lastNearAt;
  const sameApproach = session.lastNearAt != null && sinceLast < NEAR_LOST_MS;
  if (
    sameApproach &&
    (session.phase === "dismissed" ||
      session.phase === "started" ||
      session.phase === "prompted")
  ) {
    return {
      session: { ...session, lastNearAt: input.now },
      action: "none",
    };
  }

  const holdBroken =
    session.nearSince == null ||
    session.lastNearAt == null ||
    sinceLast > NEAR_DROPOUT_MS;
  const nearSince = holdBroken ? input.now : (session.nearSince ?? input.now);
  const next: NearSession = {
    phase: "approaching",
    nearSince,
    lastNearAt: input.now,
  };
  if (input.now - nearSince < NEAR_HOLD_MS) {
    return { session: next, action: "none" };
  }
  if (input.autoConfirm) {
    return { session: { ...next, phase: "started" }, action: "start" };
  }
  return { session: { ...next, phase: "prompted" }, action: "prompt" };
}

function graphemes(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  return [...trimmed];
}

function isCjk(grapheme: string) {
  return /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]$/u.test(
    grapheme,
  );
}

/** 小北、阿南这样的名字，圆里用最后一个字。 */
export function laneGlyph(name: string) {
  const parts = graphemes(name);
  if (parts.length === 0) return "";
  if (parts.length >= 2 && parts.every(isCjk)) return parts[parts.length - 1]!;
  return parts[0]!.toLocaleUpperCase();
}
