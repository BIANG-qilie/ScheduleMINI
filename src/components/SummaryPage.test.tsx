/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyConfig, type AppConfig, type ScheduleItem } from "@/lib/config";
import { SummaryPage } from "@/components/SummaryPage";

afterEach(() => cleanup());

function item(partial: Partial<ScheduleItem> & Pick<ScheduleItem, "id" | "title">): ScheduleItem {
  return {
    start: "09:00",
    end: "10:00",
    weekdays: [1, 2, 3, 4, 5],
    enabled: true,
    recurrence: "weekly",
    tag: "life",
    skippedDates: [],
    owner: "self",
    ...partial,
  } as ScheduleItem;
}

function pairedConfig(items: ScheduleItem[]): AppConfig {
  const base = emptyConfig();
  return {
    ...base,
    couple: {
      ...base.couple,
      memberId: "self-1",
      partnerMemberId: "partner-1",
      inviteCode: "INVITE",
    },
    items,
  };
}

describe("汇总总结页", () => {
  it("默认总览，视角菜单能展开七项", () => {
    render(
      <SummaryPage
        config={pairedConfig([item({ id: "a", title: "散步" })])}
        onBack={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "汇总总结" })).toBeTruthy();
    expect(screen.getByText("已发生日程")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "视角" }));
    expect(screen.getByRole("option", { name: "总览" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "分类与排行" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "两人对照" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "共处" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "时间与日子" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "未到与取消" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "日程以外" })).toBeTruthy();
  });

  it("单人模式不出现对方", () => {
    const config = { ...pairedConfig([]), soloMode: true };
    render(<SummaryPage config={config} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "人" }));
    expect(screen.getByRole("option", { name: "全部人" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "我" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "对方" })).toBeNull();
    expect(screen.getByRole("option", { name: "共同" })).toBeTruthy();
  });
});
