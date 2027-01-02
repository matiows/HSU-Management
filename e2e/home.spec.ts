import type { StaffRole } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import { createTestStaff, expectNoSidewaysScroll, expectNothingCut, expectTapArea, LONG_PAGE, signInAndWait, testTag } from "./helpers";
import { registeredLinks, waitingLinks } from "./home-helpers";
import { addDeclinedReceipt, addReceipt, createRegistration, createTermAndCourse, paymentDb as db, removePaymentData } from "./payment-helpers";
import { applyFor } from "./scholarship-helpers";

/**
 * Dashboard ticket 01: Home shows what waits. Other tests make students, receipts and accounts at the same
 * moment, so this checks that a line is there and where it leads; the numbers themselves are in
 * home.global.spec.ts and tests/db/home.test.ts.
 */

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await db.staffUser.deleteMany({ where: { name: { contains: tag } } });
  await removePaymentData(tag);
});

/** At least one of each, except "still to enroll": which terms count for it depends on the other tests. */
async function somethingWaits() {
  const place = await createTermAndCourse(tag);
  const { id: adminId } = await createTestStaff("ADMIN");
  await addReceipt(tag, (await createRegistration(tag, place, { name: "Payer" })).registration);
  await applyFor(tag, place);
  const { registration } = await createRegistration(tag, place, { name: "Covered", choice: "NEXT_COURSE", paymentStatus: "COVERED_BY_SCHOLARSHIP" });
  await db.scholarshipGrant.create({
    data: { studentId: registration.studentId, registrationId: registration.id, courseId: place.course.id, percent: 100 },
  });
  await addDeclinedReceipt(tag, (await createRegistration(tag, place, { name: "Declined" })).registration, adminId);
  await db.staffUser.create({
    data: { name: `New ${tag}`, email: `new-${tag.toLowerCase()}@test.local`, role: "TEACHER", mustChangePassword: true },
  });
}

const LINES = {
  receipts: { says: /^\d+ receipts? to review, oldest waiting /, href: "/payments", title: "Payment review", list: "To review" },
  toDecide: { says: /^\d+ scholarships? to decide, oldest waiting /, href: "/scholarships", title: "Scholarship review", list: "To review" },
  notTold: {
    says: /^\d+ students? not told yet about their scholarship, oldest waiting /,
    href: "/scholarships/covered",
    title: "Scholarship review",
    list: "Covered automatically",
  },
  notPaid: { says: /^\d+ students? (hasn't|haven't) paid yet, oldest waiting /, href: "/payments/not-paid", title: "Payment review", list: "Not paid" },
  passwords: { says: /^\d+ staff members? still (has|have) a temporary password$/, href: "/staff-accounts", title: "Staff accounts", list: null },
};
type Line = keyof typeof LINES;

const SEES: Record<StaffRole, Line[]> = {
  TEACHER: [],
  ASSISTANT: ["receipts", "notPaid"],
  ADMIN: ["receipts", "toDecide", "notTold", "notPaid"],
  SUPER_ADMIN: ["receipts", "toDecide", "notTold", "notPaid", "passwords"],
};

const line = (page: Page, name: Line) => waitingLinks(page).and(page.getByRole("link", { name: LINES[name].says }));

for (const role of ["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const) {
  test(`${role} sees their own lines in order, and each opens its list`, async ({ page }) => {
    await somethingWaits();
    const staff = await createTestStaff(role);
    await signInAndWait(page, staff);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome, Tester");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Registered", "Waiting"]);

    for (const name of Object.keys(LINES) as Line[]) await expect(line(page, name), name).toHaveCount(SEES[role].includes(name) ? 1 : 0);
    const order = await waitingLinks(page).evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
    expect(order.filter((href) => !href.startsWith("/enrollment"))).toEqual(SEES[role].map((name) => LINES[name].href));
    await expectTapArea(registeredLinks(page));
    if (order.length > 0) await expectTapArea(waitingLinks(page));
    await expectNoSidewaysScroll(page);
    await expectNothingCut(page.getByRole("main"));

    for (const name of SEES[role]) {
      const { href, title, list } = LINES[name];
      await line(page, name).click();
      await expect(page).toHaveURL(href, LONG_PAGE);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      if (list) await expect(page.getByRole("navigation", { name: title }).locator('[aria-current="page"]')).toContainText(list);
      await page.goBack();
      await expect(page).toHaveURL("/home");
    }
  });
}

test("the terms: how many are registered, and a click opens the directory with that term", async ({ page }) => {
  await createTermAndCourse(tag); // far in the future, so there is a next term at least
  await signInAndWait(page, await createTestStaff("TEACHER"));
  const terms = registeredLinks(page);
  expect([1, 2]).toContain(await terms.count());
  const last = terms.last();
  await expect(last).toHaveAccessibleName(/^\d+ registered in \w+ \d+, (ends|ended|starts) \d{1,2} \w+$/);
  const href = (await last.getAttribute("href"))!;
  expect(href).toMatch(/^\/students\?termId=\w+$/);
  await last.click();
  await expect(page).toHaveURL(href);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Student directory");
});

test("the list of sections and the numbers about staff accounts are gone", async ({ page }) => {
  await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Registered" })).toBeVisible();
  for (const text of ["Your sections", "Manage", "Deactivated", "Coming soon", "CSV import", "Terms and courses"]) {
    await expect(main).not.toContainText(text);
  }
});
