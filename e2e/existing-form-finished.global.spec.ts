import { expect, test } from "@playwright/test";
import {
  addPastRegistration,
  createExistingStudent,
  ensureSupportContacts,
  existingDb as db,
  findAndPick,
  useOwnNetwork,
} from "./existing-helpers";
import { createTestCourse, expectNoSidewaysScroll, removeTestData, testTag } from "./helpers";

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
      await expect(page.getByTestId("block-finished").getByTestId("support-contacts")).toBeVisible();
      await expectNoSidewaysScroll(page);

      await page.getByTestId("search-again").click();
      await expect(page.getByTestId("existing-search-input")).toBeVisible();
      await expect(page.getByTestId("registering-as")).toHaveCount(0);
    });
  });
}
