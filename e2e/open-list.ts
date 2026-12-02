import type { Page } from "@playwright/test";

/** 列表在小工具里。 */
export async function openList(page: Page) {
  await page.getByRole("button", { name: "小工具", exact: true }).click();
  await page.getByRole("button", { name: "列表", exact: true }).click();
}
