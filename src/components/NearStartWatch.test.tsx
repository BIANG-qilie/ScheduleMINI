/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NearStartWatch } from "@/components/NearStartWatch";
import { defaultConfig, type AppConfig } from "@/lib/config";
import { NEAR_AUTO_CONFIRM_KEY, NEAR_HOLD_MS, NEAR_LOST_MS, NEAR_POLL_MS } from "@/lib/near";
import { useConfigStore } from "@/store/config-store";

function pairedConfig(): AppConfig {
  const config = defaultConfig();
  return {
    ...config,
    items: [],
    soloMode: false,
    couple: {
      ...config.couple,
      selfName: "小北",
      selfColor: "#e56b93",
      partnerName: "阿南",
      partnerColor: "#7b6fd6",
      addressForThem: "阿南",
      inviteCode: "AB12CD",
      partnerMemberId: "partner-1",
    },
    coexistence: { current: null, updatedAt: "", log: [] },
  };
}

function installBridge(rssi: number | null, bluetooth = true) {
  const bridge = {
    start: vi.fn(),
    stop: vi.fn(),
    snapshot: vi.fn(() => JSON.stringify({ bluetooth, rssi })),
  };
  Object.assign(window, { SmNear: bridge });
  return bridge;
}

type Started = { start: { mock: { calls: unknown[] } } };

/** 摘要在线程池里完成。假定时器拨快之前，先用真实时钟等到桥已经启动。 */
let realSetTimeout: (handler: () => void, ms: number) => void = () => {};

async function holdNear(bridge?: Started) {
  if (bridge) {
    const begin = performance.now();
    while (bridge.start.mock.calls.length === 0) {
      if (performance.now() - begin > 2_000) throw new Error("蓝牙桥没有开始");
      await new Promise<void>((resolve) => realSetTimeout(resolve, 5));
    }
  }
  await act(async () => {
    await vi.advanceTimersByTimeAsync(NEAR_HOLD_MS + NEAR_POLL_MS);
  });
}

describe("NearStartWatch", () => {
  beforeEach(() => {
    realSetTimeout = globalThis.setTimeout.bind(globalThis);
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "Date"] });
    useConfigStore.setState({
      config: pairedConfig(),
      startCoexistence: vi.fn(async () => {}),
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    Reflect.deleteProperty(window, "SmNear");
    localStorage.clear();
  });

  it("没有手机桥时不弹框也不开始", async () => {
    render(<NearStartWatch />);
    await holdNear();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useConfigStore.getState().startCoexistence).not.toHaveBeenCalled();
  });

  it("已配对的手机靠近后弹出确认框", async () => {
    const bridge = installBridge(-55);
    render(<NearStartWatch />);
    await holdNear(bridge);
    expect(screen.getByRole("heading", { name: "开始共处？" })).toBeTruthy();
    expect(bridge.start).toHaveBeenCalled();
    const token = bridge.start.mock.calls[0][0] as string;
    expect(token).toMatch(/^[0-9a-f]{8}$/);
    expect(token).not.toContain("ab12cd");
    expect(useConfigStore.getState().startCoexistence).not.toHaveBeenCalled();
  });

  it("确认后才开始，勾选才会记住", async () => {
    const bridge = installBridge(-55);
    render(<NearStartWatch />);
    await holdNear(bridge);
    fireEvent.click(screen.getByRole("checkbox", { name: "以后自动确认" }));
    fireEvent.click(screen.getByRole("button", { name: "确认开始" }));
    expect(useConfigStore.getState().startCoexistence).toHaveBeenCalledOnce();
    expect(localStorage.getItem(NEAR_AUTO_CONFIRM_KEY)).toBe("1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("这次不要不开始，也不记下自动确认，同一次靠近不再弹", async () => {
    const bridge = installBridge(-55);
    render(<NearStartWatch />);
    await holdNear(bridge);
    fireEvent.click(screen.getByRole("checkbox", { name: "以后自动确认" }));
    fireEvent.click(screen.getByRole("button", { name: "这次不要" }));
    expect(useConfigStore.getState().startCoexistence).not.toHaveBeenCalled();
    expect(localStorage.getItem(NEAR_AUTO_CONFIRM_KEY)).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("未配对、单人、蓝牙关、信号不够近时不弹也不开始", async () => {
    const bridge = installBridge(-55);
    const cases: AppConfig[] = [
      {
        ...pairedConfig(),
        couple: {
          ...pairedConfig().couple,
          inviteCode: null,
          partnerMemberId: null,
        },
      },
      { ...pairedConfig(), soloMode: true },
    ];
    for (const config of cases) {
      cleanup();
      useConfigStore.setState({ config });
      render(<NearStartWatch />);
      await holdNear();
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    expect(useConfigStore.getState().startCoexistence).not.toHaveBeenCalled();

    cleanup();
    useConfigStore.setState({ config: pairedConfig() });
    bridge.snapshot.mockReturnValue(JSON.stringify({ bluetooth: false, rssi: -40 }));
    render(<NearStartWatch />);
    await holdNear();
    expect(screen.queryByRole("dialog")).toBeNull();

    cleanup();
    bridge.snapshot.mockReturnValue(JSON.stringify({ bluetooth: true, rssi: -95 }));
    render(<NearStartWatch />);
    await holdNear();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useConfigStore.getState().startCoexistence).not.toHaveBeenCalled();
  });

  it("已经在共处中时不弹框", async () => {
    const bridge = installBridge(-55);
    const config = pairedConfig();
    config.coexistence = {
      current: { id: "live", startedAt: "2026-12-13T00:00:00.000Z", pauses: [] },
      updatedAt: "2026-12-13T00:00:00.000Z",
      log: [],
    };
    useConfigStore.setState({ config });
    render(<NearStartWatch />);
    await holdNear(bridge);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useConfigStore.getState().startCoexistence).not.toHaveBeenCalled();
  });

  it("同步进入共处后关掉确认框，不再开一次", async () => {
    const bridge = installBridge(-55);
    render(<NearStartWatch />);
    await holdNear(bridge);
    expect(screen.getByRole("dialog")).toBeTruthy();
    act(() => {
      useConfigStore.setState({
        config: {
          ...useConfigStore.getState().config,
          coexistence: {
            current: {
              id: "from-sync",
              startedAt: "2026-12-13T01:00:00.000Z",
              pauses: [],
            },
            updatedAt: "2026-12-13T01:00:00.000Z",
            log: [],
          },
        },
      });
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NEAR_HOLD_MS);
    });
    expect(useConfigStore.getState().startCoexistence).not.toHaveBeenCalled();
  });

  it("记住之后再靠近直接开始", async () => {
    localStorage.setItem(NEAR_AUTO_CONFIRM_KEY, "1");
    const bridge = installBridge(-50);
    render(<NearStartWatch />);
    await holdNear(bridge);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useConfigStore.getState().startCoexistence).toHaveBeenCalledOnce();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NEAR_LOST_MS);
    });
    expect(useConfigStore.getState().startCoexistence).toHaveBeenCalledOnce();
  });
});
