/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REPORT_SHARED_COLOR } from "@/lib/weekly-report";
import { unlockWeeklyReportAudio } from "@/lib/weekly-report-audio";
import { WeeklyReportList } from "@/components/WeeklyReportList";

vi.mock("@/lib/weekly-report-audio", () => ({
  unlockWeeklyReportAudio: vi.fn(),
}));

afterEach(() => cleanup());

const rows = [
  {
    weekId: "2026-11-30",
    range: "11月30日–12月6日",
    blurb: "这一周的晚饭写得很长，长到一行里放不下，后面应该被省略",
    justEnded: true,
  },
  {
    weekId: "2026-11-23",
    range: "11月23日–29日",
    blurb: "上一周",
    justEnded: false,
  },
];

describe("周报极简行", () => {
  it("一行里有三个色点、短日期、刚结束图标和提要，没有小时", () => {
    const onOpenWeek = vi.fn();
    render(
      <WeeklyReportList
        rows={rows}
        selfColor="#0f766e"
        partnerColor="#a21caf"
        error={null}
        layout="desk"
        onClose={vi.fn()}
        onOpenWeek={onOpenWeek}
      />,
    );
    const latest = screen.getByRole("button", { name: /11月30日–12月6日/ });
    expect(latest.textContent).toContain("刚结束");
    expect(latest.querySelector(".report-week-just svg")).toBeTruthy();
    expect(latest.querySelector(".report-week-just-text")?.textContent).toBe("刚结束");
    expect(latest.textContent).toContain(rows[0].blurb);
    expect(latest.textContent).not.toMatch(/\d+(\.\d+)?h/);
    expect(latest.querySelectorAll("i")).toHaveLength(3);
    const dots = [...latest.querySelectorAll("i")].map(
      (node) => (node as HTMLElement).style.backgroundColor.replace(/\s/g, ""),
    );
    expect(dots[0]).toBe("rgb(15,118,110)");
    expect(dots[1]).toBe("rgb(162,28,175)");
    expect(dots[2]).toBe("rgb(243,166,160)");
    expect(REPORT_SHARED_COLOR).toBe("#f3a6a0");
    expect(latest.className).toContain("report-week-row");
    fireEvent.click(latest);
    expect(onOpenWeek).toHaveBeenCalledWith("2026-11-30");
    expect(unlockWeeklyReportAudio).toHaveBeenCalled();
    const older = screen.getByRole("button", { name: /11月23日–29日/ });
    expect(older.textContent).not.toContain("刚结束");
    expect(older.querySelector(".report-week-just")).toBeNull();
    const order = [...latest.children].map((node) => (node as HTMLElement).className.split(" ")[0]);
    expect(order.slice(0, 5)).toEqual([
      "report-dot",
      "report-dot",
      "report-dot",
      "report-week-range",
      "report-week-just",
    ]);
  });

  it("手机抽屉至少半屏，桌面侧栏不加这条最小高度", () => {
    render(
      <WeeklyReportList
        rows={[rows[0]]}
        selfColor="#0f766e"
        partnerColor="#a21caf"
        error={null}
        layout="phone"
        onClose={vi.fn()}
        onOpenWeek={vi.fn()}
      />,
    );
    expect(document.querySelector(".report-list-sheet")).toBeTruthy();
    expect(document.querySelector(".report-list-panel")).toBeNull();
    const css = readFileSync(path.join(process.cwd(), "src/components/weekly-report.css"), "utf8");
    const sheet = css.match(/\.report-list-sheet \{[^}]+\}/)?.[0] ?? "";
    const panel = css.match(/\.report-list-panel \{[^}]+\}/)?.[0] ?? "";
    expect(sheet).toContain("min-height: 50%");
    expect(sheet).toContain("max-height: 78%");
    expect(panel).not.toContain("min-height");
  });

  it("错误句单独出现，不补行", () => {
    render(
      <WeeklyReportList
        rows={[]}
        selfColor="#0f766e"
        partnerColor="#a21caf"
        error="周报没有取到"
        layout="phone"
        onClose={vi.fn()}
        onOpenWeek={vi.fn()}
      />,
    );
    expect(screen.getByText("周报没有取到")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /月/ })).toBeNull();
  });
});
