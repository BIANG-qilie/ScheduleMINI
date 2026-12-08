import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encryptPayload, decryptPayload } from "@/lib/sync/crypto";
import { pushMemberSlice } from "@/lib/sync/relay";
import { saveWeeklyReport } from "../../../sync-relay/weekly-routes.mjs";

const PORT = 20000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
let relay: ChildProcess;

beforeAll(async () => {
  relay = spawn(process.execPath, ["sync-relay/server.mjs"], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 49) throw new Error("relay did not start");
  }
  const slice = (selfName: string, selfColor: string, title: string) =>
    encryptPayload("AB12CD", {
      items: [{
        id: title,
        title,
        start: "09:00",
        end: "10:00",
        weekdays: [1],
        enabled: true,
        recurrence: "weekly",
        tag: "life",
        skippedDates: [],
        owner: "self",
        updatedAt: "2026-12-01T00:00:00.000Z",
      }],
      selfName,
      selfColor,
      doc: "shared-v2",
      deletedItems: {},
    });
  await pushMemberSlice({
    inviteCode: "AB12CD",
    memberId: "m-a",
    name: "甲",
    color: "#0f766e",
    payload: await slice("甲", "#0f766e", "甲的课"),
    updatedAt: "2026-12-08T00:00:00.000Z",
    baseUrl: BASE,
  });
  await pushMemberSlice({
    inviteCode: "AB12CD",
    memberId: "m-b",
    name: "乙",
    color: "#a21caf",
    payload: await slice("乙", "#a21caf", "乙的课"),
    updatedAt: "2026-12-08T00:00:00.000Z",
    baseUrl: BASE,
  });
});

afterAll(() => relay?.kill());

describe("中继周报", () => {
  it("定稿、列表、详情和拒绝", async () => {
    const missing = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports`);
    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({ error: "missing_invite" });

    const headers = { "Content-Type": "application/json", "X-Invite-Code": "AB12CD" };
    const ensured = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`, {
      method: "POST",
      headers,
      body: JSON.stringify({ weekId: "2026-11-30" }),
    });
    expect(ensured.status).toBe(200);
    const first = await ensured.json();
    expect(first.range).toBe("11月30日–12月6日");
    expect(first.story.span.id).toBe("2026-11-30");
    expect(first.cast.selfName).toBe("甲");

    const again = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`, {
      method: "POST",
      headers,
      body: JSON.stringify({ weekId: "2026-11-30", inviteCode: "AB12CD" }),
    });
    expect(await again.json()).toEqual(first);

    const listed = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports`, { headers });
    const list = await listed.json();
    expect(list.reports.map((row: { weekId: string }) => row.weekId)).toEqual(["2026-11-30"]);
    expect(list.reports[0].blurb).toBe(first.blurb);
    expect(typeof list.reports[0].justEnded).toBe("boolean");

    const detail = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/2026-11-30`, { headers });
    expect(await detail.json()).toEqual(first);

    const absent = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/2026-11-23`, { headers });
    expect(absent.status).toBe(404);

    const future = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`, {
      method: "POST",
      headers,
      body: JSON.stringify({ weekId: "2099-01-05" }),
    });
    expect(future.status).toBe(400);
    expect(await future.json()).toEqual({ error: "future_week" });

    const mismatch = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports`, {
      headers: { "X-Invite-Code": "ZZZZZZ" },
    });
    expect(mismatch.status).toBe(403);

    const room = await fetch(`${BASE}/v1/rooms/AB12CD`);
    expect(room.status).toBe(200);
  });

  it("后来的切片盖不住已定稿", async () => {
    const headers = { "Content-Type": "application/json", "X-Invite-Code": "AB12CD" };
    const before = await (await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/2026-11-30`, { headers })).json();
    const payload = await encryptPayload("AB12CD", {
      items: [],
      selfName: "甲",
      selfColor: "#0f766e",
      doc: "shared-v2",
      deletedItems: {},
    });
    await pushMemberSlice({
      inviteCode: "AB12CD",
      memberId: "m-a",
      name: "甲",
      color: "#0f766e",
      payload,
      updatedAt: "2026-12-09T00:00:00.000Z",
      baseUrl: BASE,
    });
    const after = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`, {
      method: "POST",
      headers,
      body: JSON.stringify({ weekId: "2026-11-30" }),
    });
    expect(await after.json()).toEqual(before);
  });

  it("并发 ensure 先写者赢", async () => {
    const headers = { "Content-Type": "application/json", "X-Invite-Code": "AB12CD" };
    const post = () =>
      fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`, {
        method: "POST",
        headers,
        body: JSON.stringify({ weekId: "2026-11-23" }),
      });
    const [leftRes, rightRes] = await Promise.all([post(), post()]);
    const left = await leftRes.json();
    const right = await rightRes.json();
    expect(left.story).toEqual(right.story);
    const listed = await (await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports`, { headers })).json();
    expect(listed.reports.filter((row: { weekId: string }) => row.weekId === "2026-11-23")).toHaveLength(1);
  });

  it("定稿密文不是 JSON 明文", async () => {
    const record = {
      story: { span: { id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" }, pages: [{ id: "cover" }] },
      cast: { selfName: "甲", partnerName: "乙", selfColor: "#0f766e", partnerColor: "#a21caf" },
      range: "11月30日–12月6日",
      blurb: "这一周写在这里。",
    };
    const cipher = await saveWeeklyReport("AB12CD", record);
    expect(() => JSON.parse(cipher)).toThrow();
    expect(await decryptPayload("AB12CD", cipher)).toEqual(record);
  });
});
