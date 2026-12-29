import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import {
  createTestCourse,
  createTestTerm,
  datesIn,
  expectAtTop,
  expectFieldError,
  expectNoFieldError,
  expectNoSidewaysScroll,
  expectThanksLayout,
  keepThenCancel,
  openDropdown,
  pickOption,
  removeTestData,
  scrollToEnd,
  testTag,
  testTermLabel,
  THANKS_COPY,
} from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

const db = new PrismaClient();
const COPY = { am, en };

// Keep New-form browser checks ordered so closed/happy path don't fight over open terms
// within the same project. Desktop and phone still both run the flows.
test.describe.configure({ mode: "serial" });

async function ensureStarterCourse(tag: string) {
  const existing = await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } });
  if (existing) return existing;
  return createTestCourse(`${tag}S`, `Starter ${tag}`);
}

async function openEligibleTerm(tag: string) {
  const starter = await ensureStarterCourse(tag);
  const term = await createTestTerm(testTermLabel(tag), [starter.id], {
    opensAt: new Date(Date.now() - 60_000),
    // Leave closesAt null so the term stays open.
  });
  return { starter, term };
}

async function setSupportContacts(tag: string) {
  await db.settings.upsert({
    where: { id: "global" },
    update: {
      supportEmail: `help-${tag}@example.com`,
      supportPhone: "+251 911 111 111",
      supportTelegram: `help_${tag}`,
    },
    create: {
      id: "global",
      supportEmail: `help-${tag}@example.com`,
      supportPhone: "+251 911 111 111",
      supportTelegram: `help_${tag}`,
    },
  });
  return {
    email: `help-${tag}@example.com`,
    telegram: `help_${tag}`,
  };
}

async function fillBasic(
  page: Page,
  values: {
    firstName: string;
    middleName: string;
    lastName: string;
    phone: string;
    email: string;
  },
) {
  await page.getByTestId("field-first-name").fill(values.firstName);
  await page.getByTestId("field-middle-name").fill(values.middleName);
  await page.getByTestId("field-last-name").fill(values.lastName);
  await page.getByTestId("field-phone").fill(values.phone);
  await page.getByTestId("field-email").fill(values.email);
}

async function chooseTermIfNeeded(page: Page, termId: string, termLabel: string) {
  await expect(page.getByTestId("course-confirm")).toBeVisible();
  const picker = page.getByTestId("term-picker");
  if (await picker.isVisible().catch(() => false)) {
    await pickOption(picker, termId);
    return;
  }
  await expect(page.getByTestId("term-confirm")).toContainText(termLabel);
}

test.describe("new student form", () => {
  test("happy path in Amharic submits and lands on thank-you", async ({ page }) => {
    const tag = testTag();
    const { starter, term } = await openEligibleTerm(tag);
    await setSupportContacts(tag);
    const digits = `${Date.now()}`.slice(-6);
    const phone = `0911${digits}`;
    const email = `new-${tag.toLowerCase()}@example.com`;

    try {
      await page.goto("/register/new");
      await expect(page.locator("html")).toHaveAttribute("lang", "am");
      await expect(page.getByTestId("new-form-wizard")).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("የአዲስ ተማሪ ምዝገባ");

      await fillBasic(page, {
        firstName: "ሙሉ",
        middleName: "በቀለ",
        lastName: "አየለ",
        phone,
        email,
      });
      await page.getByTestId("continue-basic").click();
      await expect(page.getByTestId("course-confirm")).toContainText(starter.nameAm);
      await chooseTermIfNeeded(page, term.id, term.label);
      await expect(page.getByTestId("fee-display")).toContainText("ብር");
      // Until ticket 08 wires payment rows, scholarship path still uses Track A submit.
      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await page.getByTestId("continue-to-scholarship").click();
      await pickOption(page.getByTestId("scholarship-situation"), "employed");
      await pickOption(page.getByTestId("scholarship-can-pay"), "no");
      await page.getByTestId("scholarship-need-reason").fill("Need help with the fee.");
      await page.getByTestId("scholarship-course-help").fill("I want to learn carefully.");
      await page.getByTestId("scholarship-other").fill("Nothing else.");

      await page.getByTestId("submit-new-form").click();
      await expect(page.getByTestId("new-form-thanks")).toBeVisible({ timeout: 15_000 });
      await expect(page).toHaveURL(/\/register\/new\/thanks\//);

      const student = await db.student.findFirst({ where: { email } });
      expect(student).toMatchObject({ source: "NEW_FORM", status: "PROSPECTIVE", phone });
    } finally {
      await removeTestData(tag);
      await db.student.deleteMany({ where: { email } });
    }
  });

  test("duplicate phone on blur blocks continue and links to Existing form", async ({ page }) => {
    const tag = testTag();
    await openEligibleTerm(tag);
    await setSupportContacts(tag);
    const number = `922${randomUUID().replace(/\D/g, "").slice(0, 6).padEnd(6, "0")}`;
    // On file with the country code, typed with 0.
    const onFile = `+251${number}`;
    const phone = `0${number}`;
    const email = `dup-${tag.toLowerCase()}@example.com`;

    await db.student.create({
      data: {
        firstName: "Existing",
        lastName: "Student",
        phone: onFile,
        email: `other-${tag.toLowerCase()}@example.com`,
        source: "CSV_IMPORT",
        status: "ACTIVE",
      },
    });

    try {
      await page.goto("/register/new");
      await expect(page.getByTestId("new-form-wizard")).toBeVisible();
      await fillBasic(page, {
        firstName: "New",
        middleName: "Person",
        lastName: "Here",
        phone,
        email,
      });
      await page.getByTestId("field-phone").blur();
      await expect(page.getByTestId("duplicate-block")).toBeVisible();
      await expect(page.getByTestId("existing-form-link")).toHaveAttribute("href", "/register/existing");
      // Continue isn't greyed out; it just doesn't leave the step while the notice shows.
      await expect(page.getByTestId("continue-basic")).toBeEnabled();
      await page.getByTestId("continue-basic").click();
      await expect(page.getByTestId("duplicate-block")).toBeVisible();
      await expect(page.getByTestId("course-confirm")).toHaveCount(0);
      await expectNoSidewaysScroll(page);
    } finally {
      await db.student.deleteMany({ where: { OR: [{ phone: onFile }, { phone }, { email }] } });
      await removeTestData(tag);
    }
  });

  test("English toggle shows English field labels", async ({ page }) => {
    const tag = testTag();
    await openEligibleTerm(tag);

    try {
      await page.goto("/register/new");
      await page.getByTestId("language-switch").click();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("New student registration");
      await expect(page.getByText("First name", { exact: true })).toBeVisible();
      await expect(page.getByText("Phone number", { exact: true })).toBeVisible();
      await expect(page.getByTestId("continue-basic")).toHaveText("Continue");
      await expectNoSidewaysScroll(page);
    } finally {
      await removeTestData(tag);
    }
  });

  test("open terms are listed by start date, soonest first", async ({ page }) => {
    const tag = testTag();
    const starter = await ensureStarterCourse(tag);
    const open = (year: number) =>
      createTestTerm(testTermLabel(tag), [starter.id], { opensAt: new Date(Date.now() - 60_000), ...datesIn(year) });
    try {
      const [last, first, middle] = [await open(2093), await open(2091), await open(2092)];
      await page.goto("/register/new?lang=en");
      await fillBasic(page, {
        firstName: "Order",
        middleName: "Of",
        lastName: "Terms",
        phone: `0966${`${Date.now()}`.slice(-6)}`,
        email: `order-${tag.toLowerCase()}@example.com`,
      });
      await page.getByTestId("continue-basic").click();
      const list = await openDropdown(page.getByTestId("term-picker"));
      await expect(list.getByRole("option").filter({ hasText: tag })).toContainText([first, middle, last].map((t) => t.label));
    } finally {
      await removeTestData(tag);
    }
  });

  test("thank-you shows summary; edit saves; cancel confirms", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "thank-you edit/cancel once on desktop");

    const tag = testTag();
    const { term } = await openEligibleTerm(tag);
    await setSupportContacts(tag);
    const digits = `${Date.now()}`.slice(-6);
    const phone = `0933${digits}`;
    const email = `thanks-${tag.toLowerCase()}@example.com`;

    try {
      await page.goto("/register/new?lang=en");
      await fillBasic(page, {
        firstName: "Sara",
        middleName: "Bekele",
        lastName: "Hailu",
        phone,
        email,
      });
      await page.getByTestId("continue-basic").click();
      await chooseTermIfNeeded(page, term.id, term.label);
      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await page.getByTestId("continue-to-scholarship").click();
      await pickOption(page.getByTestId("scholarship-situation"), "not_employed");
      await pickOption(page.getByTestId("scholarship-can-pay"), "hardship");
      await page.getByTestId("scholarship-need-reason").fill("Cannot cover the fee alone.");
      await page.getByTestId("scholarship-course-help").fill("Called to study apologetics.");
      await page.getByTestId("scholarship-other").fill("Thank you.");
      await page.getByTestId("submit-new-form").click();
      await expect(page.getByTestId("new-form-thanks")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("thanks-summary")).toContainText("Sara");
      await expect(page.getByTestId("thanks-summary")).toContainText(email.toLowerCase());
      await expect(page.getByTestId("support-contacts")).toBeVisible();

      await page.getByTestId("edit-response").click();
      await page.getByTestId("edit-phone").fill(`0944${digits}`);
      await page.getByTestId("save-edit").click();
      await expect(page.getByTestId("thanks-summary")).toContainText(`0944${digits}`);

      await page.getByTestId("cancel-registration").click();
      await page.getByTestId("confirm-cancel").click();
      await expect(page.getByTestId("thanks-cancelled")).toContainText("cancelled");
      expect(await db.student.findFirst({ where: { email: email.toLowerCase() } })).toBeNull();
    } finally {
      await removeTestData(tag);
      await db.student.deleteMany({ where: { email: email.toLowerCase() } });
    }
  });

  for (const lang of ["am", "en"] as const) {
    const errors = COPY[lang].newForm.errors;

    test(`step 1: every missing field gets its own message (${lang})`, async ({ page }) => {
      const tag = testTag();
      await openEligibleTerm(tag);

      try {
        await page.goto(`/register/new?lang=${lang}`);
        await scrollToEnd(page);
        await page.getByTestId("continue-basic").click();

        await expectFieldError(page.getByTestId("field-first-name"), errors.firstName);
        await expectFieldError(page.getByTestId("field-middle-name"), errors.middleOrLast);
        await expectFieldError(page.getByTestId("field-phone"), errors.phone);
        await expectFieldError(page.getByTestId("field-email"), errors.email);
        await expect(page.getByTestId("field-first-name")).toBeFocused();
        await expect(page.getByTestId("field-first-name")).toBeInViewport({ ratio: 1 });
        await expectNoSidewaysScroll(page);

        // Typing clears that field's message only; a last name is enough for the name pair.
        await page.getByTestId("field-first-name").fill("Sara");
        await expectNoFieldError(page.getByTestId("field-first-name"));
        await page.getByTestId("field-last-name").fill("Hailu");
        await expectNoFieldError(page.getByTestId("field-middle-name"));
        await expectFieldError(page.getByTestId("field-email"), errors.email);

        // Continue straight from a half-typed phone: both remaining fields marked, first one focused.
        await page.getByTestId("field-phone").fill("12345");
        await page.getByTestId("continue-basic").click();
        await expectFieldError(page.getByTestId("field-phone"), errors.phone);
        await expectFieldError(page.getByTestId("field-email"), errors.email);
        await expect(page.getByTestId("field-phone")).toBeFocused();
        await expect(page.getByTestId("course-confirm")).toHaveCount(0);
      } finally {
        await removeTestData(tag);
      }
    });

    test(`duplicate notice shows just above Continue (${lang})`, async ({ page }) => {
      const tag = testTag();
      await openEligibleTerm(tag);
      await setSupportContacts(tag);
      const email = `dup-${tag.toLowerCase()}@example.com`;
      await db.student.create({
        data: { firstName: "Existing", lastName: "Student", email, source: "CSV_IMPORT", status: "ACTIVE" },
      });

      try {
        await page.goto(`/register/new?lang=${lang}`);
        await page.getByTestId("field-email").fill(email);
        await page.getByTestId("field-email").blur();
        const notice = page.getByTestId("duplicate-block");
        await expect(notice).toContainText(COPY[lang].newForm.duplicate.message);
        await expect(notice).toBeInViewport({ ratio: 1 });

        const noticeBox = (await notice.boundingBox())!;
        const emailBox = (await page.getByTestId("field-email").boundingBox())!;
        const buttonBox = (await page.getByTestId("continue-basic").boundingBox())!;
        expect(noticeBox.y).toBeGreaterThan(emailBox.y + emailBox.height);
        const gap = buttonBox.y - (noticeBox.y + noticeBox.height);
        expect(gap).toBeGreaterThanOrEqual(0);
        expect(gap).toBeLessThanOrEqual(24);
      } finally {
        await db.student.deleteMany({ where: { email } });
        await removeTestData(tag);
      }
    });
  }

  for (const lang of ["am", "en"] as const) {
    test(`thank-you: status block, edit form Close, keep button, cancelled page (${lang})`, async ({ page }) => {
      const words = THANKS_COPY[lang];
      const tag = testTag();
      const { starter, term } = await openEligibleTerm(tag);
      await setSupportContacts(tag);
      const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: term.id, courseId: starter.id } });
      const token = `e2e-${randomUUID()}`;
      const email = `close-${tag.toLowerCase()}@example.com`;
      const student = await db.student.create({
        data: {
          firstName: "Sara",
          lastName: "Hailu",
          phone: `0966${`${Date.now()}`.slice(-6)}`,
          email,
          source: "NEW_FORM",
          status: "PROSPECTIVE",
        },
      });
      await db.registration.create({
        data: {
          studentId: student.id,
          termId: term.id,
          termCourseId: termCourse.id,
          choice: "NEW_STUDENT",
          feeAmount: 1600,
          amountDue: 1600,
          paymentStatus: "PENDING_REVIEW",
          editToken: token,
          editTokenExpiresAt: new Date(Date.now() + 3_600_000),
        },
      });

      try {
        await page.goto(`/register/new/thanks/${token}?lang=${lang}`);
        await expectThanksLayout(page, words.receiptPending);

        await page.getByTestId("edit-response").click();
        const form = page.getByTestId("edit-form");
        await expect(form.getByRole("heading", { name: words.editHeading, exact: true })).toBeVisible();
        await expect(form.getByTestId("edit-term")).toHaveAccessibleName(words.term);

        // Close drops what was typed, error messages included.
        await form.getByTestId("edit-first-name").fill("Changed");
        await form.getByTestId("edit-phone").fill("12");
        await form.getByTestId("save-edit").click();
        await expectFieldError(form.getByTestId("edit-phone"), COPY[lang].newForm.errors.phone);
        await form.getByRole("button", { name: words.close, exact: true }).click();
        await expect(form).toHaveCount(0);
        await expect(page.getByTestId("thanks-summary")).toContainText("Sara Hailu");
        expect(await db.student.findUnique({ where: { id: student.id } })).toMatchObject({ firstName: "Sara" });
        await page.getByTestId("edit-response").click();
        await expect(form.getByTestId("edit-first-name")).toHaveValue("Sara");
        await expectNoFieldError(form.getByTestId("edit-phone"));
        await form.getByRole("button", { name: words.close, exact: true }).click();

        await keepThenCancel(page, lang, {
          name: lang === "am" ? "ወደ የአዲስ ተማሪ ቅጽ ይሂዱ" : "Go to the New student form",
          href: "/register/new",
        });
      } finally {
        await removeTestData(tag);
        await db.student.deleteMany({ where: { email } });
      }
    });
  }

  test("each step opens at the top, forward and Back", async ({ page }) => {
    const tag = testTag();
    const { term } = await openEligibleTerm(tag);

    try {
      await page.goto("/register/new");
      await fillBasic(page, {
        firstName: "Top",
        middleName: "",
        lastName: "Scroll",
        phone: `0977${`${Date.now()}`.slice(-6)}`,
        email: `top-${tag.toLowerCase()}@example.com`,
      });
      await scrollToEnd(page);
      await page.getByTestId("continue-basic").click();
      await chooseTermIfNeeded(page, term.id, term.label);
      await expectAtTop(page);

      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await scrollToEnd(page);
      await page.getByTestId("continue-to-scholarship").click();
      await expect(page.getByTestId("scholarship-step")).toBeVisible();
      await expectAtTop(page);

      await scrollToEnd(page);
      await page.getByTestId("back-to-payment").click();
      await expect(page.getByTestId("course-confirm")).toBeVisible();
      await expectAtTop(page);

      await scrollToEnd(page);
      await page.getByTestId("back-to-basic").click();
      await expect(page.getByTestId("field-first-name")).toBeVisible();
      await expectAtTop(page);
    } finally {
      await removeTestData(tag);
    }
  });

  test("thank-you errors are in Amharic: empty first name, duplicate, expired cancel", async ({ page }) => {
    const tag = testTag();
    const { starter, term } = await openEligibleTerm(tag);
    const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: term.id, courseId: starter.id } });
    const taken = `taken-${tag.toLowerCase()}@example.com`;
    const token = `e2e-${randomUUID()}`;
    await db.student.create({
      data: { firstName: "Other", lastName: "Student", email: taken, source: "CSV_IMPORT", status: "ACTIVE" },
    });
    const student = await db.student.create({
      data: {
        firstName: "ሳራ",
        lastName: "ኃይሉ",
        phone: `0988${`${Date.now()}`.slice(-6)}`,
        email: `edit-${tag.toLowerCase()}@example.com`,
        source: "NEW_FORM",
        status: "PROSPECTIVE",
      },
    });
    const registration = await db.registration.create({
      data: {
        studentId: student.id,
        termId: term.id,
        termCourseId: termCourse.id,
        choice: "NEW_STUDENT",
        feeAmount: 1600,
        amountDue: 1600,
        editToken: token,
        editTokenExpiresAt: new Date(Date.now() + 3_600_000),
      },
    });

    try {
      await page.goto(`/register/new/thanks/${token}`);
      await page.getByTestId("edit-response").click();
      await page.getByTestId("edit-first-name").fill("");
      await page.getByTestId("save-edit").click();
      await expectFieldError(page.getByTestId("edit-first-name"), "ስምዎን ያስገቡ።");
      await expect(page.getByTestId("edit-first-name")).toBeFocused();

      await page.getByTestId("edit-first-name").fill("ሳራ");
      await page.getByTestId("edit-email").fill(taken);
      await page.getByTestId("save-edit").click();
      await expect(page.getByTestId("edit-error")).toHaveText(am.newForm.duplicate.message);

      // The link runs out while the page is open: the page says so, in Amharic.
      await db.registration.update({ where: { id: registration.id }, data: { editTokenExpiresAt: new Date(0) } });
      await page.getByTestId("cancel-registration").click();
      await page.getByTestId("confirm-cancel").click();
      await expect(page.getByTestId("thanks-status")).toHaveText(am.newForm.thanks.readonly);
      await expect(page.getByTestId("new-form-thanks")).not.toContainText("This response");
    } finally {
      await removeTestData(tag);
      await db.student.deleteMany({ where: { email: taken } });
    }
  });
});
