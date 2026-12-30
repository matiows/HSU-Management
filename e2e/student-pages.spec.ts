import { expect, test } from "@playwright/test";
import { expectContactsOnceAtBottom } from "./helpers";

const STUDENT_PAGES = [
  { path: "/register/new", am: "የአዲስ ተማሪ ምዝገባ", en: "New student registration" },
  { path: "/register/existing", am: "የነባር ተማሪ ምዝገባ", en: "Existing student registration" },
  { path: "/late-submission", am: "ዘግይቶ የሚቀርብ ሥራ", en: "Late submission" },
];

for (const pageInfo of STUDENT_PAGES) {
  test(`${pageInfo.path} opens in Amharic and switches to English`, async ({ page }) => {
    await page.goto(pageInfo.path);
    await expect(page.locator("html")).toHaveAttribute("lang", "am");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(pageInfo.am);

    await page.getByTestId("language-switch").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(pageInfo.en);
    expect(new URL(page.url()).pathname).toBe(pageInfo.path);
    expect(new URL(page.url()).search).toBe("");
  });
}

test("the language choice is remembered across visits and pages", async ({ page }) => {
  await page.goto("/register/new");
  await page.getByTestId("language-switch").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await page.goto("/register/existing");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Existing student registration");

  await page.getByTestId("language-switch").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "am");
  await page.goto("/late-submission");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ዘግይቶ የሚቀርብ ሥራ");
});

test("the empty page /scholarship is gone: page not found, with the contacts", async ({ page }) => {
  for (const path of ["/scholarship", "/scholarship?lang=en"]) {
    expect((await page.goto(path))!.status()).toBe(404);
    await expect(page.getByTestId("not-found-page")).toContainText("Page not found.");
    await expectContactsOnceAtBottom(page);
  }
});

test("?lang=en opens a link in English and remembers it", async ({ page }) => {
  await page.goto("/register/existing?lang=en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Existing student registration");
  expect(new URL(page.url()).search).toBe("");

  await page.goto("/register/new");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("an unknown ?lang value is ignored and the page stays Amharic", async ({ page }) => {
  await page.goto("/register/new?lang=fr");
  await expect(page.locator("html")).toHaveAttribute("lang", "am");
});

test("student pages show the college name in the chosen language", async ({ page }) => {
  await page.goto("/register/new");
  const wordmark = page.getByTestId("wordmark");
  await expect(wordmark).toContainText("ቅዱስ ፊልጶስ ኮሌጅ");
  await expect(wordmark).toContainText("Holy Sophia University");

  await page.getByTestId("language-switch").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(wordmark).toContainText("St. Philip College");
});

test("student pages use Noto Sans Ethiopic", async ({ page }) => {
  await page.goto("/register/new");
  const fontFamily = await page.locator("body").evaluate((el) => getComputedStyle(el).fontFamily);
  expect(fontFamily).toMatch(/Noto.Sans.Ethiopic/i);
});

test("student pages are readable on a small phone without sideways scrolling", async ({ page }) => {
  for (const { path } of STUDENT_PAGES) {
    await page.goto(path);
    const { scrollWidth, innerWidth, bodyFontPx } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyFontPx: parseFloat(getComputedStyle(document.body).fontSize),
    }));
    expect(scrollWidth, `${path} scrolls sideways`).toBeLessThanOrEqual(innerWidth);
    expect(bodyFontPx, `${path} body text too small`).toBeGreaterThanOrEqual(16);
  }
});
