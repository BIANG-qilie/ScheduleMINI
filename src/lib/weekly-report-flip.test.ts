import { describe, expect, it } from "vitest";
import { FLIP_CLICK_MS, FLIP_RELEASE_MS, flipCommit } from "@/lib/weekly-report-flip";

describe("周报翻页阈值", () => {
  it("向前小于 110 度提交，向后大于 70 度提交", () => {
    expect(flipCommit(109, true)).toBe(true);
    expect(flipCommit(110, true)).toBe(false);
    expect(flipCommit(70, false)).toBe(false);
    expect(flipCommit(71, false)).toBe(true);
    expect(FLIP_CLICK_MS).toBe(420);
    expect(FLIP_RELEASE_MS).toBe(260);
  });
});
