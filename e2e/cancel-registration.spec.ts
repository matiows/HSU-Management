import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";
import { ensureSupportContacts, findAndPick, useOwnNetwork } from "./existing-helpers";
import {
  createTestCourses,
  createTestStaff,
  createTestTerm,
  expectAtTop,
  expectFieldError,
  expectMessageType,
  expectNoSidewaysScroll,
  expectTapArea,
  pickOption,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";
import {
  addDeclinedReceipt,
  addReceipt,
  addSentPaymentLink,
  createRegistration,
  createTermAndCourse,
  paymentDb as db,
  removePaymentData,
  type TestTerm,
} from "./payment-helpers";

/** Slice 7 ticket 05: staff cancel a registration, from "Not paid" and from the student page. */

const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");
const LIST = "/payments/not-paid";
const REASON = "Never paid.\nWe called twice, nobody answered.";
const ENROLLED = "This student is enrolled on HSU. Remove them there too.";
const DELETE = "Also delete this student (fake or test entry)";
const COPY = { am, en };

let tag: string;
let place: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  place = await createTermAndCourse(tag);
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const row = (page: Page, name: string) => page.getByTestId("not-paid-row").filter({ hasText: `${name} ${tag}` });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Cancel this registration?" });
const refusal = (page: Page) => page.getByRole("dialog", { name: "This registration can't be cancelled" });
const reasonBox = (page: Page) => dialog(page).getByRole("textbox", { name: "Reason (only staff see this)" });
const deleteBox = (page: Page) => dialog(page).getByRole("checkbox", { name: DELETE });
const inPopup = (page: Page, name: string) => dialog(page).getByRole("button", { name, exact: true });
const message6 = (page: Page) => page.getByTestId("cancelled-message");
const field = (page: Page) => message6(page).getByRole("textbox", { name: "Message" });
const entries = (page: Page) => page.getByTestId("change-history-entry");

const register = (name: string, options: Parameters<typeof createRegistration>[2] = {}) =>
  createRegistration(tag, place, { name, choice: "NEXT_COURSE", source: "CSV_IMPORT", ...options });
const exists = (id: string) => db.registration.count({ where: { id } }).then(Boolean);
const openPopup = (page: Page, name: string) => row(page, name).getByRole("button", { name: /Cancel registration/ }).click();
/** On the student page, whose tests have one course that can be cancelled. */
const openOnStudentPage = (page: Page) => page.getByTestId("history-payment").getByRole("button", { name: /Cancel registration/ }).click();

async function enrolledOnHsu(id: string) {
  const staff = await createTestStaff("TEACHER");
  await db.registration.update({ where: { id }, data: { enrolledOnHsuAt: new Date(), enrolledOnHsuById: staff.id } });
}

test("from “Not paid”: a reason first, then the student's page with message 6, and the history says who and why", async ({ page, context, browserName }) => {
  test.setTimeout(60_000);
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { registration, student, studentName } = await register("Payer");
  const assistant = await createTestStaff("ASSISTANT");
  await addSentPaymentLink(registration, assistant.id);
  await signInAndWait(page, assistant);
  await page.goto(LIST);

  await openPopup(page, "Payer");
  await expect(dialog(page)).toContainText(studentName);
  await expect(dialog(page)).toContainText(`${place.course.nameEn} · ${place.term.label}`);
  await expect(dialog(page)).toContainText("The student stays in the directory");
  await expect(dialog(page)).not.toContainText(/enrolled|receipt|application/);
  await expect(dialog(page).getByRole("checkbox")).toHaveCount(0); // Assistants can't delete anybody
  await expectNoSidewaysScroll(page);

  // Without a reason nothing happens.
  await inPopup(page, "Cancel registration").click();
  await expectFieldError(reasonBox(page), "Write the reason.");
  await reasonBox(page).fill("   ");
  await inPopup(page, "Cancel registration").click();
  await expectFieldError(reasonBox(page), "Write the reason.");
  // Closed by mistake: nothing lost, nothing done.
  await reasonBox(page).fill(REASON);
  await inPopup(page, "Keep registration").click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await exists(registration.id)).toBe(true);
  await openPopup(page, "Payer");
  await expect(reasonBox(page)).toHaveValue(REASON);
  await expect(dialog(page).getByRole("alert")).toHaveCount(0);
  await inPopup(page, "Cancel registration").click();

  await expect(page).toHaveURL(`/students/${student.id}?cancelled=${registration.id}`);
  await expectAtTop(page);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Payment review" })).toBeVisible();
  await expect(row(page, "Payer")).toHaveCount(0);
  await page.goForward();
  await expect(message6(page)).toBeInViewport();
  await expect(message6(page)).toContainText("Registration cancelled");
  await expect(message6(page)).toContainText(`${place.course.nameEn} (${place.term.label})`);
  expect(await exists(registration.id)).toBe(false);
  await expect(page.getByTestId("history-empty")).toBeVisible();

  // Message 6, word for word, without the reason; it survives a reload.
  await page.reload();
  await expect(field(page)).toHaveValue(
    `ሰላም ${studentName}፣ ለ${place.course.nameAm} (${place.term.label}) ያደረጉት ምዝገባ ተሰርዟል። ጥያቄ ካለዎት ያነጋግሩን።`,
  );
  await message6(page).getByRole("button", { name: "English" }).click();
  await expect(field(page)).toHaveValue(
    `Hello ${studentName}, your registration for ${place.course.nameEn} (${place.term.label}) has been cancelled. If you have any questions, contact us.`,
  );
  await field(page).fill("Hello, edited.");
  const mail = message6(page).getByRole("link", { name: "Open in email app" });
  expect(decodeURIComponent((await mail.getAttribute("href"))!)).toContain("Hello, edited.");
  await expect(page.getByTestId("message-told")).toHaveText("Not told yet");
  await message6(page).getByRole("button", { name: "Copy message" }).click();
  await expect(page.getByTestId("message-told")).toHaveText(new RegExp(`^Message: \\d+ \\w+ by ${assistant.name}$`));
  await expectNoSidewaysScroll(page);

  // The history: who, when, what, why; and that the student was told.
  await expect(entries(page)).toHaveCount(3); // the link that was sent, the cancel, the message
  const cancelled = entries(page).filter({ hasText: "Cancelled a registration" });
  await expect(cancelled).toContainText(`${place.course.nameEn} · ${place.term.label}`);
  await expect(cancelled).toContainText("Reason: Never paid.");
  await expect(cancelled).toContainText("nobody answered.");
  await expect(cancelled).toContainText(assistant.name);

  // Back to the list, to go on with the next one.
  await page.goto(LIST);
  await expect(page.getByRole("heading", { name: "Payment review" })).toBeVisible();
  await expect(row(page, "Payer")).toHaveCount(0);
});

test("from the student page: says that they are enrolled on HSU, and counts what is deleted too", async ({ page, isMobile }) => {
  const { registration, student } = await register("Payer");
  const admin = await createTestStaff("SUPER_ADMIN");
  for (let n = 0; n < 2; n++) await addDeclinedReceipt(tag, registration, admin.id);
  await enrolledOnHsu(registration.id);
  const files = await db.storedFile.findMany({ where: { studentId: student.id } });
  expect(files).toHaveLength(2);

  await signInAndWait(page, admin);
  await page.goto(`/students/${student.id}`);
  if (isMobile) await expectTapArea(page.getByTestId("history-payment").getByRole("button"));
  await openOnStudentPage(page);
  const warning = dialog(page).locator('[data-type="warning"]');
  await expect(warning).toHaveText(ENROLLED);
  await expectMessageType(warning, "warning");
  await expect(dialog(page)).toContainText("Their 2 declined receipts are deleted too.");
  // Loaded from Populi: nobody can delete them here.
  await expect(dialog(page).getByRole("checkbox")).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  await reasonBox(page).fill("Never paid.");
  await inPopup(page, "Cancel registration").click();

  await expect(message6(page)).toBeInViewport();
  await expect(page).toHaveURL(`/students/${student.id}?cancelled=${registration.id}`);
  await expect(entries(page).first()).toContainText("Cancelled a registration");
  await expect(entries(page).first()).toContainText("2 receipts deleted");
  await expect(entries(page).first()).toContainText("Was enrolled on HSU");
  expect(await exists(registration.id)).toBe(false);
  expect(await db.storedFile.count({ where: { studentId: student.id } })).toBe(0);
  expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).status).toBe("PROSPECTIVE");
});

test("refused with the reason why; a finished or a past course has no button", async ({ page }) => {
  const waiting = await register("Waiting");
  await addReceipt(tag, waiting.registration);
  const paid = await register("Paid", { paymentStatus: "APPROVED" });
  const finished = await register("Finished", { result: "FAILED" });
  const past = await register("Past", { choice: "STAFF_SELECTED" });
  await signInAndWait(page, await createTestStaff("ADMIN"));
  for (const [{ student, registration }, why] of [
    [waiting, "A receipt is waiting for review. Approve or decline it first."],
    [paid, "The payment was approved, so this registration can't be cancelled."],
  ] as const) {
    await page.goto(`/students/${student.id}`);
    await openOnStudentPage(page);
    await expect(refusal(page)).toContainText(why);
    await expect(refusal(page).getByRole("textbox")).toHaveCount(0);
    await expect(refusal(page).getByRole("button")).toHaveText(["Close"]);
    await expectNoSidewaysScroll(page);
    await refusal(page).getByRole("button", { name: "Close" }).click();
    await expect(refusal(page)).toHaveCount(0);
    expect(await exists(registration.id)).toBe(true);
  }
  for (const { student } of [finished, past]) {
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("course-history")).toBeVisible();
    await expect(page.getByRole("button", { name: /Cancel registration/ })).toHaveCount(0);
  }
});

test("a Teacher has no button on the student page, and no message 6", async ({ page }) => {
  const { registration, student } = await register("Payer");
  await addSentPaymentLink(registration, (await createTestStaff("ADMIN")).id);
  await signInAndWait(page, await createTestStaff("TEACHER"));
  await page.goto(`/students/${student.id}?cancelled=${registration.id}`);
  await expect(page.getByTestId("history-payment")).toContainText("Not paid");
  await expect(page.getByRole("button", { name: /Cancel registration/ })).toHaveCount(0);
  await expect(message6(page)).toHaveCount(0);
});

test("“Also delete this student”: off at first, for Admins, and only a fake New-form entry", async ({ page }) => {
  test.setTimeout(60_000);
  const admin = await createTestStaff("ADMIN");
  const fake = await register("Fake", { source: "NEW_FORM", choice: "NEW_STUDENT" });
  await addDeclinedReceipt(tag, fake.registration, admin.id);
  const real = await register("Real");
  await addDeclinedReceipt(tag, real.registration, admin.id);
  await signInAndWait(page, admin);
  await page.goto(LIST);
  await openPopup(page, "Real");
  await expect(dialog(page).getByRole("checkbox")).toHaveCount(0);
  await inPopup(page, "Keep registration").click();

  await openPopup(page, "Fake");
  await expect(deleteBox(page)).not.toBeChecked();
  await expect(dialog(page)).toContainText("The student stays in the directory");
  await dialog(page).getByText(DELETE).click();
  await expect(deleteBox(page)).toBeChecked();
  await expect(dialog(page)).not.toContainText("The student stays in the directory");
  await expect(dialog(page)).toContainText("The student is deleted from the directory too");
  await inPopup(page, "Cancel and delete student").click();
  await expectFieldError(reasonBox(page), "Write the reason.");
  await reasonBox(page).fill("Test entry.");
  await expectNoSidewaysScroll(page);
  await inPopup(page, "Cancel and delete student").click();

  // The student's page is gone, so back to the list, and there is nobody to write to.
  await expect(page.getByTestId("form-success")).toHaveText("Registration cancelled. The student was deleted too.");
  await expect(page).toHaveURL(LIST);
  await expect(page.getByTestId("form-success")).toBeInViewport();
  await expect(row(page, "Fake")).toHaveCount(0);
  await expect(row(page, "Real")).toBeVisible();
  await expect(page.getByTestId("student-message-box")).toHaveCount(0);
  await page.goto(`/students?q=${encodeURIComponent(`Fake ${tag}`)}`);
  await expect(page.getByTestId("student-row")).toHaveCount(0);
  await page.goto(`/students/${fake.student.id}?cancelled=${fake.registration.id}`);
  await expect(page.getByRole("heading", { name: "Student not found" })).toBeVisible();

  const [entry] = await db.auditEntry.findMany({ where: { entityId: fake.student.id, action: "student.staffDelete" } });
  expect(entry).toMatchObject({
    staffUserId: admin.id,
    before: { firstName: "Fake", lastName: tag, phone: "0911 000 111", email: `fake.${tag}@example.com`.toLowerCase(), source: "NEW_FORM" },
    after: { deleted: true, reason: "Test entry." },
  });
});

test("something changed while the popup was open: refused, and the new state shows", async ({ page }) => {
  test.setTimeout(60_000);
  const admin = await createTestStaff("ADMIN");
  const { registration, student } = await register("Payer");
  await addSentPaymentLink(registration, admin.id);
  await signInAndWait(page, admin);

  // Ticked as enrolled meanwhile: the warning wasn't read yet.
  await page.goto(`/students/${student.id}`);
  await openOnStudentPage(page);
  await expect(dialog(page)).not.toContainText(ENROLLED);
  await reasonBox(page).fill(REASON);
  await enrolledOnHsu(registration.id);
  await inPopup(page, "Cancel registration").click();
  const refused = page.getByTestId("history-message").getByTestId("form-error");
  await expect(refused).toHaveText(
    "This registration changed. The student was marked as enrolled on HSU meanwhile. Nothing was cancelled. Check it again.",
  );
  await expect(refused).toBeInViewport();
  await expect(dialog(page)).toHaveCount(0);
  await openOnStudentPage(page);
  await expect(dialog(page)).toContainText(ENROLLED);
  await expect(reasonBox(page)).toHaveValue(REASON);

  // A receipt that came in meanwhile isn't lost.
  await page.goto(LIST);
  await openPopup(page, "Payer");
  await reasonBox(page).fill(REASON);
  const receipt = await addReceipt(tag, registration);
  await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "PENDING_REVIEW" } });
  await inPopup(page, "Cancel registration").click();
  const inList = page.getByTestId("not-paid-message").getByTestId("form-error");
  await expect(inList).toHaveText(`Payer ${tag}: A receipt is waiting for review. Approve or decline it first. Nothing was cancelled.`);
  await expect(inList).toBeInViewport();
  await expect(row(page, "Payer")).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  expect(await db.paymentSubmission.count({ where: { id: receipt.id, status: "PENDING" } })).toBe(1);
  await expectNoSidewaysScroll(page);
});

test("a colleague cancelled it first, on the list and on the student page, also when the student is gone", async ({ page }) => {
  test.setTimeout(60_000);
  const admin = await createTestStaff("ADMIN");
  const GONE = "This registration was already cancelled. Nothing was changed.";
  const [one, two, three] = [await register("One"), await register("Two"), await register("Three")];
  for (const { registration } of [one, two, three]) await addSentPaymentLink(registration, admin.id);
  await signInAndWait(page, admin);

  await page.goto(LIST);
  await openPopup(page, "One");
  await reasonBox(page).fill(REASON);
  await db.registration.delete({ where: { id: one.registration.id } });
  await inPopup(page, "Cancel registration").click();
  await expect(page.getByTestId("not-paid-message")).toHaveText(`One ${tag}: ${GONE}`);
  await expect(row(page, "One")).toHaveCount(0);

  await page.goto(`/students/${two.student.id}`);
  await openOnStudentPage(page);
  await reasonBox(page).fill(REASON);
  await db.registration.delete({ where: { id: two.registration.id } });
  await inPopup(page, "Cancel registration").click();
  await expect(page.getByTestId("history-message")).toHaveText(GONE);
  await expect(page.getByTestId("history-empty")).toBeVisible();

  await page.goto(`/students/${three.student.id}`);
  await openOnStudentPage(page);
  await reasonBox(page).fill(REASON);
  await db.registration.delete({ where: { id: three.registration.id } });
  await db.student.delete({ where: { id: three.student.id } });
  await inPopup(page, "Cancel registration").click();
  await expect(page.getByTestId("history-message")).toHaveText(GONE);
  await expect(page.getByRole("heading", { name: "Student not found" })).toBeVisible();
});

test("the site can't be reached: the popup stays, with what was typed", async ({ page }) => {
  const { registration, student } = await register("Payer");
  const admin = await createTestStaff("ASSISTANT");
  await addSentPaymentLink(registration, admin.id);
  await signInAndWait(page, admin);
  await page.goto(LIST);
  let online = false;
  await page.route("**/payments/not-paid**", (route) => (route.request().method() === "POST" && !online ? route.abort() : route.continue()));
  await openPopup(page, "Payer");
  await reasonBox(page).fill(REASON);
  await inPopup(page, "Cancel registration").click();
  await expectFieldError(reasonBox(page), "Nothing was saved. Check your connection and try again.");
  await expect(reasonBox(page)).toHaveValue(REASON);
  expect(await exists(registration.id)).toBe(true);
  online = true;
  await inPopup(page, "Cancel registration").click();
  await expect(page).toHaveURL(`/students/${student.id}?cancelled=${registration.id}`);
});

test("deleting several in a row says so each time, at the top, without an old refusal beside it", async ({ page }) => {
  test.setTimeout(60_000);
  const admin = await createTestStaff("ADMIN");
  const people = [];
  for (const name of ["Uno", "Dos", "Tres", "Cuatro", "Cinco", "Seis", "Siete", "Ocho"]) {
    const made = await register(name, { source: "NEW_FORM", choice: "NEW_STUDENT" });
    await addSentPaymentLink(made.registration, admin.id);
    people.push(made);
  }
  await signInAndWait(page, admin);
  await page.goto(LIST);
  // Refused once, because it went another way meanwhile.
  await openPopup(page, "Uno");
  await reasonBox(page).fill("Test entry.");
  await db.registration.update({ where: { id: people[0].registration.id }, data: { paymentStatus: "PENDING_REVIEW" } });
  await inPopup(page, "Cancel registration").click();
  const refused = page.getByTestId("not-paid-message").getByTestId("form-error");
  await expect(refused).toBeVisible();

  for (const name of ["Ocho", "Siete"]) {
    await openPopup(page, name);
    await reasonBox(page).fill("Test entry.");
    await deleteBox(page).check();
    await inPopup(page, "Cancel and delete student").click();
    await expect(row(page, name)).toHaveCount(0);
    await expect(page.getByTestId("form-success")).toHaveText("Registration cancelled. The student was deleted too.");
    await expect(page.getByTestId("form-success")).toBeInViewport();
    await expect(page).toHaveURL(LIST);
    await expect(refused).toHaveCount(0);
  }
});

test("the student's own cancel offers no message 6, nor does an address for another student", async ({ page }) => {
  const [mine, theirs] = [await register("Mine"), await register("Theirs")];
  const admin = await createTestStaff("ADMIN");
  await addSentPaymentLink(mine.registration, admin.id);
  await signInAndWait(page, admin);
  await page.goto(LIST);
  await openPopup(page, "Mine");
  await reasonBox(page).fill(REASON);
  await inPopup(page, "Cancel registration").click();
  await expect(message6(page)).toBeVisible();
  for (const address of [`/students/${theirs.student.id}?cancelled=${mine.registration.id}`, `/students/${theirs.student.id}?cancelled=${theirs.registration.id}`]) {
    await page.goto(address);
    await expect(page.getByTestId("student-page")).toBeVisible();
    await expect(message6(page)).toHaveCount(0);
  }
});

test("the whole way: registers with the New form, staff cancel, and every course is there again on the Existing form", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await ensureSupportContacts();
  await useOwnNetwork(page, tag);
  const starter =
    (await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } })) ?? place.course;
  const more = await createTestCourses([
    { tag: `${tag}B`, nameEn: `Course B ${tag}` },
    { tag: `${tag}C`, nameEn: `Course C ${tag}` },
  ]);
  const term = await createTestTerm(testTermLabel(tag), [starter.id, ...more.map((course) => course.id)], {
    opensAt: new Date(Date.now() - 60_000),
  });
  const firstName = `Kebron${tag}`;

  // The student registers with the New form and sends a receipt.
  await page.goto("/register/new?lang=en");
  await page.getByTestId("field-first-name").fill(firstName);
  await page.getByTestId("field-middle-name").fill("Test");
  await page.getByTestId("field-last-name").fill(tag);
  await page.getByTestId("field-phone").fill(`09${String(parseInt(randomBytes(4).toString("hex"), 16)).padStart(8, "0").slice(0, 8)}`);
  await page.getByTestId("field-email").fill(`kebron-${tag}@example.com`);
  await page.getByTestId("continue-basic").click();
  await expect(page.getByTestId("course-confirm")).toBeVisible();
  const picker = page.getByTestId("term-picker");
  if (await picker.isVisible()) await pickOption(picker, term.id);
  await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
  await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("submit-new-form").click();
  await expect(page).toHaveURL(/\/register\/new\/thanks\//, { timeout: 15_000 });
  const editPath = new URL(page.url()).pathname;
  const student = await db.student.findFirstOrThrow({ where: { firstName }, include: { registrations: { include: { payments: true } } } });
  const [registration] = student.registrations;

  // Staff decline the receipt, and cancel.
  const staffPage = await (await browser.newContext({ viewport: page.viewportSize() })).newPage();
  await signInAndWait(staffPage, await createTestStaff("ASSISTANT"));
  await staffPage.goto(`/payments/receipts/${registration.payments[0].id}`);
  await staffPage.getByRole("button", { name: "Decline", exact: true }).click();
  const decline = staffPage.getByRole("dialog", { name: "Decline this receipt?" });
  await decline.getByRole("radio", { name: "The receipt can't be read clearly." }).check();
  await decline.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(staffPage.getByTestId("receipt-status")).toHaveText("Declined");
  const { paymentToken } = await db.registration.findUniqueOrThrow({ where: { id: registration.id } });
  await staffPage.goto(LIST);
  await staffPage
    .getByTestId("not-paid-row")
    .filter({ hasText: firstName })
    .getByRole("button", { name: /Cancel registration/ })
    .click();
  await expect(dialog(staffPage)).toContainText("Their declined receipt is deleted too.");
  await reasonBox(staffPage).fill("Never paid.");
  await inPopup(staffPage, "Cancel registration").click();
  await expect(message6(staffPage)).toBeVisible();
  await staffPage.context().close();

  // Their edit link and payment link say so, in both languages, and never why.
  for (const lang of ["am", "en"] as const) {
    for (const path of [editPath, `/register/payment/${paymentToken}`]) {
      await page.goto(`${path}?lang=${lang}`);
      await expect(page.getByRole("main")).toContainText(COPY[lang].newForm.thanks.missing);
      await expect(page.getByRole("main")).not.toContainText("Never paid");
      await expectNoSidewaysScroll(page);
    }
  }

  // The Existing form knows them, with nothing on file: every course of the term, no feedback first.
  await page.goto("/register/existing?lang=en");
  await findAndPick(page, firstName);
  const step = page.getByTestId("course-step");
  const terms = step.getByTestId("term-picker");
  await expect(step).toBeVisible();
  if (await terms.isVisible()) await pickOption(terms, term.id);
  const cards = step.getByTestId("course-card");
  await expect(cards).toHaveCount(3);
  for (const { nameEn } of [starter, ...more]) await expect(cards.filter({ hasText: nameEn })).toHaveCount(1);
  await cards.filter({ hasText: starter.nameEn }).click();
  await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
  await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("submit-existing-form").click();
  await expect(page).toHaveURL(/\/register\/existing\/thanks\//, { timeout: 15_000 });
  const again = await db.registration.findFirstOrThrow({ where: { studentId: student.id }, include: { termCourse: true } });
  expect(again.termCourse.courseId).toBe(starter.id);
  expect(await db.registration.count({ where: { studentId: student.id } })).toBe(1);
});

test("the popup is whole at 360, 768, 1024 and 1280px, with everything it can say", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(60_000);
  const admin = await createTestStaff("ADMIN");
  const { registration, student } = await register("Gebremedhin-Woldegabriel Haileselassie", {
    source: "NEW_FORM",
    choice: "NEW_STUDENT",
    wantsScholarship: true,
  });
  for (let n = 0; n < 2; n++) await addDeclinedReceipt(tag, registration, admin.id);
  await enrolledOnHsu(registration.id);
  await db.scholarshipApplication.create({ data: { studentId: student.id, registrationId: registration.id, answers: {} } });
  await signInAndWait(page, admin);
  await page.goto(LIST);
  for (const width of [360, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await openPopup(page, "Haileselassie");
    await expect(dialog(page)).toContainText("Their scholarship application is deleted too.");
    await expect(deleteBox(page)).toBeVisible();
    await reasonBox(page).fill("A long reason that goes on and on. ".repeat(14));
    await inPopup(page, "Cancel registration").click({ trial: true });
    await expect(inPopup(page, "Cancel registration")).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysScroll(page);
    const box = (await dialog(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await dialog(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `popup at ${width}px`).toBe(true);
    await inPopup(page, "Keep registration").click();
  }
});
