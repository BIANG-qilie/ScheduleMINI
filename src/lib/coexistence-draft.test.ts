import { describe, expect, it } from "vitest";
import {
  coexistenceItemFromDraft,
  draftFromCoexistenceFields,
  previewCoexistenceDraft,
  validateCoexistenceItemDraft,
  type CoexistenceItemDraft,
} from "@/lib/coexistence-draft";
import { buildCoexistenceSharedItemFields } from "@/lib/config";

function draft(patch: Partial<CoexistenceItemDraft> = {}): CoexistenceItemDraft {
  return {
    title: "共处",
    note: "净时长 10 分钟",
    date: "2026-12-13",
    start: "08:40",
    end: "10:21",
    tag: "life",
    owner: "shared",
    ...patch,
  };
}

describe("previewCoexistenceDraft", () => {
  it("预填和直接记入时会写入的字段相同", () => {
    const current = {
      id: "c1",
      startedAt: "2026-12-13T08:40:00.000Z",
      pauses: [
        {
          pausedAt: "2026-12-13T09:00:00.000Z",
          resumedAt: "2026-12-13T09:10:00.000Z",
        },
      ],
    };
    const now = new Date("2026-12-13T10:21:00.000Z");
    const preview = previewCoexistenceDraft(current, now);
    const fields = buildCoexistenceSharedItemFields({
      ...current,
      endedAt: now.toISOString(),
    });
    expect(preview.draft).toEqual(draftFromCoexistenceFields(fields));
    expect(preview.netLabel).toBe(fields.note);
    expect(preview.draft).toMatchObject({
      title: "共处",
      owner: "shared",
      tag: "life",
      date: "2026-12-13",
      start: "08:40",
      end: "10:21",
    });
    expect(preview.draft.note).toMatch(/净时长/);
  });
});

describe("validateCoexistenceItemDraft", () => {
  it("接受壁钟跨日：结束钟点早于开始", () => {
    expect(
      validateCoexistenceItemDraft(
        draft({ date: "2026-12-13", start: "23:30", end: "01:15" }),
      ),
    ).toBeNull();
  });

  it("禁止开始和结束相同", () => {
    expect(
      validateCoexistenceItemDraft(draft({ start: "10:21", end: "10:21" })),
    ).toBe("结束时间不能与开始时间相同");
  });

  it("截断点跟着预填写进日程，内容空着也可以", () => {
    const nodes = { cuts: ["09:10"], texts: ["", ""] };
    const now = new Date("2026-12-13T10:21:00.000Z");
    const preview = previewCoexistenceDraft(
      {
        id: "c1",
        startedAt: "2026-12-13T08:40:00.000Z",
        pauses: [],
        coexistenceNodes: nodes,
      },
      now,
    );
    expect(preview.draft.nodes).toEqual(nodes);
    expect(validateCoexistenceItemDraft(preview.draft)).toBeNull();
    expect(coexistenceItemFromDraft(preview.draft).coexistenceNodes).toEqual(nodes);
  });

  it("截断点落在结束上时不能填入", () => {
    expect(
      validateCoexistenceItemDraft(
        draft({ nodes: { cuts: ["10:21"], texts: ["", ""] } }),
      ),
    ).toMatch(/10:21/);
  });

  it("没有节点时不带这个字段", () => {
    expect(coexistenceItemFromDraft(draft())).not.toHaveProperty("coexistenceNodes");
  });

  it("空标题、空日期、坏时间沿用日程表单的提示", () => {
    expect(validateCoexistenceItemDraft(draft({ title: "  " }))).toBe("请填写标题");
    expect(validateCoexistenceItemDraft(draft({ date: "" }))).toBe("请选择日期");
    expect(validateCoexistenceItemDraft(draft({ start: "", end: "10:21" }))).toBe(
      "请填写开始和结束时间",
    );
  });
});
