/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DayMemoryPanel } from "@/components/DayMemoryPanel";

afterEach(() => {
  cleanup();
});

function renderPanel(photoCount: number) {
  const onAdd = vi.fn();
  const onOpenDate = vi.fn();
  const onSetDayOverride = vi.fn();
  render(
    <DayMemoryPanel
      dateKey="2026-09-17"
      anniversaryName="在一起"
      note="晚饭后去海边走了走"
      photos={Array.from({ length: photoCount }, (_, index) => ({
        id: `p${index}`,
        src: "",
      }))}
      lastYear={
        photoCount > 0
          ? { date: "2025-09-17", note: "小区附近吃了面。", src: "" }
          : null
      }
      error={null}
      onClose={vi.fn()}
      onNote={vi.fn()}
      onAdd={onAdd}
      onDelete={vi.fn()}
      onOpenDate={onOpenDate}
      onSetDayOverride={onSetDayOverride}
    />,
  );
  return { onAdd, onOpenDate, onSetDayOverride };
}

describe("这一天面板", () => {
  it("信息结构和示意一致，没有发布", async () => {
    const user = userEvent.setup();
    const { onAdd, onOpenDate, onSetDayOverride } = renderPanel(4);
    expect(screen.getByRole("dialog", { name: "9月17日 周四" })).toBeTruthy();
    expect(screen.getByText("在一起")).toBeTruthy();
    expect((screen.getByLabelText("这一天") as HTMLTextAreaElement).value).toBe(
      "晚饭后去海边走了走",
    );
    expect(screen.getAllByRole("button", { name: "添加照片" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "设为放假" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "设为上班" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "恢复默认" })).toBeTruthy();
    expect(screen.getByText("去年今日")).toBeTruthy();
    expect(screen.getByText("小区附近吃了面。")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "发布" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "添加照片" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "设为放假" }));
    expect(onSetDayOverride).toHaveBeenCalledWith("2026-09-17", "off");
    await user.click(screen.getByRole("button", { name: /去年今日/ }));
    expect(onOpenDate).toHaveBeenCalledWith("2025-09-17");
  });

  it("满 6 张后不再显示添加照片", () => {
    renderPanel(6);
    expect(screen.queryByRole("button", { name: "添加照片" })).toBeNull();
    expect(document.querySelectorAll(".day-memory-photo")).toHaveLength(6);
  });

  it("添加中先占一格，按钮不能再点", () => {
    render(
      <DayMemoryPanel
        dateKey="2026-09-17"
        note=""
        photos={[]}
        lastYear={null}
        error={null}
        adding
        pendingSlots={1}
        onClose={vi.fn()}
        onNote={vi.fn()}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
        onOpenDate={vi.fn()}
        onSetDayOverride={vi.fn()}
      />,
    );
    const add = screen.getByRole("button", { name: "添加中…" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(add.getAttribute("aria-busy")).toBe("true");
    expect(document.querySelector("[data-photo-pending].memory-pending")).toBeTruthy();
  });
});
