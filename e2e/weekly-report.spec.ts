import { expect, test } from "@playwright/test";

test.describe("周报", () => {
  test("未配对时记录册没有周报，桌面中缝没有装订环", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "周视图", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "记录册", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "周报", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    await expect(page.getByRole("button", { name: "周报", exact: true })).toHaveCount(0);
    await expect(page.locator(".ledger-desk .ledger-stitches")).toHaveCount(0);
    await expect(page.locator(".ledger-desk .ledger-gutter")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "周报" })).toHaveCount(0);
  });

  test("未配对的手机记录册没有周报，上沿装订还在", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    await expect(page.locator(".ledger-binding .ledger-week-tab")).toHaveCount(0);
    await expect(page.locator(".ledger-binding .ledger-stitches")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "周报" })).toHaveCount(0);
  });

  test("悬浮窗没有周报入口", async ({ page }) => {
    await page.goto("/?view=widget");
    await expect(page.getByRole("button", { name: "周报", exact: true })).toHaveCount(0);
    await expect(page.locator(".ledger-week-tab")).toHaveCount(0);
  });
});
