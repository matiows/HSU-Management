import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import {
  createTestCourse,
  createTestTerm,
  expectFieldError,
  expectNoFieldError,
  expectNoSidewaysScroll,
  expectPicked,
  pickOption,
  removeTestData,
  testTag,
  testTermLabel,
} from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

const db = new PrismaClient();

test.describe.configure({ mode: "serial" });

async function ensureStarterCourse(tag: string) {
  const existing = await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } });
  if (existing) return existing;
  return createTestCourse(`${tag}S`, `Starter ${tag}`);
}

async function openEligibleTerm(tag: string) {
  const starter = await ensureStarterCourse(tag);
  const term = await createTestTerm(testTermLabel(tag), [starter.id], {
    opensAt: new Date(Date.now() - 60_000),
  });
  return { term };
}

async function fillBasic(page: Page, tag: string) {
  const digits = tag.replace(/\D/g, "").padEnd(6, "0").slice(0, 6);
  await page.getByTestId("field-first-name").fill("Mulu");
  await page.getByTestId("field-middle-name").fill("Bekele");
  await page.getByTestId("field-last-name").fill("Ayele");
  await page.getByTestId("field-phone").fill(`0966${digits}`);
  await page.getByTestId("field-email").fill(`schol-${tag.toLowerCase()}@example.com`);
}

async function reachPayment(page: Page, termId: string, termLabel: string) {
  await page.getByTestId("continue-basic").click();
  await expect(page.getByTestId("course-confirm")).toBeVisible();
  const picker = page.getByTestId("term-picker");
  if (await picker.isVisible().catch(() => false)) {
    await pickOption(picker, termId);
  } else {
    await expect(page.getByTestId("term-confirm")).toContainText(termLabel);
  }
}

test.describe("new form scholarship step", () => {
  test("confirm/cancel; step 3 only when ticked; empty answers blocked; EN + AM labels", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "scholarship step once on desktop");

    const tag = testTag();
    const { term } = await openEligibleTerm(tag);

    try {
      await page.goto("/register/new?lang=en");
      await fillBasic(page, tag);
      await reachPayment(page, term.id, term.label);

      await page.getByTestId("scholarship-checkbox").click();
      await expect(page.getByTestId("scholarship-confirm-body")).toContainText(
        "truly cannot cover the course fee",
      );
      await expect(page.getByTestId("scholarship-confirm-body")).not.toContainText("receipt");
      await page.getByTestId("scholarship-confirm-cancel").click();
      await expect(page.getByTestId("scholarship-checkbox")).not.toBeChecked();
      await expect(page.getByTestId("scholarship-step")).toHaveCount(0);

      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await page.getByTestId("continue-to-scholarship").click();
      await expect(page.getByTestId("scholarship-step")).toBeVisible();
      await expect(page.getByTestId("scholarship-intro")).toContainText("award scholarships fairly");

      await page.getByTestId("submit-new-form").click();
      await expectFieldError(page.getByTestId("scholarship-situation"), "Answer this question.");
      await expect(page.getByTestId("scholarship-step")).toBeVisible();

      await pickOption(page.getByTestId("scholarship-situation"), "employed");
      await pickOption(page.getByTestId("scholarship-can-pay"), "no");
      await page.getByTestId("scholarship-need-reason").fill("Need help with the fee.");
      await page.getByTestId("scholarship-course-help").fill("Want to study carefully.");
      await page.getByTestId("scholarship-other").fill("Nothing else.");

      await page.getByTestId("back-to-payment").click();
      await page.getByTestId("scholarship-checkbox").uncheck();
      await expect(page.getByTestId("scholarship-step")).toHaveCount(0);
      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await page.getByTestId("continue-to-scholarship").click();
      // Answers stay in client state after untick/retick (same tab).
      await expectPicked(page.getByTestId("scholarship-situation"), "employed");
      await expect(page.getByTestId("scholarship-need-reason")).toHaveValue("Need help with the fee.");
      await expectNoSidewaysScroll(page);

      await page.goto("/register/new?lang=am");
      await fillBasic(page, `${tag}B`);
      await reachPayment(page, term.id, term.label);
      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await page.getByTestId("continue-to-scholarship").click();
      await expect(page.getByTestId("scholarship-intro")).toContainText("በታማኝነት");
      await expect(page.getByTestId("scholarship-situation")).toBeVisible();
    } finally {
      await removeTestData(tag);
      await db.student.deleteMany({
        where: { email: { startsWith: `schol-${tag.toLowerCase()}` } },
      });
    }
  });

  test("scholarship-only submit shows thank-you status line", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "thank-you path once on desktop");

    const tag = testTag();
    const { term } = await openEligibleTerm(tag);
    const email = `schol-done-${tag.toLowerCase()}@example.com`;

    try {
      await page.goto("/register/new?lang=en");
      await page.getByTestId("field-first-name").fill("Mulu");
      await page.getByTestId("field-middle-name").fill("Bekele");
      await page.getByTestId("field-last-name").fill("Ayele");
      await page.getByTestId("field-phone").fill(`0967${tag.replace(/\D/g, "").padEnd(6, "0").slice(0, 6)}`);
      await page.getByTestId("field-email").fill(email);
      await reachPayment(page, term.id, term.label);
      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await page.getByTestId("continue-to-scholarship").click();
      await pickOption(page.getByTestId("scholarship-situation"), "employed");
      await pickOption(page.getByTestId("scholarship-can-pay"), "no");
      await page.getByTestId("scholarship-need-reason").fill("Need help with the fee.");
      await page.getByTestId("scholarship-course-help").fill("Want to study carefully.");
      await page.getByTestId("scholarship-other").fill("Nothing else.");
      await page.getByTestId("submit-new-form").click();
      await expect(page.getByTestId("new-form-thanks")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("thanks-status-line")).toContainText("scholarship application was received");
    } finally {
      await removeTestData(tag);
      await db.student.deleteMany({ where: { email } });
    }
  });

  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`each unanswered question gets its own message (${lang})`, async ({ page }) => {
      const tag = testTag();
      const { term } = await openEligibleTerm(tag);

      try {
        await page.goto(`/register/new?lang=${lang}`);
        await fillBasic(page, tag);
        await reachPayment(page, term.id, term.label);
        await page.getByTestId("scholarship-checkbox").click();
        await page.getByTestId("scholarship-confirm-yes").click();
        await page.getByTestId("continue-to-scholarship").click();
        await pickOption(page.getByTestId("scholarship-can-pay"), "no");
        await page.getByTestId("submit-new-form").click();

        const message = copy.newForm.errors.answerQuestion;
        for (const id of ["situation", "need-reason", "course-help", "other"]) {
          await expectFieldError(page.getByTestId(`scholarship-${id}`), message);
        }
        await expectNoFieldError(page.getByTestId("scholarship-can-pay"));
        await expect(page.getByTestId("scholarship-situation")).toBeFocused();
        await expect(page.getByTestId("submit-new-form")).toBeEnabled();

        await pickOption(page.getByTestId("scholarship-situation"), "employed");
        await expectNoFieldError(page.getByTestId("scholarship-situation"));
        await page.getByTestId("submit-new-form").click();
        await expect(page.getByTestId("scholarship-need-reason")).toBeFocused();
        await expectNoSidewaysScroll(page);
      } finally {
        await removeTestData(tag);
      }
    });
  }
});
