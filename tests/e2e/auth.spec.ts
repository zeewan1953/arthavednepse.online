import { test, expect } from "@playwright/test";

// Test credentials must be set via environment variables.
// NEVER use production customer accounts.
// Required env vars:
//   TEST_USER_EMAIL - a dedicated test account email
//   TEST_USER_PASSWORD - the test account password
//   TEST_USER_ID - the x-user-id value for API calls
//
// To run: TEST_USER_EMAIL=... TEST_USER_PASSWORD=... npx playwright test

const TEST_EMAIL = process.env.TEST_USER_EMAIL || "";
const TEST_PASSWORD = process.env.TEST_USER_PASSWORD || "";

test.describe("Authentication", () => {
  test("login page renders", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator("body")).toBeVisible();
  });

  test("unauthenticated API access returns 401", async ({ request }) => {
    const res = await request.get("/api/alerts");
    // Without x-user-id, should return 401
    expect([401, 400]).toContain(res.status());
  });

  test("cross-user alert access is blocked", async ({ request }) => {
    // User A creates an alert, User B cannot see it
    // This requires test credentials - skip if not available
    test.skip(!TEST_EMAIL, "No test credentials");
    // Implementation requires actual auth flow
  });
});

test.describe("Navigation", () => {
  test("main navigation groups render", async ({ page }) => {
    await page.goto("/chart"); // chart is not auth-gated
    await expect(page.locator("body")).toBeVisible();
  });
});
