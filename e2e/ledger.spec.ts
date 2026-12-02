import { expect, test } from "@playwright/test";

const empty = "从这次更新起，会把双方的改动记在这里。";

test.describe("记录册", () => {
  test("电脑打开是左右两页，空的时候只有这一句", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "记录册", exact: true }).click();
    await expect(page.getByText(empty)).toBeVisible();
    await expect(page.getByText("今天", { exact: true })).toBeVisible();
    await expect(page.getByText("更早")).toHaveCount(0);
    await expect(page.locator(".ledger-spread")).toBeVisible();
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
});
