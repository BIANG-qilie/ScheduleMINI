/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { AppBlocklistPage } from "@/components/AppBlocklistPage";
import {
  APP_BLOCKLIST_STORAGE_KEY,
  readAppBlocklist,
} from "@/lib/app-blocklist";
import { on26 } from "@/lib/day-replay.fixtures";

afterEach(() => {
  cleanup();
});

function memoryStore(seed: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(seed));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    raw: map,
  };
}

function day(events: { packageName: string; label: string; start: number; end: number }[]) {
  return JSON.stringify({
    ok: true,
    queryTime: on26(23, 0),
    events: events.flatMap((event) => [
      {
        type: 1,
        packageName: event.packageName,
        timestamp: event.start,
        label: event.label,
      },
      {
        type: 2,
        packageName: event.packageName,
        timestamp: event.end,
        label: event.label,
      },
    ]),
    calls: [],
  });
}

describe("AppBlocklistPage", () => {
  it("adds an app seen in the last three days and removes it again", async () => {
    const user = userEvent.setup();
    const storage = memoryStore();
    render(
      <AppBlocklistPage
        open
        onOpenChange={() => undefined}
        storage={storage}
        bridge={{
          readDay: (offset) => {
            if (offset === 1) {
              return day([
                {
                  packageName: "com.tencent.tmgp.sgame",
                  label: "王者荣耀",
                  start: on26(20, 0),
                  end: on26(20, 20),
                },
              ]);
            }
            if (offset === 2) return JSON.stringify({ ok: false, reason: "permission" });
            return day([
              {
                packageName: "com.tencent.mm",
                label: "微信",
                start: on26(9, 0),
                end: on26(9, 20),
              },
              {
                packageName: "com.android.launcher3",
                label: "Launcher",
                start: on26(8, 0),
                end: on26(8, 10),
              },
            ]);
          },
        }}
      />,
    );
    expect(screen.getByRole("heading", { name: "应用黑名单" })).toBeTruthy();
    expect(screen.getByText("名单是空的。")).toBeTruthy();
    expect(screen.queryByText("Launcher")).toBeNull();
    expect(screen.getByText("微信")).toBeTruthy();
    expect(screen.getByText("王者荣耀")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "加入王者荣耀" }));
    expect(readAppBlocklist(storage)).toEqual(["com.tencent.tmgp.sgame"]);
    expect(screen.queryByRole("button", { name: "加入王者荣耀" })).toBeNull();
    expect(screen.getByRole("button", { name: "移除王者荣耀" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "移除王者荣耀" }));
    expect(readAppBlocklist(storage)).toEqual([]);
    expect(screen.getByRole("button", { name: "加入王者荣耀" })).toBeTruthy();
  });

  it("says when the phone records cannot be read", () => {
    render(
      <AppBlocklistPage
        open
        onOpenChange={() => undefined}
        storage={memoryStore({
          [APP_BLOCKLIST_STORAGE_KEY]: JSON.stringify(["com.tencent.mm"]),
        })}
        bridge={null}
      />,
    );
    expect(screen.getByText("mm")).toBeTruthy();
    expect(screen.getByText("近三天读不到手机记录。")).toBeTruthy();
    expect(screen.getByRole("button", { name: "移除mm" })).toBeTruthy();
  });
});
