import { expect, test, type Page } from "@playwright/test";
import type { StudentStatus } from "@prisma/client";
import {
  createTestStaff,
  expectBeside,
  expectFieldError,
  expectMessageType,
  expectNoSidewaysScroll,
  expectTapArea,
  signInAndWait,
  testTag,
  type TestStaff,
} from "./helpers";
import {
  addDeclinedReceipt,
  addReceipt,
  createRegistration,
  createTermAndCourse,
  createWaitingReceipt,
  newPaymentToken,
  paymentDb as db,
  removePaymentData,
} from "./payment-helpers";

/** Slice 7 ticket 06: an Admin undoes an approval made by mistake. */

const HOUR = 60 * 60 * 1000;
const FORMS = ["new", "existing"] as const;
const LANGS = ["am", "en"] as const;
const REASON = "Zebra-Quilt: wrong student.\nThe slip is from somebody else.";
const GOES_BACK = "The student's status goes back from Active to Prospective.";
const CHANGED = "The student's status stays Not active, because someone changed it after the approval.";
const WAITS = "The receipt waits for review again, and the registration is no longer paid.";
/** Spelled out, so a wrong text in src/i18n fails. */
const PENDING = { am: "ደረሰኝዎ ለግምገማ በመጠባበቅ ላይ ነው።", en: "Your receipt is pending review." };

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const undoButton = (page: Page) => page.getByTestId("receipt-page").getByRole("button", { name: "Undo approval", exact: true }).first();
const dialog = (page: Page) => page.getByRole("dialog", { name: "Undo this approval?" });
const inPopup = (page: Page, name: string) => dialog(page).getByRole("button", { name, exact: true });
const reasonBox = (page: Page) => dialog(page).getByRole("textbox", { name: "Reason (only staff see this)" });
const status = (page: Page) => page.getByTestId("receipt-status");
const slot = (page: Page) => page.getByTestId("receipt-message");
const lines = (page: Page) => page.getByTestId("thanks-status-line");
const row = (page: Page) => page.getByTestId("receipt-row").filter({ hasText: tag });
const entries = (page: Page) => page.getByTestId("change-history-entry");
const openReceipt = (page: Page, id: string) => page.goto(`/payments/receipts/${id}`);
const studentStatus = async (id: string) => (await db.student.findUniqueOrThrow({ where: { id } })).status;

/** As the site stores an approval. */
async function approveInDatabase(
  { payment, registration, student }: { payment: { id: string }; registration: { id: string }; student: { id: string } },
  by: TestStaff,
  { before = "PROSPECTIVE", at = new Date() }: { before?: StudentStatus | null; at?: Date } = {},
) {
  await db.paymentSubmission.update({
    where: { id: payment.id },
    data: { status: "APPROVED", reviewedById: by.id, reviewedAt: at, statusBeforeApproval: before },
  });
  await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "APPROVED" } });
  await db.student.update({ where: { id: student.id }, data: { status: "ACTIVE" } });
  const ids = { studentId: student.id, paymentId: payment.id };
  await db.auditEntry.create({
    data: {
      staffUserId: by.id,
      action: "registration.approveReceipt",
      entityType: "Registration",
      entityId: registration.id,
      before: { ...ids, receiptStatus: "PENDING", paymentStatus: "PENDING_REVIEW", studentStatus: before },
      after: { ...ids, receiptStatus: "APPROVED", paymentStatus: "APPROVED", studentStatus: "ACTIVE" },
      createdAt: at,
    },
  });
}

async function approvedReceipt(options: Parameters<typeof createWaitingReceipt>[1] = {}, approval: Parameters<typeof approveInDatabase>[2] = {}) {
  const made = await createWaitingReceipt(tag, options);
  const assistant = await createTestStaff("ASSISTANT");
  await approveInDatabase(made, assistant, approval);
  return { ...made, assistant };
}

/** What saving another status on the student page does. */
async function setStatus(studentId: string, to: StudentStatus, by: TestStaff) {
  await db.student.update({ where: { id: studentId }, data: { status: to } });
  await db.auditEntry.create({
    data: { staffUserId: by.id, action: "student.setStatus", entityType: "Student", entityId: studentId, before: {}, after: { status: to } },
  });
}

async function undo(page: Page, reason = REASON) {
  await undoButton(page).click();
  await reasonBox(page).fill(reason);
  await inPopup(page, "Undo approval").click();
}

test("an Admin undoes an approval: a reason first, then it waits again, the student is as before, and history has both", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { payment, registration, student, studentName, term, course } = await createWaitingReceipt(tag, { paymentToken: newPaymentToken() });
  const [assistant, admin] = [await createTestStaff("ASSISTANT"), await createTestStaff("ADMIN")];
  const assistantPage = await (await browser.newContext({ viewport: page.viewportSize() })).newPage();
  await signInAndWait(assistantPage, assistant);
  await openReceipt(assistantPage, payment.id);
  await button(assistantPage, "Approve").click();
  await expect(status(assistantPage)).toHaveText("Approved");
  expect(await studentStatus(student.id)).toBe("ACTIVE");

  // The Assistant who approved it has no way back.
  await expect(assistantPage.getByTestId("student-message-box")).toBeVisible();
  await expect(assistantPage.getByText("Undo approval")).toHaveCount(0);
  await assistantPage.reload();
  await expect(status(assistantPage)).toHaveText("Approved");
  await expect(assistantPage.getByText("Undo approval")).toHaveCount(0);
  await assistantPage.context().close();

  await signInAndWait(page, admin);
  await openReceipt(page, payment.id);
  await expectTapArea(undoButton(page));
  await undoButton(page).click();
  for (const text of [studentName, `${course.nameEn} · ${term.label}`, WAITS, GOES_BACK]) await expect(dialog(page)).toContainText(text);
  await expectNoSidewaysScroll(page);

  // Without a reason nothing happens.
  for (const nothing of ["", "   "]) {
    await reasonBox(page).fill(nothing);
    await inPopup(page, "Undo approval").click();
    await expectFieldError(reasonBox(page), "Write the reason.");
  }
  // Closed by mistake: nothing lost, nothing done.
  await reasonBox(page).fill(REASON);
  await expect(dialog(page).getByRole("alert")).toHaveCount(0);
  await inPopup(page, "Keep approval").click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await db.paymentSubmission.findUnique({ where: { id: payment.id } })).toMatchObject({ status: "APPROVED" });
  await undoButton(page).click();
  await expect(reasonBox(page)).toHaveValue(REASON);
  await inPopup(page, "Undo approval").click();

  const done = slot(page).getByTestId("form-success");
  await expect(done).toHaveText("Approval undone. The receipt waits for review again.");
  await expect(done).toBeInViewport();
  await expect(dialog(page)).toHaveCount(0);
  await expect(status(page)).toHaveText("To review");
  await expect(undoButton(page)).toHaveCount(0);
  await expect(page.getByTestId("receipt-review")).toHaveCount(0);
  await expect(page.getByTestId("student-message-box")).toHaveCount(0); // message 1 isn't true any more
  await expect(page.getByTestId("already-told")).toHaveCount(0);
  await expect(button(page, "Approve")).toBeEnabled();
  await expectBeside(done, page.getByTestId("review-form"));
  await expectNoSidewaysScroll(page);
  expect(await studentStatus(student.id)).toBe("PROSPECTIVE");
  expect(await db.registration.findUnique({ where: { id: registration.id }, include: { payments: true } })).toMatchObject({
    paymentStatus: "PENDING_REVIEW",
    payments: [{ status: "PENDING", reviewedById: null, reviewedAt: null, statusBeforeApproval: null }],
  });

  await page.goto("/payments");
  await expect(row(page)).toHaveCount(1);
  await page.goto("/payments/reviewed");
  await expect(row(page)).toHaveCount(0);
  await page.goto(`/students/${student.id}`);
  await expect(page.getByTestId("history-payment")).toContainText("Receipt to review");
  await expect(entries(page)).toHaveCount(2);
  await expect(entries(page).nth(0)).toContainText("Undid the approval of a receipt");
  await expect(entries(page).nth(0)).toContainText("Reason: Zebra-Quilt: wrong student.");
  await expect(entries(page).nth(0)).toContainText("The slip is from somebody else.");
  await expect(entries(page).nth(0)).toContainText(admin.name);
  await expect(entries(page).nth(1)).toContainText("Approved a receipt");
  await expect(entries(page).nth(1)).toContainText(assistant.name);
  await expectNoSidewaysScroll(page);

  // The student: pending review on every page, without a word of why. Signed out, as they are.
  const visitor = await (await browser.newContext({ viewport: page.viewportSize() })).newPage();
  for (const lang of LANGS) {
    for (const path of [...FORMS.map((form) => `/register/${form}/thanks/${registration.editToken}`), `/register/payment/${registration.paymentToken}`]) {
      const response = await visitor.goto(`${path}?lang=${lang}`);
      await expect(lines(visitor)).toHaveText([PENDING[lang]]);
      await expect(visitor.getByTestId("payment-form")).toHaveCount(0);
      const everything = (await response!.text()) + (await visitor.content());
      for (const word of ["Zebra-Quilt", "somebody else", admin.name, assistant.name]) expect(everything).not.toContain(word);
    }
  }
  await visitor.context().close();
});

test("the server refuses an Assistant, also from a page that was opened as an Admin", async ({ page }) => {
  const { payment, student } = await approvedReceipt();
  const staff = await createTestStaff("ADMIN");
  await signInAndWait(page, staff);
  await openReceipt(page, payment.id);
  await undoButton(page).click();
  await reasonBox(page).fill(REASON);
  await db.staffUser.update({ where: { id: staff.id }, data: { role: "ASSISTANT" } });
  await inPopup(page, "Undo approval").click();
  await expect(slot(page).getByTestId("form-error")).toHaveText("Only Admins and Super Admins can undo an approval.");
  await expect(dialog(page)).toHaveCount(0);
  await expect(status(page)).toHaveText("Approved");
  await expect(undoButton(page)).toHaveCount(0);
  expect(await studentStatus(student.id)).toBe("ACTIVE");
  expect(await db.paymentSubmission.findUnique({ where: { id: payment.id } })).toMatchObject({ status: "APPROVED" });
});

test("a Super Admin undoes it too; the student's status was changed since, so it stays, and the popup says so", async ({ page }) => {
  const { payment, student } = await approvedReceipt();
  const admin = await createTestStaff("SUPER_ADMIN");
  await setStatus(student.id, "NOT_ACTIVE", admin);
  await signInAndWait(page, admin);
  await openReceipt(page, payment.id);
  await undoButton(page).click();
  await expect(dialog(page)).toContainText(CHANGED);
  await expect(dialog(page)).not.toContainText("goes back");
  await reasonBox(page).fill(REASON);
  await inPopup(page, "Undo approval").click();
  await expect(status(page)).toHaveText("To review");
  expect(await studentStatus(student.id)).toBe("NOT_ACTIVE");
});

for (const [name, before, sentence] of [
  ["they were Active before too", "ACTIVE", "The student's status stays Active, as it was before the approval."],
  ["the status from before isn't known", null, "The student's status stays Active, because the site doesn't know what it was before the approval."],
] as const) {
  test(`the popup says that the status stays: ${name}`, async ({ page }) => {
    const { payment, student } = await approvedReceipt({}, { before });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await openReceipt(page, payment.id);
    await undoButton(page).click();
    await expect(dialog(page)).toContainText(sentence);
    await reasonBox(page).fill(REASON);
    await inPopup(page, "Undo approval").click();
    await expect(status(page)).toHaveText("To review");
    expect(await studentStatus(student.id)).toBe("ACTIVE");
  });
}

test("the status is changed while the popup is open: nothing is undone, and the popup says how it is now", async ({ page }) => {
  const { payment, student } = await approvedReceipt();
  const [admin, teacher] = [await createTestStaff("ADMIN"), await createTestStaff("TEACHER")];
  await signInAndWait(page, admin);
  await openReceipt(page, payment.id);
  await undoButton(page).click();
  await expect(dialog(page)).toContainText(GOES_BACK);
  await reasonBox(page).fill(REASON);
  await setStatus(student.id, "NOT_ACTIVE", teacher);
  await inPopup(page, "Undo approval").click();

  const refused = slot(page).getByTestId("form-error");
  await expect(refused).toHaveText(`This changed since you opened it. ${CHANGED} Nothing was undone. Check it again.`);
  await expect(refused).toBeInViewport();
  await expect(dialog(page)).toHaveCount(0);
  await expect(status(page)).toHaveText("Approved");
  await expectNoSidewaysScroll(page);
  expect(await db.paymentSubmission.findUnique({ where: { id: payment.id } })).toMatchObject({ status: "APPROVED" });

  // Opened again: the new sentence, with the reason still there. Now it goes ahead.
  await undoButton(page).click();
  await expect(dialog(page)).toContainText(CHANGED);
  await expect(dialog(page)).not.toContainText("goes back");
  await expect(reasonBox(page)).toHaveValue(REASON);
  await inPopup(page, "Undo approval").click();
  await expect(slot(page).getByTestId("form-success")).toBeVisible();
  await expect(refused).toHaveCount(0);
  await expect(status(page)).toHaveText("To review");
  expect(await studentStatus(student.id)).toBe("NOT_ACTIVE");
});

test("two Admins have it open: the second one reads who undid it, and changes nothing", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const { payment, registration } = await approvedReceipt();
  const [first, second] = [await createTestStaff("ADMIN"), await createTestStaff("SUPER_ADMIN")];
  const other = await (await browser.newContext({ viewport: page.viewportSize() })).newPage();
  await signInAndWait(page, first);
  await signInAndWait(other, second);
  await openReceipt(page, payment.id);
  await openReceipt(other, payment.id);
  await undoButton(other).click();
  await reasonBox(other).fill("The second reason.");
  await undo(page);
  await expect(status(page)).toHaveText("To review");

  await inPopup(other, "Undo approval").click();
  const refused = slot(other).getByTestId("form-error");
  await expect(refused).toContainText(`This approval was already undone by ${first.name}, `);
  await expect(refused).toContainText("Nothing was changed.");
  await expect(refused).toBeInViewport();
  await expect(dialog(other)).toHaveCount(0);
  await expect(status(other)).toHaveText("To review");
  expect(await db.auditEntry.count({ where: { entityId: registration.id, action: "registration.undoApproval" } })).toBe(1);
  await other.context().close();
});

test("the site can't be reached: the popup stays, with what was typed", async ({ page }) => {
  const { payment } = await approvedReceipt();
  await signInAndWait(page, await createTestStaff("ADMIN"));
  await openReceipt(page, payment.id);
  let online = false;
  await page.route("**/payments/receipts/**", (route) => (route.request().method() === "POST" && !online ? route.abort() : route.continue()));
  await undo(page);
  await expectFieldError(reasonBox(page), "Nothing was saved. Check your connection and try again.");
  await expect(reasonBox(page)).toHaveValue(REASON);
  expect(await db.paymentSubmission.findUnique({ where: { id: payment.id } })).toMatchObject({ status: "APPROVED" });
  online = true;
  await inPopup(page, "Undo approval").click();
  await expect(status(page)).toHaveText("To review");
});

test("a PDF has to be opened again before the next decision, also when it was opened for the first one", async ({ page }) => {
  const { payment, student } = await createWaitingReceipt(tag, { file: "pdf" });
  await signInAndWait(page, await createTestStaff("ADMIN"));
  await page.clock.install({ time: new Date("2027-01-04T08:00:00Z") });
  await openReceipt(page, payment.id);
  const open = page.getByRole("link", { name: "Open the PDF in a new tab" });
  const hint = page.getByTestId("review-hint");
  await expect(hint).toHaveText("Open the PDF first.");
  await open.click();
  await expect(page.getByTestId("review-countdown").first()).toBeVisible();
  await page.clock.fastForward(6000);
  await button(page, "Approve").click();
  await expect(status(page)).toHaveText("Approved");

  await undo(page);
  await expect(status(page)).toHaveText("To review");
  await expect(hint).toHaveText("Open the PDF first.");
  const buttons = ["Approve", "Approve & next", "Decline", "Decline & next"].map((name) => button(page, name));
  for (const each of buttons) await expect(each).toBeDisabled();
  await page.clock.fastForward(60_000);
  for (const each of buttons) await expect(each).toBeDisabled();
  await open.click();
  await expect(page.getByTestId("review-countdown").first()).toBeVisible();
  await page.clock.fastForward(6000);
  for (const each of buttons) await expect(each).toBeEnabled();

  // Decided again on the same page.
  await button(page, "Decline").click();
  const declining = page.getByRole("dialog", { name: "Decline this receipt?" });
  await declining.getByRole("radio", { name: "The file isn't a payment receipt." }).check();
  await declining.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(status(page)).toHaveText("Declined");
  await expect(undoButton(page)).toHaveCount(0);
  expect(await studentStatus(student.id)).toBe("PROSPECTIVE");
});

test("the student was told already: no word about it, and a new approval starts at “Not told yet”", async ({ page }) => {
  const { payment, registration, assistant } = await approvedReceipt();
  await db.studentMessage.create({
    data: { registrationId: registration.id, receiptId: payment.id, kind: "paymentApproved", staffUserId: assistant.id },
  });
  await signInAndWait(page, await createTestStaff("ADMIN"));
  await openReceipt(page, payment.id);
  await expect(page.getByTestId("message-told")).toContainText(assistant.name);
  await undoButton(page).click();
  await expect(dialog(page)).toContainText(GOES_BACK);
  await expect(dialog(page)).not.toContainText(/told/i);
  await expect(dialog(page).locator("[data-type]")).toHaveCount(0);
  await reasonBox(page).fill(REASON);
  await inPopup(page, "Undo approval").click();
  await expect(status(page)).toHaveText("To review");
  await expect(page.getByTestId("receipt-page")).not.toContainText(/told/i);
  await expect(page.getByTestId("student-message-box")).toHaveCount(0);

  await button(page, "Approve").click();
  await expect(status(page)).toHaveText("Approved");
  await expect(page.getByTestId("message-told")).toHaveText("Not told yet");
  await page.goto("/payments/reviewed");
  await expect(row(page)).toContainText("Not told yet");
});

test("the student's edit link works again within its 48 hours, and they can cancel with it", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const { payment, registration } = await approvedReceipt();
  const thanks = `/register/new/thanks/${registration.editToken}?lang=en`;
  const visitor = await (await browser.newContext({ viewport: page.viewportSize() })).newPage();
  await visitor.goto(thanks);
  await expect(lines(visitor)).toHaveText(["Your payment is confirmed. Thank you."]);
  await expect(visitor.getByTestId("edit-response")).toHaveCount(0);

  await signInAndWait(page, await createTestStaff("ADMIN"));
  await openReceipt(page, payment.id);
  await undo(page);
  await expect(status(page)).toHaveText("To review");

  await visitor.reload();
  await expect(lines(visitor)).toHaveText([PENDING.en]);
  await expect(visitor.getByTestId("edit-response")).toBeVisible();
  await visitor.getByTestId("cancel-registration").click();
  await visitor.getByTestId("confirm-cancel").click();
  await expect(visitor.getByTestId("thanks-cancelled")).toBeVisible();
  await visitor.context().close();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Receipt not found");
});

test("nothing is cut off at 360, 768, 1024 and 1280px, in either popup", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(120_000);
  const admin = await createTestStaff("ADMIN", { name: `Weyzero Alemnesh Gebremariam ${tag}` });
  const place = await createTermAndCourse(tag);
  const longReason = `The amount on this slip and the amount in the bank differ, and ${"Woldegebrielhaileselassie".repeat(3)} is not the name we know. ${"Asked the bank on Monday; they answer in two days. ".repeat(6)}`.trim();
  const made = await createRegistration(tag, place, { name: "Gebremedhin-Woldegabriel Haileselassie", wantsScholarship: true });
  await db.student.update({
    where: { id: made.student.id },
    data: { email: `gebremedhin.woldegabriel.haileselassie.${tag}@very-long-domain-name.example.com`.toLowerCase() },
  });
  await addDeclinedReceipt(tag, made.registration, admin.id, { at: new Date(Date.now() - 24 * HOUR), ownWords: longReason });
  const payment = await addReceipt(tag, made.registration);
  await approveInDatabase({ payment, ...made }, admin);
  await signInAndWait(page, admin);

  const nothingCut = async (root: ReturnType<Page["locator"]>) => {
    await expect(root).toBeVisible();
    await expectNoSidewaysScroll(page);
    const cut = await root.evaluate((top) =>
      [top, ...top.querySelectorAll<HTMLElement>("*")].flatMap((el) => {
        const area = el.getBoundingClientRect();
        if (!area.width || getComputedStyle(el).position === "absolute") return [];
        const name = `${el.tagName} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
        if (area.right > window.innerWidth + 0.5 || area.left < -0.5) return [`${name} sticks out of the screen`];
        if (getComputedStyle(el).overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) return [`${name} is cut off`];
        return [];
      }),
    );
    expect(cut, `at ${page.viewportSize()!.width}px`).toEqual([]);
  };

  for (const [sentence, change] of [
    [GOES_BACK, null],
    ["The student's status stays Withdrawal submitted, because someone changed it after the approval.", "WITHDRAWAL_SUBMITTED"],
  ] as const) {
    if (change) await setStatus(made.student.id, change, admin);
    await openReceipt(page, payment.id);
    for (const width of [360, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      await nothingCut(page.getByTestId("receipt-page"));
      await undoButton(page).click();
      await reasonBox(page).fill(longReason);
      await expect(dialog(page)).toContainText(sentence);
      await nothingCut(dialog(page));
      const area = (await dialog(page).boundingBox())!;
      expect(area.height).toBeLessThanOrEqual(740);
      await expect(inPopup(page, "Undo approval")).toBeInViewport();
      await expect(inPopup(page, "Keep approval")).toBeInViewport();
      await inPopup(page, "Keep approval").click();
    }
  }
  await undoButton(page).click();
  await reasonBox(page).fill(longReason);
  await inPopup(page, "Undo approval").click();
  const done = slot(page).getByTestId("form-success");
  await expectMessageType(done, "success");
  for (const width of [360, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await nothingCut(page.getByTestId("receipt-page"));
  }
  await page.goto(`/students/${made.student.id}`);
  for (const width of [360, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await nothingCut(entries(page).first());
  }
});
