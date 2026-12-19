import { expect, test } from "@playwright/test";
import {
  addPastRegistration,
  createExistingStudent,
  ensureSupportContacts,
  existingDb as db,
  findAndPick,
  useOwnNetwork,
} from "./existing-helpers";
import { createTestCourse, expectContactsOnceAtBottom, expectNoSidewaysScroll, removeTestData, testTag } from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

// "Finished all courses" needs the student's course to be the last one in the
// whole catalog. Parallel tests keep adding courses at the end, so this runs in
// the "global-state" project, after desktop and phone (playwright.config.ts),
// one test at a time.
test.describe.configure({ mode: "serial" });

for (const size of [
  { name: "desktop", viewport: { width: 1280, height: 720 } },
  { name: "360px phone", viewport: { width: 360, height: 740 } },
]) {
  test.describe(`existing form: finished (${size.name})`, () => {
    test.use({ viewport: size.viewport });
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

    test("search, pick, see the finished message, and search again (English)", async ({ page }) => {
      const student = await createExistingStudent(tag);
      const last = await createTestCourse(`${tag}L`, `Last ${tag}`);
      await addPastRegistration(tag, student.id, last.id, "PASSED");

      await page.goto("/register/existing?lang=en");
      await findAndPick(page, `existing${tag}`);
      await expect(page.getByTestId("registering-as")).toHaveText(
        new RegExp(`Registering as Existing${tag} E2E Student · existing-${tag.toLowerCase()}@example.com`),
      );
      await expect(page.getByTestId("block-message")).toHaveText("You've finished all courses in the program.");
      await expectContactsOnceAtBottom(page);
      await expectNoSidewaysScroll(page);

      await page.getByTestId("search-again").click();
      await expect(page.getByTestId("existing-search-input")).toBeVisible();
      await expect(page.getByTestId("registering-as")).toHaveCount(0);
    });

    for (const [lang, copy] of [["am", am], ["en", en]] as const) {
      test(`the block screen shows the contacts once, at the bottom (${lang})`, async ({ page }) => {
        const student = await createExistingStudent(tag);
        const last = await createTestCourse(`${tag}L`, `Last ${tag}`);
        await addPastRegistration(tag, student.id, last.id, "PASSED");

        await page.goto(`/register/existing?lang=${lang}`);
        await findAndPick(page, `existing${tag}`);
        await expect(page.getByTestId("block-message")).toHaveText(copy.existingForm.blocks.finished);
        await expectContactsOnceAtBottom(page);
      });
    }
  });
}
