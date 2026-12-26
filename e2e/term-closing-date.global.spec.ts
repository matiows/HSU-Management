import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import { dayInput, formatAddis, halfwayClosing } from "../src/lib/catalog-rules";
import { TERM_CHOICES, academicYears, pickedTerm, type TermPick } from "../src/lib/term-rules";
import {
  createTestCourse,
  createTestStaff,
  createTestTerm,
  expectNoSidewaysScroll,
  pickDate,
  pickOption,
  removeTestData,
  signInAndWait,
  testTag,
} from "./helpers";

// Moves a real term from the last academic year offered to the first one and back, so that its
// registration closes and opens again. Real terms would collide in parallel, so it runs alone in
// the "global-state" project and sets 360px itself.

const db = new PrismaClient();

let tag: string;
let termId: string | undefined;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await db.termCourse.deleteMany({ where: { termId } });
  await db.term.deleteMany({ where: { id: termId } });
  await removeTestData(tag);
});

/** A term nobody has made yet, with its label's months as dates and when those end registration. */
function realTerm(academicYear: string, taken: string[]) {
  const pick = TERM_CHOICES.map(({ value }): TermPick => ({ academicYear, term: value })).findLast(
    (candidate) => !taken.includes(pickedTerm(candidate)!.label),
  )!;
  const { label, firstDay: startsOn, lastDay: endsOn } = pickedTerm(pick)!;
  return { ...pick, label, startsOn, endsOn, closes: formatAddis(halfwayClosing({ startsOn, endsOn })) };
}

for (const width of [1280, 360]) {
  test(`new dates that close registration, or open it again, say so before saving (${width}px)`, async ({ page }) => {
    const taken = (await db.term.findMany({ select: { label: true } })).map((term) => term.label);
    const years = academicYears(new Date());
    const [past, future] = [realTerm(years[0], taken), realTerm(years.at(-1)!, taken)];
    const course = await createTestCourse(tag);
    termId = (await createTestTerm(future.label, [course.id], { opensAt: new Date(Date.now() - 60_000) })).id;

    await page.setViewportSize({ width, height: 900 });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto(`/terms-courses/terms/${termId}`);
    const status = page.getByTestId("term-status");
    await expect(status).toHaveText(`Open until ${future.closes}`);

    const change = async (to: typeof past) => {
      await pickOption(page.getByRole("combobox", { name: "Academic year", exact: true }), to.academicYear);
      await pickOption(page.getByRole("combobox", { name: "Term", exact: true }), to.term);
      await pickDate(page, "Start date", dayInput(to.startsOn));
      await pickDate(page, "End date", dayInput(to.endsOn));
      await page.getByRole("button", { name: "Save changes" }).click();
    };

    await change(past);
    const close = page.getByRole("dialog", { name: "Close registration now?" });
    await expect(close).toContainText(
      `With these dates, the closing date is ${past.closes} instead of ${future.closes}. That has passed, so registration closes as soon as you save.`,
    );
    await expectNoSidewaysScroll(page);
    await close.getByRole("button", { name: "Cancel" }).click();
    await expect(close).toBeHidden();
    await expect(status).toHaveText(`Open until ${future.closes}`);
    expect(await db.term.findUniqueOrThrow({ where: { id: termId } })).toMatchObject({ label: future.label, endsOn: future.endsOn });

    await page.getByRole("button", { name: "Save changes" }).click();
    await close.getByRole("button", { name: "Save and close registration" }).click();
    await expect(status).toHaveText("Closed");

    await change(future);
    const open = page.getByRole("dialog", { name: "Open registration again?" });
    await expect(open).toContainText(
      `With these dates, registration closes on ${future.closes} instead of ${past.closes}. It is closed now and opens again as soon as you save.`,
    );
    await open.getByRole("button", { name: "Save and open registration" }).click();
    await expect(status).toHaveText(`Open until ${future.closes}`);
  });
}
