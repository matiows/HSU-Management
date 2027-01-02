import { expect, test, type Page } from "@playwright/test";
import {
  CHECK_WIDTHS,
  createTestStaff,
  expectNoSidewaysScroll,
  expectNothingCut,
  expectTapArea,
  openSidebar,
  signInAndWait,
  testTag,
} from "./helpers";
import { addWarning, ago, endedTerm, waitingLinks } from "./home-helpers";
import { createRegistration, createTermAndCourse, paymentDb as db, removePaymentData, type TestTerm } from "./payment-helpers";

/**
 * Dashboard ticket 02: the list of warnings about late results. Other tests make warnings at the same moment, so
 * these are older than any of theirs: they stand on the first page. Exact numbers: late-results.global.spec.ts.
 */

const LIST = "/students/late-results";
const TITLE = "Warnings about late results";

let tag: string;
let later: TestTerm;
let ended: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  later = await createTermAndCourse(tag);
  ended = await endedTerm(tag, later.course);
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const mine = (page: Page) => page.getByTestId("late-result-row").filter({ hasText: tag });

/** Failed, after they chose the next course; `days` ago. */
async function warned(name: string, days: number) {
  const made = await createRegistration(tag, ended, { name, result: "FAILED", paymentStatus: "APPROVED" });
  await addWarning(made.registration, { courseNameEn: later.course.nameEn, termLabel: later.term.label }, ago(days));
  return made;
}

for (const role of ["TEACHER", "ADMIN", "SUPER_ADMIN"] as const) {
  test(`${role}: from Home to the list, to the student, and back`, async ({ page }) => {
    const { student } = await warned("Mulu", 903);
    await warned("Sara", 900);
    await signInAndWait(page, await createTestStaff(role));
    await waitingLinks(page).and(page.getByRole("link", { name: /warnings? about late results/ })).click();
    await expect(page).toHaveURL(LIST);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(TITLE);
    await expect(page.getByRole("main")).toContainText("A saved result no longer fits a later course choice. Check it, then mark it as checked.");

    await expect(mine(page)).toHaveCount(2);
    const row = mine(page).first();
    await expect(row).toContainText(`Mulu ${tag}`);
    await expect(row).toContainText(ended.course.nameEn);
    await expect(row).toContainText(ended.term.label);
    await expect(row).toContainText("Failed");
    await expect(row).toContainText(`Conflicts with ${later.course.nameEn} · ${later.term.label} — Next course`);
    await expect(row).toContainText("Waiting 903 days");
    // Only what it shows, also in what the page sends.
    const sent = await (await page.request.get(LIST)).text();
    expect(sent).toContain(`Mulu ${tag}`);
    expect(sent).not.toContain(student.email!);
    expect(sent).not.toContain(student.phone!);
    expect(sent).not.toContain("later:later-");

    // The menu marks the section it belongs to; the way back is Home.
    await expect((await openSidebar(page)).locator('[aria-current="page"]')).toHaveText("Student directory");
    if (await page.getByRole("button", { name: "Close menu" }).isVisible()) await page.getByRole("button", { name: "Close menu" }).click();
    const trail = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(trail.getByRole("listitem").filter({ hasText: /\w/ })).toHaveText(["Home", TITLE]);

    await row.getByRole("link").click();
    await expect(page).toHaveURL(`/students/${student.id}`);
    await expect(page.getByTestId("conflict-flag")).toBeInViewport();
    await expect(page.getByTestId("conflict-flag")).toContainText(`Conflicts with ${later.course.nameEn}`);
    await expect(trail).toContainText("Student directory");
    await page.goBack();
    await expect(mine(page)).toHaveCount(2);
    await trail.getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL("/home");
  });
}

test("an Assistant has no access to it, and it is no student", async ({ page }) => {
  await warned("Mulu", 900);
  await signInAndWait(page, await createTestStaff("ASSISTANT"));
  await page.goto(LIST);
  const main = page.getByRole("main");
  await expect(main).toContainText("You don't have access to this page.");
  await expect(main).not.toContainText("Student not found");
  await expect(main).not.toContainText(tag);
  const sent = await (await page.request.get(LIST)).text();
  expect(sent).not.toContain(tag);
  expect(sent).not.toContain("no longer fits");
});

test("signed out: sign in first, then the list", async ({ page }) => {
  await page.goto(LIST);
  await expect(page).toHaveURL(/\/\?next=/);
});

test("long names and two warnings of one student: nothing is cut off at any width, and every row is easy to tap", async ({ page, isMobile }) => {
  test.skip(isMobile, "sets the widths itself");
  const name = "Woldegebriel Haileselassie Tekle-Haymanot";
  const made = await warned(name, 902);
  await db.student.update({ where: { id: made.student.id }, data: { title: "Megabe Hadis", middleName: "Gebre-Egziabher" } });
  await db.course.update({ where: { id: later.course.id }, data: { nameEn: `Science and Religion ${tag}` } });
  const label = "2026-2027: Spring 1 (1-2/2027)";
  await addWarning(made.registration, { courseNameEn: `Science and Religion`, termLabel: label }, ago(901));
  await warned("Sara", 900);
  await signInAndWait(page, await createTestStaff("TEACHER"));
  await page.goto(LIST);
  for (const width of CHECK_WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await expect(mine(page)).toHaveCount(3);
    await expect(mine(page).nth(0)).toContainText(name);
    await expect(mine(page).nth(1)).toContainText(name);
    await expect(mine(page).nth(1)).toContainText(`Conflicts with Science and Religion · ${label} — Next course`);
    await expectNoSidewaysScroll(page);
    await expectNothingCut(page.getByRole("main"));
    await expectTapArea(mine(page).getByRole("link"));
  }
});
