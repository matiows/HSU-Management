import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import { createTestCourse, createTestTerm, expectNoSidewaysScroll, removeTestData, testTag, testTermLabel } from "./helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

// Switches every bank account off for a moment, so it runs alone in the
// "global-state" project (see new-form-closed.global.spec.ts).

const db = new PrismaClient();

test.describe.configure({ mode: "serial" });

test.describe("new form payment step without banks", () => {
  for (const [lang, copy] of [["am", am], ["en", en]] as const) {
    test(`shows the empty message, no blocks and no dropdown (${lang})`, async ({ page }) => {
      const tag = testTag();
      const starter =
        (await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } })) ??
        (await createTestCourse(`${tag}S`, `Starter ${tag}`));
      await createTestTerm(testTermLabel(tag), [starter.id], { opensAt: new Date(Date.now() - 60_000) });
      const active = await db.bankAccount.findMany({ where: { active: true }, select: { id: true } });
      await db.bankAccount.updateMany({ data: { active: false } });

      try {
        await page.goto(`/register/new?lang=${lang}`);
        await page.getByTestId("field-first-name").fill("Abebe");
        await page.getByTestId("field-middle-name").fill("Tesfaye");
        await page.getByTestId("field-phone").fill("0955000001");
        await page.getByTestId("field-email").fill(`nobank-${tag.toLowerCase()}@example.com`);
        await page.getByTestId("continue-basic").click();
        await expect(page.getByTestId("banks-empty")).toHaveText(copy.newForm.courseStep.banksEmpty);
        await expect(page.getByTestId("banks-list")).toHaveCount(0);
        await expect(page.getByTestId("bank-picker")).toHaveCount(0);
        await expectNoSidewaysScroll(page);
      } finally {
        await db.bankAccount.updateMany({ where: { id: { in: active.map((bank) => bank.id) } }, data: { active: true } });
        await removeTestData(tag);
      }
    });
  }
});
