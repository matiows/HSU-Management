import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import { dayInput, formatAddis, formatDay, halfwayClosing, type TermDates } from "../src/lib/catalog-rules";
import { addisToday, halfwayDay } from "../src/lib/date-rules";
import { academicYears, followingTerm, pickedTerm, suggestedTerm, type TermPick } from "../src/lib/term-rules";
import {
  createTestCourse,
  createTestStaff,
  createTestTerm,
  expectDate,
  expectNoSidewaysScroll,
  expectPageBehindLocked,
  findTermByLabel,
  pickDate,
  pickOption,
  removeTestData,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";

// Saves that open registration right away by its automatic time. That depends on today and on the
// term just before, and New term makes real terms, so this runs alone in the "global-state"
// project, sets 360px itself, and moves the terms that are there to the 1990s for as long as a test runs.

const db = new PrismaClient();
const DAY_MS = 86_400_000;
const today = addisToday(new Date()).getTime();
const day = (offset: number) => new Date(today + offset * DAY_MS);
const shift = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

let tag: string;
let there: ({ id: string; label: string } & TermDates)[];

test.beforeEach(async () => {
  tag = testTag();
  there = await db.term.findMany({ select: { id: true, label: true, startsOn: true, endsOn: true } });
  await db.term.updateMany({ data: { startsOn: new Date("1990-01-01"), endsOn: new Date("1990-01-02") } });
});

test.afterEach(async () => {
  const mine = { id: { notIn: there.map(({ id }) => id) } };
  await removeTestData(tag);
  await db.termCourse.deleteMany({ where: { term: mine } });
  await db.term.deleteMany({ where: mine });
  for (const { id, startsOn, endsOn } of there) await db.term.update({ where: { id }, data: { startsOn, endsOn } });
});

/** The first term by its label's months that still takes registrations and isn't there yet, and the one after it. */
function realTerms(): (TermPick & { label: string } & TermDates)[] {
  const [now, taken] = [new Date(), there.map(({ label }) => label)];
  const years = academicYears(now);
  const current = suggestedTerm([], now)!;
  const first = taken.includes(pickedTerm(current)!.label) ? followingTerm(current, taken, years)! : current;
  return [first, followingTerm(first, taken, years)!].map((pick) => {
    const { label, firstDay, lastDay } = pickedTerm(pick)!;
    return { ...pick, label, startsOn: firstDay, endsOn: lastDay };
  });
}

/** A closed one-day term, so that a term after it opens for new students from the next day. */
const oneDayTerm = (date: Date, courseId: string) => createTestTerm(testTermLabel(tag), [courseId], { startsOn: date, endsOn: date });

async function signInAdmin(page: Page, width: number, path: string) {
  await page.setViewportSize({ width, height: 900 });
  await signInAndWait(page, await createTestStaff("ADMIN"));
  await page.goto(path);
}

const lines = (scope: ReturnType<Page["getByRole"]>) => scope.getByTestId("question-line");
const listStatus = (page: Page, label: string) => page.getByTestId("term-row").filter({ hasText: label }).getByTestId("term-status");

for (const width of [1280, 360]) {
  test(`New term: opens right away and closes the next one; Cancel keeps every row (${width}px)`, async ({ page }) => {
    const course = await createTestCourse(tag);
    const [first, second] = realTerms();
    const before = new Date(Math.min(day(-2).getTime(), shift(first.startsOn, -2).getTime()));
    await oneDayTerm(before, course.id);
    const opened = formatDay(shift(before, 1));
    const next = await createTestTerm(testTermLabel(tag, "Summer", 1), [course.id], {
      automatic: true,
      startsOn: shift(second.endsOn, 20),
      endsOn: shift(second.endsOn, 75),
    });
    const count = await db.term.count();

    await signInAdmin(page, width, "/terms-courses");
    await expect(listStatus(page, next.label)).toHaveText(`New open · Existing ${formatDay(shift(next.startsOn, -7))}`);
    await page.goto("/terms-courses/terms/new");
    // The page suggests the term after the newest one; the test picks its own two.
    const rows = page.getByTestId("new-term");
    await page.getByRole("button", { name: "Add another term" }).click();
    for (const [index, term] of [first, second].entries()) {
      const row = rows.nth(index);
      await pickOption(row.getByRole("combobox", { name: "Academic year", exact: true }), term.academicYear);
      await pickOption(row.getByRole("combobox", { name: "Term", exact: true }), term.term);
      await pickDate(row, "Start date", dayInput(term.startsOn));
      await pickDate(row, "End date", dayInput(term.endsOn));
    }
    await rows.nth(1).getByLabel("Fee (birr)").fill("1650");
    await rows.nth(0).getByRole("checkbox").first().uncheck();
    const create = page.getByRole("button", { name: "Create 2 terms" });
    await create.click();

    const question = page.getByRole("dialog", { name: "Change registration now?" });
    const existingToo = first.startsOn <= day(7);
    // One date when both forms open on the same day.
    const openedOn = [...new Set([opened, ...(existingToo ? [formatDay(shift(first.startsOn, -7))] : [])])];
    const firstLine =
      `${first.label} opens for ${existingToo ? "new and existing" : "new"} students as soon as you save: ` +
      `its automatic opening ${openedOn.length === 2 ? "dates are" : "date is"} ${openedOn.join(" and ")}.`;
    const moved = formatDay(shift(halfwayDay(second.startsOn, second.endsOn), 1));
    await expect(lines(question)).toHaveText([
      firstLine,
      `${next.label} closes for new students as soon as you save: its opening date moves from ${opened} to ${moved}.`,
    ]);
    await expectPageBehindLocked(page);
    await expectNoSidewaysScroll(page);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(question).toBeHidden();
    expect(await db.term.count()).toBe(count);
    await expect(rows.getByRole("heading")).toHaveText([first.label, second.label]);
    for (const [index, term] of [first, second].entries()) {
      await expectDate(rows.nth(index), "Start date", dayInput(term.startsOn));
      await expectDate(rows.nth(index), "End date", dayInput(term.endsOn));
    }
    await expect(rows.nth(1).getByLabel("Fee (birr)")).toHaveValue("1650");
    await expect(rows.nth(0).getByRole("checkbox").first()).not.toBeChecked();

    await create.click();
    await question.getByRole("button", { name: "Create 2 terms" }).click();
    await expect(page.getByTestId("form-success").filter({ hasText: "2 terms created." })).toBeVisible();
    await expect(listStatus(page, first.label)).toHaveText(existingToo ? "Open" : `New open · Existing ${formatDay(shift(first.startsOn, -7))}`);
    await expect(listStatus(page, next.label)).toHaveText(`New ${moved} · Existing ${formatDay(shift(next.startsOn, -7))}`);
    expect((await findTermByLabel(second.label)).fee).toBe(1650);
  });

  test(`the first course opens a term whose automatic time has passed: asks first (${width}px)`, async ({ page }) => {
    const course = await createTestCourse(tag);
    // The later of the two starts at least a month from now, so existing students can't start yet.
    const [, term] = realTerms();
    await oneDayTerm(day(-2), course.id);
    const { id } = await createTestTerm(term.label, [], { automatic: true, startsOn: term.startsOn, endsOn: term.endsOn });
    await signInAdmin(page, width, `/terms-courses/terms/${id}`);
    const status = page.getByTestId("term-status");
    await expect(status).toHaveText("Closed");
    const box = page.getByRole("checkbox", { name: new RegExp(course.nameEn) });
    await box.check();
    await page.getByRole("button", { name: "Save changes" }).click();
    const question = page.getByRole("dialog", { name: "Open registration now?" });
    await expect(lines(question)).toHaveText([
      `This term opens for new students as soon as you save: its automatic opening date is ${formatDay(day(-1))}.`,
      `This term opens by itself for existing students on ${formatDay(shift(term.startsOn, -7))}. Until now it didn't.`,
    ]);
    await expectNoSidewaysScroll(page);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(box).toBeChecked();
    expect((await findTermByLabel(term.label)).termCourses).toEqual([]);

    await page.getByRole("button", { name: "Save changes" }).click();
    await question.getByRole("button", { name: "Save and open registration" }).click();
    await expect(status).toContainText("Open for new students until ");
  });

  test(`automatic opening turned back on: one question with the terms open at the same time (${width}px)`, async ({ page }) => {
    const course = await createTestCourse(tag);
    await oneDayTerm(day(-2), course.id);
    const term = await createTestTerm(testTermLabel(tag, "Spring", 1), [course.id], { startsOn: day(10), endsOn: day(65) });
    const other = await createTestTerm(testTermLabel(tag, "Spring", 3), [course.id], {
      opensAt: new Date(Date.now() - 60_000),
      startsOn: day(70),
      endsOn: day(125),
    });
    await signInAdmin(page, width, `/terms-courses/terms/${term.id}`);
    const automatic = page.getByRole("checkbox", { name: "Open automatically" });
    const save = page.getByRole("button", { name: "Save schedule" });
    const status = page.getByTestId("term-status");
    await automatic.check();
    await save.click();

    const question = page.getByTestId("form-warning");
    await expect(question).toHaveCount(1);
    await expect(question.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
    await expect(question).toContainText("Open registration now?");
    await expect(question.getByTestId("question-line")).toHaveText([
      `This term opens for new students as soon as you save: its automatic opening date is ${formatDay(day(-1))}.`,
    ]);
    await expect(question).toContainText(`${other.label}: Open until ${formatAddis(halfwayClosing(other))}`);
    await expectNoSidewaysScroll(page);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(question).toHaveCount(0);
    await expect(automatic).toBeChecked();
    await expect(status).toHaveText("Closed");
    expect((await findTermByLabel(term.label)).opensAutomatically).toBe(false);

    await save.click();
    await question.getByRole("button", { name: "Save and open registration" }).click();
    await expect(page.getByTestId("form-success").filter({ hasText: "Schedule saved." })).toBeVisible();
    await expect(status).toHaveText(
      `Open for new students until ${formatAddis(halfwayClosing(term))}. Existing students can start on ${formatDay(day(3))}, 12:00 AM`,
    );
  });

  test(`automatic opening turned off while the term is open: asks before it closes (${width}px)`, async ({ page }) => {
    const course = await createTestCourse(tag);
    await oneDayTerm(day(-2), course.id);
    const term = await createTestTerm(testTermLabel(tag, "Spring", 1), [course.id], { automatic: true, startsOn: day(10), endsOn: day(65) });
    await signInAdmin(page, width, `/terms-courses/terms/${term.id}`);
    const automatic = page.getByRole("checkbox", { name: "Open automatically" });
    const save = page.getByRole("button", { name: "Save schedule" });
    const status = page.getByTestId("term-status");
    await expect(status).toContainText("Open for new students until ");
    await automatic.uncheck();
    await save.click();

    const question = page.getByTestId("form-warning");
    await expect(question).toContainText("Close registration now?");
    await expect(question.getByTestId("question-line")).toHaveText([
      "This term closes for new students as soon as you save and no longer opens by itself: automatic opening is off.",
    ]);
    await expect(question.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysScroll(page);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(question).toHaveCount(0);
    await expect(automatic).not.toBeChecked();
    await expect(status).toContainText("Open for new students until ");
    expect((await findTermByLabel(term.label)).opensAutomatically).toBe(true);

    await save.click();
    await question.getByRole("button", { name: "Save and close registration" }).click();
    await expect(page.getByTestId("form-success").filter({ hasText: "Schedule saved." })).toBeVisible();
    await expect(status).toHaveText("Closed");
  });

  test(`Delete says that the next term opens as soon as this one is gone (${width}px)`, async ({ page }) => {
    const course = await createTestCourse(tag);
    await oneDayTerm(day(-2), course.id);
    const term = await createTestTerm(testTermLabel(tag, "Spring", 1), [course.id], { startsOn: day(1), endsOn: day(8) });
    const next = await createTestTerm(testTermLabel(tag, "Spring", 3), [course.id], { automatic: true, startsOn: day(20), endsOn: day(75) });
    await signInAdmin(page, width, `/terms-courses/terms/${term.id}`);
    const button = page.getByRole("button", { name: "Delete term" });
    await button.click();
    const question = page.getByRole("dialog", { name: `Delete ${term.label}?` });
    // 8 days: its halfway day is 4 days after its start.
    await expect(lines(question)).toHaveText([
      `${next.label} opens for new students as soon as this term is deleted: its opening date moves from ${formatDay(day(6))} to ${formatDay(day(-1))}.`,
    ]);
    await expect(question).toContainText("The term and its course list are removed.");
    await expectNoSidewaysScroll(page);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(question).toBeHidden();
    expect(await db.term.count({ where: { id: term.id } })).toBe(1);

    await button.click();
    await question.getByRole("button", { name: "Delete term" }).click();
    await expect(page).toHaveURL("/terms-courses");
    await expect(page.getByTestId("form-success").filter({ hasText: "Term deleted." })).toBeVisible();
    await expect(listStatus(page, next.label)).toHaveText(`New open · Existing ${formatDay(day(13))}`);
  });
}
