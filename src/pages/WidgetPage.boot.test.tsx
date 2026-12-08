/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WidgetPage } from "@/pages/WidgetPage";
import { useConfigStore } from "@/store/config-store";

afterEach(() => {
  cleanup();
});

describe("悬浮窗启动", () => {
  it("无缓存时用和主窗口一样的细条", () => {
    useConfigStore.setState({
      loading: true,
      hydrated: false,
      diskSettled: false,
      init: () => new Promise(() => {}),
    });
    render(<WidgetPage />);
    expect(screen.queryByText("加载中…")).toBeNull();
    const boot = document.querySelector(".boot-screen");
    expect(boot).toBeTruthy();
    expect(boot?.getAttribute("aria-busy")).toBe("true");
    expect(boot?.querySelector("h1")?.textContent).toBe("念念笔记");
    expect(boot?.querySelector("span")).toBeTruthy();
  });
});
