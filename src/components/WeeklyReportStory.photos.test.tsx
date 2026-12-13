/** @vitest-environment jsdom */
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

const cast: WeeklyReportCast = {
  selfName: "我",
  partnerName: "对方",
  selfColor: "#0f766e",
  partnerColor: "#a21caf",
};

const facts: WeeklyStory["facts"] = {
  span: { id: "2026-12-07", start: "2026-12-07", end: "2026-12-13" },
  selfMinutes: 60,
  partnerMinutes: 60,
  sharedMinutes: 30,
  totalMinutes: 150,
  sharedByTag: { call: 30 },
  blocks: [],
};

function story(pages: WeeklyStory["pages"]): WeeklyStory {
  return {
    span: facts.span,
    facts,
    pages,
    templateIds: {},
  };
}

const signed = story([
  { id: "signature", line: { id: "signature", main: "签名句子", sub: "周一夜饭" }, chips: [] },
  { id: "share", line: { id: "share", main: "分享句子", sub: "" }, chips: [] },
]);

const unsigned = story([
  { id: "tone", line: { id: "tone", main: "定调句子", sub: "" }, chips: [] },
  { id: "share", line: { id: "share", main: "分享句子", sub: "" }, chips: [] },
]);

const photos = [
  { id: "monpic01", date: "2026-12-07", file: "monpic01.jpg", mime: "image/jpeg", bytes: Uint8Array.from([1, 2, 3, 4]) },
  { id: "monpic02", date: "2026-12-07", file: "monpic02.jpg", mime: "image/jpeg", bytes: Uint8Array.from([5, 6, 7, 8]) },
  { id: "sunpic01", date: "2026-12-13", file: "sunpic01.jpg", mime: "image/jpeg", bytes: Uint8Array.from([9, 9]) },
];

function dotLabels() {
  return [...document.querySelectorAll(".report-dots button")].map((node) => node.getAttribute("aria-label"));
}

function photoId() {
  return document.querySelector("[data-photo-id]")?.getAttribute("data-photo-id") ?? "";
}

function stage() {
  const node = document.querySelector<HTMLElement>(".report-stage");
  if (!node) throw new Error("没有周报舞台");
  node.getBoundingClientRect = () =>
    ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 400,
      bottom: 800,
      width: 400,
      height: 800,
      toJSON() {
        return {};
      },
    }) as DOMRect;
  return node;
}

function pointer(id: number, x: number, y: number, next?: { x: number; y: number }) {
  const node = stage();
  fireEvent.pointerDown(node, { pointerId: id, clientX: x, clientY: y });
  if (next) fireEvent.pointerMove(document, { pointerId: id, clientX: next.x, clientY: next.y });
  fireEvent.pointerUp(document, { pointerId: id, clientX: next?.x ?? x, clientY: next?.y ?? y });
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
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("周报照片复盘页", () => {
  it("没有可显示的照片时不加页", () => {
    render(<WeeklyReportStory story={signed} cast={cast} onClose={vi.fn()} />);
    expect(dotLabels()).toEqual(["签名瞬间", "分享卡"]);
    expect(screen.queryByRole("button", { name: "照片" })).toBeNull();
  });

  it("有签名页时，照片页在签名瞬间和分享卡之间", () => {
    render(<WeeklyReportStory story={signed} cast={cast} photos={photos} onClose={vi.fn()} />);
    expect(dotLabels()).toEqual(["签名瞬间", "照片", "分享卡"]);
    expect(screen.getByRole("dialog", { name: "周报" })).toBeTruthy();
  });

  it("没有签名页时，照片页仍在分享卡之前", () => {
    render(<WeeklyReportStory story={unsigned} cast={cast} photos={photos} onClose={vi.fn()} />);
    expect(dotLabels()).toEqual(["定调", "照片", "分享卡"]);
  });

  it("页内按保存顺序换照片，到头才进入相邻故事页", () => {
    render(<WeeklyReportStory story={signed} cast={cast} photos={photos} onClose={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "周一夜饭" })).toBeTruthy();
    pointer(1, 300, 200);
    expect(screen.getByRole("heading", { name: "周一夜饭" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(photoId()).toBe("monpic01");
    expect(screen.getByText("12月7日")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "分享句子" })).toBeNull();
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    expect(document.querySelector(".report-art")).toBeNull();
    expect(document.querySelector("input")).toBeNull();
    expect(screen.queryByText(/滑动|点击|上一张|下一张|上传|添加/)).toBeNull();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(photoId()).toBe("monpic02");
    expect(screen.getByText("12月7日")).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(photoId()).toBe("sunpic01");
    expect(screen.getByText("12月13日")).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByRole("heading", { name: "分享句子" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "保存" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(photoId()).toBe("sunpic01");
    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(photoId()).toBe("monpic02");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(photoId()).toBe("monpic01");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByRole("heading", { name: "周一夜饭" })).toBeTruthy();
  });

  it("点右侧或左滑看下一张，点左侧或右滑看上一张", () => {
    render(<WeeklyReportStory story={signed} cast={cast} photos={photos} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "照片" }));
    expect(photoId()).toBe("monpic01");

    pointer(2, 320, 400);
    expect(photoId()).toBe("monpic02");
    pointer(3, 40, 400);
    expect(photoId()).toBe("monpic01");

    pointer(4, 240, 400, { x: 20, y: 400 });
    expect(photoId()).toBe("monpic02");
    pointer(5, 40, 400, { x: 280, y: 400 });
    expect(photoId()).toBe("monpic01");

    pointer(6, 200, 500, { x: 200, y: 200 });
    expect(photoId()).toBe("monpic02");
    pointer(7, 200, 200, { x: 210, y: 230 });
    expect(photoId()).toBe("monpic02");
  });

  it("从第一张往回、从最后一张往前才离开，其它方向的滑动也一样", () => {
    render(<WeeklyReportStory story={signed} cast={cast} photos={photos} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "照片" }));
    pointer(8, 30, 300);
    expect(screen.getByRole("heading", { name: "周一夜饭" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    pointer(9, 200, 420, { x: 200, y: 80 });
    expect(photoId()).toBe("monpic02");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(photoId()).toBe("sunpic01");
    pointer(10, 300, 300, { x: 40, y: 300 });
    expect(screen.getByRole("heading", { name: "分享句子" })).toBeTruthy();
    pointer(11, 80, 300, { x: 320, y: 300 });
    expect(photoId()).toBe("sunpic01");
  });

  it("封面仍用原来的内置图", () => {
    const covered = story([
      { id: "cover", line: { id: "cover", main: "封面句子", sub: "12月7日 — 13日" }, chips: [] },
      { id: "share", line: { id: "share", main: "分享句子", sub: "" }, chips: [] },
    ]);
    render(<WeeklyReportStory story={covered} cast={cast} photos={photos} onClose={vi.fn()} />);
    expect(document.querySelector(".report-art")?.getAttribute("src")).toBe("/weekly/cover.jpg");
    expect(screen.getByRole("heading", { name: "封面句子" })).toBeTruthy();
  });
});
