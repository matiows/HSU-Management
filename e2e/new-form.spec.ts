import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import {
  createTestCourse,
  createTestTerm,
  expectNoSidewaysScroll,
  removeTestData,
  testTag,
  testTermLabel,
} from "./helpers";

const db = new PrismaClient();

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

async function closeAllRegistrationWindows() {
  await db.term.updateMany({
    where: { opensAt: { not: null } },
    data: { closesAt: new Date(Date.now() - 1000) },
  });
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
    await picker.selectOption(termId);
    return;
  }
  await expect(page.getByTestId("term-confirm")).toContainText(termLabel);
}

test.describe("new student form", () => {
  test("closed state shows message and support contacts", async ({ page }, testInfo) => {
    // Only one project asserts global closed state to avoid desktop/phone races.
    test.skip(testInfo.project.name !== "desktop", "closed state checked once on desktop");

    const tag = testTag();
    const contacts = await setSupportContacts(tag);
    await closeAllRegistrationWindows();

    let closed = false;
    for (let attempt = 0; attempt < 3 && !closed; attempt++) {
      await closeAllRegistrationWindows();
      await page.goto(`/register/new?_=${Date.now()}-${attempt}`);
      closed = await page.getByTestId("new-form-closed").isVisible().catch(() => false);
    }

    await expect(page.getByTestId("new-form-closed")).toBeVisible();
    await expect(page.getByTestId("new-form-wizard")).toHaveCount(0);
    await expect(page.getByTestId("support-contacts")).toContainText(contacts.email);
    await expectNoSidewaysScroll(page);
  });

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
      await page.getByTestId("scholarship-situation").selectOption("employed");
      await page.getByTestId("scholarship-can-pay").selectOption("no");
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
    const phone = `0922${randomUUID().replace(/\D/g, "").slice(0, 6).padEnd(6, "0")}`;
    const email = `dup-${tag.toLowerCase()}@example.com`;

    await db.student.create({
      data: {
        firstName: "Existing",
        lastName: "Student",
        phone,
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
      await expect(page.getByTestId("continue-basic")).toBeDisabled();
      await expectNoSidewaysScroll(page);
    } finally {
      await db.student.deleteMany({ where: { OR: [{ phone }, { email }] } });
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
      await page.getByTestId("scholarship-situation").selectOption("not_employed");
      await page.getByTestId("scholarship-can-pay").selectOption("hardship");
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
});
