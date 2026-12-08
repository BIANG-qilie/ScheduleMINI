/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultConfig } from "@/lib/config";
import { zonedTime, type WeeklyStory } from "@/lib/weekly-report";
import { WEEKLY_REPORT_STATE_KEY } from "@/lib/weekly-report-state";
import { tickWeeklyReport } from "@/lib/weekly-report-notify";

beforeEach(() => localStorage.removeItem(WEEKLY_REPORT_STATE_KEY));

describe("周报通知", () => {
  it("未配对不请求中继", async () => {
    const ensure = vi.fn();
    const config = defaultConfig();
    await tickWeeklyReport(config, zonedTime("2026-12-07", "09:00"), { ensure, toast: vi.fn(), isDesktop: true });
    expect(ensure).not.toHaveBeenCalled();
  });

  it("已配对用定稿的 toast，失败时不发", async () => {
    const config = defaultConfig();
    config.couple.inviteCode = "AB12CD";
    config.couple.partnerMemberId = "partner-1";
    const toast = vi.fn();
    const ensure = vi.fn<
      (weekId: string) => Promise<{ ok: true; story: WeeklyStory } | { ok: false; message: string }>
    >(async () => ({ ok: false, message: "周报没有取到" }));
    await tickWeeklyReport(config, zonedTime("2026-12-07", "07:00"), { ensure, toast, isDesktop: true });
    expect(toast).not.toHaveBeenCalled();
    expect(localStorage.getItem(WEEKLY_REPORT_STATE_KEY)).toBeNull();
    ensure.mockResolvedValueOnce({
      ok: true,
      story: {
        span: { id: "2026-11-23", start: "2026-11-23", end: "2026-11-29" },
        pages: [{ id: "tone", line: { id: "t", main: "上一周写好了", sub: "" }, chips: [] }],
        templateIds: {},
      } as unknown as WeeklyStory,
    });
    await tickWeeklyReport(config, zonedTime("2026-12-07", "07:00"), { ensure, toast, isDesktop: true });
    expect(toast).toHaveBeenCalledWith("周报到了", "上一周写好了");
    expect(localStorage.getItem(WEEKLY_REPORT_STATE_KEY)).toContain("2026-11-23");
  });
});
