import { expect, test } from "@playwright/test";

test.describe("周报", () => {
  test("记录册顶栏仍是周视图和记录册，周报在书顶", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "周视图", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "记录册", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "周报", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    const tab = page.getByRole("button", { name: "周报", exact: true });
    await expect(tab).toBeVisible();
    await expect(page.locator(".ledger-gutter .ledger-week-tab")).toHaveCount(0);
    await expect(page.locator(".ledger-bind-row .ledger-week-tab")).toBeVisible();
    await tab.click();
    const list = page.getByRole("dialog", { name: "周报" });
    await expect(list.locator(".report-list-panel")).toBeVisible();
    await expect(list.getByText("刚结束")).toBeVisible();
    await expect(list.locator(".report-week-card").first()).toContainText("我");
    await expect(list.locator(".report-week-card").first()).toContainText("对方");
    await expect(list.locator(".report-week-card").first()).toContainText("共同");
    await list.locator(".report-week-card").nth(1).click();
    const story = page.locator(".report-shell");
    await expect(story).toBeVisible();
    await story.getByRole("button", { name: "关闭" }).click();
    await expect(story).toHaveCount(0);
    await expect(list).toBeVisible();
    await page.locator(".report-list-scrim").click({ position: { x: 12, y: 12 } });
    await expect(list).toHaveCount(0);
    await expect(page.getByRole("button", { name: "周视图", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "记录册", exact: true })).toBeVisible();
  });

  test("手机装订处打开列表，选一周再翻页", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    const tab = page.locator(".ledger-binding .ledger-week-tab");
    await expect(tab).toBeVisible();
    await tab.click();
    const list = page.getByRole("dialog", { name: "周报" });
    await expect(list.locator(".report-list-sheet")).toBeVisible();
    await list.locator(".report-week-card").first().click();
    const story = page.locator(".report-shell");
    await expect(story).toBeVisible();
    const stage = story.locator(".report-stage");
    const box = await stage.boundingBox();
    expect(box).toBeTruthy();
    if (!box) return;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.35, { steps: 6 });
    const sizes = await page.evaluate(() => {
      const read = (selector: string) => {
        const rect = document.querySelector(selector)?.getBoundingClientRect();
        if (!rect) return null;
        return { width: rect.width, height: rect.height };
      };
      return { rest: read(".report-rest"), under: read(".report-under") };
    });
    expect(sizes.under).toBeTruthy();
    expect(Math.abs((sizes.rest?.width ?? 0) - (sizes.under?.width ?? 0))).toBeLessThan(1);
    expect(Math.abs((sizes.rest?.height ?? 0) - (sizes.under?.height ?? 0))).toBeLessThan(1);
    await page.mouse.up();
  });

  test("悬浮窗没有周报入口", async ({ page }) => {
    await page.goto("/?view=widget");
    await expect(page.getByRole("button", { name: "周报", exact: true })).toHaveCount(0);
    await expect(page.locator(".ledger-week-tab")).toHaveCount(0);
  });
});