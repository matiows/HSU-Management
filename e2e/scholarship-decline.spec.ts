import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";
import { ensureSupportContacts } from "./existing-helpers";
import { createTestStaff, expectNoSidewaysScroll, expectNothingCut, expectTapArea, signInAndWait, testTag } from "./helpers";
import {
  addDeclinedReceipt,
  addReceipt,
  createTermAndCourse,
  paymentDb as db,
  PRIVATE_ANSWER,
  removePaymentData,
  type TestTerm,
} from "./payment-helpers";
import {
  applyFor,
  applyWithReceiptFor,
  approveElsewhere,
  backElsewhere,
  decisionButton,
  decisionMessage as message,
  declineElsewhere,
  declineHere,
  declinePopup as popup,
  signInAs,
} from "./scholarship-helpers";

/** Slice 8 ticket 02: an Admin declines an application, the student is asked to pay, and a decline can be taken back. */

const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");
const COPY = { am, en };
const LANGS = ["am", "en"] as const;
const SITE = "http://127.0.0.1:3210";
const ALREADY_PAID = "Already paid: nothing to ask for.";

let tag: string;
let place: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  place = await createTermAndCourse(tag);
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const apply = (name?: string, options?: Parameters<typeof applyFor>[3]) => applyFor(tag, place, name, options);
const applyWithReceipt = (name?: string, options?: Parameters<typeof applyFor>[3]) => applyWithReceiptFor(tag, place, name, options);
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const status = (page: Page) => page.getByTestId("application-status");
const after = (page: Page) => page.getByTestId("application-after");
const told = (page: Page) => page.getByTestId("message-told");
const box = (page: Page) => page.getByTestId("student-message-box").getByRole("textbox", { name: "Message" });
const reviewed = (page: Page) => page.getByTestId("scholarship-row").filter({ hasText: tag });
const notPaid = (page: Page) => page.getByTestId("not-paid-row").filter({ hasText: tag });
const receipts = (page: Page) => page.getByTestId("receipt-row").filter({ hasText: tag });
const inPopup = (page: Page, name: string) => popup(page).getByRole("button", { name, exact: true });
const stored = (id: string) => db.registration.findUniqueOrThrow({ where: { id }, include: { payments: true, scholarshipApplications: true, student: true } });
const linkOf = async (id: string) => `${SITE}/register/payment/${(await stored(id)).paymentToken}`;
const english = (page: Page) => page.getByTestId("student-message-box").getByRole("button", { name: "English" }).click();

test.describe("declining", () => {
  test("no receipt: the popup says it, and the student is asked to pay", async ({ page, context, isMobile }) => {
    if (!isMobile) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const { path, registration, student, studentName } = await apply("Payer", { source: "CSV_IMPORT" });
    const admin = await signInAs(page);
    await page.goto(path);
    if (isMobile) for (const name of ["Approve", "Decline"] as const) await expectTapArea(decisionButton(page, name));

    await decisionButton(page, "Decline").click();
    for (const text of [studentName, `${place.course.nameEn} · ${place.term.label}`]) await expect(popup(page)).toContainText(text);
    await expect(popup(page)).toContainText("The student is asked to pay 1,600 birr. Until they send a receipt, they are in “Not paid” in Payment review.");
    await inPopup(page, "Cancel").click();
    await expect(popup(page)).toBeHidden();
    expect((await stored(registration.id)).scholarshipApplications).toMatchObject([{ status: "PENDING" }]);

    await declineHere(page);
    await expect(popup(page)).toBeHidden();
    await expect(status(page)).toHaveText("Declined");
    await expect(page.getByTestId("application-decision")).toContainText(`Declined by ${admin.name}, `);
    await expect(after(page)).toHaveText("The student still has to pay 1,600 birr. They are in “Not paid” in Payment review.");
    for (const name of ["Approve", "Decline"] as const) await expect(decisionButton(page, name)).toHaveCount(0);
    await expect(page.getByTestId("application-details")).toContainText("Not paid");
    const link = await linkOf(registration.id);
    await expect(box(page)).toHaveValue(new RegExp(`^ሰላም ${studentName}፣ .+ ማመልከቻ በዚህ ጊዜ ተቀባይነት አላገኘም። .+ 1,600 ብር .+${link.slice(-20)}$`));
    await english(page);
    await expect(box(page)).toHaveValue(
      `Hello ${studentName}, your scholarship application for ${place.course.nameEn} (${place.term.label}) wasn't approved this time. To keep your registration, pay 1,600 birr and upload the receipt screenshot with this link: ${link}`,
    );
    await expect(told(page)).toHaveText("Not told yet");
    await expectNoSidewaysScroll(page);
    expect(await stored(registration.id)).toMatchObject({ paymentStatus: "NOT_SUBMITTED", amountDue: 1600, student: { status: student.status } });

    await page.goto("/scholarships/reviewed");
    await expect(reviewed(page)).toContainText(`Declined by ${admin.name}, `);
    await expect(reviewed(page).getByTestId("application-told")).toHaveText("Not told yet");
    await page.goto("/payments/not-paid");
    await expect(page.getByRole("main")).toContainText(
      "Students whose receipt or scholarship application was declined, or who were sent a payment link. They leave this list when they send a receipt.",
    );
    await expect(notPaid(page).getByTestId("not-paid-payment")).toHaveText("Not paid");
    await expect(notPaid(page).getByTestId("not-paid-waiting")).toHaveText(/^Waiting (less than 1 minute|\d minutes?)$/);
    await expect(notPaid(page).getByTestId("not-paid-told")).toHaveText("Not told yet");

    if (!isMobile) {
      await page.goto(path);
      await page.getByRole("button", { name: "Copy message" }).click();
      const date = new RegExp(`^Message: .+ by ${admin.name}$`);
      await expect(told(page)).toHaveText(date);
      await page.goto("/scholarships/reviewed");
      await expect(reviewed(page).getByTestId("application-told")).toHaveText(date);
      await page.goto("/payments/not-paid");
      await expect(notPaid(page).getByTestId("not-paid-told")).toHaveText(date);
    }

    await page.goto(`/students/${student.id}`);
    const entry = page.getByTestId("change-history-entry").filter({ hasText: "Declined a scholarship application" });
    await expect(entry).toContainText(admin.name);
    await expect(entry).toContainText(`${place.course.nameEn} · ${place.term.label}`);
    await expect(page.getByRole("main")).not.toContainText(PRIVATE_ANSWER);
  });

  test("a receipt that waits: it stays in “To review” as the payment", async ({ page }) => {
    const { path, studentName, registration } = await applyWithReceipt();
    await signInAs(page);
    await page.goto(path);
    await decisionButton(page, "Decline").click();
    await expect(popup(page)).toContainText("The receipt they sent is reviewed as the payment. The student isn't asked to pay again.");
    await inPopup(page, "Decline").click();
    await expect(message(page)).toContainText("Application declined.");
    await expect(after(page)).toHaveText("Their receipt is reviewed as the payment.");
    await expect(page.getByTestId("application-receipt")).toContainText("To review");
    await expect(page.getByTestId("application-receipt")).not.toContainText("If you approve");
    await english(page);
    await expect(box(page)).toHaveValue(
      `Hello ${studentName}, your scholarship application for ${place.course.nameEn} (${place.term.label}) wasn't approved this time. The receipt you already sent will be reviewed as your payment, so you don't need to pay again.`,
    );
    await page.goto("/payments");
    await expect(receipts(page)).toHaveCount(1);
    await page.goto("/payments/not-paid");
    await expect(notPaid(page)).toHaveCount(0);
    expect((await stored(registration.id)).paymentStatus).toBe("PENDING_REVIEW");
  });

  test("a receipt that was approved: already paid, nothing to ask for", async ({ page }) => {
    const { path, receipt, registration } = await applyWithReceipt();
    await db.paymentSubmission.update({ where: { id: receipt.id }, data: { status: "APPROVED", reviewedAt: new Date() } });
    await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "APPROVED" } });
    await signInAs(page);
    await page.goto(path);
    await decisionButton(page, "Decline").click();
    await expect(popup(page)).toContainText(ALREADY_PAID);
    await inPopup(page, "Decline").click();
    await expect(after(page)).toHaveText(ALREADY_PAID);
    await expect(page.getByTestId("application-details")).toContainText("Paid");
    await english(page);
    await expect(box(page)).toHaveValue(/so you don't need to pay again\.$/);
    expect((await stored(registration.id)).paymentStatus).toBe("APPROVED");
  });

  test("a receipt that was declined before: like no receipt", async ({ page }) => {
    const { path, registration } = await apply();
    await addDeclinedReceipt(tag, registration, (await createTestStaff("ASSISTANT")).id, { at: new Date(Date.now() - 50 * 60 * 60 * 1000) });
    await signInAs(page);
    await page.goto(path);
    await decisionButton(page, "Decline").click();
    await expect(popup(page)).toContainText("Their receipt was declined, so the student is asked to pay 1,600 birr. They stay in “Not paid” in Payment review.");
    await inPopup(page, "Decline").click();
    await expect(box(page)).toHaveValue(new RegExp(`${(await linkOf(registration.id)).slice(-20)}$`));
    await page.goto("/payments/not-paid");
    await expect(notPaid(page).getByTestId("not-paid-payment")).toHaveText("Receipt declined");
    await expect(notPaid(page).getByTestId("not-paid-waiting")).toHaveText(/^Waiting (less than 1 minute|\d minutes?)$/);
  });
});

test.describe("things that changed meanwhile", () => {
  test("two Admins with the page open: the second reads who decided", async ({ page }) => {
    const { path, registration } = await apply();
    await signInAs(page);
    await page.goto(path);
    await decisionButton(page, "Decline").click();
    await declineElsewhere(page, path);
    await inPopup(page, "Decline").click();
    await expect(popup(page)).toBeHidden();
    await expect(message(page)).toContainText(/Already decided\. Declined by .+\. Nothing was changed\./);
    await expect(status(page)).toHaveText("Declined");
    expect(await db.auditEntry.count({ where: { entityId: registration.id, action: "registration.declineApplication" } })).toBe(1);
  });

  test("approved by a colleague: it stays approved", async ({ page }) => {
    const { path, registration } = await apply();
    await signInAs(page);
    await page.goto(path);
    await approveElsewhere(page, path);
    await decisionButton(page, "Decline").click();
    await inPopup(page, "Decline").click();
    await expect(message(page)).toContainText(/Already decided\. Approved by .+\. Nothing was changed\./);
    await expect(status(page)).toHaveText("Approved");
    expect((await stored(registration.id)).paymentStatus).toBe("COVERED_BY_SCHOLARSHIP");
  });

  test("a receipt came in: refused once, and then the popup says what is true now", async ({ page }) => {
    const { path, registration } = await apply();
    await signInAs(page);
    await page.goto(path);
    await addReceipt(tag, registration);
    await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "PENDING_REVIEW" } });
    await decisionButton(page, "Decline").click();
    await inPopup(page, "Decline").click();
    await expect(message(page)).toContainText(
      "This changed since you opened it. The student sent a receipt meanwhile. Nothing was declined. Check it again.",
    );
    await decisionButton(page, "Decline").click();
    await expect(popup(page)).toContainText("The receipt they sent is reviewed as the payment.");
    await inPopup(page, "Decline").click();
    await expect(message(page)).toContainText("Application declined.");
  });

  test("the site can't be reached: the popup stays and says so", async ({ page }) => {
    const { path } = await apply();
    await signInAs(page);
    await page.goto(path);
    let online = false;
    await page.route("**/scholarships/applications/**", (route) => (route.request().method() === "POST" && !online ? route.abort() : route.continue()));
    await decisionButton(page, "Decline").click();
    await inPopup(page, "Decline").click();
    await expect(popup(page).getByTestId("form-error")).toHaveText("Nothing was saved. Check your connection and try again.");
    online = true;
    await inPopup(page, "Decline").click();
    await expect(message(page)).toContainText("Application declined.");
  });
});

test.describe("back to review", () => {
  test("it waits again, as before the decline; a student who was told already is said, before and after", async ({ page, isMobile }) => {
    const { path, registration } = await apply();
    const admin = await signInAs(page);
    await page.goto(path);
    await declineHere(page);
    await expect(page.getByTestId("already-told")).toHaveCount(0);
    await db.studentMessage.create({ data: { registrationId: registration.id, staffUserId: admin.id, kind: "scholarshipDeclined" } });
    await page.reload();
    const warning = new RegExp(`^The student was already told on \\d+ \\w+, by ${admin.name}, that this application wasn't approved\\.$`);
    await expect(page.getByTestId("already-told")).toHaveText(warning);
    if (isMobile) await expectTapArea(decisionButton(page, "Back to review"));
    await decisionButton(page, "Back to review").click();

    await expect(message(page)).toContainText("The application waits for review again.");
    await expect(status(page)).toHaveText("To review");
    await expect(page.getByTestId("already-told")).toHaveText(warning);
    for (const name of ["Approve", "Decline"] as const) await expect(decisionButton(page, name)).toBeVisible();
    await expect(page.getByTestId("student-message-box")).toHaveCount(0);
    await expect(page.getByTestId("application-details")).toContainText("Waiting for scholarship");
    expect((await stored(registration.id)).paymentStatus).toBe("AWAITING_SCHOLARSHIP");
    await page.goto("/scholarships");
    await expect(reviewed(page)).toHaveCount(1);
    await page.goto("/payments/not-paid");
    await expect(notPaid(page)).toHaveCount(0);

    // Declined again: they weren't told of this one.
    await page.goto(path);
    await declineHere(page);
    await expect(told(page)).toHaveText("Not told yet");
    await page.goto("/scholarships/reviewed");
    await expect(reviewed(page).getByTestId("application-told")).toHaveText("Not told yet");
    await page.goto("/payments/not-paid");
    await expect(notPaid(page).getByTestId("not-paid-told")).toHaveText("Not told yet");
  });

  test("the student sent a receipt since: the page shows it, it stays in Payment review, and an approval gives the money back", async ({ page }) => {
    const { path, registration } = await apply();
    await signInAs(page);
    await page.goto(path);
    await declineHere(page);
    await addReceipt(tag, registration);
    await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "PENDING_REVIEW" } });
    await page.goto(path);
    await expect(page.getByTestId("application-receipt")).toContainText("To review");
    await expect(after(page)).toHaveText("Their receipt is reviewed as the payment.");
    await decisionButton(page, "Back to review").click();
    await expect(message(page)).toContainText("The application waits for review again.");
    await expect(page.getByTestId("application-receipt")).toContainText("If you approve this application, give the money back outside the site.");
    await page.goto("/payments");
    await expect(receipts(page)).toHaveCount(1);
    await page.goto(path);
    await decisionButton(page, "Approve").click();
    await expect(message(page)).toContainText("Application approved.");
    await expect(page.getByTestId("application-receipt")).toContainText("Covered by a scholarship. Give the money back outside the site.");
  });

  test("put back by a colleague meanwhile: says who", async ({ page }) => {
    const { path } = await apply();
    await signInAs(page);
    await page.goto(path);
    await declineHere(page);
    await backElsewhere(page, path);
    await decisionButton(page, "Back to review").click();
    await expect(message(page)).toContainText(/This application was already put back to review by .+\. Nothing was changed\./);
    await expect(status(page)).toHaveText("To review");
  });
});

test.describe("what the student sees", () => {
  const forms = [
    { form: "new", choice: "NEW_STUDENT" },
    { form: "existing", choice: "NEXT_COURSE" },
  ] as const;
  const mainText = async (page: Page, address: string) => {
    await page.goto(address);
    await expect(heading(page)).toBeVisible();
    return page.getByRole("main").innerText();
  };
  const NEVER = /scholarship|ስኮላርሺፕ|ማመልከቻ|declined/i;

  for (const { form, choice } of forms) {
    test(`${form} form, no receipt: only that the payment is missing, with the link; back to review it reads as before`, async ({ page }) => {
      await ensureSupportContacts();
      const { registration, path } = await apply("Hidden", { choice });
      const thanks = (lang: string) => `/register/${form}/thanks/${registration.editToken}?lang=${lang}`;
      const lines = page.getByTestId("thanks-status-line");
      const before = { am: await mainText(page, thanks("am")), en: await mainText(page, thanks("en")) };
      await declineElsewhere(page, path);
      for (const lang of LANGS) {
        expect(await mainText(page, thanks(lang))).not.toMatch(NEVER);
        await expect(lines).toHaveText([COPY[lang].newForm.thanks.statusUnpaid]);
        await expect(page.getByTestId("cancel-registration")).toHaveCount(0);
        await expectNoSidewaysScroll(page);
      }
      await page.getByRole("link", { name: en.newForm.thanks.uploadReceipt }).click();
      await expect(page).toHaveURL(new RegExp((await linkOf(registration.id)).slice(-30)));
      await expect(page.getByRole("main")).toContainText("1,600");
      await expect(page.getByRole("main")).not.toContainText(NEVER);

      await backElsewhere(page, path);
      for (const lang of LANGS) expect(await mainText(page, thanks(lang))).toBe(before[lang]);
      // The payment page takes none meanwhile.
      await page.goto(await linkOf(registration.id));
      await expect(page.getByTestId("payment-form")).toHaveCount(0);
    });

    test(`${form} form, with a receipt: only about the receipt`, async ({ page }) => {
      await ensureSupportContacts();
      const { registration, path } = await applyWithReceipt("Hidden", { choice });
      await declineElsewhere(page, path);
      for (const lang of LANGS) {
        expect(await mainText(page, `/register/${form}/thanks/${registration.editToken}?lang=${lang}`)).not.toMatch(NEVER);
        await expect(page.getByTestId("thanks-status-line")).toHaveText([COPY[lang].newForm.thanks.statusReceipt]);
      }
    });
  }

  test("they pay with the link from the message, and the receipt waits in Payment review", async ({ page }) => {
    const { registration, path } = await apply("Payer");
    await signInAs(page);
    await page.goto(path);
    await declineHere(page);
    await page.goto(`${await linkOf(registration.id)}?lang=en`);
    await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
    await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("send-receipt").click();
    await expect(page.getByTestId("payment-form")).toHaveCount(0);
    await expect.poll(async () => (await stored(registration.id)).paymentStatus).toBe("PENDING_REVIEW");
    await page.goto("/payments");
    await expect(receipts(page)).toHaveCount(1);
    // Nobody told them of the decline yet: now with the message for who sent a receipt.
    await page.goto(path);
    await english(page);
    await expect(box(page)).toHaveValue(/so you don't need to pay again\.$/);
    await expect(told(page)).toHaveText("Not told yet");
  });
});

test("beside long answers the buttons come into view with a short scroll, however much there is to warn about", async ({ page, isMobile }) => {
  test.skip(isMobile, "one column: they come after the answers");
  const long = "ለቤተሰቤ የምረዳው እኔ ብቻ ነኝ። ".repeat(40);
  const { path, student, registration, application } = await applyWithReceipt("Gebremedhin-Woldegabriel Haileselassie");
  await db.scholarshipApplication.update({
    where: { id: application.id },
    data: { answers: { situation: "not_employed", canPay: "part", needReason: long, courseHelp: long, other: long } },
  });
  await db.scholarshipGrant.create({ data: { studentId: student.id, courseId: place.course.id, percent: 100 } });
  const admin = await signInAs(page);
  await db.studentMessage.create({ data: { registrationId: registration.id, staffUserId: admin.id, kind: "scholarshipDeclined" } });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(path);
  await expect(page.getByTestId("already-told")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 500));
  for (const name of ["Approve", "Decline"] as const) await expect(decisionButton(page, name)).toBeInViewport({ ratio: 1 });
});

test("nothing is cut off at 360, 768, 1024 and 1280px, with the popup and after the decline", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(90_000);
  const admin = await createTestStaff("ADMIN", { name: `Weyzero Alemnesh Gebremariam ${tag}` });
  const { student, registration, path } = await apply("Gebremedhin-Woldegabriel Haileselassie", {
    needReason: `${"Woldegebrielhaileselassie".repeat(4)} ${"ለቤተሰቤ የምረዳው እኔ ብቻ ነኝ። ".repeat(40)}`,
  });
  await db.student.update({
    where: { id: student.id },
    data: { email: `gebremedhin.woldegabriel.haileselassie.${tag}@very-long-domain-name.example.com`.toLowerCase() },
  });
  await db.studentMessage.create({ data: { registrationId: registration.id, staffUserId: admin.id, kind: "scholarshipDeclined" } });
  await signInAndWait(page, admin);
  const atEveryWidth = async (check: () => Promise<void>) => {
    for (const width of [360, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await check();
      await expectNoSidewaysScroll(page);
    }
  };
  const whole = async () => {
    await expect(page.getByTestId("application-page")).toBeVisible();
    await expectNothingCut(page.getByRole("main"));
  };
  await page.goto(path);
  await atEveryWidth(whole);
  await decisionButton(page, "Decline").click();
  await atEveryWidth(async () => {
    await expect(popup(page)).toBeInViewport({ ratio: 1 });
    await expectNothingCut(popup(page));
  });
  await inPopup(page, "Decline").click();
  await expect(message(page)).toContainText("Application declined.");
  await atEveryWidth(whole);
  await page.goto("/scholarships/reviewed");
  await atEveryWidth(async () => {
    await expect(reviewed(page)).toBeVisible();
    await expectNothingCut(page.getByRole("main"));
  });
});
