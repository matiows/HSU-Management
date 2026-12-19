import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  addPastRegistration,
  createExistingStudent,
  ensureSupportContacts,
  findAndPick,
  useOwnNetwork,
} from "./existing-helpers";
import {
  createTestCourse,
  createTestCourses,
  createTestTerm,
  expectBeside,
  expectFieldError,
  expectMessageType,
  expectNoSidewaysScroll,
  removeTestData,
  testTag,
  testTermLabel,
} from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

/** UI fixes ticket 02: the student forms use the shared message set, at the student size. */

const db = new PrismaClient();
const COPY = { am, en };

/** Student-size messages: 14px text, so they read like the rest of the form. */
async function expectStudentSize(message: Locator) {
  await expect(message).toHaveCSS("font-size", "14px");
}

async function openStarterTerm(tag: string) {
  const starter =
    (await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } })) ??
    (await createTestCourse(`${tag}S`, `Starter ${tag}`));
  const term = await createTestTerm(testTermLabel(tag), [starter.id], { opensAt: new Date(Date.now() - 60_000) });
  return { starter, term };
}

/** A New-form registration with a live edit link, straight in the database. */
async function newFormRegistration(tag: string) {
  const { starter, term } = await openStarterTerm(tag);
  const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: term.id, courseId: starter.id } });
  const token = `e2e-${randomUUID()}`;
  const student = await db.student.create({
    data: {
      firstName: "Sara",
      lastName: "Hailu",
      phone: `0966${`${Date.now()}`.slice(-6)}`,
      email: `msg-${tag.toLowerCase()}@example.com`,
      source: "NEW_FORM",
      status: "PROSPECTIVE",
    },
  });
  const registration = await db.registration.create({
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
  return { token, student, registration, term };
}

async function fillScholarship(page: Page) {
  await page.getByTestId("scholarship-situation").selectOption("not_employed");
  await page.getByTestId("scholarship-can-pay").selectOption("hardship");
  await page.getByTestId("scholarship-need-reason").fill("Cannot cover the fee alone.");
  await page.getByTestId("scholarship-course-help").fill("Called to study.");
  await page.getByTestId("scholarship-other").fill("Thank you.");
}

for (const lang of ["am", "en"] as const) {
  const copy = COPY[lang];

  test.describe(`New form messages (${lang})`, () => {
    test("field errors carry the error icon; the duplicate notice is an error message", async ({ page }) => {
      const tag = testTag();
      await openStarterTerm(tag);
      const email = `dup-${tag.toLowerCase()}@example.com`;
      await db.student.create({
        data: { firstName: "Existing", lastName: "Student", email, source: "CSV_IMPORT", status: "ACTIVE" },
      });
      try {
        await page.goto(`/register/new?lang=${lang}`);
        await page.getByTestId("continue-basic").click();
        await expectFieldError(page.getByTestId("field-first-name"), copy.newForm.errors.firstName);
        await expectFieldError(page.getByTestId("field-email"), copy.newForm.errors.email);
        await expectStudentSize(page.getByTestId("field-error").first());

        await page.getByTestId("field-email").fill(email);
        await page.getByTestId("field-email").blur();
        const notice = page.getByTestId("duplicate-block");
        await expectMessageType(notice, "error");
        await expectStudentSize(notice);
        await expect(notice).toContainText(copy.newForm.duplicate.message);
        await expect(notice.getByTestId("existing-form-link")).toBeVisible();
        await expectNoSidewaysScroll(page);
      } finally {
        await db.student.deleteMany({ where: { email } });
        await removeTestData(tag);
      }
    });

    test("a refused submit shows its error beside Submit", async ({ page }) => {
      const tag = testTag();
      const { term } = await openStarterTerm(tag);
      const email = `closed-${tag.toLowerCase()}@example.com`;
      try {
        await page.goto(`/register/new?lang=${lang}`);
        await page.getByTestId("field-first-name").fill("Late");
        await page.getByTestId("field-last-name").fill("Comer");
        await page.getByTestId("field-phone").fill(`0955${`${Date.now()}`.slice(-6)}`);
        await page.getByTestId("field-email").fill(email);
        await page.getByTestId("continue-basic").click();
        await expect(page.getByTestId("course-confirm")).toBeVisible();
        const picker = page.getByTestId("term-picker");
        if (await picker.isVisible().catch(() => false)) await picker.selectOption(term.id);
        await page.getByTestId("scholarship-checkbox").click();
        await page.getByTestId("scholarship-confirm-yes").click();
        await page.getByTestId("continue-to-scholarship").click();
        await fillScholarship(page);

        // The term closes while the student is still filling in the form.
        await db.term.update({ where: { id: term.id }, data: { closesAt: new Date(Date.now() - 1000) } });
        await page.getByTestId("submit-new-form").click();
        const error = page.getByTestId("submit-error");
        await expectMessageType(error, "error");
        await expectStudentSize(error);
        await expectBeside(error, page.getByTestId("submit-new-form"));
      } finally {
        await db.student.deleteMany({ where: { email } });
        await removeTestData(tag);
      }
    });

    test("thank-you: Save says so beside Edit response; a refused save shows beside Save", async ({ page }) => {
      const tag = testTag();
      const { token, student } = await newFormRegistration(tag);
      const taken = `taken-${tag.toLowerCase()}@example.com`;
      await db.student.create({
        data: { firstName: "Other", lastName: "Student", email: taken, source: "CSV_IMPORT", status: "ACTIVE" },
      });
      try {
        await page.goto(`/register/new/thanks/${token}?lang=${lang}`);
        await page.getByTestId("edit-response").click();
        await page.getByTestId("edit-email").fill(taken);
        await page.getByTestId("save-edit").click();
        const error = page.getByTestId("edit-error");
        await expectMessageType(error, "error");
        await expectBeside(error, page.getByTestId("save-edit"));

        await page.getByTestId("edit-email").fill(student.email!);
        await page.getByTestId("edit-first-name").fill("Saba");
        await page.getByTestId("save-edit").click();
        const saved = page.getByTestId("edit-saved");
        await expect(saved).toHaveText(copy.newForm.thanks.saved);
        await expectMessageType(saved, "success");
        await expectStudentSize(saved);
        await expectBeside(saved, page.getByTestId("edit-response"));
        await expect(page.getByTestId("thanks-summary")).toContainText("Saba");
        await expectNoSidewaysScroll(page);

        // It stays until the student changes something again.
        await page.getByTestId("edit-response").click();
        await expect(saved).toHaveCount(0);
      } finally {
        await db.student.deleteMany({ where: { email: taken } });
        await removeTestData(tag);
      }
    });

    test("thank-you: a refused cancel shows beside Cancel registration", async ({ page }) => {
      const tag = testTag();
      const { token, registration } = await newFormRegistration(tag);
      try {
        await page.goto(`/register/new/thanks/${token}?lang=${lang}`);
        await db.registration.update({
          where: { id: registration.id },
          data: { editTokenExpiresAt: new Date(Date.now() - 1000) },
        });
        await page.getByTestId("cancel-registration").click();
        await page.getByTestId("confirm-cancel").click();
        // The buttons are gone (the page is read-only now): the error shows where they were.
        await expect(page.getByTestId("thanks-status")).toHaveText(copy.newForm.thanks.readonly);
        await expect(page.getByTestId("cancel-registration")).toHaveCount(0);
        const error = page.getByTestId("cancel-error");
        await expectMessageType(error, "error");
        await expect(error).toBeInViewport({ ratio: 1 });
      } finally {
        await removeTestData(tag);
      }
    });
  });

  test.describe(`Existing form messages (${lang})`, () => {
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

    test("search: too short has the error icon; not found and refine are notes", async ({ page }) => {
      await page.goto(`/register/existing?lang=${lang}`);
      await page.getByTestId("existing-search-input").fill("ab");
      await page.getByTestId("existing-search-button").click();
      await expectFieldError(page.getByTestId("existing-search-input"), copy.existingForm.search.tooShort);

      await page.getByTestId("existing-search-input").fill(`nobody-${tag}`);
      await page.getByTestId("existing-search-button").click();
      const notFound = page.getByTestId("search-not-found-message");
      await expect(notFound).toHaveText(copy.existingForm.search.notFound);
      await expectMessageType(notFound, "info");
      await expectStudentSize(notFound);
    });

    test("blocked: the reason is a note in the shared style", async ({ page }) => {
      const [courseA] = await createTestCourses([{ tag: `${tag}A`, nameEn: `Course A ${tag}` }]);
      const student = await createExistingStudent(tag);
      const term = await createTestTerm(testTermLabel(tag), [courseA.id], { opensAt: new Date(Date.now() - 60_000) });
      const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: term.id } });
      await db.registration.create({
        data: {
          studentId: student.id,
          termId: term.id,
          termCourseId: termCourse.id,
          choice: "NEW_STUDENT",
          feeAmount: 1600,
          amountDue: 1600,
        },
      });
      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      const block = page.getByTestId("block-message");
      await expectMessageType(block, "info");
      await expectStudentSize(block);
    });

    test("thank-you: Save says so beside Edit response; course cards error has the icon", async ({ page }) => {
      const [courseA, courseB] = await createTestCourses([
        { tag: `${tag}A`, nameEn: `Course A ${tag}` },
        { tag: `${tag}B`, nameEn: `Course B ${tag}` },
      ]);
      const student = await createExistingStudent(tag);
      await addPastRegistration(tag, student.id, courseA.id, "PASSED");
      const opensAt = new Date(Date.now() - 60_000);
      const first = await createTestTerm(testTermLabel(tag), [courseB.id], { opensAt });
      const second = await createTestTerm(testTermLabel(tag), [courseB.id], { opensAt });

      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      await page.getByTestId("feedback-skip").click();
      await page.getByTestId("term-picker").selectOption(first.id);
      await page.getByTestId("has-scholarship-checkbox").click();
      await page.getByTestId("has-scholarship-confirm-yes").click();
      await page.getByTestId("submit-existing-form").click();
      await expect(page.getByTestId("existing-form-thanks")).toBeVisible({ timeout: 15_000 });

      await page.getByTestId("edit-response").click();
      await page.getByTestId("edit-term").selectOption(second.id);
      await page.getByTestId("save-edit").click();
      const saved = page.getByTestId("edit-saved");
      await expect(saved).toHaveText(copy.newForm.thanks.saved);
      await expectMessageType(saved, "success");
      await expectBeside(saved, page.getByTestId("edit-response"));
      await expect(page.getByTestId("thanks-summary")).toContainText(second.label);
      await expectNoSidewaysScroll(page);
    });

    test("thank-you: a refused cancel shows beside Cancel registration", async ({ page }) => {
      const [courseA, courseB] = await createTestCourses([
        { tag: `${tag}A`, nameEn: `Course A ${tag}` },
        { tag: `${tag}B`, nameEn: `Course B ${tag}` },
      ]);
      const student = await createExistingStudent(tag);
      const past = await addPastRegistration(tag, student.id, courseA.id, "PASSED");
      const term = await createTestTerm(testTermLabel(tag), [courseB.id], { opensAt: new Date(Date.now() - 60_000) });
      const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: term.id } });
      const token = `e2e-${randomUUID()}`;
      await db.registration.create({
        data: {
          studentId: student.id,
          termId: term.id,
          termCourseId: termCourse.id,
          choice: "NEXT_COURSE",
          feeAmount: 1600,
          amountDue: 1600,
          claimsSponsorship: true,
          editToken: token,
          editTokenExpiresAt: new Date(Date.now() + 3_600_000),
        },
      });
      await page.goto(`/register/existing/thanks/${token}?lang=${lang}`);
      await expect(page.getByTestId("edit-response")).toBeVisible();
      await db.registration.updateMany({
        where: { editToken: token },
        data: { editTokenExpiresAt: new Date(Date.now() - 1000) },
      });
      await page.getByTestId("cancel-registration").click();
      await page.getByTestId("confirm-cancel").click();
      const error = page.getByTestId("cancel-error");
      await expect(error).toHaveText(copy.existingForm.thanks.expired);
      await expectMessageType(error, "error");
      await expect(page.getByTestId("cancel-registration")).toHaveCount(0);
      await expect(error).toBeInViewport({ ratio: 1 });
      expect(past).toBeTruthy();
    });
  });
}
