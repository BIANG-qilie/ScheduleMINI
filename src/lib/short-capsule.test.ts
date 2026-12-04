import { describe, expect, it } from "vitest";
import { shortCapsuleCardWidth, shortCapsuleShowsTime } from "@/lib/short-capsule";

const time = "08:20–09:00";

describe("短胶囊时段", () => {
  it("窄列里长标题不带时段，短标题带时段", () => {
    const card = shortCapsuleCardWidth(150);
    expect(shortCapsuleShowsTime(card, "数学课作业", time)).toBe(false);
    expect(shortCapsuleShowsTime(card, "六5", time)).toBe(true);
  });

  it("宽列放得下时长标题也带时段", () => {
    expect(shortCapsuleShowsTime(shortCapsuleCardWidth(420), "数学课作业", time)).toBe(true);
  });

  it("不看课时。同样的列宽，20 分钟和 40 分钟用同一条规则", () => {
    const card = shortCapsuleCardWidth(150);
    expect(shortCapsuleShowsTime(card, "数学课作业", "08:00–08:20")).toBe(
      shortCapsuleShowsTime(card, "数学课作业", "14:00–14:40"),
    );
  });
});
