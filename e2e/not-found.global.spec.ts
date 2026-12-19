import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import { createTestStaff, expectContactsOnceAtBottom, expectFixedBar, expectNoSidewaysScroll, signInAndWait } from "./helpers";

// Changes the shared support contacts for a moment, so it runs alone in the
// "global-state" project (see new-form-closed.global.spec.ts).

const db = new PrismaClient();

const CONTACTS = {
  supportEmail: "help-not-found@example.com",
  supportPhone: "+251 911 222 333",
  supportTelegram: "help_not_found",
};
const NO_CONTACTS = { supportEmail: null, supportPhone: null, supportTelegram: null };

const SIZES = [
  { width: 360, height: 740 },
  { width: 1280, height: 800 },
];

async function setContacts(values: typeof CONTACTS | typeof NO_CONTACTS) {
  await db.settings.upsert({ where: { id: "global" }, update: values, create: { id: "global", ...values } });
}

async function expectNotFoundPage(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response!.status(), path).toBe(404);
  const wordmark = page.getByTestId("wordmark");
  await expect(wordmark).toHaveCount(1);
  await expect(wordmark).toContainText("St. Philip College");
  await expect(wordmark).toContainText("Holy Sophia University");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ገጹ አልተገኘም።");
  const main = page.getByRole("main");
  for (const text of [
    "Page not found.",
    "የተሰጠዎትን አገናኝ ያረጋግጡ፣ ወይም ከታች ያሉትን መገኛዎች ይጠቀሙ።",
    "Check the link you were given, or use the contacts below.",
  ]) {
    await expect(main.getByText(text, { exact: true })).toBeVisible();
  }
  const font = await main.evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font).toMatch(/Noto.Sans.Ethiopic/i);
  await expectNoSidewaysScroll(page);
  await expectFixedBar(page);
}

async function expectContacts(page: Page) {
  await expectContactsOnceAtBottom(page);
  const contacts = page.getByTestId("support-contacts");
  await expect(contacts).toContainText("Need help?");
  await expect(contacts.getByRole("link", { name: CONTACTS.supportEmail })).toBeVisible();
  await expect(contacts.getByRole("link", { name: CONTACTS.supportPhone })).toBeVisible();
  await expect(contacts.getByRole("link", { name: `@${CONTACTS.supportTelegram}` })).toBeVisible();
}

test.describe("wrong address", () => {
  test.describe.configure({ mode: "serial" });

  let before: typeof CONTACTS | typeof NO_CONTACTS = NO_CONTACTS;
  test.beforeAll(async () => {
    const row = await db.settings.findUnique({
      where: { id: "global" },
      select: { supportEmail: true, supportPhone: true, supportTelegram: true },
    });
    if (row) before = row as typeof before;
  });
  test.afterAll(() => setContacts(before));

  for (const viewport of SIZES) {
    test.describe(`${viewport.width}px`, () => {
      test.use({ viewport });

      test("student, unknown and staff addresses show the branded page", async ({ page }) => {
        await setContacts(CONTACTS);
        for (const path of ["/register/nope", "/nope", "/terms-courses/nope"]) {
          await expectNotFoundPage(page, path);
          await expect(page).toHaveTitle("ገጹ አልተገኘም። Page not found.");
          await expectContacts(page);
        }
      });

      test("signed-in staff see it too, also for a record that doesn't exist", async ({ page }) => {
        await setContacts(CONTACTS);
        await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
        for (const path of ["/studentz", "/terms-courses/terms/nope", "/staff-accounts/nope"]) {
          await expectNotFoundPage(page, path);
          await expectContacts(page);
        }
      });

      test("without contacts there is no empty box", async ({ page }) => {
        await setContacts(NO_CONTACTS);
        await expectNotFoundPage(page, "/nope");
        await expect(page.getByTestId("support-contacts")).toHaveCount(0);
        await expect(page.getByText("Need help?")).toHaveCount(0);
      });
    });
  }
});
