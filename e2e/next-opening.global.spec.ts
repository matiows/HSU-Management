import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import { formatDay } from "../src/lib/catalog-rules";
import { addisToday } from "../src/lib/date-rules";
import { createExistingStudent, ensureSupportContacts, findAndPick, useOwnNetwork } from "./existing-helpers";
import {
  createTestTerm,
  expectBeside,
  expectContactsOnceAtBottom,
  expectMessageType,
  expectNoSidewaysScroll,
  openDropdown,
  pickOption,
  removeTestData,
  testTag,
  testTermLabel,
} from "./helpers";

// What a closed form says about the next opening. A form is only closed when no term at all is
// open for it, so this closes every other term, runs alone in the "global-state" project
// (see new-form-closed.global.spec.ts) and sets 360px itself.

const db = new PrismaClient();
const DAY_MS = 86_400_000;
const today = addisToday(new Date()).getTime();
const day = (offset: number) => new Date(today + offset * DAY_MS);
/** 12:00 AM in Addis Ababa, which is still the evening before in UTC. */
const midnight = (offset: number) => new Date(day(offset).getTime() - 3 * 3_600_000);
const minuteAgo = () => new Date(Date.now() - 60_000);

/** The approved sentences, spelled out, so a wrong text in src/i18n fails. */
const TEXT = {
  am: {
    opens: (term: string, date: string) => `የ${term} ምዝገባ በ${date} ይከፈታል። እርዳታ ከፈለጉ ከታች ያሉትን መገኛዎች ይጠቀሙ።`,
    upcoming: (date: string) => `ቀጣይ፣ በ${date} ይጀምራል`,
    registered: (term: string, course: string) => `ለ${term} አስቀድመው ተመዝግበዋል (${course})።`,
  },
  en: {
    opens: (term: string, date: string) => `Registration for ${term} opens on ${date}. If you need help, use the contacts below.`,
    upcoming: (date: string) => `Upcoming, starts ${date}`,
    registered: (term: string, course: string) => `You're already registered for ${term} (${course}).`,
  },
};

let tag: string;
let saved: { id: string; closesAt: Date | null }[];

test.beforeEach(async ({ page }) => {
  tag = testTag();
  await useOwnNetwork(page, tag);
  await ensureSupportContacts();
  saved = await db.term.findMany({ select: { id: true, closesAt: true } });
  await db.term.updateMany({ data: { closesAt: new Date(Date.now() - 1000) } });
});

test.afterEach(async () => {
  for (const { id, closesAt } of saved) await db.term.updateMany({ where: { id }, data: { closesAt } });
  await removeTestData(tag);
  await db.student.deleteMany({ where: { firstName: { in: [`Existing${tag}`, `New${tag}`] } } });
});

const starterCourse = () => db.course.findFirstOrThrow({ where: { active: true }, orderBy: { sequence: "asc" } });

/** The next term: it starts in 10 days, so existing students can register in 3; new ones in 2. `registered` was in the term before it. */
async function nextTerm(registered?: { id: string }) {
  const starter = await starterCourse();
  const over = await createTestTerm(testTermLabel(tag), [starter.id], { startsOn: day(-1), endsOn: day(-1) });
  if (registered) {
    const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: over.id } });
    await db.registration.create({
      data: { studentId: registered.id, termId: over.id, termCourseId: termCourse.id, choice: "NEW_STUDENT", feeAmount: 1600, amountDue: 1600 },
    });
  }
  return createTestTerm(testTermLabel(tag, "Spring", 3), [starter.id], {
    automatic: true,
    newOpensAt: midnight(2),
    startsOn: day(10),
    endsOn: day(65),
  });
}

async function expectClosedMessage(page: Page, testId: string, text: string) {
  const message = page.getByTestId(testId);
  await expect(message).toHaveText(text);
  await expectMessageType(message, "info");
  await expectContactsOnceAtBottom(page);
  await expectNoSidewaysScroll(page);
}

for (const width of [1280, 360]) {
  for (const lang of ["am", "en"] as const) {
    const other = lang === "am" ? "en" : "am";

    test(`a closed form names the next term and its own opening date (${lang}, ${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      // Registered in the term that is over: the next one is still news to them.
      const term = await nextTerm(await createExistingStudent(tag));
      const [newDay, existingDay] = [formatDay(day(2)), formatDay(day(3))];

      await page.goto(`/register/new?lang=${lang}`);
      await expectClosedMessage(page, "new-form-closed-message", TEXT[lang].opens(term.label, newDay));

      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `Existing${tag}`);
      await expectClosedMessage(page, "block-message", TEXT[lang].opens(term.label, existingDay));
      // Switching the language keeps the picked student and says the same in the other language.
      await page.getByTestId("language-switch").click();
      await expectClosedMessage(page, "block-message", TEXT[other].opens(term.label, existingDay));
    });

    test(`one open term: new students see when it starts; the Existing form then says they are registered (${lang}, ${width}px)`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height: 740 });
      const term = await nextTerm();
      const opensForNew = (newOpensAt: Date) => db.term.update({ where: { id: term.id }, data: { newOpensAt } });
      const note = TEXT[lang].upcoming(formatDay(day(10)));
      await opensForNew(minuteAgo());

      await page.goto(`/register/new?lang=${lang}`);
      await page.getByTestId("field-first-name").fill(`New${tag}`);
      await page.getByTestId("field-last-name").fill("Kebede");
      await page.getByTestId("field-phone").fill(`09${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`);
      await page.getByTestId("field-email").fill(`new-${tag.toLowerCase()}@example.com`);
      await page.getByTestId("continue-basic").click();
      const confirm = page.getByTestId("term-confirm");
      await expect(confirm).toContainText(term.label);
      await expect(confirm.getByTestId("term-note")).toHaveText(note);
      await expect(page.getByTestId("term-picker")).toHaveCount(0);
      await expectNoSidewaysScroll(page);

      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await page.getByTestId("continue-to-scholarship").click();
      await pickOption(page.getByTestId("scholarship-situation"), "not_employed");
      await pickOption(page.getByTestId("scholarship-can-pay"), "hardship");
      await page.getByTestId("scholarship-need-reason").fill("Cannot cover the fee alone.");
      await page.getByTestId("scholarship-course-help").fill("To serve my parish.");
      await page.getByTestId("scholarship-other").fill("Nothing else.");

      // An Admin moves the opening while the student is filling in the form: Submit says when to come back.
      await opensForNew(midnight(2));
      const submit = page.getByTestId("submit-new-form");
      await submit.click();
      const refused = page.getByTestId("submit-error");
      await expect(refused).toHaveText(TEXT[lang].opens(term.label, formatDay(day(2))));
      await expectBeside(refused, submit);
      await expect(page.getByTestId("support-contacts")).toBeVisible();
      await expectNoSidewaysScroll(page);

      await opensForNew(minuteAgo());
      await submit.click();
      await expect(page.getByTestId("new-form-thanks")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("thanks-summary").getByTestId("term-note")).toHaveText(note);
      await page.getByTestId("edit-response").click();
      const choice = page.getByTestId("edit-term");
      await expect(choice).toHaveText(`${term.label} ${note}`);
      await expect((await openDropdown(choice)).getByRole("option")).toHaveText([`${term.label} ${note}`]);
      await page.keyboard.press("Escape");
      await expectNoSidewaysScroll(page);

      // Registered in the next term before existing students can: they read that, not when the term after it opens.
      const starter = await starterCourse();
      await createTestTerm(testTermLabel(tag, "Summer", 1), [starter.id], { automatic: true, startsOn: day(70), endsOn: day(125) });
      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `New${tag}`);
      const course = { am: starter.nameAm, en: starter.nameEn };
      await expectClosedMessage(page, "block-message", TEXT[lang].registered(term.label, course[lang]));
      await page.getByTestId("language-switch").click();
      await expectClosedMessage(page, "block-message", TEXT[other].registered(term.label, course[other]));
    });
  }
}
