import { expect, test } from "@playwright/test";
import { createTestStaff, expectNoSidewaysScroll, signInAndWait, testTag } from "./helpers";
import { createRegistration, createTermAndCourse, paymentDb as db, removePaymentData } from "./payment-helpers";

// "Nothing to change to" needs every other course out of the way, also the ones that parallel tests
// add, so this runs in the "global-state" project (playwright.config.ts), one test at a time.
test.describe.configure({ mode: "serial" });

for (const size of [
  { name: "desktop", viewport: { width: 1280, height: 720 } },
  { name: "360px phone", viewport: { width: 360, height: 740 } },
]) {
  test.describe(`change course or term (${size.name})`, () => {
    test.use({ viewport: size.viewport });
    let tag: string;
    let active: string[] = [];

    test.beforeEach(() => {
      tag = testTag();
    });
    test.afterEach(async () => {
      await db.course.updateMany({ where: { id: { in: active } }, data: { active: true } });
      await removePaymentData(tag);
    });

    test("nothing to change to: the popup says why, and can only be closed", async ({ page }) => {
      const { student } = await createRegistration(tag, await createTermAndCourse(tag), { paymentStatus: "NOT_SUBMITTED" });
      active = (await db.course.findMany({ where: { active: true }, select: { id: true } })).map(({ id }) => id);
      await db.course.updateMany({ data: { active: false } });
      await signInAndWait(page, await createTestStaff("ASSISTANT"));
      await page.goto(`/students/${student.id}`);
      await page.getByRole("button", { name: /^Change course or term/ }).click();
      const popup = page.getByRole("dialog", { name: "Change course or term" });
      await expect(popup).toContainText("There is nothing to change to");
      await expect(popup).toContainText("An Admin adds courses to a term under Terms and courses.");
      await expect(popup.getByRole("button")).toHaveText(["Close"]);
      await expectNoSidewaysScroll(page);
      await popup.getByRole("button", { name: "Close" }).click();
      await expect(popup).toHaveCount(0);
    });
  });
}
