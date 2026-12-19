import { expect, test } from "@playwright/test";
import {
  createExistingStudent,
  ensureSupportContacts,
  existingDb as db,
  findAndPick,
  useOwnNetwork,
} from "./existing-helpers";
import { expectNoSidewaysScroll, removeTestData, testTag } from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

test.describe("existing form: find yourself", () => {
  let tag: string;

  test.beforeEach(async ({ page }) => {
    tag = testTag();
    await useOwnNetwork(page, tag);
    await ensureSupportContacts();
  });

  test.afterEach(async () => {
    await removeTestData(tag);
    await db.student.deleteMany({ where: { firstName: `Existing${tag}` } });
  });

  test("not found shows the message, the New-form link and contacts (Amharic)", async ({ page }) => {
    await page.goto("/register/existing");
    await expect(page.locator("html")).toHaveAttribute("lang", "am");

    await page.getByTestId("existing-search-input").fill("ab");
    await page.getByTestId("existing-search-button").click();
    await expect(page.getByTestId("search-hint")).toHaveText("ቢያንስ 3 ፊደላት፣ ወይም ሙሉ ስልክ ቁጥርዎን ይጻፉ።");

    await page.getByTestId("existing-search-input").fill(`nobody-${tag}`);
    await page.getByTestId("existing-search-button").click();
    const notFound = page.getByTestId("search-not-found");
    await expect(notFound).toContainText("እርስዎን ማግኘት አልቻልንም።");
    await expect(notFound.getByTestId("new-form-link")).toHaveAttribute("href", "/register/new");
    await expect(notFound.getByTestId("support-contacts")).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`the too-short message replaces the hint until the student types again (${lang})`, async ({ page }) => {
      const { hint, tooShort } = copy.existingForm.search;
      await page.goto(`/register/existing?lang=${lang}`);
      const form = page.getByTestId("find-yourself");
      await expect(form.getByText(hint, { exact: true })).toBeVisible();

      await page.getByTestId("existing-search-input").fill("ab");
      await page.getByTestId("existing-search-button").click();
      await expect(form.getByText(tooShort, { exact: true })).toBeVisible();
      await expect(form.getByText(hint, { exact: true })).toHaveCount(0);

      await page.getByTestId("existing-search-input").pressSequentially("c");
      await expect(form.getByText(hint, { exact: true })).toBeVisible();
      await expect(form.getByText(tooShort, { exact: true })).toHaveCount(0);
    });
  }

  test("searching by full email finds the student; results never show a phone", async ({ page }) => {
    await createExistingStudent(tag);
    await db.student.updateMany({ where: { firstName: `Existing${tag}` }, data: { phone: "+251 911 000 111" } });
    await page.goto("/register/existing?lang=en");
    await page.getByTestId("existing-search-input").fill(`existing-${tag.toLowerCase()}@example.com`);
    await page.getByTestId("existing-search-button").click();
    const result = page.getByTestId("search-result");
    await expect(result).toHaveCount(1);
    await expect(result).toContainText(`existing-${tag.toLowerCase()}@example.com`);
    await expect(page.getByTestId("search-results")).not.toContainText("911");
  });
});
