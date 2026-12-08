import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("周报翻页不逐帧重画", () => {
  it("动画循环只改叶子的 transform", () => {
    const src = readFileSync(new URL("./WeeklyReportStory.tsx", import.meta.url), "utf8");
    const start = src.indexOf("const tick = (now: number) => {");
    expect(start).toBeGreaterThan(-1);
    const tick = src.slice(start, src.indexOf("frame.current = requestAnimationFrame(tick)", start));
    expect(tick).toContain("leafRef.current.style.transform");
    expect(tick).not.toContain("setTurn");
    expect(tick).not.toContain("setIndex");
    expect(tick).not.toContain("buildWeeklyStory");
    expect(src).not.toContain("滑动翻页");
    expect(src).not.toContain("buildWeeklyStory");
    expect(src).toContain("cast.selfName");
  });
});
