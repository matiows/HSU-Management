import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import { createExistingStudent, findAndPick, useOwnNetwork } from "./existing-helpers";
import {
  createTestCourse,
  createTestStaff,
  createTestTerm,
  expectFixedBar,
  expectFocusedLabelBelowBar,
  expectPageBehindLocked,
  pickOption,
  removeTestData,
  scrollToEnd,
  signInAndWait,
  testTag,
  testTermLabel,
  topBar,
} from "./helpers";

/** UI fixes 06: the top bar stays still on every page, staff and student. */

const db = new PrismaClient();

async function openTerm(tag: string) {
  const starter =
    (await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } })) ??
    (await createTestCourse(`${tag}S`, `Starter ${tag}`));
  const term = await createTestTerm(testTermLabel(tag), [starter.id], { opensAt: new Date(Date.now() - 60_000) });
  return { starter, term };
}

test.describe("student pages", () => {
  test("New form: bar stays at the top; it leaves room for the form at 360px", async ({ page }) => {
    const tag = testTag();
    await openTerm(tag);
    try {
      for (const lang of ["am", "en"]) {
        await page.goto(`/register/new?lang=${lang}`);
        await expectFixedBar(page);
        // With the phone keyboard open (about half of a 740px screen), at least 250px stay for the form.
        const height = (await topBar(page).boundingBox())!.height;
        expect(height, `bar height (${lang})`).toBeLessThanOrEqual(80);
      }
    } finally {
      await removeTestData(tag);
    }
  });

  test("New form: an error and a new step open below the bar", async ({ page }) => {
    const tag = testTag();
    const { term } = await openTerm(tag);
    try {
      await page.goto("/register/new?lang=en");
      await page.getByTestId("field-first-name").fill("Bar");
      await page.getByTestId("field-last-name").fill("Check");
      await page.getByTestId("field-phone").fill(`0955${`${Date.now()}`.slice(-6)}`);
      await scrollToEnd(page);
      await page.getByTestId("continue-basic").click();
      await expect(page.getByTestId("field-email")).toBeFocused();
      await expectFocusedLabelBelowBar(page);

      await page.getByTestId("field-email").fill(`bar-${tag.toLowerCase()}@example.com`);
      await page.getByTestId("continue-basic").click();
      await expect(page.getByTestId("course-confirm")).toBeVisible();
      const picker = page.getByTestId("term-picker");
      if (await picker.isVisible().catch(() => false)) await pickOption(picker, term.id);
      const barBottom = (await topBar(page).boundingBox())!.height;
      const heading = page.getByRole("main").getByRole("heading").first();
      expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(barBottom);

      // A popup (the scholarship confirm) keeps the page behind it still.
      await page.getByTestId("scholarship-checkbox").click();
      await expectPageBehindLocked(page);
      await page.getByTestId("scholarship-confirm-yes").click();
      await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden");

      // Scholarship step: the first question is far up the page once we press Submit at the bottom.
      await page.getByTestId("continue-to-scholarship").click();
      await expect(page.getByTestId("scholarship-step")).toBeVisible();
      await scrollToEnd(page);
      await page.getByTestId("submit-new-form").click();
      await expect(page.getByTestId("scholarship-situation")).toBeFocused();
      await expectFocusedLabelBelowBar(page);
    } finally {
      await removeTestData(tag);
    }
  });

  test("Existing form and thank-you page: bar stays at the top", async ({ page }) => {
    const tag = testTag();
    const { starter, term } = await openTerm(tag);
    await useOwnNetwork(page, tag);
    const student = await createExistingStudent(tag);
    try {
      await page.goto("/register/existing");
      await expectFixedBar(page);
      await findAndPick(page, student.email!);
      await expectFixedBar(page);

      const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: term.id, courseId: starter.id } });
      const token = `e2e-${randomUUID()}`;
      await db.registration.create({
        data: {
          studentId: student.id,
          termId: term.id,
          termCourseId: termCourse.id,
          choice: "NEW_STUDENT",
          feeAmount: 1600,
          amountDue: 1600,
          paymentStatus: "PENDING_REVIEW",
          editToken: token,
          editTokenExpiresAt: new Date(Date.now() + 3_600_000),
        },
      });
      await page.goto(`/register/new/thanks/${token}`);
      await expect(page.getByTestId("new-form-thanks")).toBeVisible();
      await expectFixedBar(page);
    } finally {
      await removeTestData(tag);
      await db.student.deleteMany({ where: { id: student.id } });
    }
  });
});

test.describe("staff site", () => {
  test("bar stays at the top; sidebar and phone menu don't scroll the page behind", async ({ page }) => {
    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    await page.goto("/terms-courses");
    await expectFixedBar(page);

    const menuButton = page.getByRole("button", { name: "Open menu" });
    if (await menuButton.isVisible()) {
      await menuButton.click();
      await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
      await expectPageBehindLocked(page);
      await page.getByRole("button", { name: "Close menu" }).click();
      await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden");
    } else {
      const sidebar = page.locator("aside").filter({ has: page.getByRole("navigation", { name: "Sections" }) });
      await expect(sidebar).toHaveCSS("overscroll-behavior-y", "contain");
    }
  });

  test("sign-in page (no bar) doesn't bounce either", async ({ page }) => {
    await page.goto("/");
    for (const element of ["html", "body"]) {
      await expect(page.locator(element)).toHaveCSS("overscroll-behavior-y", "none");
    }
  });
});
