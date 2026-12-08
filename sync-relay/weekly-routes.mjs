import {
  decryptPayload,
  encryptPayload,
  normalizeInviteCode,
  previewWeek,
  storyFromMemberSlices,
} from "./weekly-story-bundle.mjs";

const tails = new Map();

function enqueue(key, fn) {
  const prev = tails.get(key) || Promise.resolve();
  const run = prev.then(fn, fn);
  tails.set(key, run.then(() => undefined, () => undefined));
  return run;
}

export function inviteHeader(req, body, roomCode) {
  const rawHeader = req.headers["x-invite-code"];
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader || "";
  const fromBody = body && typeof body.inviteCode === "string" ? body.inviteCode : "";
  if (header && fromBody && normalizeInviteCode(header) !== normalizeInviteCode(fromBody)) {
    return { status: 403, error: "invite_mismatch" };
  }
  const raw = header || fromBody;
  if (!raw) return { status: 401, error: "missing_invite" };
  const code = normalizeInviteCode(raw);
  if (!code || code !== roomCode) return { status: 403, error: "invite_mismatch" };
  return { code };
}

export async function saveWeeklyReport(code, record) {
  return encryptPayload(code, record);
}

export async function handleWeeklyReports({ req, res, method, parts, code, rooms, ensureRoom, json, readBody }) {
  if (parts[3] !== "weekly-reports") return false;
  const weekPart = parts[4] ? decodeURIComponent(parts[4]) : "";
  const isEnsure = weekPart === "ensure" && !parts[5];
  const isDetail = Boolean(weekPart) && weekPart !== "ensure" && !parts[5];
  const isList = !weekPart;
  if (parts[5] || (!isEnsure && !isDetail && !isList)) {
    json(res, 404, { error: "not_found" });
    return true;
  }
  if (isEnsure && method !== "POST") {
    json(res, 405, { error: "method_not_allowed" });
    return true;
  }
  if (!isEnsure && method !== "GET") {
    json(res, 405, { error: "method_not_allowed" });
    return true;
  }
  let body = {};
  if (method === "POST") {
    try {
      body = await readBody(req);
    } catch {
      json(res, 400, { error: "bad_json" });
      return true;
    }
  }
  const invite = inviteHeader(req, body, code);
  if (invite.error) {
    json(res, invite.status, { error: invite.error });
    return true;
  }

  const readOne = async (cipher) => decryptPayload(invite.code, cipher);

  if (isList) {
    const room = rooms.get(code);
    const reportsMap = room?.reports;
    if (!reportsMap || reportsMap.size === 0) {
      json(res, 200, { reports: [] });
      return true;
    }
    try {
      const nowId = previewWeek(new Date()).id;
      const reports = [];
      for (const [weekId, cipher] of [...reportsMap.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1))) {
        const stored = await readOne(cipher);
        reports.push({
          weekId,
          start: stored.story.span.start,
          end: stored.story.span.end,
          range: stored.range,
          blurb: stored.blurb,
          justEnded: weekId === nowId,
        });
      }
      json(res, 200, { reports });
    } catch {
      json(res, 422, { error: "decrypt_failed" });
    }
    return true;
  }

  if (isDetail) {
    const cipher = rooms.get(code)?.reports?.get(weekPart);
    if (!cipher) {
      json(res, 404, { error: "not_found" });
      return true;
    }
    try {
      json(res, 200, await readOne(cipher));
    } catch {
      json(res, 422, { error: "decrypt_failed" });
    }
    return true;
  }

  const weekId = String(body.weekId || "");
  await enqueue(`${code}:${weekId}`, async () => {
    const room = ensureRoom(code);
    if (!room.reports) room.reports = new Map();
    const existing = room.reports.get(weekId);
    if (existing) {
      try {
        json(res, 200, await readOne(existing));
      } catch {
        json(res, 422, { error: "decrypt_failed" });
      }
      return;
    }
    const persons = [...room.persons.values()];
    if (persons.length < 2) {
      json(res, 422, { error: "missing_slice" });
      return;
    }
    const slices = [];
    try {
      for (const person of persons) {
        const slice = await decryptPayload(invite.code, person.payload);
        slices.push({ memberId: person.memberId, slice });
      }
    } catch {
      json(res, 422, { error: "decrypt_failed" });
      return;
    }
    let previous = {};
    const older = [...room.reports.keys()].filter((id) => id < weekId).sort();
    const prevId = older[older.length - 1];
    if (prevId) {
      try {
        previous = (await readOne(room.reports.get(prevId))).story.templateIds || {};
      } catch {
        previous = {};
      }
    }
    const built = await storyFromMemberSlices({
      slices,
      weekId,
      now: new Date(),
      previousTemplateIds: previous,
    });
    if (!built.ok) {
      const status = built.error === "missing_slice" ? 422 : 400;
      json(res, status, { error: built.error });
      return;
    }
    if (room.reports.has(weekId)) {
      json(res, 200, await readOne(room.reports.get(weekId)));
      return;
    }
    const record = { story: built.story, cast: built.cast, range: built.range, blurb: built.blurb };
    const cipher = await saveWeeklyReport(invite.code, record);
    if (room.inviteCode) delete room.inviteCode;
    room.reports.set(weekId, cipher);
    json(res, 200, record);
  });
  return true;
}
