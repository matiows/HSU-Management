import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { addPastRegistration, createExistingStudent, ensureSupportContacts, existingDb as db, findAndPick, useOwnNetwork } from "./existing-helpers";
import {
  createTestCourses,
  createTestStaff,
  createTestTerm,
  expectNoSidewaysScroll,
  pickOption,
  removeTestData,
  testTag,
  testTermLabel,
} from "./helpers";
import { addSentPaymentLink } from "./payment-helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

/**
 * Slice 8 ticket 04: two students do exactly the same on the Existing form, and one of them has a
 * scholarship. Nothing on their screens, in the page the browser gets, or in the answers of the site may
 * be different: there is no sign-in, so anybody could find out who has one.
 */

const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");
const TWINS = ["X", "Y"] as const;

const courseCard = (root: Page | Locator, courseId: string) => root.locator(`[data-testid="course-card"][data-course-id="${courseId}"]`);

let tag: string;

test.beforeEach(async ({ page }) => {
  tag = testTag();
  await useOwnNetwork(page, tag);
  await ensureSupportContacts();
});

test.afterEach(async () => {
  await removeTestData(tag);
  await db.student.deleteMany({ where: { firstName: { startsWith: `Existing${tag}` } } });
});

/** Both failed A and can go on with B, in two open terms. The first one's scholarship covered A. */
async function setup() {
  const [courseA, courseB] = await createTestCourses([
    { tag: `${tag}A`, nameEn: `Course A ${tag}` },
    { tag: `${tag}B`, nameEn: `Course B ${tag}` },
  ]);
  const opensAt = new Date(Date.now() - 60_000);
  const first = await createTestTerm(testTermLabel(tag), [courseA.id, courseB.id], { opensAt, fee: 1600 });
  const second = await createTestTerm(testTermLabel(tag), [courseA.id, courseB.id], { opensAt, fee: 2000 });
  const admin = await createTestStaff("ADMIN");
  const students: Record<string, string> = {};
  for (const twin of TWINS) {
    const student = await createExistingStudent(`${tag}${twin}`, { email: `twin-${twin}-${tag}@example.com`.toLowerCase() });
    const past = await addPastRegistration(tag, student.id, courseA.id, "FAILED");
    students[twin] = student.id;
    if (twin === "X") {
      await db.registration.update({ where: { id: past.id }, data: { paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0 } });
      await db.scholarshipGrant.create({
        data: { studentId: student.id, courseId: courseA.id, percent: 100, registrationId: past.id, grantedById: admin.id, note: "Kept from before." },
      });
    }
  }
  return { courseA, courseB, first, second, admin, students };
}

/** Without what is only theirs, or new on every request: their name, ids, links and file names. */
const plain = (text: string) =>
  text
    .replaceAll(new RegExp(`${tag}[XY]`, "g"), "TWIN")
    .replaceAll(new RegExp(`twin-[xy]-${tag}`, "gi"), "twin")
    .replaceAll(/\bcm[a-z0-9]{20,}/g, "ID")
    .replaceAll(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "FILE")
    .replaceAll(/token=[\w.-]+|"token":"[\w.-]+"/g, "UPLOAD")
    // Next.js gives every request an id of its own.
    .replaceAll(/"[\w-]{21}[vm]"/g, '"REQUEST"')
    .replaceAll(/[\w-]{43}/g, "TOKEN");

const covered = async (studentId: string) =>
  (await db.registration.findFirst({ where: { studentId, choice: { not: "IMPORTED_HISTORY" } } }))?.paymentStatus === "COVERED_BY_SCHOLARSHIP";

/** Does the same with both, one after the other, and keeps what each of them got after every step. */
async function compare(page: Page, steps: (student: { twin: string; studentId: string; seen: (step: string) => Promise<void> }) => Promise<void>, students: Record<string, string>) {
  const got: Record<string, Record<string, string>> = {};
  const wasCovered: boolean[] = [];
  let answers: Promise<string>[] = [];
  page.on("response", (response) => {
    // What a button of the page got back, also what is never shown.
    if (response.request().method() === "POST" && response.request().headers()["next-action"]) answers.push(response.text());
  });
  for (const twin of TWINS) {
    const mine: Record<string, string> = (got[twin] = {});
    const seen = async (step: string) => {
      await expectNoSidewaysScroll(page);
      const url = page.url();
      mine[`${step}: on screen`] = plain(await page.locator("main").innerText());
      mine[`${step}: elements`] = plain(await page.locator("main").innerHTML());
      mine[`${step}: answers`] = (await Promise.all(answers)).map(plain).join("\n---\n");
      answers = [];
      // The page as it is sent, with everything it hands to the browser.
      if (url.includes("/thanks/") || url.includes("/payment/")) mine[`${step}: page`] = plain(await (await page.request.get(url)).text());
      if (twin === "X") wasCovered.push(await covered(students[twin]));
      else expect(await covered(students[twin])).toBe(false);
    };
    await steps({ twin, studentId: students[twin], seen });
  }
  expect(Object.keys(got.X)).toEqual(Object.keys(got.Y));
  for (const step of Object.keys(got.X)) expect(got.X[step], step).toBe(got.Y[step]);
  expect(JSON.stringify(got)).not.toMatch(/COVERED|"grant"|Kept from before/);
  // The comparison really had the pages and the answers.
  expect(got.X[`${Object.keys(got.X)[0].split(":")[0]}: page`]).toContain("ExistingTWIN");
  expect(Object.entries(got.X).filter(([step, text]) => step.endsWith("answers") && text.includes('"ok":true')).length).toBeGreaterThan(2);
  return wasCovered;
}

for (const [lang, copy] of [["am", am], ["en", en]] as const) {
  test.describe(`two students, one with a scholarship (${lang})`, () => {
    /** Finds themselves, ticks "I already have a scholarship", sends no receipt. */
    async function register(page: Page, twin: string, { termId, courseId }: { termId: string; courseId: string }) {
      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}${twin}`);
      await page.getByTestId("feedback-skip").click();
      await pickOption(page.getByTestId("term-picker"), termId);
      await courseCard(page, courseId).click();
      await page.getByTestId("has-scholarship-checkbox").click();
      await page.getByTestId("has-scholarship-confirm-yes").click();
      await page.getByTestId("submit-existing-form").click();
      await expect(page.getByTestId("existing-form-thanks")).toBeVisible({ timeout: 15_000 });
    }
    const form = (page: Page) => page.getByTestId("edit-form");
    async function save(page: Page) {
      await form(page).getByTestId("save-edit").click();
      await expect(form(page)).toHaveCount(0, { timeout: 15_000 });
    }

    test("register, another term, a repeat and back, untick, tick, cancel, register again", async ({ page }) => {
      test.setTimeout(120_000);
      const { courseA, courseB, first, second, students } = await setup();
      const wasCovered = await compare(
        page,
        async ({ twin, seen }) => {
          const summary = page.getByTestId("thanks-summary");
          await register(page, twin, { termId: first.id, courseId: courseB.id });
          await seen("registered");
          await page.getByTestId("edit-response").click();
          await expect(form(page)).toBeVisible();
          await seen("the edit form");
          await pickOption(form(page).getByTestId("edit-term"), second.id);
          await save(page);
          await expect(summary).toContainText(second.label);
          await seen("another term");
          await page.getByTestId("edit-response").click();
          await courseCard(form(page), courseA.id).click();
          await save(page);
          await expect(summary).toContainText(lang === "am" ? courseA.nameAm : courseA.nameEn);
          await seen("a repeat");
          await page.getByTestId("edit-response").click();
          await courseCard(form(page), courseB.id).click();
          await save(page);
          await expect(summary).toContainText(lang === "am" ? courseB.nameAm : courseB.nameEn);
          await seen("the next course again");
          await page.getByTestId("edit-response").click();
          await form(page).getByTestId("has-scholarship-checkbox").click();
          await form(page).getByTestId("save-edit").click();
          await seen("unticked without a receipt");
          await form(page).getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
          await expect(form(page).getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
          await save(page);
          await expect(page.getByTestId("thanks-status-line")).toHaveText([copy.newForm.thanks.statusReceipt]);
          await seen("unticked with a receipt");
          await page.getByTestId("edit-response").click();
          await form(page).getByTestId("has-scholarship-checkbox").click();
          await page.getByTestId("has-scholarship-confirm-yes").click();
          await save(page);
          await expect(page.getByTestId("thanks-status-line")).toHaveText([copy.newForm.thanks.statusReceipt, copy.existingForm.thanks.statusClaim]);
          await seen("ticked again");
          await page.getByTestId("cancel-registration").click();
          await page.getByTestId("confirm-cancel").click();
          await expect(page.getByTestId("thanks-cancelled")).toBeVisible({ timeout: 15_000 });
          await seen("cancelled");
          await register(page, twin, { termId: first.id, courseId: courseB.id });
          await seen("registered again");
        },
        students,
      );
      expect(wasCovered).toEqual([true, true, true, false, true, true, false, false, false, true]);
    });

    test("a payment link from before, opened and paid once the next course is covered", async ({ page }) => {
      test.setTimeout(120_000);
      const { courseA, courseB, first, students, admin } = await setup();
      const wasCovered = await compare(
        page,
        async ({ twin, studentId, seen }) => {
          await register(page, twin, { termId: first.id, courseId: courseA.id });
          await seen("a repeat");
          const registration = await db.registration.findFirstOrThrow({ where: { studentId, termId: first.id } });
          await db.staffFlag.updateMany({ where: { registrationId: registration.id }, data: { resolved: true, resolvedAt: new Date(), resolvedById: admin.id } });
          await addSentPaymentLink(registration, admin.id);
          await page.reload();
          await seen("the link was sent");
          await page.getByTestId("edit-response").click();
          await courseCard(form(page), courseB.id).click();
          await save(page);
          await expect(page.getByTestId("thanks-summary")).toContainText(lang === "am" ? courseB.nameAm : courseB.nameEn);
          await seen("the next course");
          const { paymentToken } = await db.registration.findUniqueOrThrow({ where: { id: registration.id } });
          await page.goto(`/register/payment/${paymentToken}`);
          await seen("the payment page");
          await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
          await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
          await page.getByTestId("send-receipt").click();
          await expect(page.getByTestId("receipt-input")).toHaveCount(0, { timeout: 15_000 });
          await seen("paid");
        },
        students,
      );
      expect(wasCovered).toEqual([false, false, true, true, false]);
    });
  });
}
