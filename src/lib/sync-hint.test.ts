/** @vitest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SYNC_HINT_AFTER_MS, syncHintDue, useSyncHint } from "@/lib/sync-hint";

afterEach(() => {
  vi.useRealTimers();
});

describe("同步提示", () => {
  it("不到大约 1 秒不提示，到了才提示", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T08:00:00.000Z"));
    const since = Date.now();
    expect(syncHintDue(since)).toBe(false);
    expect(syncHintDue(null)).toBe(false);
    vi.advanceTimersByTime(SYNC_HINT_AFTER_MS - 1);
    expect(syncHintDue(since)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(syncHintDue(since)).toBe(true);
  });

  it("钩子在到点后翻成可见，状态清掉就收回", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T08:00:00.000Z"));
    const since = Date.now();
    const initial: { since: number | null } = { since };
    const { result, rerender } = renderHook(
      (props: { since: number | null }) => useSyncHint(props.since),
      { initialProps: initial },
    );
    expect(result.current).toBe(false);
    act(() => {
      vi.advanceTimersByTime(SYNC_HINT_AFTER_MS);
    });
    expect(result.current).toBe(true);
    rerender({ since: null });
    expect(result.current).toBe(false);
  });

  it("打开得晚也按开始时间算，不再重新等满 1 秒", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T08:00:00.000Z"));
    const since = Date.now() - SYNC_HINT_AFTER_MS - 200;
    const { result } = renderHook(() => useSyncHint(since));
    expect(result.current).toBe(true);
  });
});
