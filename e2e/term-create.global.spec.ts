import { PrismaClient } from "@prisma/client";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { dayInput, describeRegistration, describeRegistrationShort } from "../src/lib/catalog-rules";
import { academicYears, followingTerm, pickedTerm, suggestedTerm, withWindows, type TermPick } from "../src/lib/term-rules";
import {
  CHECK_WIDTHS,
  createTestCourse,
  createTestStaff,
  createTestTerm,
  dateField,
  dropdownChoices,
  expectBeside,
  expectBoxesFit,
  expectDate,
  expectMessageType,
  expectNoSidewaysScroll,
  expectPicked,
  findTermByLabel,
  openDropdown,
  pickDate,
  pickOption,
  registerTestStudent,
  removeTestData,
  signInAndWait,
  testTag,
} from "./helpers";

// Creates real terms (the New term page offers no others), which would collide with each other in
// parallel, so it runs alone in the "global-state" project. That project has the desktop size only:
// the tests set 360px themselves. Terms that were there before are never touched.

const db = new PrismaClient();
const HEIGHT = 900;

let tag: string;
let before: string[];
/** The term the page opens with, and the two after it. */
let picks: TermPick[];

const labelOf = (pick: TermPick) => pickedTerm(pick)!.label;

/** Dates inside the months of a term, a few days in from both ends. */
function datesOf(pick: TermPick) {
  const { firstDay, lastDay } = pickedTerm(pick)!;
  const shifted = (date: Date, days: number) => dayInput(new Date(date.getTime() + days * 86_400_000));
  return { startsOn: shifted(firstDay, 3), endsOn: shifted(lastDay, -4) };
}

/** What staff read about a term's registration, on its own page or in the list. New terms open by themselves, so it depends on today and on the other terms. */
async function registrationOf(pick: TermPick, where: "page" | "list") {
  const terms = withWindows(await db.term.findMany({ include: { termCourses: true } }));
  const term = terms.find(({ label }) => label === labelOf(pick))!;
  expect(term.opensAutomatically).toBe(true);
  return (where === "list" ? describeRegistrationShort : describeRegistration)(term, new Date());
}

test.beforeEach(async () => {
  tag = testTag();
  const terms = await db.term.findMany({ select: { id: true, label: true } });
  before = terms.map((term) => term.id);
  const taken = terms.map((term) => term.label);
  const now = new Date();
  const first = suggestedTerm(taken, now)!;
  const second = followingTerm(first, taken, academicYears(now))!;
  picks = [first, second, followingTerm(second, taken, academicYears(now))!];
});

test.afterEach(async () => {
  await removeTestData(tag);
  const mine = { id: { notIn: before } };
  await db.termCourse.deleteMany({ where: { term: mine } });
  await db.term.deleteMany({ where: mine });
});

async function openNewTerm(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: HEIGHT });
  await signInAndWait(page, await createTestStaff("ADMIN"));
  await page.goto("/terms-courses/terms/new");
}

/** One term on the New term page, found by the label the site wrote for it. */
const rowOf = (page: Page, pick: TermPick) => page.getByRole("group", { name: labelOf(pick), exact: true });
const box = (row: Page | Locator, name: "Academic year" | "Term") => row.getByRole("combobox", { name, exact: true });

async function fillDates(row: Page | Locator, { startsOn, endsOn }: { startsOn: string; endsOn: string }) {
  await pickDate(row, "Start date", startsOn);
  await pickDate(row, "End date", endsOn);
}

/** Whether a new term opens right away, and so asks first, depends on today; that has its own test (save-question.global.spec.ts). */
async function continuePastQuestion(page: Page) {
  const question = page.getByRole("dialog");
  await expect(question.or(page.getByTestId("form-success")).first()).toBeVisible();
  if (await question.isVisible()) await question.getByRole("button", { name: /^Create/ }).click();
}

for (const width of [1280, 360]) {
  test.describe(`New term at ${width}px`, () => {
    test("opens with the next missing term; Add another term adds the following one; a row can be removed", async ({ page }) => {
      const course = await createTestCourse(tag, `Ticked ${tag}`);
      await openNewTerm(page, width);
      const rows = page.getByTestId("new-term");
      await expect(rows).toHaveCount(1);
      const first = rowOf(page, picks[0]);
      await expectPicked(box(first, "Academic year"), picks[0].academicYear);
      await expectPicked(box(first, "Term"), picks[0].term);
      expect(await dropdownChoices(box(first, "Academic year"))).toEqual(academicYears(new Date()));
      await expect(first.getByRole("button", { name: /^Remove/ })).toHaveCount(0);

      const add = page.getByRole("button", { name: "Add another term" });
      await add.click();
      await add.click();
      await expect(rows.getByRole("heading")).toHaveText(picks.map(labelOf));
      const third = rowOf(page, picks[2]);
      await expect(third).toBeFocused();
      for (const row of await rows.all()) {
        await expect(row.getByLabel("Fee (birr)")).toHaveValue(/^\d+$/);
        for (const checkbox of await row.getByRole("checkbox").all()) await expect(checkbox).toBeChecked();
        await expect(row.getByRole("checkbox", { name: new RegExp(course.nameEn) })).toBeChecked();
      }
      await expect(page.getByRole("button", { name: "Create 3 terms" })).toBeVisible();
      await expectNoSidewaysScroll(page);

      await page.getByRole("button", { name: `Remove ${labelOf(picks[1])}` }).click();
      await expect(rows.getByRole("heading")).toHaveText([labelOf(picks[0]), labelOf(picks[2])]);
      // The removed term is the following one again.
      await page.getByRole("button", { name: `Remove ${labelOf(picks[2])}` }).click();
      await add.click();
      await expect(rows.getByRole("heading")).toHaveText([labelOf(picks[0]), labelOf(picks[1])]);
    });

    test("one save stores several terms with their own dates, fee and courses", async ({ page }) => {
      const course = await createTestCourse(tag, `Only second ${tag}`);
      await openNewTerm(page, width);
      await page.getByRole("button", { name: "Add another term" }).click();
      const [first, second] = [rowOf(page, picks[0]), rowOf(page, picks[1])];
      await fillDates(first, datesOf(picks[0]));
      await first.getByLabel("Fee (birr)").fill("1650");
      await first.getByRole("checkbox", { name: new RegExp(course.nameEn) }).uncheck();
      await fillDates(second, datesOf(picks[1]));
      await expectNoSidewaysScroll(page);
      await page.getByRole("button", { name: "Create 2 terms" }).click();
      await continuePastQuestion(page);

      await expect(page).toHaveURL("/terms-courses");
      const created = page.getByTestId("form-success").filter({ hasText: "2 terms created." });
      await expect(created).toBeInViewport();
      await expectMessageType(created, "success");
      for (const [index, pick] of picks.slice(0, 2).entries()) {
        await expect(page.getByTestId("term-row").filter({ hasText: labelOf(pick) })).toContainText(await registrationOf(pick, "list"));
        const saved = await findTermByLabel(labelOf(pick));
        const dates = datesOf(pick);
        expect([dayInput(saved.startsOn), dayInput(saved.endsOn)]).toEqual([dates.startsOn, dates.endsOn]);
        expect(saved.termCourses.some((tc) => tc.courseId === course.id)).toBe(index === 1);
        expect(await db.auditEntry.count({ where: { entityId: saved.id, action: "term.create" } })).toBe(1);
      }
      expect((await findTermByLabel(labelOf(picks[0]))).fee).toBe(1650);
    });

    test("a problem shows on its own row, nothing is stored, and what was entered stays", async ({ page }) => {
      await openNewTerm(page, width);
      await page.getByRole("button", { name: "Add another term" }).click();
      const [first, second] = [rowOf(page, picks[0]), rowOf(page, picks[1])];
      const [firstDates, secondDates] = [datesOf(picks[0]), datesOf(picks[1])];
      await fillDates(first, firstDates);
      await first.getByLabel("Fee (birr)").fill("1650");
      const create = page.getByRole("button", { name: "Create 2 terms" });
      const summary = page.getByTestId("form-error");
      const refused = async (message: string) => {
        await create.click();
        await expect(second.getByTestId("term-problem")).toHaveText(message);
        await expect(first.getByTestId("term-problem")).toHaveCount(0);
        await expect(summary).toHaveText(`Nothing was saved. See the message under ${labelOf(picks[1])}.`);
        await expectBeside(summary, create);
        expect(await db.term.count({ where: { id: { notIn: before } } })).toBe(0);
      };

      // A missing date is explained under that date before anything is sent.
      await create.click();
      await expect(dateField(second, "Start date").group.getByTestId("date-problem")).toHaveText("Pick the day, month and year.");
      await expect(dateField(first, "Start date").group.getByTestId("date-problem")).toHaveCount(0);

      await fillDates(second, { startsOn: secondDates.endsOn, endsOn: secondDates.startsOn });
      await refused("The end date can't be before the start date.");
      await expectDate(second, "Start date", secondDates.endsOn);
      await expectDate(first, "Start date", firstDates.startsOn);
      await expect(first.getByLabel("Fee (birr)")).toHaveValue("1650");

      // Sharing the last day of the row above.
      await fillDates(second, { startsOn: firstDates.endsOn, endsOn: secondDates.endsOn });
      await create.click();
      await expect(second.getByTestId("term-problem")).toContainText(`These dates overlap ${labelOf(picks[0])}, which runs `);

      const lastYear = (iso: string) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
      await fillDates(second, { startsOn: lastYear(secondDates.startsOn), endsOn: lastYear(secondDates.endsOn) });
      await create.click();
      await expect(second.getByTestId("term-problem")).toContainText("These dates are outside this term's months");
      await expectNoSidewaysScroll(page);

      await fillDates(second, secondDates);
      await create.click();
      await continuePastQuestion(page);
      await expect(page).toHaveURL("/terms-courses");
      expect(await db.term.count({ where: { id: { notIn: before } } })).toBe(2);
      expect((await findTermByLabel(labelOf(picks[0]))).fee).toBe(1650);
    });

    test("terms that exist, or are in another row, can't be picked; an overlap with a saved term is named", async ({ page }) => {
      const taken = picks[0];
      const months = pickedTerm(taken)!;
      await createTestTerm(labelOf(taken), [], { startsOn: months.firstDay, endsOn: months.lastDay });
      await openNewTerm(page, width);
      const row = rowOf(page, picks[1]);
      await pickOption(box(row, "Academic year"), taken.academicYear);
      const list = await openDropdown(box(page, "Term"));
      const option = list.locator(`[role="option"][data-value="${taken.term}"]`);
      await expect(option).toContainText("already exists");
      await expect(option).toHaveAttribute("aria-disabled", "true");
      await page.keyboard.press("Escape");

      await pickOption(box(page, "Academic year"), picks[1].academicYear);
      if (picks[1].academicYear !== taken.academicYear) await pickOption(box(page, "Term"), picks[1].term);
      await page.getByRole("button", { name: "Add another term" }).click();
      const added = rowOf(page, picks[2]);
      await pickOption(box(added, "Academic year"), picks[1].academicYear);
      const second = page.getByTestId("new-term").nth(1);
      const secondList = await openDropdown(box(second, "Term"));
      await expect(secondList.locator(`[role="option"][data-value="${picks[1].term}"]`)).toContainText("on this page");
      await page.keyboard.press("Escape");
      await second.getByRole("button", { name: /^Remove/ }).click();

      await fillDates(row, { startsOn: dayInput(months.lastDay), endsOn: datesOf(picks[1]).endsOn });
      await page.getByRole("button", { name: "Create term" }).click();
      await expect(row.getByTestId("term-problem")).toContainText(`These dates overlap ${labelOf(taken)}, which runs `);
      await expectNoSidewaysScroll(page);
    });

    test("a term's page: year and term change until the first registration, with the same checks", async ({ page }) => {
      const course = await createTestCourse(tag);
      const [current, next] = picks;
      const months = pickedTerm(next)!;
      const term = await createTestTerm(labelOf(current), [course.id]);
      await openNewTerm(page, width);
      await page.goto(`/terms-courses/terms/${term.id}`);
      await expectPicked(box(page, "Academic year"), current.academicYear);
      await expectPicked(box(page, "Term"), current.term);

      await pickOption(box(page, "Academic year"), next.academicYear);
      await pickOption(box(page, "Term"), next.term);
      await expect(page.getByTestId("term-label")).toHaveText(`Label: ${labelOf(next)}`);
      // The old dates don't belong to the new term.
      const save = page.getByRole("button", { name: "Save changes" });
      await save.click();
      const error = page.getByTestId("form-error");
      await expect(error).toContainText("These dates are outside this term's months");
      await expectBeside(error, save);
      await expectPicked(box(page, "Term"), next.term);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(labelOf(current));

      await fillDates(page, datesOf(next));
      await save.click();
      await expect(page.getByText("Changes saved.")).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(labelOf(next));
      expect(await findTermByLabel(months.label)).toMatchObject({
        id: term.id,
        season: months.season,
        seasonNumber: months.seasonNumber,
        startsOn: new Date(`${datesOf(next).startsOn}T00:00:00Z`),
      });
      await expectNoSidewaysScroll(page);

      await registerTestStudent(term.id, course.id);
      await page.reload();
      await expect(box(page, "Academic year")).toBeDisabled();
      await expect(box(page, "Term")).toBeDisabled();
      await expect(page.getByText("Locked: students have registered in this term.")).toBeVisible();
      await expect(dateField(page, "End date").day).toBeEnabled();
    });
  });
}

test("one new term opens its own page and says so once; deleting it says so on the list", async ({ page }) => {
  await openNewTerm(page);
  const label = labelOf(picks[0]);
  await fillDates(page, datesOf(picks[0]));
  await page.getByRole("button", { name: "Create term" }).click();
  await continuePastQuestion(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(label);
  await expect(page).toHaveURL(new RegExp(`/terms-courses/terms/${(await findTermByLabel(label)).id}$`));
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Terms and courses");
  await expect(page.getByTestId("term-status")).toHaveText(await registrationOf(picks[0], "page"));
  await expect(page.getByRole("checkbox", { name: "Open automatically" })).toBeChecked();
  await expectDate(page, "Start date", datesOf(picks[0]).startsOn);
  const created = page.getByTestId("form-success").filter({ hasText: "Term created." });
  await expect(created).toBeInViewport();
  await expectMessageType(created, "success");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(label);
  await expect(created).toHaveCount(0);

  await page.getByRole("button", { name: "Delete term" }).click();
  await page.getByRole("dialog", { name: `Delete ${label}?` }).getByRole("button", { name: "Delete term" }).click();
  await expect(page).toHaveURL("/terms-courses");
  const deleted = page.getByTestId("form-success").filter({ hasText: "Term deleted." });
  await expectMessageType(deleted, "success");
  await expect(deleted).toBeInViewport();
  await expect(page.getByTestId("term-row").filter({ hasText: label })).toHaveCount(0);
});

test("two terms on the page: every box is fully readable at every width", async ({ page }) => {
  await openNewTerm(page);
  await page.getByRole("button", { name: "Add another term" }).click();
  await fillDates(rowOf(page, picks[0]), datesOf(picks[0]));
  for (const width of CHECK_WIDTHS) {
    await page.setViewportSize({ width, height: HEIGHT });
    await expectBoxesFit(page.locator("main"));
    await expectNoSidewaysScroll(page);
  }
});
