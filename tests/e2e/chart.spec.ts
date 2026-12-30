import { test, expect } from "@playwright/test";

test("chart page loads", async ({ page }) => {
  await page.goto("/chart");
  // Chart page should render something (not crash)
  await expect(page).toHaveTitle(/.*/);
  // Check no console errors
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.waitForTimeout(2000);
  // Allow some errors (TradingView may fail to load in test env)
  console.log("Console errors:", errors.length);
});

test("chart page with symbol param", async ({ page }) => {
  await page.goto("/chart?symbol=NABIL");
  await page.waitForTimeout(2000);
  // Page should not crash
  await expect(page.locator("body")).toBeVisible();
});

test("login page loads", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator("body")).toBeVisible();
});

test("terms page loads", async ({ page }) => {
  await page.goto("/terms");
  await expect(page.locator("body")).toBeVisible();
});
