import { expect, test, type Page } from "@playwright/test";
import { addPastRegistration, ensureSupportContacts, findAndPick, useOwnNetwork } from "./existing-helpers";
import {
  CHECK_WIDTHS,
  createTestCourses,
  createTestStaff,
  createTestTerm,
  expectMessageType,
  expectNoSidewaysScroll,
  expectNothingCut,
  expectTapArea,
  pickOption,
  testTag,
  testTermLabel,
} from "./helpers";
import { addReceipt, createRegistration, createTermAndCourse, paymentDb as db, removePaymentData, type TestTerm } from "./payment-helpers";
import { signInAs } from "./scholarship-helpers";

/**
 * Slice 8 ticket 04, what staff see: the tab "Covered automatically" and the warning on a receipt of a
 * student with a scholarship. The count and the order over pages need the list alone:
 * `covered-automatically.global.spec.ts`; what the student sees: `existing-form-scholarship.spec.ts`.
 */

const PATH = "/scholarships/covered";
const WARNING = "This student has a scholarship. Ask an Admin before approving.";
const HOUR = 60 * 60 * 1000;

let tag: string;
let place: TestTerm;
let adminId: string;

test.beforeEach(async () => {
  tag = testTag();
  place = await createTermAndCourse(tag);
  adminId = (await createTestStaff("ADMIN", { name: "Hana Test" })).id;
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

type Options = Parameters<typeof createRegistration>[2];
const grant = (studentId: string, more: Partial<Parameters<typeof db.scholarshipGrant.create>[0]["data"]> = {}) =>
  db.scholarshipGrant.create({ data: { studentId, courseId: place.course.id, percent: 100, ...more } as never });

/** Covered by the site itself, `hours` ago. */
async function covered(name: string, hours: number, options: Options = {}) {
  const made = await createRegistration(tag, place, { name, choice: "NEXT_COURSE", claimsSponsorship: false, paymentStatus: "COVERED_BY_SCHOLARSHIP", ...options });
  await db.registration.update({ where: { id: made.registration.id }, data: { amountDue: 0, scholarshipPercent: 100 } });
  const first = await grant(made.student.id, { grantedById: adminId, note: "Kept from before.", createdAt: new Date("2026-10-05T09:00:00Z") });
  await grant(made.student.id, { registrationId: made.registration.id, carriedFromId: first.id, createdAt: new Date(Date.now() - hours * HOUR) });
  return made;
}
const told = (registrationId: string) => db.studentMessage.create({ data: { registrationId, staffUserId: adminId, kind: "scholarshipCovers" } });

const nav = (page: Page) => page.getByRole("navigation", { name: "Scholarship review" });
const rows = (page: Page) => page.getByTestId("covered-row").filter({ hasText: tag });
const row = (page: Page, name: string) => rows(page).filter({ hasText: `${name} ${tag}` });
const names = (page: Page) => rows(page).getByTestId("covered-name");
const box = (page: Page) => page.getByTestId("student-message-box");
const today = (style: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...style, timeZone: "Africa/Addis_Ababa" }).format(new Date());

test.describe("the tab “Covered automatically”", () => {
  test("who wasn't told yet first, then the newest; not a course an Admin covered", async ({ page, isMobile }) => {
    await covered("Second", 30);
    await told((await covered("Fourth", 3)).registration.id);
    await covered("First", 5);
    await told((await covered("Third", 1)).registration.id);
    const byAdmin = await createRegistration(tag, place, { name: "Given", paymentStatus: "COVERED_BY_SCHOLARSHIP" });
    await grant(byAdmin.student.id, { registrationId: byAdmin.registration.id, grantedById: adminId });

    await signInAs(page);
    await page.goto("/scholarships");
    await expect(nav(page).getByRole("link")).toHaveText([/^To review \d+$/, /^Covered automatically \d+$/, "Reviewed"]);
    await nav(page).getByRole("link", { name: /^Covered automatically/ }).click();
    await expect(page).toHaveURL(PATH);
    await expect(nav(page).getByRole("link", { name: /^Covered automatically/ })).toHaveAttribute("aria-current", "page");
    await expect(names(page)).toHaveText([`First ${tag}`, `Second ${tag}`, `Third ${tag}`, `Fourth ${tag}`]);
    await expect(rows(page).getByTestId("covered-told")).toHaveText([
      "Not told yet",
      "Not told yet",
      `Message: ${today({ day: "numeric", month: "short" })} by Hana Test`,
      `Message: ${today({ day: "numeric", month: "short" })} by Hana Test`,
    ]);
    await expect(row(page, "First")).toContainText(place.course.nameEn);
    await expect(row(page, "First")).toContainText(place.term.label);
    await expect(row(page, "First").getByTestId("covered-when")).toHaveText(/^Covered \d+ \w+ \d{4}$/);
    await expect(page.getByRole("main")).not.toContainText("Kept from before.");
    if (isMobile) await expectTapArea(rows(page).getByRole("link", { name: /Open message/ }));

    await row(page, "First").getByRole("link", { name: `First ${tag}`, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: `First ${tag}` })).toBeVisible();
    await expect(page.getByTestId("scholarship-covered")).toContainText("by the site");
  });

  test("message 4 one after another: an open row keeps its place while it is sent, then the next one", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const one = await covered("One", 1);
    await covered("Two", 2);
    await told((await covered("Told", 3)).registration.id);
    const admin = await signInAs(page, "SUPER_ADMIN");
    await page.goto(PATH);
    await row(page, "One").getByRole("link", { name: /Open message/ }).click();
    await expect(row(page, "One").getByTestId("student-message-box")).toBeInViewport();
    const message = box(page).getByRole("textbox", { name: "Message" });
    await expect(message).toHaveValue(`ሰላም One ${tag}፣ የ${place.course.nameAm} (${place.term.label}) ክፍያዎ በስኮላርሺፕዎ ተሸፍኗል። ለዚህ ኮርስ ምንም መክፈል አይጠበቅብዎትም።`);
    await box(page).getByRole("button", { name: "English" }).click();
    await expect(message).toHaveValue(
      `Hello One ${tag}, your scholarship covers ${place.course.nameEn} (${place.term.label}). You don't have to pay anything for this course.`,
    );
    await box(page).getByRole("button", { name: "Copy message" }).click();
    const by = `Message: ${today({ day: "numeric", month: "short" })} by ${admin.name}`;
    await expect(row(page, "One").getByTestId("covered-told")).toHaveText(by);
    await expect(row(page, "One").getByTestId("message-told")).toHaveText(by);
    // Still the first one: the message under the reader's finger doesn't jump away.
    await expect(names(page)).toHaveText([`One ${tag}`, `Two ${tag}`, `Told ${tag}`]);
    await expectNoSidewaysScroll(page);
    expect(await db.studentMessage.findMany({ where: { registrationId: one.registration.id } })).toMatchObject([{ kind: "scholarshipCovers", staffUserId: admin.id }]);

    await row(page, "Two").getByRole("link", { name: /Open message/ }).click();
    await expect(row(page, "Two").getByTestId("student-message-box")).toBeInViewport();
    await expect(box(page)).toHaveCount(1);
    await expect(names(page)).toHaveText([`Two ${tag}`, `One ${tag}`, `Told ${tag}`]);
    // One that was told already opens where it stands, for whoever wants to send it again.
    await row(page, "Told").getByRole("link", { name: /Open message/ }).click();
    await expect(row(page, "Told").getByTestId("student-message-box")).toBeInViewport();
    await expect(names(page)).toHaveText([`Two ${tag}`, `One ${tag}`, `Told ${tag}`]);
    await row(page, "Told").getByRole("link", { name: /Close message/ }).click();
    await expect(box(page)).toHaveCount(0);
    await expect(page).toHaveURL(PATH);
  });

  test("from the form to the tab, and gone once the student cancels", async ({ page, browser, isMobile }) => {
    const [courseA, courseB] = await createTestCourses([
      { tag: `${tag}A`, nameEn: `Course A ${tag}` },
      { tag: `${tag}B`, nameEn: `Course B ${tag}` },
    ]);
    const student = await db.student.create({ data: { firstName: `Existing${tag}`, lastName: tag, source: "CSV_IMPORT", status: "NOT_ACTIVE" } });
    const past = await addPastRegistration(tag, student.id, courseA.id, "PASSED");
    await db.registration.update({ where: { id: past.id }, data: { paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0 } });
    await grant(student.id, { courseId: courseA.id, registrationId: past.id, grantedById: adminId });
    const opensAt = new Date(Date.now() - 60_000);
    const term = await createTestTerm(testTermLabel(tag), [courseB.id], { opensAt });
    await createTestTerm(testTermLabel(tag), [courseB.id], { opensAt }); // with only one there is nothing to pick
    await ensureSupportContacts();

    const theirs = await browser.newPage({ baseURL: "http://127.0.0.1:3210", viewport: isMobile ? { width: 360, height: 740 } : undefined });
    await useOwnNetwork(theirs, tag);
    await theirs.goto("/register/existing?lang=en");
    await findAndPick(theirs, `existing${tag}`);
    await theirs.getByTestId("feedback-skip").click();
    await pickOption(theirs.getByTestId("term-picker"), term.id);
    await theirs.getByTestId("has-scholarship-checkbox").click();
    await theirs.getByTestId("has-scholarship-confirm-yes").click();
    await theirs.getByTestId("submit-existing-form").click();
    await expect(theirs.getByTestId("thanks-status-line")).toHaveText(["We'll check your scholarship."], { timeout: 15_000 });

    await signInAs(page);
    await page.goto(PATH);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText(courseB.nameEn);
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("scholarship-claim-list")).toHaveCount(0);
    await expect(page.getByTestId("history-payment").first()).toContainText("Covered by scholarship");
    // By its own line: the popup of "Undo" on the first course names this one too.
    const cover = page.getByTestId("scholarship-covered").filter({ has: page.getByText(`${courseB.nameEn} · ${term.label}`, { exact: true }) });
    await expect(cover).toContainText("by the site");
    await expect(cover.getByTestId("scholarship-told")).toHaveText("Not told yet");
    await expect(page.getByTestId("change-history")).toContainText("The student ticked “I already have a scholarship”, and has one");

    await theirs.getByTestId("cancel-registration").click();
    await theirs.getByTestId("confirm-cancel").click();
    await expect(theirs.getByTestId("thanks-cancelled")).toBeVisible({ timeout: 15_000 });
    await theirs.close();
    await page.goto(PATH);
    await expect(rows(page)).toHaveCount(0);
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("scholarship-waiting")).toHaveText(`Will cover ${courseB.nameEn} when they register.`);
    await expect(page.getByTestId("scholarship-covered")).toHaveCount(1);
  });

  test("only for Admins and Super Admins", async ({ page }) => {
    await covered("Hidden", 1);
    await signInAs(page, "ASSISTANT");
    await page.goto(PATH);
    await expect(page.getByRole("main")).not.toContainText("Hidden");
    await expect(page.getByTestId("covered-row")).toHaveCount(0);
    await expect(nav(page)).toHaveCount(0);
  });

  test("long names and an open message fit at every width", async ({ page, isMobile }) => {
    test.skip(isMobile, "goes through the widths itself");
    const long = await covered("Woldegebrielkidanemariam-Tesfamichael Abebe", 1);
    await told((await covered("Told", 3)).registration.id);
    await db.course.update({ where: { id: place.course.id }, data: { nameEn: `The history and the teaching of the church, part two, with an introduction ${tag}` } });
    await signInAs(page);
    await page.goto(`${PATH}?message=${long.registration.id}`);
    await expect(box(page)).toBeVisible();
    for (const width of CHECK_WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await expectNoSidewaysScroll(page);
      await expectNothingCut(row(page, "Told"));
      await expectNothingCut(page.getByRole("list", { name: "Covered automatically" }));
      await expectNothingCut(nav(page));
    }
  });
});

test.describe("a receipt of a student with a scholarship", () => {
  /** Has a scholarship that covered an earlier course, and sent a receipt for this one. */
  async function paid(name: string) {
    const made = await createRegistration(tag, place, { name, choice: "NEXT_COURSE" });
    const [earlier] = await createTestCourses([{ tag: `${tag}A`, nameEn: `Earlier ${tag}` }]);
    const past = await addPastRegistration(tag, made.student.id, earlier.id, "PASSED");
    await db.registration.update({ where: { id: past.id }, data: { paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0 } });
    const running = await grant(made.student.id, {
      courseId: earlier.id,
      registrationId: past.id,
      grantedById: adminId,
      note: "Kept from before.",
      createdAt: new Date("2026-10-05T09:00:00Z"),
    });
    return { ...made, running, receipt: await addReceipt(tag, made.registration) };
  }
  const onReceipt = (page: Page) => page.getByTestId("receipt-needs-admin");
  const onStudent = (page: Page) => page.getByTestId("history-receipt-needs-admin");

  test("an Assistant is told to ask an Admin, and may approve all the same", async ({ page }) => {
    const { student, receipt, studentName } = await paid("Payer");
    await signInAs(page, "ASSISTANT");
    await page.goto(`/students/${student.id}`);
    await expect(onStudent(page)).toHaveText(WARNING);
    await page.getByTestId("course-history").getByRole("link", { name: "Open receipt" }).click();
    await expect(page.getByRole("heading", { level: 1, name: `Receipt from ${studentName}` })).toBeVisible();
    await expect(onReceipt(page)).toHaveText(WARNING);
    await expectMessageType(onReceipt(page), "warning");
    await expect(onReceipt(page).getByRole("link")).toHaveCount(0);
    expect(await page.content()).not.toContain("Kept from before.");
    await expectNoSidewaysScroll(page);

    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByTestId("receipt-message")).toHaveText("Receipt approved.");
    await expect(page.getByTestId("receipt-status")).toHaveText("Approved");
    await expect(onReceipt(page)).toHaveCount(0);
    expect((await db.paymentSubmission.findUniqueOrThrow({ where: { id: receipt.id } })).status).toBe("APPROVED");
    await page.goto(`/students/${student.id}`);
    await expect(onStudent(page)).toHaveCount(0);
  });

  test("an Admin goes from the receipt to the scholarship, covers the course, and the warning is gone everywhere", async ({ page }) => {
    const { student, receipt } = await paid("Holder");
    await signInAs(page);
    await page.goto(`/payments/receipts/${receipt.id}`);
    await expect(onReceipt(page)).toContainText(WARNING);
    await onReceipt(page).getByRole("link", { name: "Open the student's scholarship" }).click();
    await expect(page).toHaveURL(`/students/${student.id}#scholarship`);
    await expect(page.locator("#scholarship")).toBeInViewport();
    await expect(onStudent(page)).toHaveText(WARNING);
    await page.locator("#scholarship").getByRole("button", { name: "Cover with their scholarship" }).click();
    const popup = page.getByRole("dialog", { name: "Cover with their scholarship" });
    await popup.getByLabel("Note").fill("Money given back.");
    await popup.getByRole("button", { name: "Cover this course" }).click();
    await expect(page.getByTestId("scholarship-message")).toContainText(`The scholarship covers ${place.course.nameEn}.`);
    await expect(onStudent(page)).toHaveCount(0);
    await page.goto(`/payments/receipts/${receipt.id}`);
    await expect(page.getByTestId("covered-receipt")).toBeVisible();
    await expect(onReceipt(page)).toHaveCount(0);
  });

  test("not once the scholarship ended, and not without one", async ({ page }) => {
    const ended = await paid("Ended");
    await db.scholarshipGrant.update({ where: { id: ended.running.id }, data: { status: "REVOKED", revokedAt: new Date(), revokedById: adminId } });
    const none = await createRegistration(tag, place, { name: "None", choice: "NEXT_COURSE" });
    const receipt = await addReceipt(tag, none.registration);
    await signInAs(page);
    for (const [studentId, receiptId] of [[ended.student.id, ended.receipt.id], [none.student.id, receipt.id]]) {
      await page.goto(`/payments/receipts/${receiptId}`);
      await expect(page.getByTestId("receipt-details")).toBeVisible();
      await expect(onReceipt(page)).toHaveCount(0);
      await page.goto(`/students/${studentId}`);
      await expect(page.getByTestId("course-history")).toBeVisible();
      await expect(onStudent(page)).toHaveCount(0);
    }
  });
});
