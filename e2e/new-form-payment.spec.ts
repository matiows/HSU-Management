import { join } from "node:path";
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
const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");

test.describe.configure({ mode: "serial" });

async function ensureStarterCourse(tag: string) {
  const existing = await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } });
  if (existing) return existing;
  return createTestCourse(`${tag}S`, `Starter ${tag}`);
}

async function openEligibleTerm(tag: string, fee = 1600) {
  const starter = await ensureStarterCourse(tag);
  const term = await createTestTerm(testTermLabel(tag), [starter.id], {
    opensAt: new Date(Date.now() - 60_000),
    fee,
  });
  return { starter, term };
}

async function setPaymentChrome(tag: string) {
  await db.settings.upsert({
    where: { id: "global" },
    update: {
      paymentNoteEn: `Why EN ${tag}`,
      paymentNoteAm: `Why AM ${tag}`,
      supportEmail: `help-${tag}@example.com`,
    },
    create: {
      id: "global",
      paymentNoteEn: `Why EN ${tag}`,
      paymentNoteAm: `Why AM ${tag}`,
      supportEmail: `help-${tag}@example.com`,
    },
  });

  await db.bankAccount.deleteMany({ where: { bankName: { startsWith: `E2E-${tag}` } } });
  const bank = await db.bankAccount.create({
    data: {
      bankName: `E2E-${tag} Bank`,
      accountName: "St. Philip College",
      accountNumber: "1000123456789",
      active: true,
      sortOrder: 0,
    },
  });
  return bank;
}

async function fillBasic(page: Page, tag: string) {
  const digits = tag.replace(/\D/g, "").padEnd(6, "0").slice(0, 6);
  const phone = `0955${digits}`;
  const email = `pay-${tag.toLowerCase()}@example.com`;
  await page.getByTestId("field-first-name").fill("Abebe");
  await page.getByTestId("field-middle-name").fill("Tesfaye");
  await page.getByTestId("field-last-name").fill("Kebede");
  await page.getByTestId("field-phone").fill(phone);
  await page.getByTestId("field-email").fill(email);
  return { phone, email };
}

async function goToPaymentStep(page: Page, termId: string, termLabel: string) {
  await page.getByTestId("continue-basic").click();
  await expect(page.getByTestId("course-confirm")).toBeVisible();
  const picker = page.getByTestId("term-picker");
  if (await picker.isVisible().catch(() => false)) {
    await picker.selectOption(termId);
  } else {
    await expect(page.getByTestId("term-confirm")).toContainText(termLabel);
  }
}

test.describe("new form payment step", () => {
  test("shows fee, note, banks; upload enables submit; oversize rejected", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "payment upload checked once on desktop");

    const tag = testTag();
    const { term } = await openEligibleTerm(tag, 1600);
    const bank = await setPaymentChrome(tag);

    try {
      await page.goto("/register/new?lang=en");
      await fillBasic(page, tag);
      await goToPaymentStep(page, term.id, term.label);

      await expect(page.getByTestId("fee-display")).toContainText("1,600 Birr");
      await expect(page.getByTestId("payment-note")).toContainText(`Why EN ${tag}`);
      await expect(page.getByTestId("banks-list")).toContainText(bank.bankName);
      await expect(page.getByTestId("bank-picker")).toBeVisible();
      await expect(page.getByTestId("submit-new-form")).toBeDisabled();

      const oversize = Buffer.alloc(10 * 1024 * 1024 + 1, 1);
      await page.getByTestId("receipt-input").setInputFiles({
        name: "too-big.jpg",
        mimeType: "image/jpeg",
        buffer: oversize,
      });
      await expect(page.getByTestId("receipt-error")).toContainText("10 MB");
      await expect(page.getByTestId("submit-new-form")).toBeDisabled();

      await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
      await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("submit-new-form")).toBeEnabled();
      await expect(page.getByTestId("receipt-replace")).toBeVisible();
      await expect(page.getByTestId("receipt-remove")).toBeVisible();
      await expectNoSidewaysScroll(page);

      await page.getByTestId("receipt-remove").click();
      await expect(page.getByTestId("receipt-ready")).toHaveCount(0);
      await expect(page.getByTestId("submit-new-form")).toBeDisabled();
    } finally {
      await db.bankAccount.deleteMany({ where: { id: bank.id } });
      await removeTestData(tag);
      await db.student.deleteMany({ where: { email: { contains: `pay-${tag.toLowerCase()}` } } });
    }
  });

  test("scholarship confirm unlocks continue without receipt", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "scholarship shell once on desktop");

    const tag = testTag();
    const { term } = await openEligibleTerm(tag);
    await setPaymentChrome(tag);
    let email = "";

    try {
      await page.goto("/register/new?lang=en");
      ({ email } = await fillBasic(page, tag));
      await goToPaymentStep(page, term.id, term.label);
      await expect(page.getByTestId("submit-new-form")).toBeDisabled();
      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-cancel").click();
      await expect(page.getByTestId("scholarship-checkbox")).not.toBeChecked();
      await page.getByTestId("scholarship-checkbox").click();
      await page.getByTestId("scholarship-confirm-yes").click();
      await expect(page.getByTestId("scholarship-checkbox")).toBeChecked();
      await expect(page.getByTestId("continue-to-scholarship")).toBeEnabled();
      await page.getByTestId("continue-to-scholarship").click();
      await expect(page.getByTestId("scholarship-step")).toBeVisible();
      await page.getByTestId("scholarship-situation").selectOption("employed");
      await page.getByTestId("scholarship-can-pay").selectOption("part");
      await page.getByTestId("scholarship-need-reason").fill("Need partial help.");
      await page.getByTestId("scholarship-course-help").fill("Want to grow in faith.");
      await page.getByTestId("scholarship-other").fill("None.");
      await page.getByTestId("submit-new-form").click();
      await expect(page.getByTestId("new-form-thanks")).toBeVisible({ timeout: 15_000 });
    } finally {
      await removeTestData(tag);
      if (email) await db.student.deleteMany({ where: { email: email.toLowerCase() } });
    }
  });

  test("Amharic fee uses ብር", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "Amharic fee once on phone");

    const tag = testTag();
    const { term } = await openEligibleTerm(tag, 2500);
    await setPaymentChrome(tag);

    try {
      await page.goto("/register/new");
      await fillBasic(page, tag);
      await goToPaymentStep(page, term.id, term.label);
      await expect(page.getByTestId("fee-display")).toContainText("2,500 ብር");
      await expect(page.getByTestId("payment-note")).toContainText(`Why AM ${tag}`);
      await expectNoSidewaysScroll(page);
    } finally {
      await removeTestData(tag);
    }
  });
});
