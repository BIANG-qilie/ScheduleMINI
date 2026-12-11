/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeeklyStory } from "@/lib/weekly-report";
import type { WeeklyReportCast } from "@/lib/weekly-report-room";
import { WeeklyReportStory } from "@/components/WeeklyReportStory";

const audio = vi.hoisted(() => {
  const music = { stop: vi.fn(), setMuted: vi.fn() };
  return { music, startWeeklyReportMusic: vi.fn(() => music) };
});

vi.mock("@/lib/weekly-report-audio", () => ({
  startWeeklyReportMusic: audio.startWeeklyReportMusic,
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  save: vi.fn(),
}));

const story: WeeklyStory = {
  span: { id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" },
  facts: {
    span: { id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" },
    selfMinutes: 120,
    partnerMinutes: 80,
    sharedMinutes: 40,
    totalMinutes: 240,
    sharedByTag: { call: 40 },
    blocks: [],
  },
  pages: [
    { id: "cover", line: { id: "cover", main: "封面句子", sub: "2026.11.30 — 12.06" }, chips: [] },
    { id: "tone", line: { id: "tone", main: "定调句子", sub: "" }, chips: [] },
    { id: "share", line: { id: "share", main: "分享句子", sub: "" }, chips: [] },
  ],
  templateIds: {},
};

const cast: WeeklyReportCast = {
  selfName: "我",
  partnerName: "对方",
  selfColor: "#0f766e",
  partnerColor: "#a21caf",
};

function renderStory() {
  const onClose = vi.fn();
  render(<WeeklyReportStory story={story} cast={cast} onClose={onClose} />);
  return onClose;
}

beforeEach(() => {
  let extra = 0;
  const realNow = performance.now.bind(performance);
  vi.spyOn(performance, "now").mockImplementation(() => realNow() + extra);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    extra += 500;
    callback(realNow() + extra);
    return extra;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  audio.startWeeklyReportMusic.mockClear();
  audio.music.stop.mockClear();
  audio.music.setMuted.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("手机周报跟手翻页", () => {
  it("手指在 document 上纵向或横向移动时页跟着走，越过阈值就落到下一页", () => {
    renderStory();
    const stage = document.querySelector<HTMLElement>(".report-stage");
    expect(stage).toBeTruthy();
    fireEvent.pointerDown(stage!, { pointerId: 3, clientX: 180, clientY: 420 });
    fireEvent.pointerMove(document, { pointerId: 3, clientX: 180, clientY: 180 });
    const leaf = document.querySelector<HTMLElement>("[data-report-sheet='leaf']");
    expect(leaf?.style.transform).toMatch(/rotateX\(/);
    fireEvent.pointerUp(document, { pointerId: 3, clientX: 180, clientY: 180 });
    expect(screen.getByRole("heading", { name: "定调句子" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "封面句子" })).toBeNull();

    fireEvent.pointerDown(stage!, { pointerId: 4, clientX: 300, clientY: 300 });
    fireEvent.pointerMove(document, { pointerId: 4, clientX: 40, clientY: 300 });
    fireEvent.pointerUp(document, { pointerId: 4, clientX: 40, clientY: 300 });
    expect(screen.getByRole("heading", { name: "分享句子" })).toBeTruthy();
  });

  it("没越过阈值就回到本页，第一页不能再往前", () => {
    renderStory();
    const stage = document.querySelector<HTMLElement>(".report-stage")!;
    fireEvent.pointerDown(stage, { pointerId: 5, clientX: 120, clientY: 300 });
    fireEvent.pointerMove(document, { pointerId: 5, clientX: 120, clientY: 276 });
    fireEvent.pointerUp(document, { pointerId: 5, clientX: 120, clientY: 276 });
    expect(screen.getByRole("heading", { name: "封面句子" })).toBeTruthy();
    expect(document.querySelector("[data-report-sheet='leaf']")).toBeNull();

    fireEvent.pointerDown(stage, { pointerId: 6, clientX: 120, clientY: 200 });
    fireEvent.pointerMove(document, { pointerId: 6, clientX: 120, clientY: 460 });
    fireEvent.pointerUp(document, { pointerId: 6, clientX: 120, clientY: 460 });
    expect(screen.getByRole("heading", { name: "封面句子" })).toBeTruthy();
    expect(document.querySelector("[data-report-sheet='leaf']")).toBeNull();
  });

  it("按下后捕获指针，移动监听是非 passive，页点和关闭、方向键仍可用", () => {
    const proto = HTMLElement.prototype as HTMLElement & {
      setPointerCapture: (pointerId: number) => void;
    };
    const original = proto.setPointerCapture;
    const captured: HTMLElement[] = [];
    proto.setPointerCapture = function capture(this: HTMLElement) {
      captured.push(this);
    };
    const added: Array<{ type: string; passive?: boolean }> = [];
    const realAdd = document.addEventListener.bind(document);
    vi.spyOn(document, "addEventListener").mockImplementation((type, listener, options) => {
      const passive =
        typeof options === "object" && options ? (options as AddEventListenerOptions).passive : undefined;
      added.push({ type: String(type), passive });
      realAdd(type, listener as EventListener, options);
    });
    const onClose = renderStory();
    const stage = document.querySelector<HTMLElement>(".report-stage")!;
    fireEvent.pointerDown(stage, { pointerId: 8, clientX: 20, clientY: 20 });
    expect(captured).toHaveLength(1);
    expect(captured[0]?.classList.contains("report-stage")).toBe(true);
    expect(added).toContainEqual({ type: "pointermove", passive: false });
    fireEvent.pointerUp(document, { pointerId: 8, clientX: 20, clientY: 20 });

    fireEvent.click(screen.getByRole("button", { name: "定调" }));
    expect(screen.getByRole("heading", { name: "定调句子" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByRole("heading", { name: "封面句子" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByRole("heading", { name: "定调句子" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    proto.setPointerCapture = original;
  });

  it("翻页接着播，关掉故事就停，喇叭可以静音且没有文字", () => {
    const { unmount } = render(<WeeklyReportStory story={story} cast={cast} onClose={vi.fn()} />);
    expect(audio.startWeeklyReportMusic).toHaveBeenCalledTimes(1);
    expect(audio.startWeeklyReportMusic).toHaveBeenCalledWith(story.facts);
    const stage = document.querySelector<HTMLElement>(".report-stage")!;
    fireEvent.pointerDown(stage, { pointerId: 9, clientX: 200, clientY: 400 });
    fireEvent.pointerMove(document, { pointerId: 9, clientX: 200, clientY: 80 });
    fireEvent.pointerUp(document, { pointerId: 9, clientX: 200, clientY: 80 });
    expect(audio.startWeeklyReportMusic).toHaveBeenCalledTimes(1);
    const mute = screen.getByRole("button", { name: "静音" });
    expect(mute.textContent?.trim()).toBe("");
    expect(mute.querySelector("svg")).toBeTruthy();
    fireEvent.click(mute);
    expect(audio.music.setMuted).toHaveBeenCalledWith(true);
    expect(screen.getByRole("button", { name: "开声音" })).toBeTruthy();
    unmount();
    expect(audio.music.stop).toHaveBeenCalled();
  });

  it("页可以滑，浏览器不把触摸收成滚动", () => {
    const css = readFileSync(path.join(process.cwd(), "src/components/weekly-report.css"), "utf8");
    const stage = css.match(/\.report-stage \{[^}]+\}/)?.[0] ?? "";
    expect(stage).toContain("touch-action: none");
  });
});
