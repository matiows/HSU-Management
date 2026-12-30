import { expect, test, type Page } from "@playwright/test";
import { addPastRegistration, ensureSupportContacts, findAndPick, useOwnNetwork } from "./existing-helpers";
import {
  createTestCourses,
  createTestStaff,
  createTestTerm,
  dropdown,
  expectBeside,
  expectFieldError,
  expectMessageType,
  expectNoSidewaysScroll,
  expectNothingCut,
  expectPicked,
  expectTapArea,
  pickOption,
  signInAndWait,
  testTag,
  testTermLabel,
  type TestStaff,
} from "./helpers";
import {
  addDeclinedReceipt,
  createRegistration,
  createTermAndCourse,
  paymentDb as db,
  removePaymentData,
  type TestTerm,
} from "./payment-helpers";
import { applyFor, applyWithReceiptFor, approveElsewhere, decisionButton, decisionMessage, signInAs } from "./scholarship-helpers";

/** Slice 8 ticket 05: an Admin undoes a scholarship for a course, on the student's page and on the application's page, or ends it. */

const REASON = "Zebra-Quilt: wrong student.\nMixed up two names.";
const END_POPUP = "Courses already covered stay covered. Later courses are not.";
const GOES = "The scholarship goes too, as if it was never given.";
const NOTE = "Had one before this site.";

let tag: string;
let place: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  place = await createTermAndCourse(tag);
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const section = (page: Page) => page.locator("#scholarship");
const standing = (page: Page) => section(page).getByTestId("scholarship-standing");
const covered = (page: Page, course = "") => section(page).getByTestId("scholarship-covered").filter({ hasText: course });
const result = (page: Page) => section(page).getByTestId("scholarship-message");
const claimBox = (page: Page) => page.getByTestId("scholarship-claim-flag");
const payment = (page: Page) => page.getByTestId("history-payment");
const entries = (page: Page) => page.getByTestId("change-history-entry");
const undoButton = (page: Page, course = place.course.nameEn) => page.getByRole("button", { name: `Undo the scholarship for ${course}`, exact: true });
const popup = (page: Page) => page.getByRole("dialog", { name: "Undo this scholarship?" });
const cantPopup = (page: Page) => page.getByRole("dialog", { name: "This scholarship can't be undone yet" });
const endButton = (page: Page) => section(page).getByRole("button", { name: "End scholarship", exact: true });
const endPopup = (page: Page) => page.getByRole("dialog", { name: "End this scholarship?" });
const reasonBox = (dialog: ReturnType<typeof popup>) => dialog.getByRole("textbox", { name: "Reason (only staff see this)" });
const says = (page: Page) => popup(page).getByTestId("undo-consequences").getByRole("listitem");
const today = (style: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) =>
  new Intl.DateTimeFormat("en-GB", { ...style, timeZone: "Africa/Addis_Ababa" }).format(new Date());

const undoIt = async (page: Page, reason = REASON) => {
  await reasonBox(popup(page)).fill(reason);
  await popup(page).getByRole("button", { name: "Undo", exact: true }).click();
};
const endIt = async (page: Page, reason = REASON) => {
  await reasonBox(endPopup(page)).fill(reason);
  await endPopup(page).getByRole("button", { name: "End scholarship", exact: true }).click();
};

type Options = Parameters<typeof createRegistration>[2];
/** Registered through the Existing form with the tick: an Admin has to answer the claim. */
const claims = (name: string, options: Options = {}) =>
  createRegistration(tag, place, { name, choice: "NEXT_COURSE", claimsSponsorship: true, paymentStatus: "AWAITING_SCHOLARSHIP", ...options });

/** Another Admin does something meanwhile, on a page of their own. */
async function elsewhere(page: Page, path: string, what: (other: Page) => Promise<void>) {
  const other = await page.context().browser()!.newPage({ baseURL: "http://127.0.0.1:3210" });
  const admin = await signInAs(other);
  await other.goto(path);
  await what(other);
  await other.close();
  return admin;
}
/** Covers their only registered course, from the claim or the section: an Admin on the open page. */
async function giveCovering(page: Page) {
  await section(page).getByRole("button", { name: "Give scholarship" }).click();
  const dialog = page.getByRole("dialog", { name: "Give a scholarship" });
  const pick = dialog.getByRole("combobox");
  if (await pick.count()) {
    await pick.click();
    await page.getByRole("option", { name: new RegExp(place.course.nameEn) }).click();
  }
  await dialog.getByLabel("Note").fill(NOTE);
  await dialog.getByRole("button", { name: "Give scholarship" }).click();
  await expect(covered(page)).toHaveCount(1);
}

/** The scholarship as the site stores it: a first course an Admin covered, and more that it went on to; without a registration it waits for that course. */
async function chain(studentId: string, staff: { id: string }, covers: { registrationId: string | null; courseId: string; by?: { id: string } | null }[]) {
  let carriedFromId: string | undefined;
  for (const [index, { registrationId, courseId, by = staff }] of covers.entries()) {
    if (registrationId) {
      await db.registration.update({
        where: { id: registrationId },
        data: { choice: "NEXT_COURSE", paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0, scholarshipPercent: 100 },
      });
    }
    const { id } = await db.scholarshipGrant.create({
      data: {
        studentId,
        courseId,
        registrationId,
        carriedFromId,
        percent: 100,
        grantedById: by?.id ?? null,
        note: by && NOTE,
        createdAt: new Date(Date.UTC(2026, 9, 5 + index, 9)),
        paymentStatusBefore: "AWAITING_SCHOLARSHIP",
        studentStatusBefore: "NOT_ACTIVE",
      },
    });
    carriedFromId = id;
  }
}

test.describe("undo", () => {
  test("on the application's page: a reason first, then it waits for review again and history has both", async ({ page, isMobile }) => {
    const { path, student, registration, application, studentName } = await applyFor(tag, place);
    const admin = await signInAs(page);
    await page.goto(path);
    await expect(undoButton(page)).toHaveCount(0);
    await decisionButton(page, "Approve").click();
    await expect(decisionMessage(page)).toContainText("Application approved.");
    if (isMobile) await expectTapArea(undoButton(page));

    await undoButton(page).click();
    await expect(popup(page)).toContainText(studentName);
    await expect(popup(page)).toContainText(`${place.course.nameEn} · ${place.term.label}`);
    await expect(says(page)).toHaveText([
      GOES,
      "The application is in “To review” again.",
      "The amount due is 1,600 birr again.",
      "The student's status goes back from Active to Prospective.",
    ]);
    await expect(popup(page).getByTestId("already-told")).toHaveCount(0);
    await expectNoSidewaysScroll(page);
    for (const nothing of ["", "   "]) {
      await undoIt(page, nothing);
      await expectFieldError(reasonBox(popup(page)), "Write the reason.");
    }
    // Closed by mistake: nothing lost, nothing done.
    await reasonBox(popup(page)).fill(REASON);
    await popup(page).getByRole("button", { name: "Keep scholarship" }).click();
    await expect(popup(page)).toHaveCount(0);
    expect((await db.registration.findUniqueOrThrow({ where: { id: registration.id } })).paymentStatus).toBe("COVERED_BY_SCHOLARSHIP");
    await undoButton(page).click();
    await expect(reasonBox(popup(page))).toHaveValue(REASON);
    await popup(page).getByRole("button", { name: "Undo", exact: true }).click();

    const done = decisionMessage(page).getByTestId("form-success");
    await expect(done).toHaveText(`Undone. The scholarship doesn't cover ${place.course.nameEn} any more.`);
    await expectBeside(done, decisionButton(page, "Approve"));
    await expect(popup(page)).toHaveCount(0);
    await expect(page.getByTestId("application-status")).toHaveText("To review");
    await expect(undoButton(page)).toHaveCount(0);
    await expect(page.getByTestId("student-message-box")).toHaveCount(0); // message 1 isn't true any more
    await expect(decisionButton(page, "Approve")).toBeEnabled();
    await expect(page.getByTestId("application-details")).toContainText("Waiting for scholarship");
    await expectNoSidewaysScroll(page);
    expect(await db.registration.findUniqueOrThrow({ where: { id: registration.id }, include: { student: true, scholarshipApplications: true } })).toMatchObject({
      paymentStatus: "AWAITING_SCHOLARSHIP",
      amountDue: 1600,
      student: { status: "PROSPECTIVE" },
      scholarshipApplications: [{ id: application.id, status: "PENDING", reviewedById: null, reviewedAt: null }],
    });

    await page.goto(`/students/${student.id}`);
    await expect(standing(page)).toHaveText("No scholarship on file.");
    await expect(entries(page).nth(0)).toContainText("Undid the scholarship for a course");
    await expect(entries(page).nth(0)).toContainText("Reason: Zebra-Quilt: wrong student.");
    await expect(entries(page).nth(0)).toContainText("Mixed up two names.");
    await expect(entries(page).nth(0)).toContainText(admin.name);
    await expect(entries(page).nth(1)).toContainText("Scholarship application approved");
    // Approved after all: everything works the second time too.
    await page.goto(path);
    await decisionButton(page, "Approve").click();
    await expect(decisionMessage(page)).toContainText("Application approved.");
    await expect(undoButton(page)).toBeVisible();
  });

  test("on the student's page, long after: the term has started, there is a result, and they were told; the receipt is back in Payment review", async ({ page, isMobile }) => {
    const { student, registration, receipt } = await applyWithReceiptFor(tag, place, "Told", { choice: "NEXT_COURSE" });
    await approveElsewhere(page, `/scholarships/applications/${(await db.scholarshipApplication.findFirstOrThrow({ where: { studentId: student.id } })).id}`);
    const teller = await createTestStaff("ADMIN");
    await db.studentMessage.create({ data: { registrationId: registration.id, staffUserId: teller.id, kind: "scholarshipApproved" } });
    await db.registration.update({ where: { id: registration.id }, data: { result: "PASSED" } });
    await db.term.update({ where: { id: place.term.id }, data: { startsOn: new Date("2026-01-05T00:00:00Z") } });
    await signInAs(page, "SUPER_ADMIN");
    await page.goto(`/students/${student.id}`);
    await expectPicked(dropdown(page, "status"), "ACTIVE");
    if (isMobile) await expectTapArea(undoButton(page));
    await undoButton(page).click();
    const told = popup(page).getByTestId("already-told");
    await expect(told).toHaveText(`The student was already told on ${today({ day: "numeric", month: "short" })}, by ${teller.name}, that a scholarship covers this course.`);
    await expectMessageType(told, "warning");
    await expect(says(page)).toHaveText([
      GOES,
      "The application is in “To review” again.",
      "The receipt waits for review again, in Payment review. If the money was given back already, decline it there.",
      "The amount due is 1,600 birr again.",
      "The student's status goes back from Active to Prospective.",
    ]);
    await undoIt(page);

    await expect(result(page)).toHaveText(`Undone. The scholarship doesn't cover ${place.course.nameEn} any more.`);
    await expect(result(page)).toBeInViewport();
    await expect(covered(page)).toHaveCount(0);
    await expect(standing(page)).toHaveText("No scholarship on file.");
    await expect(payment(page)).toContainText("Receipt to review");
    await expectPicked(dropdown(page, "status"), "PROSPECTIVE"); // the box follows
    await expect(entries(page).nth(0)).toContainText("Undid the scholarship for a course");
    await expect(endButton(page)).toHaveCount(0);
    await page.goto(`/payments/receipts/${receipt.id}`);
    await expect(page.getByTestId("receipt-status")).toHaveText("To review");
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
    await page.goto("/payments");
    await expect(page.getByTestId("receipt-row").filter({ hasText: tag })).toHaveCount(1);
  });

  test("their payment was declined before: back in “Not paid”", async ({ page }) => {
    const { student, registration } = await claims("Declined", { claimsSponsorship: false, paymentStatus: "PENDING_REVIEW" });
    const admin = await signInAs(page);
    await addDeclinedReceipt(tag, registration, admin.id);
    await page.goto(`/students/${student.id}`);
    await giveCovering(page);
    await undoButton(page).click();
    await expect(says(page)).toHaveText([
      GOES,
      "The student is in “Not paid” in Payment review again.",
      "The amount due is 1,600 birr again.",
      "The student's status goes back from Active to Prospective.",
    ]);
    await undoIt(page);
    await expect(result(page)).toContainText("Undone.");
    await expect(payment(page)).toContainText("Receipt declined");
    await page.goto("/payments/not-paid");
    await expect(page.getByTestId("not-paid-row").filter({ hasText: tag })).toHaveCount(1);
  });

  test("a scholarship that went on: the later course first, and the message names it; then only that one is taken back", async ({ page, isMobile }) => {
    const { student, registration } = await claims("Chain");
    const [later] = await createTestCourses([{ tag: `${tag}L`, nameEn: `Later ${tag}` }]);
    const next = await addPastRegistration(tag, student.id, later.id, "UNSET", new Date("2027-05-01T00:00:00Z"));
    const label = (await db.term.findUniqueOrThrow({ where: { id: next.termId } })).label;
    await db.staffFlag.updateMany({ where: { registrationId: registration.id }, data: { resolved: true } });
    const admin = await signInAs(page);
    await chain(student.id, admin, [
      { registrationId: registration.id, courseId: place.course.id },
      { registrationId: next.id, courseId: later.id, by: null },
    ]);
    await page.goto(`/students/${student.id}`);
    await undoButton(page).click();
    await expect(cantPopup(page)).toContainText(`The scholarship went on to ${later.nameEn} · ${label}. Undo that course first.`);
    await expect(cantPopup(page).getByRole("textbox")).toHaveCount(0);
    await expect(cantPopup(page).getByRole("button")).toHaveText(["Close"]);
    await cantPopup(page).getByRole("button", { name: "Close" }).click();

    if (isMobile) await expectTapArea(covered(page).getByRole("button"));
    await undoButton(page, later.nameEn).click();
    await expect(says(page).first()).toHaveText("Only this course is taken back. The scholarship itself stays until an Admin ends it.");
    await expect(says(page).nth(1)).toHaveText(
      "The site can cover this course again when the student registers again or changes their registration. To prevent that, end the scholarship too.",
    );
    await undoIt(page);
    await expect(result(page)).toContainText("Undone.");
    await expect(covered(page)).toHaveCount(1);
    await expect(standing(page)).toHaveText(`Has a scholarship since 5 Oct 2026, given by ${admin.name}.`);
    await expect(section(page).getByTestId("scholarship-waiting")).toHaveCount(0);
    await expect(endButton(page)).toBeVisible();
    // The popup follows: the first course has none after it any more.
    await undoButton(page).click();
    await expect(says(page).first()).toHaveText(GOES);
  });

  test("undone, changed or ended by another Admin meanwhile: nothing happens, the page shows how it is now, and what was typed is kept", async ({ page }) => {
    const { student, registration } = await claims("Meanwhile");
    await signInAs(page);
    const path = `/students/${student.id}`;
    await page.goto(path);
    await giveCovering(page);
    await undoButton(page).click();
    await db.student.update({ where: { id: student.id }, data: { status: "DEFERRED" } });
    const teller = await createTestStaff("TEACHER");
    await db.auditEntry.create({
      data: { staffUserId: teller.id, action: "student.setStatus", entityType: "Student", entityId: student.id, before: {}, after: { status: "DEFERRED" } },
    });
    await undoIt(page);
    await expect(popup(page)).toHaveCount(0);
    await expect(result(page).getByTestId("form-error")).toHaveText(
      "This changed since you opened it. The student's status stays Deferred, because someone changed it after this course was covered. Nothing was undone. Check it again.",
    );
    await expect(result(page)).toBeInViewport();
    expect((await db.registration.findUniqueOrThrow({ where: { id: registration.id } })).paymentStatus).toBe("COVERED_BY_SCHOLARSHIP");
    await undoButton(page).click();
    await expect(reasonBox(popup(page))).toHaveValue(REASON);
    await expect(says(page).last()).toHaveText("The student's status stays Deferred, because someone changed it after this course was covered.");

    const other = await elsewhere(page, path, async (theirs) => {
      await undoButton(theirs).click();
      await undoIt(theirs, "Theirs.");
      await expect(result(theirs)).toContainText("Undone.");
    });
    await popup(page).getByRole("button", { name: "Undo", exact: true }).click();
    await expect(result(page).getByTestId("form-error")).toHaveText(new RegExp(`^This was already undone by ${other.name}, .+\\. Nothing was changed\\.$`));
    await expect(covered(page)).toHaveCount(0);
    await expect(claimBox(page)).toBeVisible();
    expect(await db.auditEntry.count({ where: { action: "registration.undoScholarship", entityId: registration.id } })).toBe(1);
  });

  test("on the application's page while the student was cancelled: the reason stays on screen", async ({ page }) => {
    const { path, student, registration } = await applyFor(tag, place, "Gone");
    await signInAs(page);
    await page.goto(path);
    await decisionButton(page, "Approve").click();
    await expect(decisionMessage(page)).toContainText("Application approved.");
    await undoButton(page).click();
    await db.scholarshipGrant.updateMany({ where: { studentId: student.id }, data: { registrationId: null } });
    await db.scholarshipApplication.deleteMany({ where: { registrationId: registration.id } });
    await db.registration.delete({ where: { id: registration.id } });
    await undoIt(page);
    await expect(decisionMessage(page)).toContainText("This registration was cancelled.");
  });
});

test.describe("end", () => {
  test("a reason first; what is covered stays, the next registration with the tick is a claim, and the box says it ended", async ({ page, browser, isMobile }) => {
    test.setTimeout(90_000);
    const [courseA, courseB] = await createTestCourses([
      { tag: `${tag}A`, nameEn: `Course A ${tag}` },
      { tag: `${tag}B`, nameEn: `Course B ${tag}` },
    ]);
    const student = await db.student.create({ data: { firstName: `Existing${tag}`, lastName: tag, source: "CSV_IMPORT", status: "NOT_ACTIVE" } });
    const past = await addPastRegistration(tag, student.id, courseA.id, "PASSED");
    const admin = await signInAs(page);
    // They had registered for the next course, and cancelled.
    await chain(student.id, admin, [
      { registrationId: past.id, courseId: courseA.id },
      { registrationId: null, courseId: courseB.id, by: null },
    ]);
    await page.goto(`/students/${student.id}`);
    await expect(section(page).getByTestId("scholarship-waiting")).toHaveText(`Will cover ${courseB.nameEn} when they register.`);
    if (isMobile) await expectTapArea(endButton(page));
    await endButton(page).click();
    await expect(endPopup(page)).toContainText(`Existing${tag} ${tag}`);
    await expect(endPopup(page).getByTestId("end-consequences").getByRole("listitem")).toHaveText([
      END_POPUP,
      `It waits for ${courseB.nameEn} now. That course won't be covered.`,
    ]);
    await expectNoSidewaysScroll(page);
    await endIt(page, "  ");
    await expectFieldError(reasonBox(endPopup(page)), "Write the reason.");
    await reasonBox(endPopup(page)).fill(REASON);
    await endPopup(page).getByRole("button", { name: "Keep scholarship" }).click();
    await expect(endPopup(page)).toHaveCount(0);
    expect(await db.scholarshipGrant.count({ where: { studentId: student.id, status: "ACTIVE" } })).toBe(2);
    await endButton(page).click();
    await expect(reasonBox(endPopup(page))).toHaveValue(REASON);
    await endPopup(page).getByRole("button", { name: "End scholarship", exact: true }).click();

    await expect(result(page)).toHaveText("Scholarship ended. Courses already covered stay covered.");
    await expect(result(page)).toBeInViewport();
    await expect(standing(page)).toHaveText(`No scholarship now. The last one ended ${today()}, by ${admin.name}.`);
    await expect(section(page).getByTestId("scholarship-waiting")).toHaveCount(0);
    await expect(endButton(page)).toHaveCount(0);
    await expect(covered(page)).toHaveCount(1);
    await expect(undoButton(page, courseA.nameEn)).toBeVisible();
    await expect(page.getByTestId("student-message-box")).toHaveCount(0); // no message for the student
    await expect(entries(page).nth(0)).toContainText("Ended a scholarship");
    await expect(entries(page).nth(0)).toContainText(`It was waiting for ${courseB.nameEn}`);
    await expect(entries(page).nth(0)).toContainText(admin.name);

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
    await theirs.close();

    await page.reload();
    await expect(claimBox(page)).toContainText("Had a scholarship that ended");
    await expect(claimBox(page)).toContainText(`It ended ${today()}, by ${admin.name}.`);
    await expect(covered(page)).toHaveCount(1);
  });

  test("ended by another Admin meanwhile: nothing happens, and it says who", async ({ page }) => {
    const { student, registration } = await claims("Twice");
    const admin = await signInAs(page);
    await db.staffFlag.updateMany({ where: { registrationId: registration.id }, data: { resolved: true } });
    await chain(student.id, admin, [{ registrationId: registration.id, courseId: place.course.id }]);
    const path = `/students/${student.id}`;
    await page.goto(path);
    await endButton(page).click();
    const other = await elsewhere(page, path, async (theirs) => {
      await endButton(theirs).click();
      await endIt(theirs, "Theirs.");
      await expect(result(theirs)).toContainText("Scholarship ended.");
    });
    await endIt(page);
    await expect(endPopup(page)).toHaveCount(0);
    await expect(result(page).getByTestId("form-error")).toHaveText(new RegExp(`^This scholarship was already ended by ${other.name}, .+\\. Nothing was changed\\.$`));
    await expect(standing(page)).toContainText(`by ${other.name}.`);
    // One that ended is still undone the same way.
    await undoButton(page).click();
    await undoIt(page);
    await expect(result(page)).toContainText("Undone.");
    await expect(standing(page)).toHaveText("No scholarship on file.");
  });
});

test("a Teacher and an Assistant see neither button; in the history they read the reason, never the note", async ({ page, browser }) => {
  const { student, registration } = await claims("Staff");
  const admin = await createTestStaff("ADMIN");
  await signInAndWait(page, admin);
  const path = `/students/${student.id}`;
  await page.goto(path);
  await giveCovering(page);
  await undoButton(page).click();
  await undoIt(page);
  await expect(result(page)).toContainText("Undone.");
  await giveCovering(page);
  await endButton(page).click();
  await endIt(page, "Ended: moved abroad.");
  await expect(result(page)).toContainText("Scholarship ended.");
  await expect(undoButton(page)).toBeVisible();
  expect(await db.scholarshipGrant.count({ where: { registrationId: registration.id } })).toBe(1);

  for (const role of ["TEACHER", "ASSISTANT"] as const) {
    const theirs = await (await browser.newContext({ baseURL: "http://127.0.0.1:3210", viewport: page.viewportSize() })).newPage();
    await signInAs(theirs, role);
    const response = await theirs.goto(path);
    await expect(covered(theirs)).toHaveCount(1);
    await expect(theirs.getByRole("button", { name: /^(Undo|End scholarship)/ })).toHaveCount(0);
    await expect(entries(theirs).nth(0)).toContainText("Reason: Ended: moved abroad.");
    await expect(theirs.getByTestId("change-history")).toContainText("Reason: Zebra-Quilt: wrong student.");
    expect((await response!.text()) + (await theirs.content())).not.toContain(NOTE);
    await theirs.context().close();
  }
});

test("nothing is cut off at 360, 768, 1024 and 1280px, with three covered courses, long names and both popups open", async ({ page, isMobile }) => {
  test.skip(isMobile, "goes through the widths itself");
  test.setTimeout(90_000);
  const admin: TestStaff = await createTestStaff("ADMIN", { name: `Weyzero Alemnesh Gebremariam ${tag}` });
  const { student, registration, path } = await applyWithReceiptFor(tag, place, "Gebremedhin-Woldegabriel Haileselassie", { choice: "NEXT_COURSE" });
  const courses = await createTestCourses(
    ["One", "Two"].map((name, i) => ({ tag: `${tag}${i}`, nameEn: `${name}: Introduction to the Teachings of the Ethiopian Orthodox Tewahedo Church` })),
  );
  await signInAndWait(page, admin);
  await page.goto(path);
  await decisionButton(page, "Approve").click();
  await expect(decisionMessage(page)).toContainText("Application approved.");
  await db.studentMessage.create({ data: { registrationId: registration.id, staffUserId: admin.id, kind: "scholarshipApproved" } });
  const widths = async (each: () => Promise<void>) => {
    for (const width of [360, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expectNoSidewaysScroll(page);
      await each();
    }
  };
  await page.reload();
  await widths(() => expectNothingCut(page.getByRole("main")));
  await undoButton(page).click();
  await expect(popup(page).getByTestId("already-told")).toBeVisible();
  await reasonBox(popup(page)).fill("Woldegebrielhaileselassie".repeat(10));
  await widths(() => expectNothingCut(popup(page)));

  const first = await db.scholarshipGrant.findUniqueOrThrow({ where: { registrationId: registration.id } });
  let carriedFromId = first.id;
  for (const [index, course] of courses.entries()) {
    const later = await addPastRegistration(tag, student.id, course.id, "UNSET", new Date(Date.UTC(2027, 4 + index, 1)));
    await db.registration.update({ where: { id: later.id }, data: { choice: "NEXT_COURSE", paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0 } });
    const grant = await db.scholarshipGrant.create({
      data: { studentId: student.id, courseId: course.id, registrationId: later.id, carriedFromId, percent: 100, paymentStatusBefore: "AWAITING_SCHOLARSHIP" },
    });
    carriedFromId = grant.id;
  }
  await page.goto(`/students/${student.id}`);
  await expect(covered(page)).toHaveCount(3);
  await widths(() => expectNothingCut(page.getByRole("main")));
  await undoButton(page).click();
  await expect(cantPopup(page)).toContainText("The scholarship went on to later courses. Undo those first: Two: ");
  await widths(() => expectNothingCut(cantPopup(page)));
  await cantPopup(page).getByRole("button", { name: "Close" }).click();
  await undoButton(page, courses[1].nameEn).click();
  await widths(() => expectNothingCut(popup(page)));
  await popup(page).getByRole("button", { name: "Keep scholarship" }).click();
  await endButton(page).click();
  await widths(() => expectNothingCut(endPopup(page)));
});
