/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DayReplayEntry } from "@/components/DayReplayEntry";
import { CALL_ALLOWLIST_STORAGE_KEY } from "@/lib/call-allowlist";
import { APP_TAG_MEMORY_KEY } from "@/lib/app-tag-memory";
import { REPLAY_MARKS_KEY } from "@/lib/replay-marks";
import { on26 } from "@/lib/day-replay.fixtures";

afterEach(() => {
  cleanup();
});

function choice(group: string, name: string) {
  return within(screen.getByRole("group", { name: group })).getByRole("button", {
    name,
  });
}

describe("DayReplayEntry", () => {
  it("shows no UI when the Android bridge is missing", () => {
    const { container } = render(
      <DayReplayEntry onCommit={() => undefined} bridge={null} open trigger={null} />,
    );
    expect(container.childNodes).toHaveLength(0);
  });

  it("keeps one short sentence and swipeable cue cards", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();
    const memory = new Map<string, string>([
      [CALL_ALLOWLIST_STORAGE_KEY, JSON.stringify(["+8613800138000"])],
    ]);
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    const readDay = () =>
      JSON.stringify({
        ok: true,
        queryTime: on26(18, 0),
        events: [
          {
            type: 1,
            packageName: "com.tencent.mm",
            timestamp: on26(9, 0),
            label: "微信",
          },
          {
            type: 2,
            packageName: "com.tencent.mm",
            timestamp: on26(9, 32),
            label: "微信",
          },
          {
            type: 1,
            packageName: "com.android.chrome",
            timestamp: on26(10, 0),
            label: "Chrome",
          },
          {
            type: 2,
            packageName: "com.android.chrome",
            timestamp: on26(10, 40),
            label: "Chrome",
          },
        ],
        calls: [],
      });
    render(
      <DayReplayEntry
        open
        onOpenChange={() => undefined}
        onCommit={onCommit}
        bridge={{ readDay }}
        storage={storage}
        trigger={null}
      />,
    );
    expect(
      screen.getByText("对照手机记录，勾选要留下的时段。"),
    ).toBeTruthy();
    expect(screen.getByRole("tab", { name: "今天" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "昨天" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "前天" })).toBeTruthy();
    expect(screen.getByTestId("replay-cue-card")).toBeTruthy();
    expect(screen.getByText("线索 · 微信")).toBeTruthy();
    expect((screen.getByLabelText("微信的标题") as HTMLInputElement).value).toBe(
      "微信",
    );
    expect(choice("微信的标签", "其他").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("replay-cue-card").style.transform).toBe("");

    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "下一条" }));
    expect(screen.getByText("线索 · Chrome")).toBeTruthy();
    // 滑走后勾选仍在第一张
    await user.click(screen.getByRole("button", { name: "上一条" }));
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);

    await user.click(choice("微信的标签", "社交"));
    await user.click(screen.getByRole("button", { name: "记下勾选的" }));
    expect(onCommit).toHaveBeenCalledTimes(1);
    const drafts = onCommit.mock.calls[0][0] as Record<string, unknown>[];
    expect(drafts[0]).toMatchObject({
      title: "微信",
      tag: "social",
      recurrence: "once",
      owner: "self",
    });
    expect(JSON.parse(memory.get(APP_TAG_MEMORY_KEY)!)).toEqual({
      "com.tencent.mm": { tag: "social", owner: "self" },
    });
    expect(drafts[0]).not.toHaveProperty("gamePlatform");
  });

  it("points empty allowlist to settings data, without an editor", async () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    render(
      <DayReplayEntry
        open
        onOpenChange={() => undefined}
        onCommit={() => undefined}
        bridge={{
          readDay: () =>
            JSON.stringify({
              ok: true,
              queryTime: on26(12, 0),
              events: [],
              calls: [],
            }),
        }}
        storage={storage}
        trigger={null}
      />,
    );
    expect(
      screen.getByText("号码名单为空时通话不会出现；到 设置 → 数据 里改。"),
    ).toBeTruthy();
    expect(screen.queryByLabelText("名单号码")).toBeNull();
    expect(screen.queryByRole("button", { name: "加入" })).toBeNull();
  });

  it("does not update app-tag memory when commit fails", async () => {
    const user = userEvent.setup();
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    render(
      <DayReplayEntry
        open
        onOpenChange={() => undefined}
        onCommit={async () => {
          throw new Error("write failed");
        }}
        bridge={{
          readDay: () =>
            JSON.stringify({
              ok: true,
              queryTime: on26(12, 0),
              events: [
                {
                  type: 1,
                  packageName: "com.tencent.mm",
                  timestamp: on26(9, 0),
                  label: "微信",
                },
                {
                  type: 2,
                  packageName: "com.tencent.mm",
                  timestamp: on26(9, 32),
                  label: "微信",
                },
              ],
              calls: [],
            }),
        }}
        storage={storage}
        trigger={null}
      />,
    );
    await user.click(choice("微信的标签", "生活"));
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "记下勾选的" }));
    expect(memory.get(APP_TAG_MEMORY_KEY)).toBeUndefined();
    expect(readMarks(memory)).toEqual([]);
    expect(screen.getByText("没写进去，本机分类没改。")).toBeTruthy();
  });

  it("shows a saved cue later, unchecked, with 已补录", async () => {
    const user = userEvent.setup();
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    const readDay = () =>
      JSON.stringify({
        ok: true,
        queryTime: on26(18, 0),
        events: [
          {
            type: 1,
            packageName: "com.tencent.mm",
            timestamp: on26(9, 0),
            label: "微信",
          },
          {
            type: 2,
            packageName: "com.tencent.mm",
            timestamp: on26(9, 32),
            label: "微信",
          },
          {
            type: 1,
            packageName: "com.ss.android.ugc.aweme",
            timestamp: on26(10, 0),
            label: "抖音",
          },
          {
            type: 2,
            packageName: "com.ss.android.ugc.aweme",
            timestamp: on26(10, 20),
            label: "抖音",
          },
        ],
        calls: [],
      });
    memory.set(
      REPLAY_MARKS_KEY,
      JSON.stringify([
        {
          itemId: "saved-wechat",
          kind: "app",
          packageName: "com.tencent.mm",
          label: "微信",
          start: on26(9, 0),
          end: on26(9, 32),
        },
      ]),
    );
    render(
      <DayReplayEntry
        open
        onOpenChange={() => undefined}
        onCommit={async () => undefined}
        bridge={{ readDay }}
        storage={storage}
        scheduleItems={[
          {
            id: "saved-wechat",
            title: "回消息",
            tag: "social",
            recurrence: "once",
            date: "2026-10-26",
            start: "09:00",
            end: "09:32",
            enabled: true,
          },
        ]}
        trigger={null}
      />,
    );
    expect(screen.getByText("线索 · 抖音")).toBeTruthy();
    expect(screen.queryByText("已补录")).toBeNull();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    await user.click(screen.getByRole("button", { name: "下一条" }));
    expect(screen.getByText("线索 · 微信")).toBeTruthy();
    expect(screen.getByText("已补录")).toBeTruthy();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  });

  it("records entertainment platform and owner, then brings them back", async () => {
    const user = userEvent.setup();
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    const readDay = () =>
      JSON.stringify({
        ok: true,
        queryTime: on26(22, 0),
        events: [
          {
            type: 1,
            packageName: "com.tencent.tmgp.sgame",
            timestamp: on26(20, 0),
            label: "王者荣耀",
          },
          {
            type: 2,
            packageName: "com.tencent.tmgp.sgame",
            timestamp: on26(20, 25),
            label: "王者荣耀",
          },
        ],
        calls: [],
      });
    const onCommit = vi.fn(async (_drafts: Record<string, unknown>[]) => undefined);
    const view = render(
      <DayReplayEntry
        open
        onOpenChange={() => undefined}
        onCommit={onCommit}
        bridge={{ readDay }}
        storage={storage}
        trigger={null}
        couple={{ selfColor: "#13579b", partnerColor: "#445566" }}
      />,
    );
    expect(choice("王者荣耀的归属", "自己的").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("dialog").style.getPropertyValue("--owner-theme")).toBe(
      "#13579b",
    );
    expect(screen.queryByRole("group", { name: "王者荣耀的平台" })).toBeNull();
    await user.click(choice("王者荣耀的标签", "娱乐"));
    expect(choice("王者荣耀的归属", "自己的").getAttribute("aria-pressed")).toBe("true");
    await user.click(choice("王者荣耀的平台", "手游"));
    expect(choice("王者荣耀的归属", "自己的").getAttribute("aria-pressed")).toBe("true");
    await user.click(choice("王者荣耀的归属", "对方的"));
    expect(screen.getByRole("dialog").style.getPropertyValue("--owner-theme")).toBe(
      "#445566",
    );
    await user.click(choice("王者荣耀的归属", "共同的"));
    expect(screen.getByRole("dialog").style.getPropertyValue("--owner-theme")).toBe(
      "#e2447a",
    );
    await user.click(choice("王者荣耀的归属", "对方的"));
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "记下勾选的" }));
    expect(onCommit.mock.calls[0]?.[0]?.[0]).toMatchObject({
      title: "王者荣耀",
      tag: "game",
      owner: "partner",
      gamePlatform: "mobile",
    });
    expect(JSON.parse(memory.get(APP_TAG_MEMORY_KEY)!)).toEqual({
      "com.tencent.tmgp.sgame": {
        tag: "game",
        owner: "partner",
        gamePlatform: "mobile",
      },
    });

    view.unmount();
    render(
      <DayReplayEntry
        open
        onOpenChange={() => undefined}
        onCommit={async () => undefined}
        bridge={{ readDay }}
        storage={storage}
        trigger={null}
        couple={{ selfColor: "#13579b", partnerColor: "#445566" }}
      />,
    );
    expect(choice("王者荣耀的标签", "娱乐").getAttribute("aria-pressed")).toBe("true");
    expect(choice("王者荣耀的平台", "手游").getAttribute("aria-pressed")).toBe("true");
    expect(choice("王者荣耀的归属", "对方的").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("dialog").style.getPropertyValue("--owner-theme")).toBe(
      "#445566",
    );
    expect(screen.queryByText("工作类型")).toBeNull();
    expect(screen.queryByLabelText("出发地")).toBeNull();
    expect(screen.queryByText("通话渠道")).toBeNull();
  });

  it("drops the current app from the shortlist after it is blocked", async () => {
    const user = userEvent.setup();
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    render(
      <DayReplayEntry
        open
        onOpenChange={() => undefined}
        onCommit={async () => undefined}
        bridge={{
          readDay: () =>
            JSON.stringify({
              ok: true,
              queryTime: on26(22, 0),
              events: [
                {
                  type: 1,
                  packageName: "com.tencent.tmgp.sgame",
                  timestamp: on26(20, 0),
                  label: "王者荣耀",
                },
                {
                  type: 2,
                  packageName: "com.tencent.tmgp.sgame",
                  timestamp: on26(20, 25),
                  label: "王者荣耀",
                },
                {
                  type: 1,
                  packageName: "com.tencent.mm",
                  timestamp: on26(21, 0),
                  label: "微信",
                },
                {
                  type: 2,
                  packageName: "com.tencent.mm",
                  timestamp: on26(21, 20),
                  label: "微信",
                },
              ],
              calls: [
                {
                  date: on26(19, 0),
                  durationSeconds: 90,
                  type: 1,
                  e164: "+8613800138000",
                },
              ],
            }),
        }}
        storage={storage}
        trigger={null}
      />,
    );
    expect(screen.getByText("线索 · 王者荣耀")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "加入黑名单" }));
    expect(screen.queryByText("线索 · 王者荣耀")).toBeNull();
    expect(screen.getByText("线索 · 微信")).toBeTruthy();
    expect(JSON.parse(memory.get("desktop-schedule-widget:app-blocklist")!)).toEqual([
      "com.tencent.tmgp.sgame",
    ]);

    await user.click(screen.getByRole("button", { name: "应用黑名单" }));
    expect(screen.getByRole("heading", { name: "应用黑名单" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "移除王者荣耀" }));
    const closeButtons = screen.getAllByRole("button", { name: "关闭" });
    await user.click(closeButtons[closeButtons.length - 1]);
    expect(screen.getByText("线索 · 王者荣耀")).toBeTruthy();
  });

  it("does not offer blacklist on a call card", async () => {
    const user = userEvent.setup();
    const memory = new Map<string, string>([
      [CALL_ALLOWLIST_STORAGE_KEY, JSON.stringify(["+8613800138000"])],
    ]);
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    render(
      <DayReplayEntry
        open
        onOpenChange={() => undefined}
        onCommit={async () => undefined}
        bridge={{
          readDay: () =>
            JSON.stringify({
              ok: true,
              queryTime: on26(12, 0),
              events: [],
              calls: [
                {
                  date: on26(9, 0),
                  durationSeconds: 90,
                  type: 2,
                  e164: "+8613800138000",
                },
              ],
            }),
        }}
        storage={storage}
        trigger={null}
      />,
    );
    expect(screen.getByText("手机通话")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "加入黑名单" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "应用黑名单" }));
    expect(screen.getByRole("heading", { name: "应用黑名单" })).toBeTruthy();
  });
});

function readMarks(memory: Map<string, string>) {
  const raw = memory.get(REPLAY_MARKS_KEY);
  if (!raw) return [];
  return JSON.parse(raw) as unknown[];
}
