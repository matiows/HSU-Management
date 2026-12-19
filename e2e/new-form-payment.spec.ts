import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import {
  createTestCourse,
  createTestTerm,
  expectFieldError,
  expectNoFieldError,
  expectNoSidewaysScroll,
  expectReceiptReplaceAndRemove,
  removeTestData,
  testTag,
  testTermLabel,
} from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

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
  test("shows fee, note, banks; oversize rejected; submit waits only while uploading", async ({ page }, testInfo) => {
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
      await expect(page.getByTestId("submit-new-form")).toBeEnabled();

      const oversize = Buffer.alloc(10 * 1024 * 1024 + 1, 1);
      await page.getByTestId("receipt-input").setInputFiles({
        name: "too-big.jpg",
        mimeType: "image/jpeg",
        buffer: oversize,
      });
      await expect(page.getByTestId("receipt-error")).toContainText("10 MB");
      await page.getByTestId("submit-new-form").click();
      await expectFieldError(
        page.getByTestId("receipt-input"),
        "That file is over 10 MB. Choose a smaller file.",
      );
      await expect(page.getByTestId("course-confirm")).toBeVisible();

      let finishUpload = () => {};
      const held = new Promise<void>((resolve) => (finishUpload = resolve));
      await page.route("**/storage/v1/object/upload/sign/**", async (route) => {
        await held;
        await route.continue();
      });
      await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
      await expect(page.getByTestId("receipt-uploading")).toBeVisible();
      await expect(page.getByTestId("submit-new-form")).toBeDisabled();
      finishUpload();
      await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("submit-new-form")).toBeEnabled();
      await expect(page.getByTestId("receipt-replace")).toBeVisible();
      await expect(page.getByTestId("receipt-remove")).toBeVisible();
      await expectNoSidewaysScroll(page);

      await page.getByTestId("receipt-remove").click();
      await expect(page.getByTestId("receipt-ready")).toHaveCount(0);
      await page.getByTestId("submit-new-form").click();
      await expectFieldError(page.getByTestId("receipt-input"), en.newForm.errors.receiptRequired);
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

  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`Submit says what is missing instead of greying out (${lang})`, async ({ page }) => {
      const tag = testTag();
      const { term } = await openEligibleTerm(tag);
      await openEligibleTerm(tag); // a second open term, so the term must be picked

      try {
        await page.goto(`/register/new?lang=${lang}`);
        await fillBasic(page, tag);
        await page.getByTestId("continue-basic").click();
        const submit = page.getByTestId("submit-new-form");
        const receipt = page.getByTestId("receipt-input");
        const termPicker = page.getByTestId("term-picker");
        await expect(submit).toBeEnabled();
        await submit.click();
        await expectFieldError(termPicker, copy.newForm.errors.term);
        await expectFieldError(receipt, copy.newForm.errors.receiptRequired);
        await expect(termPicker).toBeFocused();

        await termPicker.selectOption(term.id);
        await expectNoFieldError(termPicker);
        await submit.click();
        await expectFieldError(receipt, copy.newForm.errors.receiptRequired);
        await expect(receipt).toBeFocused();
        await expect(receipt).toBeInViewport({ ratio: 1 });
        await expectNoSidewaysScroll(page);

        // Ticking "consider me" is the other way out.
        await page.getByTestId("scholarship-checkbox").click();
        await page.getByTestId("scholarship-confirm-yes").click();
        await expectNoFieldError(receipt);
        await page.getByTestId("continue-to-scholarship").click();
        await expect(page.getByTestId("scholarship-step")).toBeVisible();
      } finally {
        await removeTestData(tag);
      }
    });
  }

  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`each bank is its own block with a Copy button (${lang})`, async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const tag = testTag();
      const { term } = await openEligibleTerm(tag);
      const banks = [];
      for (const [index, data] of [
        { bankName: `E2E-${tag} Commercial Bank of Ethiopia`, accountName: "Holy Sophia University St. Philip College", accountNumber: "1000 1234-5678 90" },
        { bankName: `E2E-${tag} Awash Bank`, accountName: "St. Philip College", accountNumber: "0132098765432100" },
      ].entries()) {
        banks.push(await db.bankAccount.create({ data: { ...data, active: true, sortOrder: index } }));
      }

      try {
        await page.goto(`/register/new?lang=${lang}`);
        await fillBasic(page, tag);
        await goToPaymentStep(page, term.id, term.label);

        for (const bank of banks) {
          const block = page.getByTestId(`bank-${bank.id}`);
          const lines = [
            block.getByTestId("bank-name"),
            block.getByTestId("bank-holder"),
            block.getByTestId("bank-number"),
          ];
          await expect(lines[0]).toHaveText(bank.bankName);
          await expect(lines[1]).toHaveText(bank.accountName);
          await expect(lines[2]).toHaveText(bank.accountNumber);

          const boxes = await Promise.all(lines.map(async (line) => (await line.boundingBox())!));
          expect(boxes[1].y).toBeGreaterThanOrEqual(boxes[0].y + boxes[0].height);
          expect(boxes[2].y).toBeGreaterThanOrEqual(boxes[1].y + boxes[1].height);

          // The number is the largest text, on one unbroken line, all of it visible.
          const [nameSize, holderSize, numberSize] = await Promise.all(
            lines.map((line) => line.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))),
          );
          expect(numberSize).toBeGreaterThan(Math.max(nameSize, holderSize));
          const number = await lines[2].evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return { lines: range.getClientRects().length, hidden: el.scrollWidth - el.clientWidth };
          });
          expect(number).toEqual({ lines: 1, hidden: 0 });
        }
        const [first, second] = await Promise.all(
          banks.map(async (bank) => (await page.getByTestId(`bank-${bank.id}`).boundingBox())!),
        );
        expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);

        // Copy gives the number exactly as stored; only the last one copied says so.
        const copyButtons = banks.map((bank) => page.getByTestId(`bank-${bank.id}`).getByRole("button"));
        await expect(copyButtons[0]).toHaveText(lang === "en" ? "Copy" : "ቅዳ");
        for (const [index, bank] of banks.entries()) {
          await copyButtons[index].click();
          await expect(copyButtons[index]).toHaveText(lang === "en" ? "Copied" : "ተቀድቷል");
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(bank.accountNumber);
        }
        await expect(copyButtons[0]).toHaveText(lang === "en" ? "Copy" : "ቅዳ");

        // The optional dropdown stays below the blocks.
        const picker = page.getByTestId("bank-picker");
        await expect(page.getByLabel(copy.newForm.courseStep.bankOptional)).toBeVisible();
        const [list, dropdown] = await Promise.all(
          [page.getByTestId("banks-list"), picker].map(async (el) => (await el.boundingBox())!),
        );
        expect(dropdown.y).toBeGreaterThanOrEqual(list.y + list.height);
        await expect(picker.locator("option").first()).toHaveText(copy.newForm.courseStep.bankNone);
        await picker.selectOption(banks[1].id);
        await expect(picker.locator("option:checked")).toHaveText(banks[1].bankName);
        await expectNoSidewaysScroll(page);
      } finally {
        await removeTestData(tag);
      }
    });

    test(`the file control is hidden once the receipt is uploaded (${lang})`, async ({ page }) => {
      const tag = testTag();
      const { term } = await openEligibleTerm(tag);
      try {
        await page.goto(`/register/new?lang=${lang}`);
        await fillBasic(page, tag);
        await goToPaymentStep(page, term.id, term.label);
        await expectReceiptReplaceAndRemove(page, copy.newForm.courseStep);
      } finally {
        await removeTestData(tag);
      }
    });
  }
});
