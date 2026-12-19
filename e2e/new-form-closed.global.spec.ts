import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import { expectFixedBar, expectNoSidewaysScroll, testTag } from "./helpers";

// Closes every registration window in the database, so it runs alone in the
// "global-state" project after desktop and phone have finished
// (playwright.config.ts). Files named *.global.spec.ts run there.

const db = new PrismaClient();

async function closeAllRegistrationWindows() {
  await db.term.updateMany({
    where: { opensAt: { not: null } },
    data: { closesAt: new Date(Date.now() - 1000) },
  });
}

async function setSupportContacts(tag: string) {
  const values = {
    supportEmail: `help-${tag}@example.com`,
    supportPhone: "+251 911 111 111",
    supportTelegram: `help_${tag}`,
  };
  await db.settings.upsert({ where: { id: "global" }, update: values, create: { id: "global", ...values } });
  return { email: values.supportEmail, telegram: values.supportTelegram };
}

test.describe("new student form", () => {
  test("closed state shows message and support contacts", async ({ page }) => {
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
    await expectFixedBar(page);
  });
});
