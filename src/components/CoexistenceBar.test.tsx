/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoexistenceBar } from "@/components/CoexistenceBar";
import { defaultConfig } from "@/lib/config";
import { useConfigStore } from "@/store/config-store";

function session(patch?: {
  startedAt?: string;
  pauses?: { pausedAt: string; resumedAt?: string }[];
}) {
  const config = defaultConfig();
  config.items = [];
  config.soloMode = false;
  config.couple = {
    ...config.couple,
    selfName: "小北",
    selfColor: "#112233",
    partnerName: "阿南",
    partnerColor: "#445566",
    addressForThem: "",
  };
  config.coexistence = {
    current: {
      id: "session-1",
      startedAt: patch?.startedAt ?? "2026-12-13T08:40:00.000Z",
      pauses: patch?.pauses ?? [],
    },
    updatedAt: "2026-12-13T08:40:00.000Z",
    log: [],
  };
  useConfigStore.setState({
    config,
    loading: false,
    hydrated: true,
    error: null,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T10:21:00.000Z"));
  localStorage.clear();
  session();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function dialog() {
  return screen.getByRole("dialog", { name: "结束共处" });
}

describe("结束共处先编辑再填入", () => {
  it("点结束打开编辑页，预填现在会写入的共处日程", async () => {
    const user = userEvent.setup();
    render(<CoexistenceBar />);
    expect(screen.queryByRole("button", { name: "记入并结束" })).toBeNull();
    expect(screen.queryByRole("button", { name: "只结束" })).toBeNull();

    await user.click(screen.getByRole("button", { name: /^结束$/ }));

    const sheet = dialog();
    expect(sheet.classList.contains("owner-theme")).toBe(true);
    expect(sheet.style.getPropertyValue("--owner-theme")).toBe("#e2447a");
    expect(screen.getByRole("img", { name: "小北、阿南" })).toBeTruthy();
    expect(screen.getByText("净时长 1 小时 41 分钟")).toBeTruthy();
    expect((screen.getByLabelText("标题") as HTMLInputElement).value).toBe("共处");
    expect((screen.getByLabelText("日期") as HTMLInputElement).value).toBe("2026-12-13");
    expect(sheet.textContent).toContain("12月13日");
    expect(sheet.textContent).toContain("星期日");
    expect((screen.getByLabelText("开始") as HTMLInputElement).value).toBe("08:40");
    expect((screen.getByLabelText("结束", { selector: "input" }) as HTMLInputElement).value).toBe(
      "10:21",
    );
    expect(screen.getByLabelText("备注") as HTMLInputElement).toBeTruthy();
    expect((screen.getByLabelText("备注") as HTMLInputElement).value).toBe(
      "净时长 1 小时 41 分钟",
    );
    expect(
      screen.getByRole("button", { name: "共同" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "生活" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByRole("button", { name: "共同" }).closest(".choice-owners")).toBeTruthy();
    expect(screen.getByRole("button", { name: "生活" }).closest(".choice-grid")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "记入并结束" })).toBeNull();
    expect(screen.queryByRole("button", { name: "只结束" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^继续$/ })).toBeNull();
    expect(screen.getByRole("button", { name: "不记入" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "填入日程" })).toBeTruthy();
    const scroller = sheet.querySelector("[data-coex-scroll]");
    expect(scroller).toBeTruthy();
    expect(scroller?.contains(screen.getByRole("button", { name: "填入日程" }))).toBe(false);
    expect(useConfigStore.getState().config.coexistence.current).not.toBeNull();
    expect(useConfigStore.getState().config.items).toHaveLength(0);
  });

  it("改过的标题、时间、日期、归属、标签和备注会写入日程，并结束共处", async () => {
    const user = userEvent.setup();
    render(<CoexistenceBar />);
    await user.click(screen.getByRole("button", { name: /^结束$/ }));

    const title = screen.getByLabelText("标题");
    await user.clear(title);
    await user.type(title, "晚饭");
    fireEvent.change(screen.getByLabelText("日期"), { target: { value: "2026-12-14" } });
    fireEvent.change(screen.getByLabelText("开始"), { target: { value: "09:05" } });
    fireEvent.change(screen.getByLabelText("结束", { selector: "input" }), {
      target: { value: "11:20" },
    });
    await user.click(screen.getByRole("button", { name: "自己" }));
    expect(dialog().style.getPropertyValue("--owner-theme")).toBe("#112233");
    await user.click(screen.getByRole("button", { name: "对方" }));
    expect(dialog().style.getPropertyValue("--owner-theme")).toBe("#445566");
    await user.click(screen.getByRole("button", { name: "学习" }));
    const note = screen.getByLabelText("备注");
    await user.clear(note);
    await user.type(note, "改过的备注");

    await user.click(screen.getByRole("button", { name: "填入日程" }));

    const { config } = useConfigStore.getState();
    expect(config.coexistence.current).toBeNull();
    expect(config.coexistence.log).toHaveLength(1);
    expect(config.items).toHaveLength(1);
    expect(config.items[0]).toMatchObject({
      title: "晚饭",
      date: "2026-12-14",
      start: "09:05",
      end: "11:20",
      owner: "partner",
      tag: "study",
      note: "改过的备注",
      recurrence: "once",
      weekdays: [],
      enabled: true,
    });
    expect(screen.queryByRole("dialog", { name: "结束共处" })).toBeNull();
    expect(screen.getByRole("button", { name: "开启共处" })).toBeTruthy();
  });

  it("不改字段直接填入，写入的仍是预填的共处日程", async () => {
    const user = userEvent.setup();
    render(<CoexistenceBar />);
    await user.click(screen.getByRole("button", { name: /^结束$/ }));
    await user.click(screen.getByRole("button", { name: "填入日程" }));

    const item = useConfigStore.getState().config.items[0];
    expect(item).toMatchObject({
      title: "共处",
      date: "2026-12-13",
      start: "08:40",
      end: "10:21",
      owner: "shared",
      tag: "life",
      note: "净时长 1 小时 41 分钟",
      recurrence: "once",
    });
    expect(useConfigStore.getState().config.coexistence.current).toBeNull();
  });

  it("跨日预填可以原样填入", async () => {
    vi.setSystemTime(new Date("2026-12-14T01:15:00.000Z"));
    session({ startedAt: "2026-12-13T23:30:00.000Z" });
    const user = userEvent.setup();
    render(<CoexistenceBar />);
    await user.click(screen.getByRole("button", { name: /^结束$/ }));
    expect((screen.getByLabelText("开始") as HTMLInputElement).value).toBe("23:30");
    expect((screen.getByLabelText("结束", { selector: "input" }) as HTMLInputElement).value).toBe(
      "01:15",
    );
    await user.click(screen.getByRole("button", { name: "填入日程" }));
    expect(useConfigStore.getState().config.items[0]).toMatchObject({
      date: "2026-12-13",
      start: "23:30",
      end: "01:15",
      recurrence: "once",
    });
  });

  it("开始和结束相同时不结束、不写入", async () => {
    const user = userEvent.setup();
    render(<CoexistenceBar />);
    await user.click(screen.getByRole("button", { name: /^结束$/ }));
    fireEvent.change(screen.getByLabelText("开始"), { target: { value: "10:00" } });
    fireEvent.change(screen.getByLabelText("结束", { selector: "input" }), {
      target: { value: "10:00" },
    });
    await user.click(screen.getByRole("button", { name: "填入日程" }));

    expect(screen.getByRole("alert").textContent).toBe("结束时间不能与开始时间相同");
    expect(useConfigStore.getState().config.coexistence.current?.id).toBe("session-1");
    expect(useConfigStore.getState().config.items).toHaveLength(0);
    expect(screen.getByRole("dialog", { name: "结束共处" })).toBeTruthy();
  });

  it("空标题不结束、不写入", async () => {
    const user = userEvent.setup();
    render(<CoexistenceBar />);
    await user.click(screen.getByRole("button", { name: /^结束$/ }));
    await user.clear(screen.getByLabelText("标题"));
    await user.click(screen.getByRole("button", { name: "填入日程" }));
    expect(screen.getByRole("alert").textContent).toBe("请填写标题");
    expect(useConfigStore.getState().config.coexistence.current).not.toBeNull();
    expect(useConfigStore.getState().config.items).toHaveLength(0);
  });

  it("不记入会结束共处，不新增日程", async () => {
    const user = userEvent.setup();
    render(<CoexistenceBar />);
    await user.click(screen.getByRole("button", { name: /^结束$/ }));
    await user.clear(screen.getByLabelText("标题"));
    await user.type(screen.getByLabelText("标题"), "不该出现");
    await user.click(screen.getByRole("button", { name: "不记入" }));

    const { config } = useConfigStore.getState();
    expect(config.coexistence.current).toBeNull();
    expect(config.items).toHaveLength(0);
    expect(config.items.some((item) => item.title === "不该出现")).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "开启共处" })).toBeTruthy();
  });

  it("关掉编辑页后共处仍在进行，也没有新日程", async () => {
    const user = userEvent.setup();
    render(<CoexistenceBar />);
    await user.click(screen.getByRole("button", { name: /^结束$/ }));
    await user.click(screen.getByRole("button", { name: "关闭结束共处" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useConfigStore.getState().config.coexistence.current?.id).toBe("session-1");
    expect(useConfigStore.getState().config.items).toHaveLength(0);
    expect(screen.getByText(/共处中/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /^结束$/ }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useConfigStore.getState().config.coexistence.current?.id).toBe("session-1");
    expect(useConfigStore.getState().config.items).toHaveLength(0);
  });
});
