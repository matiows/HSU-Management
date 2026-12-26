import { randomUUID } from "node:crypto";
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
  createTestCourse,
  createTestCourses,
  createTestTerm,
  currentDates,
  datesIn,
  expectFieldError,
  expectFocusedLabelBelowBar,
  expectNoFieldError,
  expectNoSidewaysScroll,
  expectPicked,
  openDropdown,
  pickOption,
  removeTestData,
  testTag,
  testTermLabel,
} from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";
import { formatDay } from "../src/lib/catalog-rules";

/** UI fixes ticket 04: the student forms use our own dropdown, at the student size. */

const COPY = { am, en };
/** Spelled out, so a wrong text in src/i18n fails. */
const TERM_NOTES = {
  am: { current: (date: string) => `በመካሄድ ላይ፣ በ${date} ተጀምሯል`, upcoming: (date: string) => `ቀጣይ፣ በ${date} ይጀምራል` },
  en: { current: (date: string) => `Current, started ${date}`, upcoming: (date: string) => `Upcoming, starts ${date}` },
};
/** Random, not from the clock: parallel tests with the same number would be refused as duplicates. */
const testPhone = () => `09${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const opensAt = () => new Date(Date.now() - 60_000);

/** No text inside is cut off, and nothing sticks out of the screen. */
async function expectTextWhole(scope: Locator) {
  const cut = await scope.evaluate((root) =>
    [root, ...root.querySelectorAll("*")]
      .filter((el) => el.textContent?.trim() && !(el instanceof SVGElement))
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline" || box.left < 0 || box.right > innerWidth;
      })
      .map((el) => el.textContent),
  );
  expect(cut).toEqual([]);
}

/** The box and its open list: student size, all text readable, our look. Leaves the list closed. */
async function expectStudentDropdown(page: Page, box: Locator, isMobile: boolean) {
  const minHeight = isMobile ? 44 : 40;
  await expect(page.locator("select")).toHaveCount(0);
  await expect(box).toHaveRole("combobox");
  await expect(box).toHaveCSS("font-size", "16px");
  expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(minHeight);
  await expectTextWhole(box);

  const list = await openDropdown(box);
  await expect(list).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(list).toHaveCSS("backdrop-filter", "none");
  const rows = await list.getByRole("option").all();
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    await expect(row).toHaveCSS("font-size", "16px");
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(minHeight);
  }
  await expectTextWhole(list);
  const place = (await list.boundingBox())!;
  expect(place.y).toBeGreaterThanOrEqual(0);
  expect(place.y + place.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expectNoSidewaysScroll(page);
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
}

for (const lang of ["am", "en"] as const) {
  const copy = COPY[lang].newForm;

  test.describe(`student dropdowns (${lang})`, () => {
    let tag: string;
    test.beforeEach(async ({ page }) => {
      tag = testTag();
      await useOwnNetwork(page, tag);
      await ensureSupportContacts();
    });
    test.afterEach(async () => {
      await removeTestData(tag);
      await db.student.deleteMany({
        where: { OR: [{ firstName: `Existing${tag}` }, { email: `drop-${tag.toLowerCase()}@example.com` }] },
      });
    });

    /** Two open terms with the starter course, so the form always asks for the term. */
    async function twoNewFormTerms() {
      const starter =
        (await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } })) ??
        (await createTestCourse(`${tag}S`, `Starter ${tag}`));
      const first = await createTestTerm(testTermLabel(tag), [starter.id], { opensAt: opensAt() });
      const second = await createTestTerm(testTermLabel(tag, "Winter", 2), [starter.id], { opensAt: opensAt() });
      return { starter, first, second };
    }

    test("New form: term, bank and both scholarship questions", async ({ page, isMobile }) => {
      const { second } = await twoNewFormTerms();
      const bank = await db.bankAccount.create({
        data: {
          bankName: `E2E-${tag} Commercial Bank of Ethiopia, Arat Kilo Branch`,
          accountName: "St. Philip College",
          accountNumber: "1000123456",
          active: true,
          sortOrder: 0,
        },
      });
      try {
        await page.goto(`/register/new?lang=${lang}`);
        await page.getByTestId("field-first-name").fill("Abebe");
        await page.getByTestId("field-last-name").fill("Kebede");
        await page.getByTestId("field-phone").fill(testPhone());
        await page.getByTestId("field-email").fill(`drop-${tag.toLowerCase()}@example.com`);
        await page.getByTestId("continue-basic").click();

        const term = page.getByTestId("term-picker");
        await expect(page.getByRole("combobox", { name: copy.courseStep.pickTerm, exact: true })).toHaveCount(1);
        await expectStudentDropdown(page, term, isMobile);

        // Submitting without a term marks it, says why and goes there; picking clears it.
        await page.getByTestId("submit-new-form").click();
        await expectFieldError(term, copy.errors.term);
        await expect(term).toBeFocused();
        await expectFocusedLabelBelowBar(page);
        await pickOption(term, second.id);
        await expectNoFieldError(term);
        await expect(term).toContainText(second.label);
        await expectTextWhole(term);

        const banks = page.getByTestId("bank-picker");
        await expect(banks).toHaveText(copy.courseStep.bankNone);
        await expectStudentDropdown(page, banks, isMobile);
        await pickOption(banks, bank.id);
        await expect(banks).toHaveText(bank.bankName);
        await expectTextWhole(banks);
        // Choosing a bank is optional, so it can be taken back.
        await pickOption(banks, "");
        await expect(banks).toHaveText(copy.courseStep.bankNone);

        await page.getByTestId("scholarship-checkbox").click();
        await page.getByTestId("scholarship-confirm-yes").click();
        await page.getByTestId("continue-to-scholarship").click();
        const situation = page.getByTestId("scholarship-situation");
        const canPay = page.getByTestId("scholarship-can-pay");
        await expectStudentDropdown(page, situation, isMobile);
        await expectStudentDropdown(page, canPay, isMobile);
        await page.getByTestId("submit-new-form").click();
        await expectFieldError(situation, copy.errors.answerQuestion);
        await expectFieldError(canPay, copy.errors.answerQuestion);
        await expect(situation).toBeFocused();
        await expectFocusedLabelBelowBar(page);

        await pickOption(situation, "studying_other");
        await expectNoFieldError(situation);
        await expectFieldError(canPay, copy.errors.answerQuestion);
        await pickOption(canPay, "hardship");
        await expectNoFieldError(canPay);
        await expect(canPay).toHaveText(copy.scholarshipStep.canPayOptions.hardship);
        await expectTextWhole(canPay);

        // The other language keeps the choices and shows them in that language.
        await page.getByTestId("language-switch").click();
        const other = COPY[lang === "am" ? "en" : "am"].newForm.scholarshipStep;
        await expect(situation).toHaveText(other.situationOptions.studying_other);
        await expect(canPay).toHaveText(other.canPayOptions.hardship);
      } finally {
        await db.bankAccount.delete({ where: { id: bank.id } });
      }
    });

    test("New form thank-you: changing the term, also when the old term closed", async ({ page, isMobile }) => {
      const { starter, first, second } = await twoNewFormTerms();
      const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: first.id, courseId: starter.id } });
      const token = `e2e-${randomUUID()}`;
      const student = await db.student.create({
        data: {
          firstName: "Sara",
          lastName: "Hailu",
          phone: testPhone(),
          email: `drop-${tag.toLowerCase()}@example.com`,
          source: "NEW_FORM",
          status: "PROSPECTIVE",
        },
      });
      await db.registration.create({
        data: {
          studentId: student.id,
          termId: first.id,
          termCourseId: termCourse.id,
          choice: "NEW_STUDENT",
          feeAmount: 1600,
          amountDue: 1600,
          paymentStatus: "PENDING_REVIEW",
          editToken: token,
          editTokenExpiresAt: new Date(Date.now() + 3_600_000),
        },
      });
      await db.term.update({ where: { id: first.id }, data: { closesAt: new Date(Date.now() - 1000) } });

      await page.goto(`/register/new/thanks/${token}?lang=${lang}`);
      await page.getByTestId("edit-response").click();
      const term = page.getByTestId("edit-term");
      await expect(page.getByRole("combobox", { name: copy.courseStep.termLabel, exact: true })).toHaveCount(1);
      await expect(term).toHaveText(`— ${first.label}`);
      await expectStudentDropdown(page, term, isMobile);
      await pickOption(term, second.id);
      await page.getByTestId("save-edit").click();
      await expect(page.getByTestId("thanks-summary")).toContainText(second.label);
    });

    test("each term says current or upcoming and its start date, with several terms and with one", async ({ page, isMobile }) => {
      const starter =
        (await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } })) ??
        (await createTestCourse(`${tag}S`, `Starter ${tag}`));
      const [courseA, courseB] = await createTestCourses([
        { tag: `${tag}A`, nameEn: `Course A ${tag}` },
        { tag: `${tag}B`, nameEn: `Course B ${tag}` },
      ]);
      const student = await createExistingStudent(tag);
      await addPastRegistration(tag, student.id, courseA.id, "PASSED");
      const courseIds = [starter.id, courseB.id];
      const upcoming = await createTestTerm(testTermLabel(tag), courseIds, { opensAt: opensAt(), ...datesIn(2091) });
      const current = await createTestTerm(testTermLabel(tag), courseIds, { opensAt: opensAt(), ...currentDates() });
      const currentNote = TERM_NOTES[lang].current(formatDay(current.startsOn));
      const upcomingNote = TERM_NOTES[lang].upcoming("1 Nov 2091");
      /** The box and its list; other tests' terms may be in the New form's list too. */
      const expectNotes = async (box: Locator) => {
        await expectStudentDropdown(page, box, isMobile);
        const options = (await openDropdown(box)).getByRole("option");
        await expect(options.filter({ hasText: current.label })).toHaveText(`${current.label} ${currentNote}`);
        await expect(options.filter({ hasText: upcoming.label })).toHaveText(`${upcoming.label} ${upcomingNote}`);
        await page.keyboard.press("Escape");
        await pickOption(box, current.id);
        await expect(box).toHaveText(`${current.label} ${currentNote}`);
        await expectStudentDropdown(page, box, isMobile);
      };

      // New form, then its thank-you page.
      await page.goto(`/register/new?lang=${lang}`);
      await page.getByTestId("field-first-name").fill("Abebe");
      await page.getByTestId("field-last-name").fill("Kebede");
      await page.getByTestId("field-phone").fill(testPhone());
      await page.getByTestId("field-email").fill(`drop-${tag.toLowerCase()}@example.com`);
      await page.getByTestId("continue-basic").click();
      await expectNotes(page.getByTestId("term-picker"));
      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await page.getByTestId("continue-to-scholarship").click();
      await pickOption(page.getByTestId("scholarship-situation"), "not_employed");
      await pickOption(page.getByTestId("scholarship-can-pay"), "hardship");
      await page.getByTestId("scholarship-need-reason").fill("Cannot cover the fee alone.");
      await page.getByTestId("scholarship-course-help").fill("To serve my parish.");
      await page.getByTestId("scholarship-other").fill("Nothing else.");
      await page.getByTestId("submit-new-form").click();
      await expect(page.getByTestId("new-form-thanks")).toBeVisible({ timeout: 15_000 });
      const registeredNote = page.getByTestId("thanks-summary").getByTestId("term-note");
      await expect(registeredNote).toHaveText(currentNote);
      await page.getByTestId("edit-response").click();
      await expectNotes(page.getByTestId("edit-term"));

      // Existing form, then its thank-you page.
      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      await page.getByTestId("feedback-skip").click();
      await expectNotes(page.getByTestId("term-picker"));
      await page.getByTestId("has-scholarship-checkbox").click();
      await page.getByTestId("has-scholarship-confirm-yes").click();
      await page.getByTestId("submit-existing-form").click();
      await expect(page.getByTestId("existing-form-thanks")).toBeVisible({ timeout: 15_000 });
      await expect(registeredNote).toHaveText(currentNote);
      await page.getByTestId("edit-response").click();
      await expectNotes(page.getByTestId("edit-term"));

      // One term left to choose (another student, who has only taken the first course): plain text
      // with the same note, then the thank-you page.
      const second = await createExistingStudent(`${tag}2`);
      await addPastRegistration(tag, second.id, courseA.id, "PASSED");
      const expectOnly = async (term: { id: string; label: string }, closed: { id: string }, note: string) => {
        await db.term.update({ where: { id: term.id }, data: { closesAt: null } });
        await db.term.update({ where: { id: closed.id }, data: { closesAt: new Date(Date.now() - 1000) } });
        await page.goto(`/register/existing?lang=${lang}`);
        await findAndPick(page, `existing${tag}2`);
        await page.getByTestId("feedback-skip").click();
        await expect(page.getByTestId("term-confirm")).toContainText(term.label);
        await expect(page.getByTestId("term-confirm").getByTestId("term-note")).toHaveText(note);
        await expectTextWhole(page.getByTestId("term-confirm"));
        await expectNoSidewaysScroll(page);
      };
      await expectOnly(current, upcoming, currentNote);
      await expectOnly(upcoming, current, upcomingNote);
      await page.getByTestId("has-scholarship-checkbox").click();
      await page.getByTestId("has-scholarship-confirm-yes").click();
      await page.getByTestId("submit-existing-form").click();
      await expect(page.getByTestId("existing-form-thanks")).toBeVisible({ timeout: 15_000 });
      await expect(registeredNote).toHaveText(upcomingNote);
      await expectTextWhole(page.getByTestId("thanks-summary"));
      await expectNoSidewaysScroll(page);
    });

    test("Existing form and its thank-you", async ({ page, isMobile }) => {
      const [courseA, courseB] = await createTestCourses([
        { tag: `${tag}A`, nameEn: `Course A ${tag}` },
        { tag: `${tag}B`, nameEn: `Course B ${tag}` },
      ]);
      const student = await createExistingStudent(tag);
      await addPastRegistration(tag, student.id, courseA.id, "PASSED");
      const first = await createTestTerm(testTermLabel(tag), [courseB.id], { opensAt: opensAt() });
      const second = await createTestTerm(testTermLabel(tag, "Winter", 2), [courseB.id], { opensAt: opensAt() });

      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      await page.getByTestId("feedback-skip").click();
      const term = page.getByTestId("term-picker");
      await expectStudentDropdown(page, term, isMobile);
      await page.getByTestId("submit-existing-form").click();
      await expectFieldError(term, copy.errors.term);
      await expect(term).toBeFocused();
      await expectFocusedLabelBelowBar(page);
      await pickOption(term, first.id);
      await expectNoFieldError(term);

      await page.getByTestId("has-scholarship-checkbox").click();
      await page.getByTestId("has-scholarship-confirm-yes").click();
      await page.getByTestId("submit-existing-form").click();
      await expect(page.getByTestId("existing-form-thanks")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("edit-response").click();
      const edit = page.getByTestId("edit-term");
      await expectPicked(edit, first.id);
      await expectStudentDropdown(page, edit, isMobile);
      await pickOption(edit, second.id);
      await page.getByTestId("save-edit").click();
      await expect(page.getByTestId("thanks-summary")).toContainText(second.label);
    });
  });
}

test("a finger tap opens the list and picks a row", async ({ page, isMobile }) => {
  test.skip(!isMobile, "touch screens only");
  const tag = testTag();
  const course = await createTestCourse(`${tag}B`);
  const [past] = await createTestCourses([{ tag: `${tag}P`, nameEn: `Past ${tag}` }]);
  const student = await createExistingStudent(tag);
  await useOwnNetwork(page, tag);
  await addPastRegistration(tag, student.id, past.id, "FAILED");
  await createTestTerm(testTermLabel(tag), [past.id, course.id], { opensAt: opensAt() });
  const second = await createTestTerm(testTermLabel(tag, "Winter", 2), [past.id, course.id], { opensAt: opensAt() });
  try {
    await page.goto("/register/existing");
    await findAndPick(page, `existing${tag}`);
    await page.getByTestId("feedback-skip").tap();
    const term = page.getByTestId("term-picker");
    await term.tap();
    const list = page.getByTestId("dropdown-list");
    await expect(list).toBeVisible();
    await list.getByRole("option", { name: second.label }).tap();
    await expect(list).toBeHidden();
    await expectPicked(term, second.id);
  } finally {
    await removeTestData(tag);
    await db.student.deleteMany({ where: { id: student.id } });
  }
});
