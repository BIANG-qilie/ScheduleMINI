/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NodeAxis } from "@/components/CoexistenceNodes";
import { ScheduleEditor, type Draft } from "@/components/ScheduleEditor";
import {
  DEFAULT_WORK_KIND,
  defaultCouple,
  type CoupleIdentity,
  type ScheduleItem,
} from "@/lib/config";

afterEach(() => {
  cleanup();
});

function draft(patch: Partial<Draft> = {}): Draft {
  return {
    start: "09:00",
    end: "10:00",
    title: "",
    note: "",
    weekdays: [1, 2, 3, 4, 5],
    enabled: true,
    recurrence: "weekly",
    date: "2026-12-12",
    endDate: "2026-12-12",
    activeFrom: "",
    activeUntil: "",
    tag: "work",
    origin: "",
    destination: "",
    callChannel: "phone",
    gamePlatform: "",
    workKind: DEFAULT_WORK_KIND,
    workPrimary: "",
    workSecondary: "",
    isCourseSwap: false,
    owner: "self",
    callEntry: "plan",
    backfillEnd: "2026-12-12T10:00",
    backfillPreset: null,
    backfillCustom: "",
    backfillSeeded: false,
    ...patch,
  };
}

function Editor({
  initial,
  couple,
  onHeart = () => undefined,
  probe,
}: {
  initial?: Partial<Draft>;
  couple: CoupleIdentity;
  onHeart?: () => void;
  probe?: { current: Draft | null };
}) {
  const [value, setValue] = useState(() => draft(initial));
  if (probe) probe.current = value;
  return (
    <ScheduleEditor
      draft={value}
      setDraft={setValue}
      soloMode={false}
      couple={couple}
      items={[] as ScheduleItem[]}
      heartBurst={0}
      onHeart={onHeart}
      formError={null}
      onToggleWeekday={(day) =>
        setValue((prev) => ({
          ...prev,
          weekdays: prev.weekdays.includes(day)
            ? prev.weekdays.filter((item) => item !== day)
            : [...prev.weekdays, day],
        }))
      }
      onUnskip={() => undefined}
    />
  );
}

describe("编辑日程里的共处节点", () => {
  it("能改每一段、加分割点、移动并去掉分割点", async () => {
    const user = userEvent.setup();
    const probe = { current: null as Draft | null };
    render(
      <Editor
        probe={probe}
        couple={defaultCouple()}
        initial={{
          recurrence: "once",
          date: "2026-12-13",
          endDate: "2026-12-13",
          start: "16:40",
          end: "18:21",
          title: "晚饭",
          coexistenceNodes: {
            cuts: ["17:10", "18:00"],
            texts: ["散步", "吃饭", "回家"],
          },
        }}
      />,
    );
    expect(screen.getByText("节点")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^分割点$/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /17:10–18:00 吃饭/ })).toBeNull();

    const text = screen.getByLabelText("17:10–18:00") as HTMLInputElement;
    expect(text.value).toBe("吃饭");
    await user.clear(text);
    await user.type(text, "夜宵");
    expect(probe.current?.coexistenceNodes?.texts[1]).toBe("夜宵");

    await user.click(screen.getByRole("button", { name: /^分割点$/ }));
    expect(probe.current?.coexistenceNodes?.cuts).toHaveLength(3);

    await user.click(screen.getByRole("button", { name: "分割点 17:10" }));
    fireEvent.change(screen.getByLabelText("分割点时间"), {
      target: { value: "17:20" },
    });
    expect(probe.current?.coexistenceNodes?.cuts).toContain("17:20");
    expect(probe.current?.coexistenceNodes?.cuts).not.toContain("17:10");

    await user.click(screen.getByRole("button", { name: "去掉这个分割点" }));
    expect(probe.current?.coexistenceNodes?.cuts).not.toContain("17:20");
    expect(probe.current?.coexistenceNodes?.texts.join(" ")).toContain("夜宵");
  });

  it("跨日轴标出日期", () => {
    render(
      <Editor
        couple={defaultCouple()}
        initial={{
          recurrence: "once",
          date: "2026-12-13",
          endDate: "2026-12-14",
          start: "21:23",
          end: "15:04",
          title: "共处",
          coexistenceNodes: {
            cuts: ["23:28", "01:47"],
            texts: ["", "", ""],
          },
        }}
      />,
    );
    expect(document.querySelector(".coex-axis-label.is-start")?.textContent).toBe("21:23");
    expect(document.querySelector(".coex-axis-label.is-end")?.textContent).toBe("14日 15:04");
    expect(screen.getByText("14日 01:47")).toBeTruthy();
    expect(screen.getByLabelText("01:47–15:04")).toBeTruthy();
  });

  it("共处写进日程后没有分割点也能再加", async () => {
    const user = userEvent.setup();
    const probe = { current: null as Draft | null };
    render(
      <Editor
        probe={probe}
        couple={defaultCouple()}
        initial={{
          recurrence: "once",
          date: "2026-12-14",
          endDate: "2026-12-15",
          start: "14:49",
          end: "00:32",
          title: "共处",
        }}
      />,
    );
    expect(screen.getByText("节点")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^分割点$/ }));
    expect(probe.current?.coexistenceNodes?.cuts).toHaveLength(1);
  });

  it("靠近开始的分割点时间不画在轴上", () => {
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (!this.classList.contains("coex-axis-label")) return original.call(this);
      const rowWidth = 280;
      const text = (this.textContent ?? "").trim();
      const width = text.includes("日") ? 86 : 42;
      let center = width / 2;
      if (this.classList.contains("is-end")) center = rowWidth - width / 2;
      else if (this.classList.contains("is-cut")) {
        center = (Number.parseFloat(this.style.left) / 100) * rowWidth;
      }
      return new DOMRect(center - width / 2, 0, width, 16);
    };
    try {
      render(
        <NodeAxis
          startLabel="21:23"
          endLabel="15:04"
          homeDate="2026-12-13"
          segments={[
            {
              start: "21:23",
              end: "23:28",
              text: "",
              minutes: 125,
              startMs: new Date(2026, 11, 13, 21, 23).getTime(),
              endMs: new Date(2026, 11, 13, 23, 28).getTime(),
            },
            {
              start: "23:28",
              end: "01:47",
              text: "",
              minutes: 139,
              startMs: new Date(2026, 11, 13, 23, 28).getTime(),
              endMs: new Date(2026, 11, 14, 1, 47).getTime(),
            },
            {
              start: "01:47",
              end: "15:04",
              text: "",
              minutes: 797,
              startMs: new Date(2026, 11, 14, 1, 47).getTime(),
              endMs: new Date(2026, 11, 14, 15, 4).getTime(),
            },
          ]}
        />,
      );
      expect(screen.getByText("21:23").classList.contains("is-hidden")).toBe(false);
      expect(screen.getByText("14日 15:04").classList.contains("is-hidden")).toBe(false);
      expect(screen.getByText("23:28").classList.contains("is-hidden")).toBe(true);
      expect(screen.getByText("14日 01:47").classList.contains("is-hidden")).toBe(true);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original;
    }
  });

  it("没有节点时不出现这一栏", () => {
    render(<Editor couple={defaultCouple()} />);
    expect(screen.queryByText("节点")).toBeNull();
    cleanup();
    render(
      <Editor
        couple={defaultCouple()}
        initial={{ title: "共处", recurrence: "weekly" }}
      />,
    );
    expect(screen.queryByText("节点")).toBeNull();
  });
});

describe("ScheduleEditor choices", () => {
  it("follows the owner color and keeps 自己 / 对方 / 共同", async () => {
    const user = userEvent.setup();
    const couple = defaultCouple();
    couple.selfColor = "#112233";
    couple.partnerColor = "#445566";
    couple.addressForThem = "宝宝";
    const onHeart = vi.fn();
    const view = render(<Editor couple={couple} onHeart={onHeart} />);
    const root = view.container.querySelector("[data-owner]") as HTMLElement;

    expect(screen.getByRole("button", { name: "对方" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "宝宝" })).toBeNull();
    expect(root.dataset.owner).toBe("self");
    expect(root.style.getPropertyValue("--owner-theme")).toBe("#112233");
    expect(screen.getByRole("button", { name: "一" }).style.backgroundColor).toBe(
      "var(--owner-theme)",
    );
    expect(screen.getByRole("button", { name: "日" }).style.backgroundColor).toBe("");

    await user.click(screen.getByRole("button", { name: "对方" }));
    expect(root.style.getPropertyValue("--owner-theme")).toBe("#445566");
    expect(onHeart).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "共同" }));
    expect(root.style.getPropertyValue("--owner-theme")).toBe("#e2447a");
    expect(screen.getByRole("button", { name: "共同" }).style.color).toBe(
      "rgb(255, 255, 255)",
    );
    expect(onHeart).toHaveBeenCalledTimes(1);
  });

  it("shows the secondary fields for work, commute, call, and game", async () => {
    const user = userEvent.setup();
    render(<Editor couple={defaultCouple()} />);

    expect(screen.getByText("放假日不出现")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "其他工作" }).getAttribute("aria-pressed"),
    ).toBe("true");
    await user.click(screen.getByRole("button", { name: "上课" }));
    expect(screen.getByText("开启后固定为仅一次，周循环不可用")).toBeTruthy();
    expect(screen.getByLabelText("科目")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "交通" }));
    expect(screen.getByLabelText("出发地")).toBeTruthy();
    expect(screen.getByLabelText("目的地")).toBeTruthy();
    expect(screen.queryByText("工作类型")).toBeNull();

    await user.click(screen.getByRole("button", { name: "通话" }));
    const channels = screen.getByRole("group", { name: "通话渠道" });
    expect(within(channels).getByRole("button", { name: "抖音通话" }).querySelector("svg")?.getAttribute("fill")).toBe(
      "currentColor",
    );
    expect(
      screen.getByRole("button", { name: "安排" }).getAttribute("aria-pressed"),
    ).toBe("true");

    await user.click(screen.getByRole("button", { name: "对方" }));
    expect(
      screen.getByRole("button", { name: "对方" }).getAttribute("aria-pressed"),
    ).toBe("true");
    await user.click(screen.getByRole("button", { name: "娱乐" }));
    expect(screen.getByRole("group", { name: "平台" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "共同" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      (screen.getByRole("button", { name: "共同" }).closest("[data-owner]") as HTMLElement)
        .style.getPropertyValue("--owner-theme"),
    ).toBe("#e2447a");
  });

  it("keeps a manually chosen owner across backfill and secondary options", async () => {
    const user = userEvent.setup();
    render(<Editor couple={defaultCouple()} />);
    const pressed = (name: string) =>
      screen.getByRole("button", { name }).getAttribute("aria-pressed");

    await user.click(screen.getByRole("button", { name: "通话" }));
    await user.click(screen.getByRole("button", { name: "共同" }));
    await user.click(screen.getByRole("button", { name: "补录" }));
    expect(pressed("共同")).toBe("true");
    expect(pressed("自己")).toBe("false");

    await user.click(screen.getByRole("button", { name: "安排" }));
    await user.click(screen.getByRole("button", { name: "微信通话" }));
    expect(pressed("共同")).toBe("true");

    await user.click(screen.getByRole("button", { name: "工作" }));
    await user.click(screen.getByRole("button", { name: "上课" }));
    expect(pressed("共同")).toBe("true");

    await user.click(screen.getByRole("button", { name: "交通" }));
    expect(pressed("共同")).toBe("true");

    cleanup();
    render(
      <Editor
        couple={defaultCouple()}
        initial={{ id: "existing", owner: "partner", tag: "call" }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "补录" }));
    expect(pressed("对方")).toBe("true");
  });
});
