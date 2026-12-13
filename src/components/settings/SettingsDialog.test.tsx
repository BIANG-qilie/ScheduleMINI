/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultConfig, type AppConfig } from "@/lib/config";
import { SettingsDialog, type SettingsGroupId } from "@/components/settings/SettingsDialog";

afterEach(() => {
  cleanup();
});

function renderSettings({
  narrow = false,
  focus = "us" as SettingsGroupId | null,
  config,
  navToken = 1,
}: {
  narrow?: boolean;
  focus?: SettingsGroupId | null;
  config?: AppConfig;
  navToken?: number;
} = {}) {
  const onUnpair = vi.fn();
  const onStopSync = vi.fn();
  render(
    <SettingsDialog
      open
      onOpenChange={vi.fn()}
      narrow={narrow}
      focus={focus}
      navToken={navToken}
      config={config ?? defaultConfig()}
      busy={false}
      syncHint={false}
      hold={null}
      joinCode=""
      onJoinCode={vi.fn()}
      deviceJoinCode=""
      onDeviceJoinCode={vi.fn()}
      deviceSyncCode={null}
      syncStatus="已同步"
      todayLabel={{ kind: "holiday", name: "元旦", rawName: "元旦", isOff: true }}
      tagLabelOverrides={{}}
      onTagLabel={vi.fn()}
      onSoloMode={vi.fn()}
      onSyncNow={vi.fn()}
      onCouple={vi.fn()}
      onRelay={vi.fn()}
      onUnpair={onUnpair}
      onCreateInvite={vi.fn()}
      onJoin={vi.fn()}
      onCopyDeviceCode={vi.fn()}
      onStopSync={onStopSync}
      onJoinDevice={vi.fn()}
      onHolidays={vi.fn()}
      onWidgetMode={vi.fn()}
      onAutostart={vi.fn()}
      onReminders={vi.fn()}
      onReminderMinutes={vi.fn()}
      onOpacity={vi.fn()}
      onGridHours={vi.fn()}
      onToggleWidget={vi.fn()}
      onExport={vi.fn()}
      onImport={vi.fn()}
      onOpenBlocklist={vi.fn()}
    />,
  );
  return { onUnpair, onStopSync };
}

function withInvite(paired = false): AppConfig {
  const config = defaultConfig();
  config.couple = {
    ...config.couple,
    inviteCode: "AB12CD",
    partnerMemberId: paired ? "partner-1" : null,
    pairedAt: paired ? "2026-12-01T00:00:00.000Z" : null,
    addressForMe: "阿宁",
  };
  return config;
}

describe("设置分组", () => {
  it("桌面是六组侧栏，各项进对应分组", async () => {
    const user = userEvent.setup();
    renderSettings({ config: withInvite(false) });

    const dialog = screen.getByRole("dialog", { name: "设置" });
    for (const name of ["我们", "同步", "显示", "提醒", "隐私", "备份"]) {
      expect(within(dialog).getByRole("tab", { name })).toBeTruthy();
    }
    expect(within(dialog).getByText("身份与称呼")).toBeTruthy();
    expect(within(dialog).getByText("中继、邀请、多端")).toBeTruthy();
    expect(within(dialog).getByText("节假日、悬浮窗、标签")).toBeTruthy();
    expect(within(dialog).getByText("号码名单、应用黑名单")).toBeTruthy();
    expect(dialog.textContent).not.toContain("方案 C");
    expect(dialog.textContent).not.toContain("谨慎操作");
    expect(within(dialog).getByRole("tab", { name: "提醒" }).textContent).not.toContain(
      "开机自启",
    );

    expect(within(dialog).getByLabelText("单人模式")).toBeTruthy();
    expect(within(dialog).getByLabelText("我的名字")).toBeTruthy();
    expect(within(dialog).getByLabelText("我的颜色")).toBeTruthy();
    expect(within(dialog).getByLabelText("称呼")).toBeTruthy();
    expect(within(dialog).getByLabelText("对方颜色")).toBeTruthy();
    expect(within(dialog).getByText("称你 阿宁")).toBeTruthy();

    await user.click(within(dialog).getByRole("tab", { name: "同步" }));
    expect(within(dialog).getByRole("button", { name: "立即同步" })).toBeTruthy();
    expect(within(dialog).getByLabelText("同步中继")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "恢复默认" })).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "邀请对方" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "重新生成邀请码" })).toBeTruthy();
    expect(within(dialog).getByPlaceholderText("输入对方的邀请码")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "加入" })).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "多端同步" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "复制设备同步码" })).toBeTruthy();
    expect(within(dialog).getByPlaceholderText("粘贴设备同步码")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "在此设备接入" })).toBeTruthy();
    expect(within(dialog).getByText("已同步")).toBeTruthy();
    expect(within(dialog).queryByLabelText("开机自启")).toBeNull();

    await user.click(within(dialog).getByRole("tab", { name: "显示" }));
    expect(within(dialog).getByLabelText("显示中国大陆节假日")).toBeTruthy();
    expect(within(dialog).getByText("今日：元旦")).toBeTruthy();
    expect(within(dialog).getByLabelText("悬浮窗聚焦当前")).toBeTruthy();
    expect(within(dialog).getByLabelText("开机自启")).toBeTruthy();
    expect(within(dialog).getByLabelText("悬浮窗透明度")).toBeTruthy();
    expect(within(dialog).getByText("周视图时段")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "关闭悬浮窗" })).toBeTruthy();
    expect(within(dialog).getByLabelText("工作显示名")).toBeTruthy();
    expect(within(dialog).queryByLabelText("开始前提醒")).toBeNull();

    await user.click(within(dialog).getByRole("tab", { name: "提醒" }));
    expect(within(dialog).getByLabelText("开始前提醒")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "5 分钟" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "10 分钟" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "15 分钟" })).toBeTruthy();
    expect(within(dialog).queryByLabelText("开机自启")).toBeNull();

    await user.click(within(dialog).getByRole("tab", { name: "隐私" }));
    expect(within(dialog).getByRole("heading", { name: "本机号码名单" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "应用黑名单" })).toBeTruthy();

    await user.click(within(dialog).getByRole("tab", { name: "备份" }));
    expect(within(dialog).getByRole("button", { name: "导出 JSON" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "导入 JSON" })).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "关于" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "检查更新" })).toBeTruthy();
  });

  it("停止同步只出现一次，解除配对单独一行", async () => {
    const user = userEvent.setup();
    const { onUnpair, onStopSync } = renderSettings({ config: withInvite(true) });
    const dialog = screen.getByRole("dialog", { name: "设置" });
    await user.click(within(dialog).getByRole("tab", { name: "同步" }));

    expect(within(dialog).getAllByRole("button", { name: "停止同步" })).toHaveLength(1);
    const stop = within(dialog).getByRole("button", { name: "停止同步" });
    expect(stop.closest("[data-settings-section]")?.getAttribute("data-settings-section")).toBe(
      "devices",
    );
    const unpair = within(dialog).getByRole("button", { name: "解除配对" });
    expect(unpair.closest("[data-settings-section]")?.getAttribute("data-settings-section")).toBe(
      "unpair",
    );
    expect(dialog.textContent).not.toContain("谨慎操作");
    expect(dialog.textContent).not.toContain("解除后将移除对方日程");
    expect(within(dialog).getByText(/已与「对方」配对/)).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "重新生成邀请码" })).toBeNull();

    vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(unpair);
    expect(onUnpair).not.toHaveBeenCalled();
    vi.mocked(window.confirm).mockReturnValue(true);
    await user.click(unpair);
    expect(onUnpair).toHaveBeenCalledTimes(1);
    await user.click(stop);
    expect(onStopSync).toHaveBeenCalledTimes(1);
  });

  it("没有邀请码时不显示立即同步和停止同步", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = screen.getByRole("dialog", { name: "设置" });
    await user.click(within(dialog).getByRole("tab", { name: "同步" }));
    expect(within(dialog).queryByRole("button", { name: "立即同步" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "停止同步" })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "生成邀请码" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "解除配对" })).toBeTruthy();
  });
});

describe("手机设置", () => {
  it("先看到六组列表，进入同步后能回到列表", async () => {
    const user = userEvent.setup();
    renderSettings({ narrow: true, focus: null, config: withInvite(false) });
    const dialog = screen.getByRole("dialog", { name: "设置" });

    expect(within(dialog).getByRole("heading", { name: "设置" })).toBeTruthy();
    expect(within(dialog).getByText("单人模式、名字与颜色")).toBeTruthy();
    expect(within(dialog).getByText("邀请对方、多端同步")).toBeTruthy();
    expect(within(dialog).getByText("节假日、周视图时段、日程标签")).toBeTruthy();
    expect(within(dialog).getByText("开始前提醒")).toBeTruthy();
    expect(within(dialog).getByText("本机号码名单、应用黑名单")).toBeTruthy();
    expect(within(dialog).getByText("导入导出、关于")).toBeTruthy();
    expect(within(dialog).queryByRole("tab")).toBeNull();
    expect(dialog.textContent).not.toMatch(/悬浮窗|开机自启/);

    const list = dialog.querySelector(".settings-group-list");
    expect(list?.classList.contains("settings-fixed")).toBe(true);
    expect(list?.classList.contains("flex-1")).toBe(false);

    await user.click(within(dialog).getByRole("button", { name: "同步" }));
    expect(within(dialog).getByRole("heading", { name: "同步" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "返回设置" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "立即同步" })).toBeTruthy();
    expect(within(dialog).getAllByRole("button", { name: "停止同步" })).toHaveLength(1);
    expect(within(dialog).getByRole("button", { name: "解除配对" })).toBeTruthy();
    expect(dialog.textContent).not.toContain("谨慎操作");
    expect(dialog.textContent).not.toMatch(/悬浮窗|开机自启/);
    for (const node of dialog.querySelectorAll(".settings-inset, .settings-phone-stack")) {
      expect(node.classList.contains("settings-fixed")).toBe(true);
      expect(node.classList.contains("flex-1")).toBe(false);
    }

    await user.click(within(dialog).getByRole("button", { name: "返回设置" }));
    expect(within(dialog).getByRole("heading", { name: "设置" })).toBeTruthy();
    expect(within(dialog).getByText("邀请对方、多端同步")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "立即同步" })).toBeNull();
  });

  it("显示、提醒、隐私、备份都能进入，并且没有悬浮窗和开机自启", async () => {
    const user = userEvent.setup();
    renderSettings({ narrow: true, focus: null });
    const dialog = screen.getByRole("dialog", { name: "设置" });

    await user.click(within(dialog).getByRole("button", { name: "显示" }));
    expect(within(dialog).getByLabelText("显示中国大陆节假日")).toBeTruthy();
    expect(within(dialog).getByText("周视图时段")).toBeTruthy();
    expect(within(dialog).getByLabelText("工作显示名")).toBeTruthy();
    expect(within(dialog).queryByLabelText("开机自启")).toBeNull();
    expect(within(dialog).queryByLabelText("悬浮窗聚焦当前")).toBeNull();
    expect(within(dialog).queryByLabelText("悬浮窗透明度")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "关闭悬浮窗" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "打开悬浮窗" })).toBeNull();
    expect(within(dialog).queryByLabelText("开始前提醒")).toBeNull();

    await user.click(within(dialog).getByRole("button", { name: "返回设置" }));
    await user.click(within(dialog).getByRole("button", { name: "提醒" }));
    expect(within(dialog).getByLabelText("开始前提醒")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "10 分钟" })).toBeTruthy();
    expect(within(dialog).queryByLabelText("开机自启")).toBeNull();

    await user.click(within(dialog).getByRole("button", { name: "返回设置" }));
    await user.click(within(dialog).getByRole("button", { name: "隐私" }));
    expect(within(dialog).getByRole("heading", { name: "本机号码名单" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "应用黑名单" })).toBeTruthy();

    await user.click(within(dialog).getByRole("button", { name: "返回设置" }));
    await user.click(within(dialog).getByRole("button", { name: "备份" }));
    expect(within(dialog).getByRole("button", { name: "导出 JSON" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "导入 JSON" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "检查更新" })).toBeTruthy();

    await user.click(within(dialog).getByRole("button", { name: "返回设置" }));
    await user.click(within(dialog).getByRole("button", { name: "我们" }));
    expect(within(dialog).getByLabelText("单人模式")).toBeTruthy();
    expect(within(dialog).getByLabelText("我的名字")).toBeTruthy();
  });
});
