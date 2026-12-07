import { expect, test, type Page } from "@playwright/test";

const empty = "从这次更新起，会把双方的改动记在这里。";
const key = "desktop-schedule-widget:config";

async function seed(page: Page, apply: (config: Record<string, unknown>, self: string) => void) {
  await page.goto("/");
  await page.evaluate(
    ({ storageKey, source }) => {
      const config = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as {
        couple?: { memberId?: string };
      };
      const self = config.couple?.memberId ?? "";
      const fn = new Function(
        "config",
        "self",
        `return (${source})(config, self);`,
      ) as (config: Record<string, unknown>, self: string) => void;
      fn(config, self);
      localStorage.setItem(storageKey, JSON.stringify(config));
    },
    { storageKey: key, source: apply.toString() },
  );
  await page.reload();
}

test.describe("记录册", () => {
  test("电脑打开是左右两页，空的时候只有这一句", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    await expect(page.getByText(empty)).toBeVisible();
    await expect(page.getByText("今天", { exact: true })).toBeVisible();
    await expect(page.getByText("更早")).toHaveCount(0);
    await expect(page.locator(".ledger-spread")).toBeVisible();
    await expect(page.locator(".ledger-under")).toHaveCount(0);
    const heights = await page.locator(".ledger-spread .ledger-page").evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().height),
    );
    expect(heights).toHaveLength(2);
    expect(Math.abs(heights[0] - heights[1])).toBeLessThan(1);
  });

  test("电脑上往前和往后翻都没有缩小的底页", async ({ page }) => {
    await seed(page, (config, self) => {
      config.activity = ["2026-11-30", "2026-12-01", "2026-12-02"].map((day, index) => ({
        id: `day-${index}`,
        at: `${day}T02:00:00.000Z`,
        memberId: self,
        type: "item.create",
        title: `第${index + 1}页`,
        refs: [`item-${index}`],
      }));
    });
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    const measure = async () => {
      await expect(page.locator(".ledger-under")).toHaveCount(0);
      await expect(page.locator("[data-ledger-leaf]")).toHaveCount(0);
      const heights = await page.locator(".ledger-spread .ledger-page").evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().height),
      );
      expect(heights).toHaveLength(2);
      expect(Math.abs(heights[0] - heights[1])).toBeLessThan(1);
    };
    await measure();
    const body = page.locator(".ledger-spread .ledger-page-body").last();
    const box = await body.boundingBox();
    expect(box).toBeTruthy();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + 40);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, box.y + 180, { steps: 4 });
      await measure();
      await page.mouse.move(box.x + box.width / 2, box.y + 20, { steps: 4 });
      await measure();
      await page.mouse.up();
    }
    await page.getByRole("button", { name: "更早" }).click();
    await measure();
    await page.getByRole("button", { name: "今天" }).click();
    await measure();
  });

  test("手机是上边装订的一页", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    await expect(page.getByText(empty)).toBeVisible();
    await expect(page.locator(".ledger-phone")).toBeVisible();
    await expect(page.locator(".ledger-stitches")).toBeVisible();
    await expect(page.locator(".ledger-spread")).toHaveCount(0);
  });

  test("同一天两次加的照片各自留在自己的卡片上", async ({ page }) => {
    await seed(page, (config, self) => {
      config.dayMemories = [{
        date: "2026-12-02",
        note: "",
        updatedAt: "2026-12-02T06:00:00.000Z",
        photos: [
          { id: "photo-a", file: "photoaaa1.jpg", mime: "image/jpeg", bytes: 10 },
          { id: "photo-b", file: "photobbb1.jpg", mime: "image/jpeg", bytes: 10 },
          { id: "photo-c", file: "photoccc1.jpg", mime: "image/jpeg", bytes: 10 },
        ],
      }];
      config.activity = [
        {
          id: "add-1",
          at: "2026-12-02T01:00:00.000Z",
          memberId: self,
          type: "memory.photos.add",
          date: "2026-12-02",
          count: 1,
          refs: ["photo-a"],
        },
        {
          id: "add-2",
          at: "2026-12-02T05:00:00.000Z",
          memberId: self,
          type: "memory.photos.add",
          date: "2026-12-02",
          count: 2,
          refs: ["photo-b", "photo-c"],
        },
      ];
    });
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    await expect(page.locator("[data-photo-ids='photo-a']")).toBeVisible();
    await expect(page.locator("[data-photo-ids='photo-b photo-c']")).toBeVisible();
  });

  test("三页时今天一次翻到最新，背面是这一页的日期", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await seed(page, (config, self) => {
      config.activity = [
        {
          id: "earliest",
          at: "2026-11-30T02:00:00.000Z",
          memberId: self,
          type: "item.create",
          title: "最早一页",
          refs: ["item-earliest"],
        },
        {
          id: "middle",
          at: "2026-12-01T02:00:00.000Z",
          memberId: self,
          type: "item.create",
          title: "中间一页",
          refs: ["item-middle"],
        },
        {
          id: "latest",
          at: "2026-12-02T02:00:00.000Z",
          memberId: self,
          type: "item.create",
          title: "最新一页",
          refs: ["item-latest"],
        },
      ];
    });
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    await page.getByRole("button", { name: "翻到12月1日" }).click();
    await page.getByRole("button", { name: "翻到11月30日" }).click();
    await expect(page.getByRole("heading", { name: "11月30日" })).toBeVisible();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.getByRole("button", { name: "今天" }).click();
    const leaf = page.locator("[data-ledger-leaf]");
    await expect(leaf).toHaveAttribute("data-flip", "on");
    await expect(leaf).toContainText("最新一页");
    await expect(page.locator(".ledger-under")).toContainText("最早一页");
    await expect(page.locator(".ledger-under")).not.toContainText("中间一页");
    const back = page.locator(".ledger-face-back");
    await expect(back.locator(".back-mark")).toHaveText("12月2日");
    await expect(back.locator(".back-rule")).toBeVisible();
    await expect(back.locator(".ledger-card")).toHaveCount(0);
  });

  test("方向定下来后，捕获在装订页上而不是藏起来的正文", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page, (config, self) => {
      config.activity = [
        {
          id: "old-day",
          at: "2026-12-01T02:00:00.000Z",
          memberId: self,
          type: "item.create",
          title: "昨天的课",
          refs: ["item-old"],
        },
        {
          id: "new-day",
          at: "2026-12-02T02:00:00.000Z",
          memberId: self,
          type: "item.create",
          title: "今天的课",
          refs: ["item-new"],
        },
      ];
    });
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    await page.evaluate(() => {
      const proto = HTMLElement.prototype;
      const original = proto.setPointerCapture;
      const targets: string[] = [];
      proto.setPointerCapture = function (this: HTMLElement, pointerId: number) {
        targets.push(this.className);
        (window as unknown as { __captureTargets: string[] }).__captureTargets = targets;
        try {
          return original.call(this, pointerId);
        } catch {
          /* 合成指针不一定能被浏览器收下 */
        }
      };
    });
    await page.evaluate(() => {
      document.querySelector(".ledger-phone .ledger-page-body")?.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, clientY: 640, pointerId: 7 }),
      );
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: 520, pointerId: 7 }));
    });
    await expect(page.locator(".ledger-rest-quiet")).toHaveCount(1);
    const boxes = await page.evaluate(() => {
      const box = (selector: string) => {
        const rect = document.querySelector(selector)?.getBoundingClientRect();
        if (!rect) return null;
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      return {
        rest: box(".ledger-rest .ledger-page"),
        under: box(".ledger-under .ledger-page"),
      };
    });
    expect(boxes.rest).toBeTruthy();
    expect(boxes.under).toBeTruthy();
    expect(Math.abs((boxes.rest?.width ?? 0) - (boxes.under?.width ?? 0))).toBeLessThan(1);
    expect(Math.abs((boxes.rest?.height ?? 0) - (boxes.under?.height ?? 0))).toBeLessThan(1);
    expect(Math.abs((boxes.rest?.x ?? 0) - (boxes.under?.x ?? 0))).toBeLessThan(1);
    expect(Math.abs((boxes.rest?.y ?? 0) - (boxes.under?.y ?? 0))).toBeLessThan(1);
    const mid = await page.locator("[data-ledger-leaf]").evaluate((el) => (el as HTMLElement).style.transform);
    expect(mid).toMatch(/rotateX\(/);
    expect(mid).not.toMatch(/rotateX\(\s*-/);
    const stayed = await page.evaluate((previous) => {
      document.querySelector(".ledger-phone .ledger-page-body")?.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: false, clientY: 280, pointerId: 7 }),
      );
      return (document.querySelector("[data-ledger-leaf]") as HTMLElement | null)?.style.transform === previous;
    }, mid);
    expect(stayed).toBe(true);
    await page.evaluate(() => {
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: 280, pointerId: 7 }));
    });
    const later = await page.locator("[data-ledger-leaf]").evaluate((el) => (el as HTMLElement).style.transform);
    expect(later).not.toBe(mid);
    const targets = await page.evaluate(
      () => (window as unknown as { __captureTargets?: string[] }).__captureTargets ?? [],
    );
    expect(targets.some((name) => name.includes("ledger-phone"))).toBe(true);
    expect(targets.some((name) => name.includes("ledger-rest") || name.includes("ledger-page-body"))).toBe(
      false,
    );
    await page.evaluate(() => {
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientY: 280, pointerId: 7 }));
    });
  });

  test("往回翻时底页和静止页一样大", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page, (config, self) => {
      config.activity = [
        {
          id: "old-day",
          at: "2026-12-01T02:00:00.000Z",
          memberId: self,
          type: "item.create",
          title: "昨天的课",
          refs: ["item-old"],
        },
        {
          id: "new-day",
          at: "2026-12-02T02:00:00.000Z",
          memberId: self,
          type: "item.create",
          title: "今天的课",
          refs: ["item-new"],
        },
      ];
    });
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    await page.getByRole("button", { name: "翻到12月1日" }).click();
    await expect(page.getByRole("heading", { name: "12月1日" })).toBeVisible();
    await expect(page.locator("[data-ledger-leaf]")).toHaveCount(0);
    await page.evaluate(() => {
      document.querySelector(".ledger-phone .ledger-page-body")?.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, clientY: 400, pointerId: 8 }),
      );
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: 560, pointerId: 8 }));
    });
    await expect(page.locator(".ledger-rest-quiet")).toHaveCount(1);
    const boxes = await page.evaluate(() => {
      const box = (selector: string) => {
        const rect = document.querySelector(selector)?.getBoundingClientRect();
        if (!rect) return null;
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      return { rest: box(".ledger-rest .ledger-page"), under: box(".ledger-under .ledger-page") };
    });
    expect(boxes.under).toBeTruthy();
    expect(Math.abs((boxes.rest?.width ?? 0) - (boxes.under?.width ?? 0))).toBeLessThan(1);
    expect(Math.abs((boxes.rest?.height ?? 0) - (boxes.under?.height ?? 0))).toBeLessThan(1);
    expect(Math.abs((boxes.rest?.x ?? 0) - (boxes.under?.x ?? 0))).toBeLessThan(1);
    expect(Math.abs((boxes.rest?.y ?? 0) - (boxes.under?.y ?? 0))).toBeLessThan(1);
    const leaf = page.locator("[data-ledger-leaf]");
    await expect(leaf).toHaveAttribute("data-flip", "on");
    await page.evaluate(() => {
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientY: 560, pointerId: 8 }));
    });
  });
});
