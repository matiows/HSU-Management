import { expect, test } from "@playwright/test";

test("the main address is the staff sign-in page in English, branded St. Philip College", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Staff sign in");
  const wordmark = page.getByTestId("wordmark");
  await expect(wordmark).toContainText("St. Philip College");
  await expect(wordmark).toContainText("Holy Sophia University");
  await expect(wordmark.locator('img[src*="hsu-seal"]')).toBeVisible();
  await expect(page.getByTestId("sign-in-panel").locator("p")).toHaveText("Staff site for registrations, payments and scholarships.");
  await expect(page.getByLabel("Email")).toBeEnabled();
  await expect(page.getByLabel("Password", { exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
});

test("the staff page has no language switch, even with an Amharic cookie", async ({ page }) => {
  await page.goto("/register/new?lang=am");
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByTestId("language-switch")).toHaveCount(0);
});

test("the sign-in page fits a small phone without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
});
