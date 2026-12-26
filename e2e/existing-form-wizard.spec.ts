import { join } from "node:path";
import type { CourseResult } from "@prisma/client";
import { expect, test, type Locator, type Page } from "@playwright/test";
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
  datesIn,
  expectAtTop,
  expectContactsOnceAtBottom,
  expectFieldError,
  expectNoFieldError,
  expectNoSidewaysScroll,
  expectPicked,
  expectReceiptReplaceAndRemove,
  openDropdown,
  pickOption,
  removeTestData,
  scrollToEnd,
  testTag,
  testTermLabel,
} from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

/** Slice 6 ticket 04: feedback → term + cards + payment → scholarship → submit. */

const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");
const THANKS_URL = /\/register\/existing\/thanks\/[^/]+$/;

type Setup = {
  student: { id: string };
  courseA: { id: string; nameEn: string; nameAm: string };
  courseB: { id: string; nameEn: string; nameAm: string };
  pastRegistrationId: string;
};

/** Two consecutive test courses A → B, a student whose latest course is A, with the given result. */
async function studentWithHistory(tag: string, result: CourseResult): Promise<Setup> {
  const [courseA, courseB] = await createTestCourses([
    { tag: `${tag}A`, nameEn: `Course A ${tag}` },
    { tag: `${tag}B`, nameEn: `Course B ${tag}` },
  ]);
  const student = await createExistingStudent(tag);
  const past = await addPastRegistration(tag, student.id, courseA.id, result);
  return { student, courseA, courseB, pastRegistrationId: past.id };
}

async function openTerm(tag: string, courseIds: string[], fee = 1600) {
  return createTestTerm(testTermLabel(tag), courseIds, { opensAt: new Date(Date.now() - 60_000), fee });
}

async function uploadReceipt(page: Page) {
  await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
  await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
}

/** Every card shows a round mark; only the chosen card's mark is filled in. */
async function expectRadioMark(card: Locator, chosen: boolean) {
  await expect(card).toHaveAttribute("aria-checked", `${chosen}`);
  await expect(card.getByTestId("course-card-mark")).toBeVisible();
  const fill = card.getByTestId("course-card-mark-fill");
  if (chosen) await expect(fill).toBeVisible();
  else await expect(fill).toHaveCount(0);
}

/** Holds the submit call for a moment, so the disabled Submit button can be seen. */
async function slowServerActions(page: Page) {
  await page.route("**/register/existing**", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) {
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    await route.continue();
  });
}

async function newRegistration(studentId: string, pastRegistrationId?: string) {
  return db.registration.findFirstOrThrow({
    where: { studentId, id: { not: pastRegistrationId } },
    include: { termCourse: true, payments: true, flags: true, scholarshipApplications: { include: { courses: true } } },
  });
}

test.describe("existing form: wizard", () => {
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

  test("next course, pay with a receipt; feedback kept on Back (English)", async ({ page }) => {
    const setup = await studentWithHistory(tag, "PASSED");
    const term = await openTerm(tag, [setup.courseB.id]);

    await page.goto("/register/existing?lang=en");
    await findAndPick(page, `existing${tag}`);
    await expect(page.getByTestId("registering-as")).toContainText(
      "To change your details, use the details below to contact us.",
    );
    await expectContactsOnceAtBottom(page);

    // Feedback about the previous course.
    const feedback = page.getByTestId("feedback-step");
    await expect(feedback.getByTestId("feedback-question")).toHaveText(`How was ${setup.courseA.nameEn}?`);
    await expect(feedback.getByTestId("feedback-scale")).toHaveText("1 = poor · 5 = excellent");
    await expect(feedback).toContainText("Anything we could improve?");
    await feedback.getByTestId("feedback-rating-4").click();
    await expect(feedback.getByTestId("feedback-rating-4")).toHaveAttribute("aria-checked", "true");
    await expect(feedback.getByTestId("feedback-comment-counter")).toHaveCount(0);
    await feedback.getByTestId("feedback-comment").fill("x".repeat(950));
    await expect(feedback.getByTestId("feedback-comment-counter")).toHaveText("50 characters left");
    await feedback.getByTestId("feedback-comment").fill("Very helpful.");
    await expectNoSidewaysScroll(page);
    await feedback.getByTestId("feedback-next").click();

    // Course step: one term (no picker), one card preselected.
    const step = page.getByTestId("course-step");
    await expect(step.getByTestId("term-picker")).toHaveCount(0);
    await expect(step.getByTestId("term-confirm")).toContainText(term.label);
    const cards = step.getByTestId("course-card");
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toHaveAttribute("aria-checked", "true");
    await expect(cards.first()).toContainText(setup.courseB.nameEn);
    await expect(cards.first()).toContainText("The next course in the program");
    await expect(cards.first()).not.toContainText(/pass|fail/i);

    // Payment block as on the New form.
    await expect(step.getByTestId("fee-display")).toContainText("1,600 Birr");
    const settings = await db.settings.findUnique({ where: { id: "global" } });
    if (settings?.paymentNoteEn) await expect(step.getByTestId("payment-note")).toBeVisible();
    await expect(step.getByTestId("banks-block")).toBeVisible();
    await expect(step.getByTestId("receipt-block")).toBeVisible();
    await expect(step.getByTestId("submit-existing-form")).toBeEnabled();
    await uploadReceipt(page);
    await expect(step.getByTestId("submit-existing-form")).toBeEnabled();
    await expectNoSidewaysScroll(page);

    // Back keeps the feedback; forward again keeps the receipt.
    await step.getByTestId("back-to-feedback").click();
    await expect(feedback.getByTestId("feedback-rating-4")).toHaveAttribute("aria-checked", "true");
    await expect(feedback.getByTestId("feedback-comment")).toHaveValue("Very helpful.");
    await feedback.getByTestId("feedback-next").click();
    await expect(page.getByTestId("receipt-ready")).toBeVisible();

    await slowServerActions(page);
    await page.getByTestId("submit-existing-form").click();
    await expect(page.getByTestId("submit-existing-form")).toBeDisabled();
    await expect(page).toHaveURL(THANKS_URL, { timeout: 15_000 });

    const registration = await newRegistration(setup.student.id, setup.pastRegistrationId);
    expect(registration.termId).toBe(term.id);
    expect(registration.termCourse.courseId).toBe(setup.courseB.id);
    expect(registration.choice).toBe("NEXT_COURSE");
    expect(registration.paymentStatus).toBe("PENDING_REVIEW");
    expect(registration.payments).toHaveLength(1);
    expect(registration.feedbackAnswers).toEqual({
      aboutRegistrationId: setup.pastRegistrationId,
      rating: 4,
      comment: "Very helpful.",
    });
  });

  test("failed student picks the course again; term change recomputes cards; Skip discards feedback (Amharic)", async ({
    page,
  }) => {
    const setup = await studentWithHistory(tag, "FAILED");
    const both = await openTerm(tag, [setup.courseA.id, setup.courseB.id]);
    const onlyNext = await openTerm(tag, [setup.courseB.id], 2000);

    await page.goto("/register/existing");
    await findAndPick(page, `existing${tag}`);

    const feedback = page.getByTestId("feedback-step");
    await expect(feedback.getByTestId("feedback-question")).toHaveText(`${setup.courseA.nameAm} እንዴት ነበር?`);
    await expect(feedback.getByTestId("feedback-scale")).toHaveText("1 = ደካማ · 5 = በጣም ጥሩ");
    await feedback.getByTestId("feedback-rating-2").click();
    await feedback.getByTestId("feedback-comment").fill("ignored");
    await feedback.getByTestId("feedback-skip").click();

    const step = page.getByTestId("course-step");
    const picker = step.getByTestId("term-picker");
    await expect(picker).toBeVisible();
    const termList = await openDropdown(picker);
    await expect(termList.getByRole("option", { name: both.label })).toHaveCount(1);
    await expect(termList.getByRole("option", { name: onlyNext.label })).toHaveCount(1);

    await pickOption(picker, onlyNext.id);
    const cards = step.getByTestId("course-card");
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toHaveAttribute("aria-checked", "true");
    await expect(cards.first()).toContainText("በፕሮግራሙ ውስጥ ቀጣዩ ኮርስ");
    await expect(step.getByTestId("fee-display")).toContainText("2,000 ብር");

    await pickOption(picker, both.id);
    await expect(cards).toHaveCount(2);
    await expect(step.getByTestId("fee-display")).toContainText("1,600 ብር");
    const again = cards.filter({ hasText: "ይህን ኮርስ እንደገና ይውሰዱ" });
    await expect(again).toContainText(setup.courseA.nameAm);
    await again.click();
    await expect(again).toHaveAttribute("aria-checked", "true");
    await expect(cards.filter({ hasText: setup.courseB.nameAm })).toHaveAttribute("aria-checked", "false");
    await expectNoSidewaysScroll(page);

    // Back shows the skipped (empty) feedback.
    await step.getByTestId("back-to-feedback").click();
    await expect(feedback.getByTestId("feedback-comment")).toHaveValue("");
    await expect(feedback.getByTestId("feedback-rating-2")).toHaveAttribute("aria-checked", "false");
    await feedback.getByTestId("feedback-skip").click();
    await expectPicked(step.getByTestId("term-picker"), both.id);
    await expect(again).toHaveAttribute("aria-checked", "true");

    await uploadReceipt(page);
    await page.getByTestId("submit-existing-form").click();
    await expect(page).toHaveURL(THANKS_URL, { timeout: 15_000 });

    const registration = await newRegistration(setup.student.id, setup.pastRegistrationId);
    expect(registration.termId).toBe(both.id);
    expect(registration.termCourse.courseId).toBe(setup.courseA.id);
    expect(registration.choice).toBe("RETAKE");
    expect(registration.feedbackAnswers).toBeNull();
  });

  test("I already have a scholarship: warning, popup, no receipt, flag (English)", async ({ page }) => {
    const setup = await studentWithHistory(tag, "UNSET");
    await openTerm(tag, [setup.courseB.id]);

    await page.goto("/register/existing?lang=en");
    await findAndPick(page, `existing${tag}`);
    await page.getByTestId("feedback-skip").click();

    const step = page.getByTestId("course-step");
    const has = step.getByTestId("has-scholarship-checkbox");
    const considerMe = step.getByTestId("scholarship-checkbox");
    await expect(step.getByTestId("has-scholarship-tick")).toContainText(
      "I already have a scholarship from St. Philip College",
    );
    await expect(step.getByTestId("has-scholarship-warning")).toHaveText(
      "Only tick this if your scholarship was approved. If we find no scholarship on file, your registration stays on hold until you pay.",
    );
    // "I already have" sits just above "consider me".
    const hasBox = await step.getByTestId("has-scholarship-tick").boundingBox();
    const considerBox = await step.getByTestId("scholarship-tick").boundingBox();
    expect(hasBox!.y).toBeLessThan(considerBox!.y);

    // Popup: Cancel leaves it unticked; Confirm ticks it.
    await has.click();
    const dialog = page.getByRole("dialog", { name: "Are you sure you have a scholarship?" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("has-scholarship-confirm-body")).toHaveText(
      "Only confirm if St. Philip College approved a scholarship for you. If we find no scholarship on file, your registration stays on hold until you pay.",
    );
    await dialog.getByTestId("has-scholarship-confirm-cancel").click();
    await expect(has).not.toBeChecked();
    await step.getByTestId("submit-existing-form").click();
    await expectFieldError(step.getByTestId("receipt-input"), "Upload a screenshot of a receipt.");

    // Exclusive: consider me greys out "I already have", and back.
    await considerMe.click();
    await page.getByTestId("scholarship-confirm-yes").click();
    await expect(considerMe).toBeChecked();
    await expect(has).toBeDisabled();
    await considerMe.click();
    await expect(considerMe).not.toBeChecked();
    await expect(has).toBeEnabled();

    await has.click();
    await dialog.getByTestId("has-scholarship-confirm-yes").click();
    await expect(has).toBeChecked();
    await expect(considerMe).toBeDisabled();
    await expect(considerMe).not.toBeChecked();
    await expect(step.getByTestId("submit-existing-form")).toBeEnabled();
    await expectNoSidewaysScroll(page);

    await page.getByTestId("submit-existing-form").click();
    await expect(page).toHaveURL(THANKS_URL, { timeout: 15_000 });

    const registration = await newRegistration(setup.student.id, setup.pastRegistrationId);
    expect(registration.choice).toBe("NEXT_COURSE");
    expect(registration.claimsSponsorship).toBe(true);
    expect(registration.wantsScholarship).toBe(false);
    expect(registration.paymentStatus).toBe("AWAITING_SCHOLARSHIP");
    expect(registration.payments).toHaveLength(0);
    expect(registration.flags.map((f) => [f.type, f.resolved])).toEqual([["SPONSORSHIP_CLAIM_MISMATCH", false]]);
  });

  test("consider me: questions step, Back keeps answers, submit (Amharic)", async ({ page }) => {
    const setup = await studentWithHistory(tag, "PASSED");
    await openTerm(tag, [setup.courseB.id]);

    await page.goto("/register/existing");
    await findAndPick(page, `existing${tag}`);
    await page.getByTestId("feedback-next").click();

    const step = page.getByTestId("course-step");
    await step.getByTestId("scholarship-checkbox").click();
    await page.getByTestId("scholarship-confirm-yes").click();
    await expect(step.getByTestId("has-scholarship-checkbox")).toBeDisabled();
    await page.getByTestId("continue-to-scholarship").click();

    const questions = page.getByTestId("scholarship-step");
    await expect(questions.getByTestId("scholarship-intro")).toContainText("ስኮላርሺፑን በፍትሃዊ መንገድ");
    await pickOption(questions.getByTestId("scholarship-situation"), "not_employed");
    await pickOption(questions.getByTestId("scholarship-can-pay"), "no");
    await questions.getByTestId("scholarship-need-reason").fill("No income now.");
    await questions.getByTestId("scholarship-course-help").fill("To serve my church.");
    await expectNoSidewaysScroll(page);

    await questions.getByTestId("back-to-payment").click();
    await expect(step.getByTestId("scholarship-checkbox")).toBeChecked();
    await page.getByTestId("continue-to-scholarship").click();
    await expect(questions.getByTestId("scholarship-need-reason")).toHaveValue("No income now.");

    // All questions are required.
    await questions.getByTestId("submit-existing-form").click();
    await expectFieldError(questions.getByTestId("scholarship-other"), am.newForm.errors.answerQuestion);
    await expect(questions.getByTestId("scholarship-other")).toBeFocused();
    await questions.getByTestId("scholarship-other").fill("የለም።");
    await questions.getByTestId("submit-existing-form").click();
    await expect(page).toHaveURL(THANKS_URL, { timeout: 15_000 });

    const registration = await newRegistration(setup.student.id, setup.pastRegistrationId);
    expect(registration.wantsScholarship).toBe(true);
    expect(registration.paymentStatus).toBe("AWAITING_SCHOLARSHIP");
    expect(registration.feedbackAnswers).toBeNull();
    expect(registration.scholarshipApplications).toHaveLength(1);
    expect(registration.scholarshipApplications[0].courses.map((c) => c.courseId)).toEqual([setup.courseB.id]);
  });

  for (const lang of ["am", "en"] as const) {
    test(`only a term that hasn't started: no feedback step, and no Back to one (${lang})`, async ({ page }) => {
      const [courseA, courseB] = await createTestCourses([
        { tag: `${tag}A`, nameEn: `Course A ${tag}` },
        { tag: `${tag}B`, nameEn: `Course B ${tag}` },
      ]);
      const student = await createExistingStudent(tag);
      // Registered for an upcoming term (closed again), so nothing has been taught yet.
      const upcoming = await addPastRegistration(tag, student.id, courseA.id, "UNSET", new Date("2990-01-01"));
      await openTerm(tag, [courseB.id]);
      const t = lang === "am" ? am : en;

      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      const step = page.getByTestId("course-step");
      await expect(step).toBeVisible();
      await expect(page.getByTestId("feedback-step")).toHaveCount(0);
      const stepLabel = page.getByTestId("existing-step-label");
      await expect(stepLabel).toHaveText(t.newForm.steps.course);
      await expect(step.getByTestId("back-to-feedback")).toHaveCount(0);
      // The course they signed up for still counts: the next one is offered.
      await expect(step.getByTestId("course-card")).toHaveCount(1);
      await expect(step.getByTestId("course-card")).toContainText(lang === "am" ? courseB.nameAm : courseB.nameEn);
      await expectNoSidewaysScroll(page);

      // Forward and Back between the two steps that are left.
      await step.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await step.getByTestId("continue-to-scholarship").click();
      await expect(page.getByTestId("scholarship-step")).toBeVisible();
      await expect(stepLabel).toHaveText(t.newForm.steps.scholarship);
      await page.getByTestId("back-to-payment").click();
      await expect(step).toBeVisible();
      await expect(step.getByTestId("back-to-feedback")).toHaveCount(0);

      // Submits without feedback.
      await step.getByTestId("scholarship-checkbox").click();
      await uploadReceipt(page);
      await step.getByTestId("submit-existing-form").click();
      await expect(page).toHaveURL(THANKS_URL, { timeout: 20_000 });
      const registration = await newRegistration(student.id, upcoming.id);
      expect(registration.feedbackAnswers).toBeNull();
      expect(registration.choice).toBe("NEXT_COURSE");
    });
  }

  test("open terms are listed by start date, soonest first", async ({ page }) => {
    const setup = await studentWithHistory(tag, "PASSED");
    const open = (dates: { startsOn: Date; endsOn: Date }) =>
      createTestTerm(testTermLabel(tag), [setup.courseB.id], { opensAt: new Date(Date.now() - 60_000), ...dates });
    const [last, first, middle] = [await open(datesIn(2093)), await open(datesIn(2091)), await open(datesIn(2092))];

    await page.goto("/register/existing?lang=en");
    await findAndPick(page, `existing${tag}`);
    await page.getByTestId("feedback-skip").click();
    const list = await openDropdown(page.getByTestId("term-picker"));
    await expect(list.getByRole("option").filter({ hasText: tag })).toContainText([first, middle, last].map((t) => t.label));
  });

  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`a student with no history chooses from every course of the term (${lang})`, async ({ page }) => {
      const starter = await db.course.findFirstOrThrow({ where: { active: true }, orderBy: { sequence: "asc" } });
      const others = await createTestCourses([
        { tag: `${tag}A`, nameEn: `Course A ${tag}` },
        { tag: `${tag}B`, nameEn: `Course B ${tag}` },
      ]);
      const term = await openTerm(tag, [others[1].id, starter.id, others[0].id]);
      const student = await createExistingStudent(tag);

      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      const step = page.getByTestId("course-step");
      const picker = step.getByTestId("term-picker");
      if (await picker.isVisible()) await pickOption(picker, term.id);

      const cards = step.getByTestId("course-card");
      const { cardStarter } = copy.existingForm.courseStep;
      const name = (course: { nameAm: string; nameEn: string }) => (lang === "am" ? course.nameAm : course.nameEn);
      await expect(cards).toHaveText([`${name(starter)}${cardStarter}`, name(others[0]), name(others[1])]);
      for (const card of await cards.all()) await expectRadioMark(card, false);
      await expectNoSidewaysScroll(page);

      // Nothing is chosen for them.
      await uploadReceipt(page);
      await step.getByTestId("submit-existing-form").click();
      await expectFieldError(step.getByRole("radiogroup"), copy.existingForm.errors.course);
      await cards.nth(2).click();
      await expectRadioMark(cards.nth(2), true);
      await step.getByTestId("submit-existing-form").click();
      await expect(page).toHaveURL(THANKS_URL, { timeout: 15_000 });
      const saved = await db.registration.findFirstOrThrow({ where: { studentId: student.id }, include: { termCourse: true } });
      expect([saved.choice, saved.termCourse.courseId]).toEqual(["NEXT_COURSE", others[1].id]);
    });
  }

  test("a student with no history skips feedback; the only course of the term is picked for them (English)", async ({ page }) => {
    const starter = await db.course.findFirstOrThrow({ where: { active: true }, orderBy: { sequence: "asc" } });
    const term = await openTerm(tag, [starter.id]);
    await createExistingStudent(tag);

    await page.goto("/register/existing?lang=en");
    await findAndPick(page, `existing${tag}`);
    await expect(page.getByTestId("feedback-step")).toHaveCount(0);

    const step = page.getByTestId("course-step");
    const picker = step.getByTestId("term-picker");
    if (await picker.isVisible()) await pickOption(picker, term.id);
    const cards = step.getByTestId("course-card");
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toHaveAttribute("aria-checked", "true");
    await expect(cards.first()).toContainText("The first course in the program");
    await expect(cards.first()).toContainText(starter.nameEn);
  });

  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`Submit says what is missing: course, then receipt (${lang})`, async ({ page }) => {
      const setup = await studentWithHistory(tag, "FAILED");
      await openTerm(tag, [setup.courseA.id, setup.courseB.id]);

      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      await page.getByTestId("feedback-skip").click();

      const step = page.getByTestId("course-step");
      const cards = step.getByTestId("course-card");
      const group = step.getByRole("radiogroup");
      const receipt = step.getByTestId("receipt-input");
      const submit = step.getByTestId("submit-existing-form");
      await expect(cards).toHaveCount(2);
      await expect(submit).toBeEnabled();
      await submit.click();
      await expectFieldError(group, copy.existingForm.errors.course);
      await expectFieldError(receipt, copy.existingForm.errors.receiptRequired);
      await expect(cards.first()).toBeFocused();
      await expect(cards.first()).toBeInViewport({ ratio: 1 });
      await expect(step.getByText(copy.existingForm.courseStep.pickCourse, { exact: true })).toBeInViewport({ ratio: 1 });

      await cards.first().click();
      await expectNoFieldError(group);
      await submit.click();
      await expectFieldError(receipt, copy.existingForm.errors.receiptRequired);
      await expect(receipt).toBeFocused();
      await expectNoSidewaysScroll(page);

      await uploadReceipt(page);
      await expectNoFieldError(receipt);
      await submit.click();
      await expect(page).toHaveURL(THANKS_URL, { timeout: 15_000 });
    });
  }

  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`bank blocks, and the file control hides once the receipt is uploaded (${lang})`, async ({ page }) => {
      const setup = await studentWithHistory(tag, "PASSED");
      await openTerm(tag, [setup.courseB.id]);
      const bank = await db.bankAccount.create({
        data: { bankName: `E2E-${tag} Bank`, accountName: "St. Philip College", accountNumber: "1000123456789" },
      });

      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      await page.getByTestId("feedback-skip").click();
      const block = page.getByTestId(`bank-${bank.id}`);
      await expect(block.getByTestId("bank-number")).toHaveText(bank.accountNumber);
      await expect(block.getByRole("button")).toHaveText(copy.newForm.courseStep.bankCopy);
      await expectReceiptReplaceAndRemove(page, copy.newForm.courseStep);
    });
  }

  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`the chosen course card has a filled radio mark (${lang})`, async ({ page }) => {
      const setup = await studentWithHistory(tag, "FAILED");
      await openTerm(tag, [setup.courseA.id, setup.courseB.id]);

      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      await page.getByTestId("feedback-skip").click();

      const cards = page.getByTestId("course-card");
      await expect(cards).toHaveCount(2);
      for (const card of await cards.all()) await expectRadioMark(card, false);
      await cards.nth(1).click();
      await expectRadioMark(cards.nth(1), true);
      await expectRadioMark(cards.nth(0), false);
      await cards.nth(0).click();
      await expectRadioMark(cards.nth(0), true);
      await expectRadioMark(cards.nth(1), false);
      await expectNoSidewaysScroll(page);
    });

    test(`short top box, contacts once at the bottom of every step (${lang})`, async ({ page }) => {
      const setup = await studentWithHistory(tag, "FAILED");
      await openTerm(tag, [setup.courseA.id, setup.courseB.id]);

      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      const picked = copy.existingForm.picked;
      const registeringAs = picked.registeringAs
        .replace("{student}", `Existing${tag} E2E Student · existing-${tag.toLowerCase()}@example.com`);
      await expect(page.getByTestId("registering-as")).toHaveText(
        `${registeringAs}${picked.searchAgain}${picked.contactToChange}`,
      );
      await expect(page.getByTestId("feedback-step")).toBeVisible();
      await expectContactsOnceAtBottom(page);

      await page.getByTestId("feedback-skip").click();
      const card = page.getByTestId("course-card").first();
      await expect(card).toBeVisible();
      await expectAtTop(page);
      const box = (await card.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(740);
      await expectContactsOnceAtBottom(page);
      await expectNoSidewaysScroll(page);

      await card.click();
      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await page.getByTestId("continue-to-scholarship").click();
      await expect(page.getByTestId("scholarship-step")).toBeVisible();
      await expectContactsOnceAtBottom(page);
    });
  }

  test("each step opens at the top, forward and Back", async ({ page }) => {
    const setup = await studentWithHistory(tag, "PASSED");
    await openTerm(tag, [setup.courseB.id]);

    await page.goto("/register/existing");
    await findAndPick(page, `existing${tag}`);
    await expect(page.getByTestId("feedback-step")).toBeVisible();
    await expectAtTop(page);

    await scrollToEnd(page);
    await page.getByTestId("feedback-next").click();
    await expect(page.getByTestId("course-step")).toBeVisible();
    await expectAtTop(page);

    await page.getByTestId("scholarship-checkbox").click();
    await page.getByTestId("scholarship-confirm-yes").click();
    await scrollToEnd(page);
    await page.getByTestId("continue-to-scholarship").click();
    await expect(page.getByTestId("scholarship-step")).toBeVisible();
    await expectAtTop(page);

    await scrollToEnd(page);
    await page.getByTestId("back-to-payment").click();
    await expect(page.getByTestId("course-step")).toBeVisible();
    await expectAtTop(page);

    await scrollToEnd(page);
    await page.getByTestId("back-to-feedback").click();
    await expect(page.getByTestId("feedback-step")).toBeVisible();
    await expectAtTop(page);
  });
});
