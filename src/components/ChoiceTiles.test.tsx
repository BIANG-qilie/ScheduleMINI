/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  CallChannelChoices,
  OwnerChoices,
  PlatformChoices,
  TagChoices,
} from "@/components/ChoiceTiles";
import { ownerThemeStyle } from "@/lib/owner-theme";
import type { ItemOwner, ScheduleTag } from "@/lib/config";

afterEach(() => {
  cleanup();
});

function Theme({
  owner,
  selfColor = "#0f766e",
  partnerColor = "#a21caf",
  children,
}: {
  owner: ItemOwner;
  selfColor?: string;
  partnerColor?: string;
  children: ReactNode;
}) {
  return (
    <div
      className="owner-theme"
      data-testid="theme"
      style={ownerThemeStyle(owner, { selfColor, partnerColor })}
    >
      {children}
    </div>
  );
}

describe("shared choice tiles", () => {
  it("renders tag, platform, and owner as icon buttons", async () => {
    const user = userEvent.setup();
    const seen: string[] = [];
    function Harness() {
      const [tag, setTag] = useState<ScheduleTag>("game");
      const [owner, setOwner] = useState<ItemOwner>("self");
      return (
        <Theme owner={owner} selfColor="#13579b" partnerColor="#445566">
          <TagChoices
            value={tag}
            onChange={(next) => {
              seen.push(next);
              setTag(next);
            }}
          />
          {tag === "game" ? (
            <PlatformChoices value="mobile" onChange={() => undefined} />
          ) : null}
          <OwnerChoices
            value={owner}
            selfLabel="自己"
            partnerLabel="对方"
            sharedLabel="共同"
            onChange={setOwner}
          />
        </Theme>
      );
    }
    render(<Harness />);

    const tags = screen.getByRole("group", { name: "标签" });
    expect(within(tags).getAllByRole("button")).toHaveLength(9);
    expect(within(tags).getByRole("button", { name: "娱乐" }).querySelector("svg")).toBeTruthy();
    expect(
      within(tags).getByRole("button", { name: "娱乐" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      within(tags).getByRole("button", { name: "工作" }).getAttribute("aria-pressed"),
    ).toBe("false");

    const platforms = screen.getByRole("group", { name: "平台" });
    expect(
      within(platforms).getByRole("button", { name: "手游" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(within(platforms).getByRole("button", { name: "PC" }).querySelector("svg")).toBeTruthy();
    expect(within(platforms).getByRole("button", { name: "Switch" }).querySelector("svg")).toBeTruthy();

    const owners = screen.getByRole("group", { name: "归属" });
    const self = within(owners).getByRole("button", { name: "自己" });
    expect(self.getAttribute("aria-pressed")).toBe("true");
    expect(self.style.backgroundColor).toBe("var(--owner-theme)");
    expect(self.style.color).toBe("rgb(255, 255, 255)");
    expect(screen.getByTestId("theme").style.getPropertyValue("--owner-theme")).toBe("#13579b");

    await user.click(within(owners).getByRole("button", { name: "对方" }));
    expect(
      within(owners).getByRole("button", { name: "对方" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByTestId("theme").style.getPropertyValue("--owner-theme")).toBe("#445566");

    await user.click(within(owners).getByRole("button", { name: "共同" }));
    expect(screen.getByTestId("theme").style.getPropertyValue("--owner-theme")).toBe("#e2447a");
    expect(within(owners).getByRole("button", { name: "共同" }).style.color).toBe(
      "rgb(255, 255, 255)",
    );

    await user.click(within(tags).getByRole("button", { name: "社交" }));
    expect(seen).toEqual(["social"]);
    expect(screen.queryByRole("group", { name: "平台" })).toBeNull();
  });

  it("draws 抖音通话 as the note, not a camera", () => {
    render(
      <CallChannelChoices value="douyin" onChange={() => undefined} />,
    );
    const button = screen.getByRole("button", { name: "抖音通话" });
    const svg = button.querySelector("svg");
    expect(svg?.getAttribute("fill")).toBe("currentColor");
    expect(svg?.innerHTML).toContain('opacity="0.32"');
    expect(svg?.innerHTML.toLowerCase()).not.toContain("camera");
    expect(button.querySelectorAll("svg")).toHaveLength(1);
  });
});
