import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  addPastRegistration,
  createExistingStudent,
  ensureSupportContacts,
  existingDb as db,
  findAndPick,
  useOwnNetwork,
} from "./existing-helpers";
import {
  createTestCourses,
  createTestTerm,
  expectFieldError,
  expectNoFieldError,
  expectNoSidewaysScroll,
  expectPicked,
  expectThanksLayout,
  keepThenCancel,
  pickOption,
  removeTestData,
  testTag,
  testTermLabel,
  THANKS_COPY,
} from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

/** Slice 6 ticket 05: thank-you page, edit link and cancel for the Existing form. */

const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");

/** A student who passed A, two open terms with B (fees 1600 and 2000). */
async function setup(tag: string) {
  const [courseA, courseB] = await createTestCourses([
    { tag: `${tag}A`, nameEn: `Course A ${tag}` },
    { tag: `${tag}B`, nameEn: `Course B ${tag}` },
  ]);
  const student = await createExistingStudent(tag);
  const past = await addPastRegistration(tag, student.id, courseA.id, "PASSED");
  const opensAt = new Date(Date.now() - 60_000);
  const first = await createTestTerm(testTermLabel(tag), [courseB.id], { opensAt, fee: 1600 });
  const second = await createTestTerm(testTermLabel(tag), [courseB.id], { opensAt, fee: 2000 });
  return { student, past, courseB, first, second };
}

/** Registers through the form with "I already have a scholarship" and no receipt; lands on the thank-you page. */
async function registerWithTick(page: Page, tag: string, termId: string, query = "") {
  await page.goto(`/register/existing${query}`);
  await findAndPick(page, `existing${tag}`);
  await page.getByTestId("feedback-skip").click();
  await pickOption(page.getByTestId("term-picker"), termId);
  await page.getByTestId("has-scholarship-checkbox").click();
  await page.getByTestId("has-scholarship-confirm-yes").click();
  await page.getByTestId("submit-existing-form").click();
  await expect(page.getByTestId("existing-form-thanks")).toBeVisible({ timeout: 15_000 });
}

async function registrationOf(studentId: string, pastId: string) {
  return db.registration.findFirst({
    where: { studentId, id: { not: pastId } },
    include: { flags: true, payments: true },
  });
}

test.describe("existing form: thank-you, edit, cancel", () => {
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

  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`a student without an email: no dash and no empty Email line (${lang})`, async ({ page, isMobile }) => {
      if (!isMobile) await page.setViewportSize({ width: 1280, height: 720 });
      const { student, first } = await setup(tag);
      await db.student.update({ where: { id: student.id }, data: { email: null } });

      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      await expect(page.getByTestId("registering-as").locator("p").first()).toHaveText(
        copy.existingForm.picked.registeringAs.replace("{student}", `Existing${tag} E2E Student`),
      );
      await expectNoSidewaysScroll(page);

      await registerWithTick(page, tag, first.id, `?lang=${lang}`);
      const labels = copy.newForm.thanks.summary;
      await expect(page.getByTestId("thanks-summary").locator("dt")).toHaveText([
        labels.name,
        labels.term,
        labels.course,
      ]);
      await expectNoSidewaysScroll(page);
    });
  }

  test("summary, change term, untick with a receipt, then read-only (English)", async ({ page }) => {
    const { student, past, courseB, first, second } = await setup(tag);
    await registerWithTick(page, tag, first.id, "?lang=en");

    const thanks = page.getByTestId("existing-form-thanks");
    const summary = thanks.getByTestId("thanks-summary");
    await expect(summary).toContainText(`Existing${tag} E2E Student`);
    await expect(summary).toContainText(`existing-${tag.toLowerCase()}@example.com`);
    await expect(summary).toContainText(first.label);
    await expect(summary).toContainText(courseB.nameEn);
    await expect(thanks.getByTestId("thanks-status-line")).toHaveText(["We'll check your scholarship."]);
    await expect(thanks.getByTestId("support-contacts")).toBeVisible();
    await expectNoSidewaysScroll(page);

    // Change term.
    await thanks.getByTestId("edit-response").click();
    const form = thanks.getByTestId("edit-form");
    await pickOption(form.getByTestId("edit-term"), second.id);
    await expect(form.getByTestId("course-card")).toHaveAttribute("aria-checked", "true");
    await form.getByTestId("save-edit").click();
    await expect(summary).toContainText(second.label);
    await expect(form).toHaveCount(0);
    let registration = await registrationOf(student.id, past.id);
    expect(registration).toMatchObject({ termId: second.id, feeAmount: 2000, amountDue: 2000 });

    // Untick "I already have a scholarship": a receipt is needed to save.
    await thanks.getByTestId("edit-response").click();
    await form.getByTestId("has-scholarship-checkbox").click();
    await expect(form.getByTestId("has-scholarship-checkbox")).not.toBeChecked();
    await expect(form.getByTestId("receipt-block")).toBeVisible();
    await expect(form.getByTestId("fee-display")).toContainText("2,000 Birr");
    await form.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
    await expect(form.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
    await expectNoSidewaysScroll(page);
    await form.getByTestId("save-edit").click();
    await expect(thanks.getByTestId("thanks-status-line")).toHaveText(["Your receipt is pending review."]);

    registration = await registrationOf(student.id, past.id);
    expect(registration).toMatchObject({ claimsSponsorship: false, paymentStatus: "PENDING_REVIEW" });
    expect(registration!.payments).toHaveLength(1);
    expect(registration!.flags.map((f) => f.resolved)).toEqual([true]);

    // Tick it again: warning, popup (Cancel keeps it unticked), then both status lines.
    await thanks.getByTestId("edit-response").click();
    await expect(form.getByTestId("has-scholarship-warning")).toBeVisible();
    await expect(form.getByTestId("receipt-block")).toHaveCount(0);
    await form.getByTestId("has-scholarship-checkbox").click();
    const popup = page.getByRole("dialog", { name: "Are you sure you have a scholarship?" });
    await popup.getByTestId("has-scholarship-confirm-cancel").click();
    await expect(form.getByTestId("has-scholarship-checkbox")).not.toBeChecked();
    await form.getByTestId("has-scholarship-checkbox").click();
    await popup.getByTestId("has-scholarship-confirm-yes").click();
    await expect(form.getByTestId("has-scholarship-checkbox")).toBeChecked();
    await form.getByTestId("save-edit").click();
    await expect(thanks.getByTestId("thanks-status-line")).toHaveText([
      "Your receipt is pending review.",
      "We'll check your scholarship.",
    ]);
    registration = await registrationOf(student.id, past.id);
    expect(registration!.claimsSponsorship).toBe(true);
    expect(registration!.flags.map((f) => f.resolved).sort()).toEqual([false, true]);

    const audits = await db.auditEntry.findMany({ where: { entityId: registration!.id } });
    expect(audits.map((a) => [a.action, a.actorLabel])).toEqual([
      ["registration.existingForm.edit", "Existing student form"],
      ["registration.existingForm.edit", "Existing student form"],
      ["registration.existingForm.edit", "Existing student form"],
    ]);

    // After 48 hours: summary and contacts only.
    await db.registration.update({ where: { id: registration!.id }, data: { editTokenExpiresAt: new Date(Date.now() - 1000) } });
    await page.reload();
    await expect(thanks.getByTestId("thanks-status")).toHaveText("This response can no longer be edited. The summary is below.");
    await expect(thanks.getByTestId("thanks-summary")).toBeVisible();
    await expect(thanks.getByTestId("support-contacts")).toBeVisible();
    await expect(thanks.getByTestId("edit-response")).toHaveCount(0);
    await expect(thanks.getByTestId("cancel-registration")).toHaveCount(0);
  });

  test("cancel removes the registration, never the student (Amharic)", async ({ page }) => {
    const { student, past, first } = await setup(tag);
    await registerWithTick(page, tag, first.id);
    const thanks = page.getByTestId("existing-form-thanks");
    await expect(thanks.getByTestId("thanks-status-line")).toHaveText(["ስኮላርሺፕዎን እናረጋግጣለን።"]);
    const url = page.url();

    await thanks.getByTestId("cancel-registration").click();
    const dialog = page.getByRole("dialog", { name: "ምዝገባው ይሰረዝ?" });
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("confirm-cancel").click();
    await expect(thanks.getByTestId("thanks-cancelled")).toBeVisible();
    await expect(thanks.getByTestId("support-contacts")).toBeVisible();
    await expectNoSidewaysScroll(page);

    expect(await registrationOf(student.id, past.id)).toBeNull();
    expect(await db.student.findUnique({ where: { id: student.id } })).not.toBeNull();
    const audits = await db.auditEntry.findMany({ where: { action: "registration.existingForm.cancel", actorLabel: "Existing student form" } });
    expect(audits.some((a) => (a.before as { studentId?: string } | null)?.studentId === student.id)).toBe(true);

    // The link stops working.
    await page.goto(url);
    await expect(page.getByTestId("thanks-status")).toHaveText("ይህ አገናኝ አያገለግልም ወይም ምዝገባው ተሰርዟል።");
  });

  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`status block, edit form Close, keep button, cancelled page (${lang})`, async ({ page }) => {
      const words = THANKS_COPY[lang];
      const { student, past, first, second } = await setup(tag);
      await registerWithTick(page, tag, first.id, `?lang=${lang}`);
      await expectThanksLayout(page, copy.existingForm.thanks.statusClaim);

      await page.getByTestId("edit-response").click();
      const form = page.getByTestId("edit-form");
      await expect(form.getByRole("heading", { name: words.editHeading, exact: true })).toBeVisible();
      await expect(form.getByTestId("edit-term")).toHaveAccessibleName(words.term);

      // Close drops every change, an uploaded receipt included.
      await pickOption(form.getByTestId("edit-term"), second.id);
      await form.getByTestId("has-scholarship-checkbox").click();
      await form.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
      await expect(form.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
      await form.getByRole("button", { name: words.close, exact: true }).click();
      await expect(form).toHaveCount(0);
      await expect(page.getByTestId("thanks-summary")).toContainText(first.label);
      expect(await registrationOf(student.id, past.id)).toMatchObject({ termId: first.id, claimsSponsorship: true });
      await page.getByTestId("edit-response").click();
      await expectPicked(form.getByTestId("edit-term"), first.id);
      await expect(form.getByTestId("has-scholarship-checkbox")).toBeChecked();
      await form.getByTestId("has-scholarship-checkbox").click();
      await expect(form.getByTestId("receipt-ready")).toHaveCount(0);
      await form.getByRole("button", { name: words.close, exact: true }).click();

      await keepThenCancel(page, lang, {
        name: lang === "am" ? "ወደ የነባር ተማሪ ቅጽ ይሂዱ" : "Go to the Existing student form",
        href: "/register/existing",
      });
    });

    test(`Save after unticking without a receipt says what is missing (${lang})`, async ({ page }) => {
      const { student, past, first } = await setup(tag);
      await registerWithTick(page, tag, first.id, `?lang=${lang}`);
      await page.getByTestId("edit-response").click();
      const form = page.getByTestId("edit-form");
      await form.getByTestId("has-scholarship-checkbox").click();

      const receipt = form.getByTestId("receipt-input");
      await expectNoFieldError(receipt);
      await expect(form.getByTestId("save-edit")).toBeEnabled();
      await form.getByTestId("save-edit").click();
      await expectFieldError(receipt, copy.existingForm.thanks.untickNeedsReceipt);
      await expect(receipt).toBeFocused();
      await expectNoSidewaysScroll(page);
      expect(await registrationOf(student.id, past.id)).toMatchObject({ claimsSponsorship: true });

      await receipt.setInputFiles(SAMPLE_JPG);
      await expect(form.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
      await expectNoFieldError(receipt);
    });
  }
});
