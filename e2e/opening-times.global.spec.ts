import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import { formatAddis, formatDay, halfwayClosing } from "../src/lib/catalog-rules";
import { addisToday } from "../src/lib/date-rules";
import { createExistingStudent, ensureSupportContacts, findAndPick, useOwnNetwork } from "./existing-helpers";
import {
  createTestStaff,
  createTestTerm,
  expectNoSidewaysScroll,
  removeTestData,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";

// Terms that open by themselves today, each form at its own time. When they open depends on the
// term before them, which could be another test's, so this runs alone in the "global-state"
// project and sets 360px itself.

const db = new PrismaClient();
const today = addisToday(new Date()).getTime();
const day = (offset: number) => new Date(today + offset * 86_400_000);

let tag: string;

test.beforeEach(async () => {
  tag = testTag();
  await ensureSupportContacts();
});

test.afterEach(async () => {
  await removeTestData(tag);
  await db.student.deleteMany({ where: { firstName: `Existing${tag}` } });
});

async function expectNewForm(page: Page, open: boolean) {
  await page.goto("/register/new?lang=en");
  await expect(page.getByTestId(open ? "new-form-wizard" : "new-form-closed")).toBeVisible();
  await expectNoSidewaysScroll(page);
}

async function expectExistingForm(page: Page, open: boolean) {
  await page.goto("/register/existing?lang=en");
  await findAndPick(page, `Existing${tag}`);
  await expect(page.getByTestId(open ? "course-step" : "block-no-open-term")).toBeVisible();
  await expectNoSidewaysScroll(page);
}

const starterCourse = () => db.course.findFirstOrThrow({ where: { active: true }, orderBy: { sequence: "asc" } });
const shown = (page: Page, id: "new" | "existing") => page.getByTestId(`registration-times-${id}`).getByRole("definition");
const button = (page: Page, name: "Open now" | "Close now") => page.getByRole("button", { name });

for (const width of [1280, 360]) {
  test(`opens by itself for both forms, and stays closed after Close now (${width}px)`, async ({ page }) => {
    test.setTimeout(60_000);
    const starter = await starterCourse();
    // A one-day term yesterday: its halfway day has passed, so the next term is open for new
    // students from today. That one starts tomorrow, so existing students could start last week.
    await createTestTerm(testTermLabel(tag), [starter.id], { startsOn: day(-1), endsOn: day(-1) });
    const term = await createTestTerm(testTermLabel(tag, "Spring", 1), [starter.id], { automatic: true, startsOn: day(1), endsOn: day(56) });
    await createExistingStudent(tag);
    const existingOpens = `${formatDay(day(-6))}, 12:00 AM`;

    await page.setViewportSize({ width, height: 900 });
    await useOwnNetwork(page, tag);
    await expectNewForm(page, true);
    await expectExistingForm(page, true);

    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto(`/terms-courses/terms/${term.id}`);
    await expect(page.getByTestId("term-status")).toHaveText(`Open until ${formatAddis(halfwayClosing(term))}`);
    await expect(shown(page, "new")).toHaveText(`${formatDay(day(0))}, 12:00 AMAutomatic`);
    await expect(shown(page, "existing")).toHaveText(`${existingOpens}Automatic`);
    await expect(button(page, "Open now")).toHaveCount(0);
    await button(page, "Close now").click();
    await expect(page.getByText("Registration is closed.")).toBeVisible();
    await expect(page.getByTestId("term-status")).toHaveText("Closed");
    // Automatic opening stays on, but it doesn't bring the term back.
    await expect(page.getByRole("checkbox", { name: "Open automatically" })).toBeChecked();
    await expectNoSidewaysScroll(page);
    await expectNewForm(page, false);
    await expectExistingForm(page, false);
  });

  test(`open for new students only until existing ones can start; Open now opens both (${width}px)`, async ({ page }) => {
    test.setTimeout(60_000);
    const starter = await starterCourse();
    await createTestTerm(testTermLabel(tag), [starter.id], { startsOn: day(-1), endsOn: day(-1) });
    // New students by a time an Admin set, so that a term saved here with real dates doesn't matter.
    const term = await createTestTerm(testTermLabel(tag, "Spring", 1), [starter.id], {
      automatic: true,
      newOpensAt: new Date(Date.now() - 60_000),
      startsOn: day(10),
      endsOn: day(65),
    });
    await createExistingStudent(tag);
    const closes = formatAddis(halfwayClosing(term));
    const existingOpens = `${formatDay(day(3))}, 12:00 AM`;
    const newOnly = `Open for new students until ${closes}. Existing students can start on ${existingOpens}`;

    await page.setViewportSize({ width, height: 900 });
    await useOwnNetwork(page, tag);
    await expectNewForm(page, true);
    await expectExistingForm(page, false);

    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto("/terms-courses");
    // Open for one form is enough to be first in the list.
    const first = page.getByTestId("term-row").first();
    await expect(first).toContainText(term.label);
    await expect(first.getByTestId("term-status")).toHaveText(`New open · Existing ${formatDay(day(3))}`);
    await expectNoSidewaysScroll(page);

    await page.goto(`/terms-courses/terms/${term.id}`);
    const status = page.getByTestId("term-status");
    await expect(status).toHaveText(newOnly);
    await expect(shown(page, "existing")).toHaveText(`${existingOpens}Automatic`);
    await expect(button(page, "Open now")).toBeVisible();
    await button(page, "Close now").click();
    await expect(status).toHaveText("Closed");
    await expect(shown(page, "existing")).toHaveText(`Doesn't openRegistration closes before ${existingOpens}`);
    await expectNoSidewaysScroll(page);

    await button(page, "Open now").click();
    await expect(page.getByText("Registration is open.")).toBeVisible();
    await expect(status).toHaveText(`Open until ${closes}`);
    await expect(button(page, "Open now")).toHaveCount(0);
    await expectNewForm(page, true);
    await expectExistingForm(page, true);
  });
}
