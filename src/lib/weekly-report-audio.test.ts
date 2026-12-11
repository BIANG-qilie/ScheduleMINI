/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WeekFacts } from "@/lib/weekly-report";
import { composeWeeklyScore } from "@/lib/weekly-report-score";
import {
  playWeeklyScore,
  resetWeeklyReportAudio,
  startWeeklyReportMusic,
  unlockWeeklyReportAudio,
} from "@/lib/weekly-report-audio";

type GainCall = { value: number; time: number };

class FakeParam {
  calls: GainCall[] = [];
  setValueAtTime(value: number, time: number) {
    this.calls.push({ value, time });
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this.calls.push({ value, time });
  }
  linearRampToValueAtTime() {}
  cancelScheduledValues() {}
}

class FakeNode {
  type: OscillatorType = "sine";
  frequency = new FakeParam();
  gain = new FakeParam();
  onended: (() => void) | null = null;
  stopped = false;
  connect(node: FakeNode) {
    return node;
  }
  start() {}
  stop() {
    this.stopped = true;
    this.onended?.();
  }
}

class FakeContext {
  state: AudioContextState = "running";
  currentTime = 1;
  destination = new FakeNode();
  oscillators: FakeNode[] = [];
  gains: FakeNode[] = [];
  listeners = new Map<string, Set<() => void>>();
  resume = vi.fn(() => Promise.resolve());
  close = vi.fn(() => {
    this.state = "closed";
    return Promise.resolve();
  });

  createOscillator() {
    const node = new FakeNode();
    this.oscillators.push(node);
    return node;
  }
  createGain() {
    const node = new FakeNode();
    this.gains.push(node);
    return node;
  }
  addEventListener(type: string, listener: () => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type: string) {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }
}

const week: WeekFacts = {
  span: { id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" },
  selfMinutes: 100,
  partnerMinutes: 80,
  sharedMinutes: 40,
  totalMinutes: 220,
  sharedByTag: { call: 40 },
  blocks: [],
};

afterEach(() => {
  resetWeeklyReportAudio();
  vi.unstubAllGlobals();
});

describe("周报合成播放", () => {
  it("用方波和三角波把这首曲子排进音频图，静音把总音量收到 0，停止会停掉音", () => {
    const ctx = new FakeContext();
    const music = playWeeklyScore(composeWeeklyScore(week), ctx as unknown as AudioContext);
    const types = new Set(ctx.oscillators.map((node) => node.type));
    expect(types.has("square")).toBe(true);
    expect(types.has("triangle")).toBe(true);
    expect(ctx.oscillators.length).toBeGreaterThan(10);
    const master = ctx.gains[0];
    expect(master?.gain.calls.some((call) => call.value > 0)).toBe(true);
    music.setMuted(true);
    expect(master?.gain.calls[master.gain.calls.length - 1]?.value).toBe(0);
    music.stop();
    expect(ctx.oscillators.every((node) => node.stopped)).toBe(true);
    music.stop();
  });

  it("上下文还被拦住时不排音符，放开之后才开始", () => {
    const ctx = new FakeContext();
    ctx.state = "suspended";
    ctx.resume = vi.fn(() => Promise.reject(new Error("blocked")));
    vi.stubGlobal("AudioContext", function AudioContext() {
      return ctx;
    });
    unlockWeeklyReportAudio();
    const music = startWeeklyReportMusic(week);
    expect(ctx.oscillators).toHaveLength(0);
    ctx.state = "running";
    ctx.emit("statechange");
    expect(ctx.oscillators.length).toBeGreaterThan(0);
    music.setMuted(true);
    const masterCalls = ctx.gains[0]?.gain.calls ?? [];
    expect(masterCalls[masterCalls.length - 1]?.value).toBe(0);
    music.stop();
    expect(ctx.oscillators.every((node) => node.stopped)).toBe(true);
  });

  it("没有音频上下文时静音开关和停止都不抛", () => {
    const music = startWeeklyReportMusic(week);
    music.setMuted(true);
    music.stop();
  });
});
