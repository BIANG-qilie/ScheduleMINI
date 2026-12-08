import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { zonedTime } from "@/lib/weekly-report";
import { weeklyReportErrorMessage } from "@/lib/weekly-report-errors";
import { loadWeeklyReportList, loadWeeklyReportStory } from "@/lib/weekly-report-client";

const BASE = "http://relay.test";
const story = {
  span: { id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" },
  facts: {
    span: { id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" },
    selfMinutes: 0,
    partnerMinutes: 0,
    sharedMinutes: 0,
    totalMinutes: 0,
    sharedByTag: {},
    blocks: [],
  },
  pages: [],
  templateIds: {},
};
const cast = { selfName: "甲", partnerName: "乙", selfColor: "#0f766e", partnerColor: "#a21caf" };
const record = { story, cast, range: "11月30日–12月6日", blurb: "这一周写在这里。" };

function stub(routes: Record<string, { status: number; body: unknown }>) {
  const calls: { method: string; url: string; invite: string | null; body: string }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method || "GET";
    const headers = new Headers(init?.headers);
    calls.push({
      method,
      url,
      invite: headers.get("X-Invite-Code"),
      body: typeof init?.body === "string" ? init.body : "",
    });
    const hit = routes[`${method} ${url}`];
    if (!hit) throw new Error(`unexpected ${method} ${url}`);
    return new Response(JSON.stringify(hit.body), { status: hit.status, headers: { "Content-Type": "application/json" } });
  };
  return { calls, fetchImpl };
}

describe("周报客户端", () => {
  it("四句错误", () => {
    expect(weeklyReportErrorMessage({ code: "decrypt_failed" })).toBe("周报打不开");
    expect(weeklyReportErrorMessage({ code: "missing_slice" })).toBe("这一周还没有双方的记录");
    expect(weeklyReportErrorMessage({ status: 404, code: "not_found" })).toBe("这一周还没有定稿");
    expect(weeklyReportErrorMessage({ status: 500 })).toBe("周报没有取到");
  });

  it("周二只确保刚结束的一周，再拉列表", async () => {
    const { calls, fetchImpl } = stub({
      [`POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`]: { status: 200, body: record },
      [`GET ${BASE}/v1/rooms/AB12CD/weekly-reports`]: {
        status: 200,
        body: { reports: [{ weekId: "2026-11-30", start: "2026-11-30", end: "2026-12-06", range: record.range, blurb: record.blurb, justEnded: true }] },
      },
    });
    const result = await loadWeeklyReportList({
      inviteCode: "ab-12cd",
      now: zonedTime("2026-12-08", "10:00"),
      baseUrl: BASE,
      fetchImpl,
    });
    expect(result).toEqual({
      ok: true,
      rows: [{ weekId: "2026-11-30", range: record.range, blurb: record.blurb, justEnded: true }],
    });
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`,
      `GET ${BASE}/v1/rooms/AB12CD/weekly-reports`,
    ]);
    expect(calls[0].invite).toBe("AB12CD");
    expect(calls[0].body).toContain("2026-11-30");
  });

  it("周一 08:00 前先确保预览周，再确保通知周", async () => {
    const { calls, fetchImpl } = stub({
      [`POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`]: { status: 200, body: record },
      [`GET ${BASE}/v1/rooms/AB12CD/weekly-reports`]: { status: 200, body: { reports: [] } },
    });
    await loadWeeklyReportList({
      inviteCode: "AB12CD",
      now: zonedTime("2026-12-07", "07:00"),
      baseUrl: BASE,
      fetchImpl,
    });
    expect(calls.filter((call) => call.method === "POST").map((call) => JSON.parse(call.body).weekId)).toEqual([
      "2026-11-30",
      "2026-11-23",
    ]);
    expect(calls[calls.length - 1]?.method).toBe("GET");
  });

  it("ensure 缺切片时不再拉列表", async () => {
    const { calls, fetchImpl } = stub({
      [`POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`]: { status: 422, body: { error: "missing_slice" } },
    });
    const result = await loadWeeklyReportList({
      inviteCode: "AB12CD",
      now: zonedTime("2026-12-08", "10:00"),
      baseUrl: BASE,
      fetchImpl,
    });
    expect(result).toEqual({ ok: false, message: "这一周还没有双方的记录" });
    expect(calls).toHaveLength(1);
  });

  it("详情没有时再 ensure，两边都没有就停在短句", async () => {
    const found = stub({
      [`GET ${BASE}/v1/rooms/AB12CD/weekly-reports/2026-11-30`]: { status: 404, body: { error: "not_found" } },
      [`POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`]: { status: 200, body: record },
    });
    const opened = await loadWeeklyReportStory({
      inviteCode: "AB12CD",
      weekId: "2026-11-30",
      baseUrl: BASE,
      fetchImpl: found.fetchImpl,
    });
    expect(opened.ok && opened.story.span.id).toBe("2026-11-30");
    const missing = stub({
      [`GET ${BASE}/v1/rooms/AB12CD/weekly-reports/2026-11-23`]: { status: 404, body: { error: "not_found" } },
      [`POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`]: { status: 404, body: { error: "not_found" } },
    });
    const closed = await loadWeeklyReportStory({
      inviteCode: "AB12CD",
      weekId: "2026-11-23",
      baseUrl: BASE,
      fetchImpl: missing.fetchImpl,
    });
    expect(closed).toEqual({ ok: false, message: "这一周还没有定稿" });
  });

  it("加载器不调用本地故事", () => {
    const src = readFileSync(new URL("./weekly-report-client.ts", import.meta.url), "utf8");
    expect(src).not.toContain("buildWeeklyStory");
  });
});
