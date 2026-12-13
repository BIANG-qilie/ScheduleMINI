/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NearStartDialog } from "@/components/NearStartDialog";

afterEach(() => {
  cleanup();
});

function renderDialog(
  onConfirm = vi.fn(),
  onDecline = vi.fn(),
) {
  render(
    <NearStartDialog
      open
      selfName="小北"
      partnerName="阿南"
      selfColor="#e56b93"
      partnerColor="#7b6fd6"
      onConfirm={onConfirm}
      onDecline={onDecline}
    />,
  );
  return { onConfirm, onDecline };
}

describe("NearStartDialog", () => {
  it("按确认框的结构显示双方名字", () => {
    renderDialog();
    expect(screen.getByRole("heading", { name: "开始共处？" })).toBeTruthy();
    expect(screen.getByText("小北")).toBeTruthy();
    expect(screen.getByText("北")).toBeTruthy();
    expect(screen.getByText("南")).toBeTruthy();
    expect(document.querySelector(".near-start-with")?.textContent?.replace(/\s+/g, "")).toBe(
      "和阿南",
    );
    expect(screen.getByRole("checkbox", { name: "以后自动确认" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "这次不要" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "确认开始" })).toBeTruthy();
    expect(screen.getByText("北").style.color).toBe("rgb(229, 107, 147)");
    expect(screen.getByText("南").style.color).toBe("rgb(123, 111, 214)");
  });

  it("这次不要不确认，勾了也不算记住", async () => {
    const user = userEvent.setup();
    const { onConfirm, onDecline } = renderDialog();
    await user.click(screen.getByRole("checkbox", { name: "以后自动确认" }));
    await user.click(screen.getByRole("button", { name: "这次不要" }));
    expect(onDecline).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("确认开始把勾选结果交出去", async () => {
    const user = userEvent.setup();
    const { onConfirm } = renderDialog();
    await user.click(screen.getByRole("button", { name: "确认开始" }));
    expect(onConfirm).toHaveBeenCalledWith(false);

    cleanup();
    const again = renderDialog();
    await user.click(screen.getByRole("checkbox", { name: "以后自动确认" }));
    await user.click(screen.getByRole("button", { name: "确认开始" }));
    expect(again.onConfirm).toHaveBeenCalledWith(true);
  });
});
