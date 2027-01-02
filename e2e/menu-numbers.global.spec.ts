import { randomUUID } from "node:crypto";
import type { StaffRole } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import { createTestStaff, createTestTerm, dropdown, openSidebar, pickOption, saveResults, signInAndWait, testTag, testTermLabel } from "./helpers";
import { ago, closeMenu, currentAndNextTerm, endedTerm, expectMenu, menuNumber, putAway, stayOnThisPage, waitingLinks } from "./home-helpers";
import { addReceipt, createRegistration, paymentDb as db, removePaymentData, type TestTerm } from "./payment-helpers";
import { applyFor, decisionButton, declineHere, decisionMessage } from "./scholarship-helpers";

/**
 * Dashboard ticket 03: the numbers in the menu are right at every moment, with nothing else in the lists. Everything
 * is done with real clicks on a page that is never loaded anew: the frame around the pages is then the one that came
 * first, so a number counted there would stay old. Runs alone in the "global-state" project and sets 360px itself.
 */

const SIZES = [["desktop", { width: 1280, height: 800 }], ["360px", { width: 360, height: 740 }]] as const;

let tag: string;
let putBack: () => Promise<void>;
let current: TestTerm;
let next: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  putBack = await putAway();
  ({ current, next } = await currentAndNextTerm(tag));
});

test.afterEach(async () => {
  await removePaymentData(tag);
  await putBack();
});

/** Ticked off on HSU, so they wait nowhere unless asked for. */
async function student(name: string, { place = current, toEnroll = false, ...options }: Parameters<typeof createRegistration>[2] & { place?: TestTerm; toEnroll?: boolean } = {}) {
  const made = await createRegistration(tag, place, { name, choice: "NEXT_COURSE", paymentStatus: "APPROVED", ...options });
  if (!toEnroll) await db.registration.update({ where: { id: made.registration.id }, data: { enrolledOnHsuAt: new Date() } });
  return made.registration;
}
const receiptFrom = async (name: string, options: Parameters<typeof student>[1] = {}) => {
  const registration = await student(name, { paymentStatus: "PENDING_REVIEW", ...options });
  return { registration, receipt: await addReceipt(tag, registration, { createdAt: ago(1) }) };
};
/** By the site itself, and nobody has told them yet. */
const covered = async (name: string, options: Parameters<typeof student>[1] = {}) => {
  const registration = await student(name, { paymentStatus: "COVERED_BY_SCHOLARSHIP", ...options });
  await db.scholarshipGrant.create({ data: { studentId: registration.studentId, registrationId: registration.id, courseId: current.course.id, percent: 100 } });
  return registration;
};

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const inMenu = async (page: Page, name: string) => {
  await (await openSidebar(page)).getByRole("link", { name: new RegExp(`^${name}(,|$)`) }).click();
  await expect(title(page)).toHaveText(name);
};
const reasonIn = async (page: Page, dialog: string, press: string) => {
  const popup = page.getByRole("dialog", { name: dialog });
  await popup.getByRole("textbox", { name: "Reason (only staff see this)" }).fill("A mistake.");
  await popup.getByRole("button", { name: press, exact: true }).click();
  await expect(popup).toHaveCount(0);
};

const ROLES: Record<StaffRole, Parameters<typeof expectMenu>[1]> = {
  TEACHER: { hsuEnrollment: 3 },
  ASSISTANT: { hsuEnrollment: null, paymentReview: 2 },
  ADMIN: { hsuEnrollment: 3, paymentReview: 2, scholarshipReview: 4 },
  SUPER_ADMIN: { hsuEnrollment: 3, paymentReview: 2, scholarshipReview: 4 },
};
for (const role of Object.keys(ROLES) as StaffRole[]) {
  test(`${role}: the same numbers as on Home and on the tabs of the pages`, async ({ page }) => {
    for (const name of ["One", "Two"]) await receiptFrom(name);
    for (const name of ["Applies", "Appliestoo"]) await applyFor(tag, next, name);
    await db.registration.updateMany({ where: { scholarshipApplications: { some: {} }, student: { lastName: tag } }, data: { enrolledOnHsuAt: new Date() } });
    await student("Claims", { paymentStatus: "AWAITING_SCHOLARSHIP", claimsSponsorship: true });
    await covered("Covered");
    for (const place of [current, next, next]) await student(`Waits${randomUUID().slice(0, 4)}`, { place, toEnroll: true });
    // A term that is over, and one that comes after the next one, don't count.
    await student("Past", { place: await endedTerm(tag, current.course), toEnroll: true });

    await signInAndWait(page, await createTestStaff(role));
    for (const [, size] of SIZES) {
      await page.setViewportSize(size);
      await expectMenu(page, ROLES[role]);
    }
    const nav = await openSidebar(page);
    await expect(nav.getByTestId("menu-number")).toHaveCount(Object.values(ROLES[role]).filter(Boolean).length);
    await closeMenu(page);

    const home = async (address: string) => {
      const counts = await waitingLinks(page).and(page.locator(`[href^="${address}"]`)).getByTestId("line-count").allTextContents();
      return counts.reduce((sum, count) => sum + Number(count), 0);
    };
    const { hsuEnrollment, paymentReview, scholarshipReview } = ROLES[role];
    if (hsuEnrollment) expect(await home("/enrollment")).toBe(hsuEnrollment);
    if (scholarshipReview) expect(await home("/scholarships")).toBe(scholarshipReview);
    if (paymentReview) {
      await inMenu(page, "Payment review");
      await expect(page.getByRole("link", { name: `To review ${paymentReview}`, exact: true })).toBeVisible();
    }
    if (scholarshipReview) {
      await inMenu(page, "Scholarship review");
      await expect(page.getByRole("link", { name: "To review 3", exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Covered automatically 1", exact: true })).toBeVisible();
    }
  });
}

for (const [size, viewport] of SIZES) {
  test(`a student registers while staff work: right on whatever is opened next (${size})`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    // For a second page in the directory.
    const ended = await endedTerm(tag, current.course);
    const many = [...Array(51).keys()].map(() => ({ id: randomUUID(), studentId: randomUUID() }));
    await db.student.createMany({ data: many.map(({ studentId }) => ({ id: studentId, firstName: "Many", lastName: tag, source: "NEW_FORM" as const })) });
    await db.registration.createMany({
      data: many.map(({ id, studentId }) => ({ id, studentId, termId: ended.term.id, termCourseId: ended.termCourse.id, choice: "NEXT_COURSE" as const, feeAmount: 1600, amountDue: 1600, result: "PASSED" as const })),
    });

    let waiting = 0;
    const registers = async () => {
      waiting += 1;
      await receiptFrom(`Nr${waiting}`);
    };
    const shows = () => expectMenu(page, { paymentReview: waiting });
    await registers();
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await shows();
    const same = await stayOnThisPage(page);

    await registers();
    await inMenu(page, "Student directory");
    await shows();

    // The next page of a list, and another term: the page stays, only its address changes.
    await registers();
    await page.getByRole("link", { name: "Next", exact: true }).click();
    await expect(page).toHaveURL(/\/students\?page=2$/);
    await shows();
    await registers();
    await inMenu(page, "HSU enrollment");
    await shows();
    await registers();
    await pickOption(dropdown(page, "term"), current.term.id);
    await expect(page).toHaveURL(`/enrollment?term=${current.term.id}`);
    await shows();

    // A link on the page, and the way back above the title.
    await registers();
    await inMenu(page, "Payment review");
    await shows();
    await registers();
    await page.getByTestId("receipt-row").first().getByRole("link").click();
    await expect(title(page)).toHaveText(/^Receipt from /);
    await shows();
    await registers();
    await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").click();
    await expect(page).toHaveURL("/payments");
    await shows();

    // What is open already: its entry in the menu, and its tab.
    await registers();
    await inMenu(page, "Payment review");
    await shows();
    await registers();
    await page.getByRole("link", { name: /^To review \d+$/ }).click();
    await shows();
    await expect(page.getByRole("link", { name: `To review ${waiting}`, exact: true })).toBeVisible();

    await registers();
    await page.goBack();
    await expect(title(page)).toHaveText(/^Receipt from /);
    await shows();
    await registers();
    await page.goForward();
    await expect(page).toHaveURL("/payments");
    await shows();

    // Kept whole by the browser, as after Back from a receipt's file: nothing is built again then.
    await registers();
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await shows();
    expect(await same()).toBe(true);

    // And from a page that was loaded anew.
    await page.goto("/account/password");
    await registers();
    await page.goBack();
    await expect(page).toHaveURL("/payments");
    await shows();
  });

  test(`receipts: right after approving, undoing, declining and putting back, on the same page and the next (${size})`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    for (const name of ["First", "Second", "Third"]) await receiptFrom(name);
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await inMenu(page, "Payment review");
    const same = await stayOnThisPage(page);
    const status = page.getByTestId("receipt-status");
    await page.getByTestId("receipt-row").first().getByRole("link").click();
    await expect(status).toHaveText("To review"); // the phone's menu closes when a page comes
    await expectMenu(page, { paymentReview: 3 });

    await button(page, "Approve").click();
    await expect(status).toHaveText("Approved");
    await expectMenu(page, { paymentReview: 2 });
    await page.getByTestId("receipt-page").getByRole("button", { name: "Undo approval", exact: true }).first().click();
    await reasonIn(page, "Undo this approval?", "Undo approval");
    await expect(status).toHaveText("To review");
    await expectMenu(page, { paymentReview: 3 });

    const decline = async (press: "Decline" | "Decline & next") => {
      await button(page, press).click();
      const popup = page.getByRole("dialog", { name: "Decline this receipt?" });
      await popup.getByRole("radio").first().check();
      await popup.getByRole("button", { name: press, exact: true }).click();
      await expect(popup).toHaveCount(0);
    };
    await decline("Decline");
    await expect(status).toHaveText("Declined");
    await expectMenu(page, { paymentReview: 2 });
    await button(page, "Back to review").click();
    await expect(status).toHaveText("To review");
    await expectMenu(page, { paymentReview: 3 });

    // On to the next one, and after the last one to the list.
    await button(page, "Approve & next").click();
    await expect(page.getByTestId("form-success")).toHaveText("Receipt approved. This is the next one.");
    await expectMenu(page, { paymentReview: 2 });
    await decline("Decline & next");
    await expect(page.getByTestId("form-success")).toHaveText("Receipt declined. This is the next one.");
    await expectMenu(page, { paymentReview: 1 });
    await button(page, "Approve & next").click();
    await expect(page.getByTestId("form-success")).toHaveText("All receipts are reviewed.");
    await expectMenu(page, { paymentReview: null });
    expect(await same()).toBe(true);
  });

  test(`enrolling: right after ticking off and taking it back, in the list and on the student's page (${size})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const abebe = await student("Abebe", { toEnroll: true });
    await student("Bekele", { toEnroll: true });
    await student("Chaltu", { place: next, toEnroll: true });
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await inMenu(page, "HSU enrollment");
    const same = await stayOnThisPage(page);
    await pickOption(dropdown(page, "term"), current.term.id);
    await expectMenu(page, { hsuEnrollment: 3 }); // the picked term has 2

    for (const name of ["Abebe", "Bekele"]) await page.getByRole("checkbox", { name: new RegExp(name) }).check();
    await button(page, "Mark as enrolled (2)").click();
    await expect(page.getByTestId("enrollment-name")).toHaveCount(0);
    await expectMenu(page, { hsuEnrollment: 1 });
    await page.getByRole("navigation", { name: "HSU enrollment" }).getByRole("link", { name: /^Enrolled/ }).click();
    await page.getByRole("checkbox", { name: /Abebe/ }).check();
    await button(page, "Mark as not enrolled (1)").click();
    await expect(page.getByTestId("enrollment-name")).toHaveCount(1);
    await expectMenu(page, { hsuEnrollment: 2 });

    await page.getByRole("navigation", { name: "HSU enrollment" }).getByRole("link", { name: /^Not enrolled/ }).click();
    await page.getByRole("link", { name: `Abebe ${tag}` }).click();
    await expect(page).toHaveURL(new RegExp(`/students/${abebe.studentId}`));
    const line = page.getByTestId("history-enrollment");
    await line.getByRole("button", { name: /^Mark as enrolled/ }).click();
    await expect(line).toContainText("Marked by ");
    await expectMenu(page, { hsuEnrollment: 1 });
    await line.getByRole("button", { name: /^Mark as not enrolled/ }).click();
    await expect(line).toContainText("Not enrolled");
    await expectMenu(page, { hsuEnrollment: 2 });
    // A result: the course is over for them, so there is nobody to enroll any more.
    await pickOption(dropdown(page.getByTestId("history-row"), "result"), "PASSED");
    await saveResults(page);
    await expect(page.getByTestId("save-results-form").getByTestId("form-success")).toHaveText("1 result saved.");
    await expectMenu(page, { hsuEnrollment: 1 });
    expect(await same()).toBe(true);
  });

  test(`scholarships: right after deciding, undoing, giving, answering a claim and telling (${size})`, async ({ page, context }) => {
    test.setTimeout(90_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize(viewport);
    await applyFor(tag, current, "Applies", { appliedAt: ago(9) });
    const claims = async (name: string, paid: boolean) => {
      const registration = await student(name, { paymentStatus: paid ? "PENDING_REVIEW" : "AWAITING_SCHOLARSHIP", claimsSponsorship: true });
      if (paid) await addReceipt(tag, registration);
    };
    await claims("Checked", true);
    await claims("Given", true);
    await claims("Asked", false);
    await covered("Covered");
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await expectMenu(page, { scholarshipReview: 5, paymentReview: 2 });
    const same = await stayOnThisPage(page);
    const list = page.getByTestId("scholarship-row");
    const openRow = async (name: string) => {
      await inMenu(page, "Scholarship review");
      await list.filter({ hasText: `${name} ${tag}` }).getByRole("link").first().click();
    };

    await openRow("Applies");
    await declineHere(page);
    await expectMenu(page, { scholarshipReview: 4 });
    await decisionButton(page, "Back to review").click();
    await expect(decisionMessage(page)).toContainText("The application waits for review again.");
    await expectMenu(page, { scholarshipReview: 5 });
    await decisionButton(page, "Approve").click();
    await expect(decisionMessage(page)).toContainText("Application approved.");
    await expectMenu(page, { scholarshipReview: 4 });
    await button(page, /^Undo the scholarship for /).click();
    await reasonIn(page, "Undo this scholarship?", "Undo");
    await expectMenu(page, { scholarshipReview: 5, paymentReview: 2 });

    const claim = page.getByTestId("scholarship-claim-flag");
    await openRow("Checked");
    await claim.getByRole("button", { name: "Mark as checked" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Mark as checked" }).click();
    await expect(claim).toHaveCount(0);
    await expectMenu(page, { scholarshipReview: 4, paymentReview: 2 });

    // The money goes back: their receipt isn't to review any more either.
    await openRow("Given");
    await claim.getByRole("button", { name: "Give scholarship" }).click();
    const give = page.getByRole("dialog", { name: "Give a scholarship" });
    await give.getByLabel("Note").fill("From the college.");
    await give.getByRole("button", { name: "Give scholarship" }).click();
    await expect(claim).toHaveCount(0);
    await expectMenu(page, { scholarshipReview: 3, paymentReview: 1 });

    await openRow("Asked");
    await claim.getByRole("button", { name: "Send payment link" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Send payment link" }).click();
    await expect(page).toHaveURL(/\?message=/);
    await expectMenu(page, { scholarshipReview: 2, paymentReview: 1 });

    await inMenu(page, "Scholarship review");
    await page.getByRole("link", { name: /^Covered automatically/ }).click();
    await page.getByRole("link", { name: `Open message: Covered ${tag}`, exact: true }).click();
    await expectMenu(page, { scholarshipReview: 2 });
    await button(page, "Copy message").click();
    await expect(page.getByRole("link", { name: "Covered automatically 0", exact: true })).toBeVisible();
    await expectMenu(page, { scholarshipReview: 1, paymentReview: 1 });
    expect(await same()).toBe(true);
  });

  test(`a cancelled registration, and one that moves to a later term (${size})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const later = await createTestTerm(testTermLabel(tag, "Spring", 3), [current.course.id]);
    await student("Moves", { toEnroll: true });
    await covered("Cancels", { toEnroll: true });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await expectMenu(page, { scholarshipReview: 1, hsuEnrollment: 2 });
    const same = await stayOnThisPage(page);
    const openStudent = async (name: string) => {
      await inMenu(page, "HSU enrollment");
      await pickOption(dropdown(page, "term"), current.term.id);
      await page.getByRole("link", { name: `${name} ${tag}` }).click();
      await expect(title(page)).toHaveText(`${name} ${tag}`);
    };

    await openStudent("Moves");
    await button(page, /^Change course or term/).click();
    const change = page.getByRole("dialog", { name: "Change course or term" });
    await pickOption(dropdown(change, "termId"), later.id);
    await change.getByRole("button", { name: "Save change" }).click();
    await expect(page.getByTestId("history-message")).toContainText("Changed to ");
    await expectMenu(page, { scholarshipReview: 1, hsuEnrollment: 1 });

    await openStudent("Cancels");
    await button(page, /^Cancel registration/).first().click();
    await reasonIn(page, "Cancel this registration?", "Cancel registration");
    await expect(page).toHaveURL(/\?cancelled=/);
    await expectMenu(page, { scholarshipReview: null, hsuEnrollment: null });
    expect(await same()).toBe(true);
  });
}

test("counting really fails, and is really slow: the pages open and work, and the number comes back", async ({ page }) => {
  await receiptFrom("Waits");
  await signInAndWait(page, await createTestStaff("ASSISTANT"));
  await expectMenu(page, { paymentReview: 1 });
  // Needed for the number, and not for "Change password" or for signing in.
  await db.$executeRawUnsafe(`alter table "PaymentSubmission" rename to "PaymentSubmission_away"`);
  try {
    const failed = page.waitForResponse((response) => response.url().endsWith("/api/menu-numbers"));
    await page.getByRole("button", { name: /^Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Change password" }).click();
    await expect(page).toHaveURL("/account/password");
    expect((await failed).status()).toBe(503);
    expect(await (await failed).text()).toBe("");
    await expectMenu(page, { paymentReview: null });
    await expect(title(page)).toHaveText("Change password");
  } finally {
    await db.$executeRawUnsafe(`alter table "PaymentSubmission_away" rename to "PaymentSubmission"`);
  }
  await inMenu(page, "Student directory");
  await expectMenu(page, { paymentReview: 1 });

  // The receipt is reviewed, and then the table is held: every count of it waits until the end of this.
  await db.paymentSubmission.updateMany({ where: { status: "PENDING" }, data: { status: "DECLINED" } });
  await db.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`lock table "PaymentSubmission" in access exclusive mode`);
      await page.getByRole("button", { name: /^Account menu/ }).click();
      await page.getByRole("menuitem", { name: "Change password" }).click();
      await expect(page).toHaveURL("/account/password", { timeout: 2000 });
      await page.getByLabel("Current password").fill("Typed meanwhile");
      await page.waitForTimeout(500);
      await expect(menuNumber(page, "paymentReview").first()).toHaveText("1"); // the one from before, while the new one is on its way
    },
    { timeout: 10_000 },
  );
  await expectMenu(page, { paymentReview: null });
  await expect(page.getByLabel("Current password")).toHaveValue("Typed meanwhile");
});
