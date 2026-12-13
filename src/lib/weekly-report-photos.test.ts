import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { DayMemory } from "@/lib/config";
import { encryptBytes, encryptPayload, digestBytes } from "@/lib/sync/crypto";
import { buildWeeklyStory, type StoryPage } from "@/lib/weekly-report";
import { emptyWeeklyReportState } from "@/lib/weekly-report-state";
import {
  collectWeekPhotoRefs,
  loadWeekReviewPhotos,
  photoGestureCommit,
  resolveWeekPhotoBytes,
  reviewStep,
  storyViews,
  type RemotePhotoDay,
  type WeekPhotoRef,
} from "@/lib/weekly-report-photos";

const CODE = "NIANNIAN";
const SPAN = { start: "2026-12-07", end: "2026-12-13" };

function memory(
  date: string,
  photos: DayMemory["photos"],
  updatedAt = "2026-12-13T00:00:00.000Z",
): DayMemory {
  return { date, note: "", updatedAt, photos };
}

function pic(id: string, bytes = 4): DayMemory["photos"][number] {
  return { id, file: `${id}.jpg`, mime: "image/jpeg", bytes };
}

function page(id: StoryPage["id"], main = id): StoryPage {
  return { id, line: { id, main, sub: "" }, chips: [] };
}

function viewIds(pages: StoryPage[], includePhotos: boolean) {
  return storyViews(pages, includePhotos).map((view) => (view.kind === "photos" ? "photos" : view.page.id));
}

describe("照片复盘插在签名瞬间和分享卡之间", () => {
  const full = [
    page("cover"),
    page("tone"),
    page("shared"),
    page("lamps"),
    page("signature"),
    page("share"),
  ];

  it("有照片时放在签名瞬间之后、分享卡之前", () => {
    expect(viewIds(full, true)).toEqual([
      "cover",
      "tone",
      "shared",
      "lamps",
      "signature",
      "photos",
      "share",
    ]);
  });

  it("没有签名页时放在分享卡之前", () => {
    expect(viewIds([page("cover"), page("tone"), page("lamps"), page("share")], true)).toEqual([
      "cover",
      "tone",
      "lamps",
      "photos",
      "share",
    ]);
  });

  it("没有照片就不加这一页，也不改原页序", () => {
    const pages = [page("cover"), page("signature"), page("share")];
    expect(viewIds(pages, false)).toEqual(["cover", "signature", "share"]);
    storyViews(pages, true);
    expect(pages.map((item) => item.id)).toEqual(["cover", "signature", "share"]);
  });

  it("定稿故事仍然不含照片页", () => {
    const story = buildWeeklyStory(
      [],
      { id: SPAN.start, start: SPAN.start, end: SPAN.end },
      {},
      emptyWeeklyReportState(),
    );
    expect(story.pages.map((item) => item.id)).not.toContain("photos");
    expect(story.pages[story.pages.length - 1]?.id).toBe("share");
  });
});

describe("这一周的照片按日期再按保存顺序", () => {
  it("只收周一到周日，同一天保持数组里的先后", () => {
    const refs = collectWeekPhotoRefs(
      [
        memory("2026-12-14", [pic("nextmon1")]),
        memory("2026-12-13", [pic("sunpic01")]),
        memory("2026-12-06", [pic("lastsun1")]),
        memory("2026-12-07", [pic("monpic02"), pic("monpic01")]),
      ],
      [],
      SPAN,
    );
    expect(refs.map((item) => item.id)).toEqual(["monpic02", "monpic01", "sunpic01"]);
    expect(refs.map((item) => item.date)).toEqual(["2026-12-07", "2026-12-07", "2026-12-13"]);
  });

  it("这一周没有照片时列表为空", () => {
    expect(collectWeekPhotoRefs([memory("2026-12-01", [pic("oldpic01")])], [], SPAN)).toEqual([]);
    expect(collectWeekPhotoRefs([memory("2026-12-08", [])], [], SPAN)).toEqual([]);
  });

  it("本地这份更新，就沿用本地顺序，只在大小一致时带上哈希", () => {
    const remote: RemotePhotoDay[] = [
      {
        date: "2026-12-08",
        updatedAt: "2026-12-08T01:00:00.000Z",
        photos: [
          {
            date: "2026-12-08",
            id: "wedpic9z",
            file: "wedpic01.jpg",
            mime: "image/jpeg",
            bytes: 4,
            hash: "ab".repeat(32),
          },
          {
            date: "2026-12-08",
            id: "wedpic02",
            file: "wedpic02.jpg",
            mime: "image/jpeg",
            bytes: 9,
            hash: "cd".repeat(32),
          },
        ],
      },
    ];
    const refs = collectWeekPhotoRefs(
      [
        memory("2026-12-08", [pic("wedpic01", 4), pic("wedpic02", 4)], "2026-12-09T01:00:00.000Z"),
      ],
      remote,
      SPAN,
    );
    expect(refs.map((item) => item.id)).toEqual(["wedpic01", "wedpic02"]);
    expect(refs[0]?.hash).toBe("ab".repeat(32));
    expect(refs[1]?.hash).toBeUndefined();
    expect(refs[1]?.bytes).toBe(4);
  });

  it("删掉的这一天不再进入复盘，之后又记上的还在", () => {
    const remote: RemotePhotoDay[] = [
      {
        date: "2026-12-08",
        updatedAt: "2026-12-08T01:00:00.000Z",
        photos: [
          {
            date: "2026-12-08",
            id: "wedpic01",
            file: "wedpic01.jpg",
            mime: "image/jpeg",
            bytes: 4,
            hash: "ab".repeat(32),
          },
        ],
      },
    ];
    const removed = collectWeekPhotoRefs([], remote, SPAN, {
      "2026-12-08": "2026-12-09T00:00:00.000Z",
    });
    expect(removed).toEqual([]);
    const rewritten = collectWeekPhotoRefs(
      [memory("2026-12-08", [pic("wedpic01")], "2026-12-10T01:00:00.000Z")],
      remote,
      SPAN,
      { "2026-12-08": "2026-12-09T00:00:00.000Z" },
    );
    expect(rewritten.map((item) => item.id)).toEqual(["wedpic01"]);
  });

  it("服务器上的这一天更新，就按那边的保存顺序", () => {
    const remote: RemotePhotoDay[] = [
      {
        date: "2026-12-08",
        updatedAt: "2026-12-10T01:00:00.000Z",
        photos: [
          {
            date: "2026-12-08",
            id: "wedpic02",
            file: "wedpic02.jpg",
            mime: "image/jpeg",
            bytes: 4,
            hash: "cd".repeat(32),
          },
        ],
      },
    ];
    const refs = collectWeekPhotoRefs(
      [memory("2026-12-08", [pic("wedpic01")], "2026-12-08T01:00:00.000Z")],
      remote,
      SPAN,
    );
    expect(refs.map((item) => `${item.id}:${item.hash}`)).toEqual([`wedpic02:${"cd".repeat(32)}`]);
  });
});

describe("页内前后翻，到头才离开", () => {
  it("中间一张只在页内移动", () => {
    expect(reviewStep({ direction: 1, photoIndex: 1, photoCount: 3 })).toEqual({ kind: "photo", index: 2 });
    expect(reviewStep({ direction: -1, photoIndex: 1, photoCount: 3 })).toEqual({ kind: "photo", index: 0 });
  });

  it("第一张往回、最后一张往前，才离开这一页", () => {
    expect(reviewStep({ direction: -1, photoIndex: 0, photoCount: 3 })).toEqual({ kind: "leave" });
    expect(reviewStep({ direction: 1, photoIndex: 2, photoCount: 3 })).toEqual({ kind: "leave" });
    expect(reviewStep({ direction: 1, photoIndex: 0, photoCount: 1 })).toEqual({ kind: "leave" });
  });

  it("短距离不算翻过一张", () => {
    expect(photoGestureCommit(20)).toBe(false);
    expect(photoGestureCommit(160)).toBe(true);
  });
});

describe("照片先读本地，缺失再下载", () => {
  const good = Uint8Array.from([1, 2, 3, 4]);

  async function hashed() {
    return digestBytes(good);
  }

  function ref(hash?: string, bytes = good.byteLength): WeekPhotoRef {
    return {
      date: "2026-12-07",
      id: "monpic01",
      file: "monpic01.jpg",
      mime: "image/jpeg",
      bytes,
      hash,
    };
  }

  it("本地大小和哈希都对，就不再下载", async () => {
    const hash = await hashed();
    const fetchBlob = vi.fn(async () => ({ ok: true as const, payload: "unused" }));
    const write = vi.fn(async () => {});
    const photos = await resolveWeekPhotoBytes({
      refs: [ref(hash)],
      inviteCode: CODE,
      read: async () => good,
      write,
      fetchBlob,
    });
    expect(photos.map((item) => item.id)).toEqual(["monpic01"]);
    expect(photos[0]?.bytes).toEqual(good);
    expect(fetchBlob).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("本地缺失时下载、核对并写回", async () => {
    const hash = await hashed();
    const payload = await encryptBytes(CODE, good);
    const write = vi.fn(async () => {});
    const fetchBlob = vi.fn(async () => ({ ok: true as const, payload }));
    const photos = await resolveWeekPhotoBytes({
      refs: [ref(hash)],
      inviteCode: CODE,
      read: async () => null,
      write,
      fetchBlob,
    });
    expect(fetchBlob).toHaveBeenCalledWith(hash);
    expect(write).toHaveBeenCalledWith("2026-12-07", "monpic01.jpg", good);
    expect(photos[0]?.bytes).toEqual(good);
  });

  it("本地大小或哈希对不上时改去下载", async () => {
    const hash = await hashed();
    const payload = await encryptBytes(CODE, good);
    const fetchBlob = vi.fn(async () => ({ ok: true as const, payload }));
    const write = vi.fn(async () => {});
    const wrongSize = await resolveWeekPhotoBytes({
      refs: [ref(hash)],
      inviteCode: CODE,
      read: async () => Uint8Array.from([1]),
      write,
      fetchBlob,
    });
    const wrongHash = await resolveWeekPhotoBytes({
      refs: [ref(hash)],
      inviteCode: CODE,
      read: async () => Uint8Array.from([9, 9, 9, 9]),
      write,
      fetchBlob,
    });
    expect(wrongSize[0]?.bytes).toEqual(good);
    expect(wrongHash[0]?.bytes).toEqual(good);
    expect(fetchBlob).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("下载失败或解不开就跳过，不写坏数据", async () => {
    const hash = await hashed();
    const write = vi.fn(async () => {});
    const failed = await resolveWeekPhotoBytes({
      refs: [ref(hash), { ...ref(hash), id: "monpic02", file: "monpic02.jpg", hash: "ff".repeat(32) }],
      inviteCode: CODE,
      read: async () => null,
      write,
      fetchBlob: async (asked) => (asked === hash ? { ok: false as const } : { ok: true as const, payload: "!!!" }),
    });
    const tampered = await encryptBytes(CODE, Uint8Array.from([8, 8, 8, 8]));
    const mismatched = await resolveWeekPhotoBytes({
      refs: [ref(hash)],
      inviteCode: CODE,
      read: async () => null,
      write,
      fetchBlob: async () => ({ ok: true as const, payload: tampered }),
    });
    expect(failed).toEqual([]);
    expect(mismatched).toEqual([]);
    expect(write).not.toHaveBeenCalled();
  });

  it("一张失败不影响后面能打开的，全部失败则没有可显示的照片", async () => {
    const hash = await hashed();
    const payload = await encryptBytes(CODE, good);
    const photos = await resolveWeekPhotoBytes({
      refs: [
        ref(hash),
        { ...ref(hash), id: "monpic02", file: "monpic02.jpg", hash: "ee".repeat(32) },
      ],
      inviteCode: CODE,
      read: async (_date, file) => (file === "monpic02.jpg" ? null : good),
      write: async () => {},
      fetchBlob: async (asked) => (asked === hash ? { ok: true as const, payload } : { ok: false as const }),
    });
    expect(photos.map((item) => item.id)).toEqual(["monpic01"]);
    const none = await resolveWeekPhotoBytes({
      refs: [ref(hash)],
      inviteCode: CODE,
      read: async () => null,
      write: async () => {
        throw new Error("磁盘满了");
      },
      fetchBlob: async () => ({ ok: false as const }),
    });
    expect(none).toEqual([]);
  });

  it("没有哈希又读不到本地时跳过，不再请求照片块", async () => {
    const fetchBlob = vi.fn(async () => ({ ok: false as const }));
    const photos = await resolveWeekPhotoBytes({
      refs: [ref(undefined)],
      inviteCode: CODE,
      read: async () => null,
      write: async () => {},
      fetchBlob,
    });
    expect(photos).toEqual([]);
    expect(fetchBlob).not.toHaveBeenCalled();
  });
});

describe("打开周报时组装这一周的照片", () => {
  it("从房间切片拿到哈希，本地没有就下载并写回", async () => {
    const good = Uint8Array.from([4, 5, 6, 7]);
    const hash = await digestBytes(good);
    const payload = await encryptPayload(CODE, {
      dayMemories: [
        {
          date: "2026-12-07",
          note: "",
          updatedAt: "2026-12-07T08:00:00.000Z",
          photos: [
            { id: "monpic01", file: "monpic01.jpg", mime: "image/jpeg", bytes: good.byteLength, hash },
          ],
        },
        {
          date: "2026-11-30",
          note: "",
          updatedAt: "2026-11-30T08:00:00.000Z",
          photos: [
            { id: "oldpic001", file: "oldpic001.jpg", mime: "image/jpeg", bytes: 4, hash },
          ],
        },
      ],
    });
    const blob = await encryptBytes(CODE, good);
    const fetchBlob = vi.fn(async () => ({ ok: true as const, payload: blob }));
    const write = vi.fn(async () => {});
    const photos = await loadWeekReviewPhotos({
      span: SPAN,
      memories: [],
      inviteCode: CODE,
      read: async () => null,
      write,
      fetchBlob,
      fetchPayloads: async () => [payload, "not-a-slice"],
    });
    expect(photos.map((item) => item.id)).toEqual(["monpic01"]);
    expect(write).toHaveBeenCalledWith("2026-12-07", "monpic01.jpg", good);
    expect(fetchBlob).toHaveBeenCalledTimes(1);
  });

  it("切片里已经删掉的这一天不下载", async () => {
    const hash = "ab".repeat(32);
    const payload = await encryptPayload(CODE, {
      dayMemories: [
        {
          date: "2026-12-08",
          note: "",
          updatedAt: "2026-12-08T01:00:00.000Z",
          photos: [{ id: "wedpic01", file: "wedpic01.jpg", mime: "image/jpeg", bytes: 4, hash }],
        },
      ],
      deletedDayMemories: { "2026-12-08": "2026-12-09T00:00:00.000Z" },
    });
    const fetchBlob = vi.fn(async () => ({ ok: false as const }));
    const photos = await loadWeekReviewPhotos({
      span: SPAN,
      memories: [],
      inviteCode: CODE,
      fetchBlob,
      fetchPayloads: async () => [payload],
    });
    expect(photos).toEqual([]);
    expect(fetchBlob).not.toHaveBeenCalled();
  });

  it("本地已经对得上就不下载照片块", async () => {
    const good = Uint8Array.from([4, 5, 6, 7]);
    const hash = await digestBytes(good);
    const payload = await encryptPayload(CODE, {
      dayMemories: [
        {
          date: "2026-12-09",
          note: "",
          updatedAt: "2026-12-09T08:00:00.000Z",
          photos: [{ id: "thupic01", file: "thupic01.jpg", mime: "image/jpeg", bytes: 4, hash }],
        },
      ],
    });
    const fetchBlob = vi.fn(async () => ({ ok: true as const, payload: "unused" }));
    const photos = await loadWeekReviewPhotos({
      span: SPAN,
      memories: [memory("2026-12-09", [pic("thupic01", 4)], "2026-12-09T09:00:00.000Z")],
      inviteCode: CODE,
      read: async () => good,
      write: async () => {},
      fetchBlob,
      fetchPayloads: async () => [payload],
    });
    expect(photos.map((item) => item.date)).toEqual(["2026-12-09"]);
    expect(fetchBlob).not.toHaveBeenCalled();
  });

  it("只读取已有照片块，不上传、不改定稿", () => {
    const src = readFileSync(new URL("./weekly-report-photos.ts", import.meta.url), "utf8");
    expect(src).toContain("fetchPhotoBlob");
    expect(src).not.toContain("pushPhotoBlob");
    expect(src).not.toContain("pushMemberSlice");
    expect(src).not.toContain("ensureWeeklyReport");
    const settings = readFileSync(new URL("../pages/SettingsPage.tsx", import.meta.url), "utf8");
    expect(settings).toContain("loadWeekReviewPhotos");
    expect(settings).toContain("photos={reportPhotos}");
    expect(settings).toContain("deletedDayMemories: current.deletedDayMemories");
    const story = readFileSync(new URL("../components/WeeklyReportStory.tsx", import.meta.url), "utf8");
    expect(story).toContain('cover: "/weekly/cover.jpg"');
    expect(story).toContain('signature: "/weekly/monday-light.jpg"');
    expect(story).toContain("念念笔记-周报.png");
    expect(story).not.toContain("滑动翻页");
  });
});
