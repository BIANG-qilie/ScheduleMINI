import { expect, test } from "@playwright/test";

test.describe("本周报告", () => {
  test("主窗口可以随时打开，不替换周视图和记录册", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "周视图", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "记录册", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "本周", exact: true }).click();
    const story = page.getByRole("dialog", { name: "本周报告" });
    await expect(story).toBeVisible();
    await expect(story.locator(".report-stage")).toBeVisible();
    await expect(story.locator(".report-under")).toHaveCount(0);
    await story.getByRole("button", { name: "关闭" }).click();
    await expect(story).toHaveCount(0);
    await expect(page.getByRole("button", { name: "周视图", exact: true })).toBeVisible();
  });

  test("手机上滑时底页和当前页一样大", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "本周", exact: true }).click();
    const story = page.getByRole("dialog", { name: "本周报告" });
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
        return { width: rect.width, height: rect.height, x: rect.x, y: rect.y };
      };
      return { rest: read(".report-rest"), under: read(".report-under") };
    });
    expect(sizes.under).toBeTruthy();
    expect(Math.abs((sizes.rest?.width ?? 0) - (sizes.under?.width ?? 0))).toBeLessThan(1);
    expect(Math.abs((sizes.rest?.height ?? 0) - (sizes.under?.height ?? 0))).toBeLessThan(1);
    await page.mouse.up();
  });
});