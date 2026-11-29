/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReleaseInfo } from "@/lib/update/release";

const downloadAndInstall = vi.fn(async () => {});
const check = vi.fn(async (options?: unknown) => ({ downloadAndInstall, options }));

vi.mock("@tauri-apps/plugin-updater", () => ({
  check: (options?: unknown) => check(options),
}));

vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: vi.fn(async () => {}),
}));

const release: ReleaseInfo = {
  version: "0.2.7",
  notes: "",
  htmlUrl: "https://github.com/BIANG-qilie/ScheduleMINI/releases/tag/v0.2.7",
  publishedAt: null,
  assets: [],
};

describe("桌面更新器清单请求", () => {
  afterEach(() => {
    check.mockClear();
    downloadAndInstall.mockClear();
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("查清单时发送 no-store，下载安装包时不带这份请求头", async () => {
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    const { installRelease } = await import("@/lib/update/install");
    await installRelease(release, () => {});
    expect(check).toHaveBeenCalledWith({
      headers: {
        "Cache-Control": "no-store",
        Pragma: "no-cache",
      },
    });
    expect(downloadAndInstall).toHaveBeenCalledWith(expect.any(Function), { headers: {} });
  });
});
