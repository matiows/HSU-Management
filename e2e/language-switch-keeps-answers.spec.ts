import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { addPastRegistration, createExistingStudent, existingDb as db, findAndPick, useOwnNetwork } from "./existing-helpers";
import {
  createTestCourse,
  createTestCourses,
  createTestTerm,
  expectNoSidewaysScroll,
  expectPicked,
  pickOption,
  removeTestData,
  testTag,
  testTermLabel,
} from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

/** UI pass ticket 03 (D1): switching language mid-form keeps everything, for that tab only. */

const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");
const COPY = { am, en };
const DIRECTIONS = [["am", "en"], ["en", "am"]] as const;

async function openTerm(tag: string, courseIds: string[]) {
  return createTestTerm(testTermLabel(tag), courseIds, { opensAt: new Date(Date.now() - 60_000) });
}

/** Two open terms with the starter course, so the New form always asks for the term. */
async function openNewFormTerms(tag: string) {
  const starter =
    (await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } })) ??
    (await createTestCourse(`${tag}S`, `Starter ${tag}`));
  const term = await openTerm(tag, [starter.id]);
  await openTerm(tag, [starter.id]);
  return term;
}

function basicInfo(tag: string) {
  return {
    "field-first-name": "Abebe",
    "field-middle-name": "Tesfaye",
    "field-last-name": "Kebede",
    "field-phone": `09${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
    "field-email": `switch-${tag.toLowerCase()}@example.com`,
  };
}

async function fillBasic(page: Page, info: Record<string, string>) {
  for (const [field, value] of Object.entries(info)) await page.getByTestId(field).fill(value);
}

async function expectBasic(page: Page, info: Record<string, string>) {
  for (const [field, value] of Object.entries(info)) await expect(page.getByTestId(field)).toHaveValue(value);
}

const emptied = (info: Record<string, string>) => Object.fromEntries(Object.keys(info).map((key) => [key, ""]));

async function uploadReceipt(page: Page) {
  await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
  await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
}

async function tickConsiderMe(page: Page) {
  await page.getByTestId("scholarship-checkbox").click();
  await page.getByTestId("scholarship-confirm-yes").click();
  await expect(page.getByTestId("scholarship-checkbox")).toBeChecked();
}

const stored = (page: Page) =>
  page.evaluate(() => ({ session: Object.keys(sessionStorage).filter((k) => k.startsWith("form:")), local: localStorage.length }));

/** Clicks the switch and waits for the other language; nothing may be sent to the server but page loads. */
async function switchLanguage(page: Page, to: "am" | "en") {
  const writes: string[] = [];
  const watch = (request: { method(): string; url(): string }) => {
    if (request.method() !== "GET") writes.push(`${request.method()} ${request.url()}`);
  };
  page.on("request", watch);
  await page.getByTestId("language-switch").click();
  await expect(page.getByTestId("language-switch")).toHaveAttribute("lang", to === "am" ? "en" : "am");
  await page.waitForLoadState("networkidle");
  page.off("request", watch);
  expect(writes).toEqual([]);
  // Used up by the page that just opened.
  expect(await stored(page)).toEqual({ session: [], local: 0 });
}

/** Clicks the switch while the connection drops: the copy is saved but this page stays open. */
async function failedSwitch(page: Page) {
  await page.route(/\?lang=/, (route) => route.fulfill({ status: 204 }));
  await page.getByTestId("language-switch").click();
  await expect.poll(async () => (await stored(page)).session.length).toBe(1);
  expect((await stored(page)).local).toBe(0);
  await page.unroute(/\?lang=/);
}

test.describe("language switch keeps the New form", () => {
  let tag: string;
  test.beforeEach(() => {
    tag = testTag();
  });
  test.afterEach(async () => {
    await removeTestData(tag);
    await db.student.deleteMany({ where: { email: `switch-${tag.toLowerCase()}@example.com` } });
  });

  for (const [from, to] of DIRECTIONS) {
    test(`step 2, receipt, tick and scholarship answers (${from} → ${to})`, async ({ page }) => {
      const term = await openNewFormTerms(tag);
      const info = basicInfo(tag);
      await page.goto(`/register/new?lang=${from}`);
      await fillBasic(page, info);
      await page.getByTestId("continue-basic").click();
      await pickOption(page.getByTestId("term-picker"), term.id);
      await uploadReceipt(page);
      const receiptName = "sample.jpg";
      await expect(page.getByTestId("receipt-ready")).toContainText(receiptName);
      await tickConsiderMe(page);

      await switchLanguage(page, to);
      await expect(page.getByTestId("course-confirm")).toContainText(COPY[to].newForm.courseStep.courseLabel);
      await expectPicked(page.getByTestId("term-picker"), term.id);
      await expect(page.getByTestId("receipt-ready")).toContainText(receiptName);
      await expect(page.getByTestId("scholarship-checkbox")).toBeChecked();
      await expectNoSidewaysScroll(page);
      await page.getByTestId("back-to-basic").click();
      await expectBasic(page, info);

      // Step 3, and back to the first language.
      await page.getByTestId("continue-basic").click();
      await page.getByTestId("continue-to-scholarship").click();
      await pickOption(page.getByTestId("scholarship-situation"), "employed");
      await pickOption(page.getByTestId("scholarship-can-pay"), "part");
      await page.getByTestId("scholarship-need-reason").fill("Need partial help.");
      await page.getByTestId("scholarship-course-help").fill("ለማገልገል");
      await switchLanguage(page, from);
      await expect(page.getByTestId("scholarship-step")).toBeVisible();
      await expectPicked(page.getByTestId("scholarship-situation"), "employed");
      await expectPicked(page.getByTestId("scholarship-can-pay"), "part");
      await expect(page.getByTestId("scholarship-need-reason")).toHaveValue("Need partial help.");
      await expect(page.getByTestId("scholarship-course-help")).toHaveValue("ለማገልገል");
      await expect(page.getByTestId("scholarship-other")).toHaveValue("");

      // The carried-over answers and receipt really submit.
      await page.getByTestId("scholarship-other").fill("None.");
      await page.getByTestId("submit-new-form").click();
      await expect(page.getByTestId("new-form-thanks")).toBeVisible({ timeout: 15_000 });
      const registration = await db.registration.findFirstOrThrow({
        where: { student: { email: info["field-email"] } },
        include: { payments: true, scholarshipApplications: true },
      });
      expect(registration.termId).toBe(term.id);
      expect(registration.payments).toHaveLength(1);
      expect(registration.scholarshipApplications).toHaveLength(1);
    });
  }

  test("this tab only: a new tab is empty, and so is the form after submitting", async ({ page, context }) => {
    const term = await openNewFormTerms(tag);
    const info = basicInfo(tag);
    await page.goto("/register/new?lang=en");
    await fillBasic(page, info);
    await page.getByTestId("continue-basic").click();
    await pickOption(page.getByTestId("term-picker"), term.id);
    await uploadReceipt(page);
    await failedSwitch(page);

    const otherTab = await context.newPage();
    await otherTab.goto("/register/new");
    await otherTab.waitForLoadState("networkidle");
    await expectBasic(otherTab, emptied(info));
    await otherTab.close();

    await page.getByTestId("submit-new-form").click();
    await expect(page.getByTestId("new-form-thanks")).toBeVisible({ timeout: 15_000 });
    expect((await stored(page)).session).toEqual([]);
    await page.goto("/register/new");
    await page.waitForLoadState("networkidle");
    await expectBasic(page, emptied(info));
  });

  test("cancelling the registration clears the saved answers", async ({ page }) => {
    const term = await openNewFormTerms(tag);
    await page.goto("/register/new?lang=en");
    await fillBasic(page, basicInfo(tag));
    await page.getByTestId("continue-basic").click();
    await pickOption(page.getByTestId("term-picker"), term.id);
    await uploadReceipt(page);
    await page.getByTestId("submit-new-form").click();
    await expect(page.getByTestId("new-form-thanks")).toBeVisible({ timeout: 15_000 });
    const thanksUrl = page.url();

    // Half-filled again in the same tab, then back to the thank-you page to cancel.
    await page.goto("/register/new");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("field-first-name").fill("Again");
    await failedSwitch(page);
    await page.goto(thanksUrl);
    await page.getByTestId("cancel-registration").click();
    await page.getByTestId("confirm-cancel").click();
    await expect(page.getByTestId("thanks-cancelled")).toBeVisible({ timeout: 15_000 });
    expect((await stored(page)).session).toEqual([]);
  });
});

test.describe("language switch keeps the Existing form", () => {
  let tag: string;
  test.beforeEach(async ({ page }) => {
    tag = testTag();
    await useOwnNetwork(page, tag);
  });
  test.afterEach(async () => {
    await removeTestData(tag);
    await db.student.deleteMany({ where: { firstName: `Existing${tag}` } });
  });

  /** A student who failed course A, with A and B open: two cards, neither chosen yet. */
  async function studentWithTwoCards() {
    const [courseA, courseB] = await createTestCourses([
      { tag: `${tag}A`, nameEn: `Course A ${tag}` },
      { tag: `${tag}B`, nameEn: `Course B ${tag}` },
    ]);
    const student = await createExistingStudent(tag);
    await addPastRegistration(tag, student.id, courseA.id, "FAILED");
    await openTerm(tag, [courseA.id, courseB.id]);
    return { courseA, courseB };
  }

  for (const [from, to] of DIRECTIONS) {
    test(`student, rating, comment, card, receipt and answers (${from} → ${to})`, async ({ page }) => {
      const { courseA, courseB } = await studentWithTwoCards();
      const nameIn = (course: typeof courseA, lang: "am" | "en") => (lang === "am" ? course.nameAm : course.nameEn);
      await page.goto(`/register/existing?lang=${from}`);
      await findAndPick(page, `existing${tag}`);
      await page.getByTestId("feedback-rating-4").click();
      await page.getByTestId("feedback-comment").fill("Very helpful.");
      await page.getByTestId("feedback-next").click();
      const cards = page.getByTestId("course-card");
      await cards.filter({ hasText: nameIn(courseA, from) }).click();
      await uploadReceipt(page);

      await switchLanguage(page, to);
      await expect(page.getByTestId("course-step")).toBeVisible();
      await expect(page.getByTestId("registering-as")).toContainText(`Existing${tag}`);
      await expect(cards.filter({ hasText: nameIn(courseA, to) })).toHaveAttribute("aria-checked", "true");
      await expect(cards.filter({ hasText: nameIn(courseB, to) })).toHaveAttribute("aria-checked", "false");
      await expect(page.getByTestId("receipt-ready")).toBeVisible();
      await expectNoSidewaysScroll(page);
      await page.getByTestId("back-to-feedback").click();
      await expect(page.getByTestId("feedback-rating-4")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByTestId("feedback-comment")).toHaveValue("Very helpful.");

      await page.getByTestId("feedback-next").click();
      await tickConsiderMe(page);
      await page.getByTestId("continue-to-scholarship").click();
      await pickOption(page.getByTestId("scholarship-situation"), "not_employed");
      await page.getByTestId("scholarship-need-reason").fill("No income now.");
      await switchLanguage(page, from);
      await expectPicked(page.getByTestId("scholarship-situation"), "not_employed");
      await expect(page.getByTestId("scholarship-need-reason")).toHaveValue("No income now.");
      await page.getByTestId("back-to-payment").click();
      await expect(page.getByTestId("scholarship-checkbox")).toBeChecked();
    });
  }

  test("the search and its results; searching again starts over", async ({ page }) => {
    await studentWithTwoCards();
    await page.goto("/register/existing?lang=am");
    await page.getByTestId("existing-search-input").fill(`existing${tag}`);
    await page.getByTestId("existing-search-button").click();
    await expect(page.getByTestId("search-result")).toHaveCount(1);
    await switchLanguage(page, "en");
    await expect(page.getByTestId("existing-search-input")).toHaveValue(`existing${tag}`);
    await page.getByTestId("search-result").click();

    await page.getByTestId("feedback-rating-4").click();
    await page.getByTestId("feedback-next").click();
    await page.getByTestId("course-card").first().click();
    await switchLanguage(page, "am");
    await expect(page.getByTestId("course-step")).toBeVisible();

    // "Not you? Search again" drops both the saved copy and what was restored from it.
    await failedSwitch(page);
    await page.getByTestId("search-again").click();
    expect((await stored(page)).session).toEqual([]);
    await expect(page.getByTestId("existing-search-input")).toHaveValue("");
    await findAndPick(page, `existing${tag}`);
    await expect(page.getByTestId("feedback-step")).toBeVisible();
    await expect(page.getByTestId("feedback-rating-4")).toHaveAttribute("aria-checked", "false");
  });

  test("after submitting, the form starts empty", async ({ page }) => {
    await studentWithTwoCards();
    await page.goto("/register/existing?lang=en");
    await findAndPick(page, `existing${tag}`);
    await page.getByTestId("feedback-skip").click();
    await page.getByTestId("course-card").first().click();
    await uploadReceipt(page);
    await failedSwitch(page);
    await page.getByTestId("submit-existing-form").click();
    await expect(page).toHaveURL(/\/register\/existing\/thanks\/[^/]+$/, { timeout: 15_000 });
    expect((await stored(page)).session).toEqual([]);
    await page.goto("/register/existing");
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("find-yourself")).toBeVisible();
    await expect(page.getByTestId("existing-search-input")).toHaveValue("");
  });
});
