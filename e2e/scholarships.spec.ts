import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";
import { ensureSupportContacts } from "./existing-helpers";
import {
  createTestCourse,
  createTestStaff,
  createTestTerm,
  dropdown,
  expectNoSidewaysScroll,
  expectNothingCut,
  expectTapArea,
  openSidebar,
  pickOption,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";
import {
  addApplication,
  addDeclinedReceipt,
  addReceipt,
  createRegistration,
  createTermAndCourse,
  newPaymentToken,
  paymentDb as db,
  PRIVATE_ANSWER,
  removePaymentData,
  type TestTerm,
} from "./payment-helpers";

/** Slice 8 ticket 01: Admins see applications and claims, read an application and approve it. */

const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");
const COPY = { am, en };
const LANGS = ["am", "en"] as const;
const NO_ACCESS = "You don't have access to this page.";
const GIVE_BACK = "Covered by a scholarship. Give the money back outside the site.";

let tag: string;
let place: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  place = await createTermAndCourse(tag);
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

/** A student who applied, and nothing else unless asked for. */
async function apply(name = "Applicant", options: Parameters<typeof createRegistration>[2] & { appliedAt?: Date; needReason?: string } = {}) {
  const { appliedAt, needReason, ...registration } = options;
  const made = await createRegistration(tag, place, { name, paymentStatus: "AWAITING_SCHOLARSHIP", wantsScholarship: true, ...registration });
  const application = await addApplication(made.registration, place.course.id, { needReason, createdAt: appliedAt });
  return { ...made, application, path: `/scholarships/applications/${application.id}` };
}

/** The same with a receipt that waits. */
async function applyWithReceipt(name?: string, options: Parameters<typeof apply>[1] = {}) {
  const made = await apply(name, { ...options, paymentStatus: "PENDING_REVIEW" });
  return { ...made, receipt: await addReceipt(tag, made.registration) };
}

async function signInAs(page: Page, role: Parameters<typeof createTestStaff>[0] = "ADMIN") {
  const staff = await createTestStaff(role);
  await signInAndWait(page, staff);
  return staff;
}

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const rows = (page: Page) => page.getByTestId("scholarship-row").filter({ hasText: tag });
const approveButton = (page: Page) => page.getByRole("button", { name: "Approve", exact: true });
const message = (page: Page) => page.getByTestId("application-message");
const stored = (id: string) => db.registration.findUniqueOrThrow({ where: { id }, include: { payments: true, grant: true, student: true } });

/** As an Admin approves it, from another browser. */
async function approveElsewhere(page: Page, path: string) {
  const other = await page.context().browser()!.newPage({ baseURL: "http://127.0.0.1:3210" });
  await signInAs(other);
  await other.goto(path);
  await approveButton(other).click();
  await expect(message(other)).toContainText("Application approved.");
  await other.close();
}

test.describe("who may", () => {
  test("an Admin opens Scholarship review from the menu", async ({ page }) => {
    await apply();
    await signInAs(page);
    await (await openSidebar(page)).getByRole("link", { name: "Scholarship review" }).click();
    await expect(page).toHaveURL("/scholarships");
    await expect(heading(page)).toHaveText("Scholarship review");
    await expect(page.getByRole("link", { name: /^To review \d+$/ })).toHaveAttribute("aria-current", "page");
  });

  for (const role of ["TEACHER", "ASSISTANT"] as const) {
    test(`${role}: not in the menu, and a direct visit shows nothing of it`, async ({ page }) => {
      const { path } = await apply();
      await signInAs(page, role);
      await expect((await openSidebar(page)).getByText("Scholarship review")).toHaveCount(0);
      for (const address of ["/scholarships", "/scholarships/reviewed", path]) {
        const response = await page.goto(address);
        await expect(heading(page)).toHaveText(NO_ACCESS);
        const sent = await response!.text();
        expect(sent).not.toContain(PRIVATE_ANSWER);
        expect(sent).not.toContain(tag);
      }
    });
  }
});

test.describe("the lists", () => {
  test("applications and claims together, oldest first; each opens where it is handled", async ({ page, isMobile }) => {
    const day = 24 * 60 * 60 * 1000;
    const ago = (days: number) => new Date(Date.now() - days * day);
    const older = await apply("Older", { appliedAt: ago(900) });
    const claim = await createRegistration(tag, place, { name: "Claimer", choice: "NEXT_COURSE", paymentStatus: "AWAITING_SCHOLARSHIP", claimsSponsorship: true });
    await db.staffFlag.updateMany({ where: { registrationId: claim.registration.id }, data: { createdAt: ago(800) } });
    await apply("Newer", { appliedAt: ago(700) });
    await signInAs(page);
    await page.goto("/scholarships");

    await expect(rows(page)).toHaveCount(3);
    for (const [i, name, kind, waited] of [[0, "Older", "Application", "900 days"], [1, "Claimer", "Says they have one", "800 days"], [2, "Newer", "Application", "700 days"]] as const) {
      const row = rows(page).nth(i);
      for (const text of [`${name} ${tag}`, place.course.nameEn, place.term.label, kind, waited]) await expect(row).toContainText(text);
    }
    await expectNoSidewaysScroll(page);
    if (isMobile) await expectTapArea(rows(page).getByRole("link"));

    await rows(page).nth(1).getByRole("link").click();
    await expect(page).toHaveURL(`/students/${claim.student.id}#scholarship-claims`);
    await expect(page.getByTestId("scholarship-claim-flag")).toBeInViewport();
    await expect(page.getByRole("heading", { name: "Scholarship claims" })).toBeInViewport();

    await page.goto("/scholarships");
    await rows(page).nth(0).getByRole("link").click();
    await expect(page).toHaveURL(older.path);
    await expect(heading(page)).toHaveText(`Application from ${older.studentName}`);
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Scholarship review");
  });
});

test.describe("one application", () => {
  test("the answers with their questions, the student, the course and fee, and their courses", async ({ page }) => {
    const { path, student, studentName } = await apply("Reader", { needReason: `${PRIVATE_ANSWER}\n${"ለቤተሰቤ የምረዳው እኔ ብቻ ነኝ። ".repeat(40)}` });
    const passed = await createTestCourse(`${tag}P`, `Bible ${tag}`);
    const past = await createTestTerm(testTermLabel(tag, "Fall", 1), [passed.id]);
    const { id: termCourseId } = await db.termCourse.findFirstOrThrow({ where: { termId: past.id } });
    await db.registration.create({
      data: { studentId: student.id, termId: past.id, termCourseId, choice: "IMPORTED_HISTORY", feeAmount: 0, amountDue: 0, result: "PASSED" },
    });
    await signInAs(page, "SUPER_ADMIN");
    await page.goto(path);

    const answers = page.getByTestId("application-answers");
    for (const text of [
      "What is your situation?",
      "Not employed",
      "Can you pay the course fee without help?",
      "Only part of it",
      "Briefly explain why you need a scholarship for this course.",
      PRIVATE_ANSWER,
      "To teach the children of our church.",
      "Is there additional information you would like to share with us?",
    ]) {
      await expect(answers).toContainText(text);
    }
    const details = page.getByTestId("application-details");
    for (const text of [studentName, student.phone!, student.email!, place.term.label, place.course.nameEn, "1,600", "Waiting for scholarship"]) {
      await expect(details).toContainText(text);
    }
    const courses = page.getByTestId("application-courses").getByRole("listitem");
    await expect(courses).toHaveCount(2);
    await expect(courses.filter({ hasText: place.course.nameEn })).toContainText("This application");
    await expect(courses.filter({ hasText: passed.nameEn })).toContainText("Passed");
    await expect(page.getByTestId("application-receipt")).toHaveCount(0);
    await expect(page.getByTestId("application-scholarship")).toHaveCount(0);
    await expectNoSidewaysScroll(page);
  });

  test("a receipt and a scholarship they already have are both said", async ({ page }) => {
    const { path, receipt, student } = await applyWithReceipt();
    await db.scholarshipGrant.create({ data: { studentId: student.id, courseId: place.course.id, percent: 100 } });
    await signInAs(page);
    await page.goto(path);
    const sent = page.getByTestId("application-receipt");
    for (const text of ["This student already sent a receipt", "To review", "If you approve this application, give the money back outside the site."]) {
      await expect(sent).toContainText(text);
    }
    await expect(page.getByTestId("application-scholarship")).toContainText("This student already has a scholarship");
    await expect(page.getByTestId("application-scholarship")).toContainText(`For ${place.course.nameEn}.`);
    await sent.getByRole("link", { name: "Open receipt" }).click();
    await expect(page).toHaveURL(`/payments/receipts/${receipt.id}`);
  });

  test("cancelled meanwhile: says so and keeps the page; opened again it isn't found", async ({ page }) => {
    const { path, registration, application } = await apply();
    await signInAs(page);
    await page.goto(path);
    await db.scholarshipApplicationCourse.deleteMany({ where: { applicationId: application.id } });
    await db.scholarshipApplication.delete({ where: { id: application.id } });
    await db.registration.delete({ where: { id: registration.id } });
    await approveButton(page).click();
    await expect(message(page)).toContainText("This registration was cancelled.");
    await expect(page.getByTestId("application-answers")).toBeVisible();
    await page.goto(path);
    await expect(heading(page)).toHaveText("Application not found");
  });
});

test.describe("approving", () => {
  test("the course is covered; the message is ready, and everybody sees that the student was told", async ({ page, context, isMobile }) => {
    if (!isMobile) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const { path, registration, student, studentName } = await apply();
    const admin = await signInAs(page);
    await page.goto(path);
    await approveButton(page).click();

    await expect(message(page)).toContainText("Application approved. The scholarship covers the course.");
    await expect(page.getByTestId("application-status")).toHaveText("Approved");
    await expect(page.getByTestId("application-decision")).toContainText(`Approved by ${admin.name}, `);
    await expect(approveButton(page)).toHaveCount(0);
    await expect(page.getByTestId("application-details")).toContainText("Covered by scholarship");
    expect(await stored(registration.id)).toMatchObject({
      paymentStatus: "COVERED_BY_SCHOLARSHIP",
      amountDue: 0,
      grant: { percent: 100, status: "ACTIVE" },
      student: { status: "ACTIVE" },
    });

    const box = page.getByTestId("student-message-box");
    await expect(box.getByRole("textbox")).toHaveValue(new RegExp(`^ሰላም ${studentName}፣ ለ${place.course.nameAm} .+ የስኮላርሺፕ ማመልከቻ ተቀባይነት አግኝቷል።`));
    await box.getByRole("button", { name: "English" }).click();
    await expect(box.getByRole("textbox")).toHaveValue(
      `Hello ${studentName}, your scholarship application for ${place.course.nameEn} (${place.term.label}) was approved. You don't have to pay anything for this course. Congratulations.`,
    );
    await expect(page.getByTestId("message-told")).toHaveText("Not told yet");
    await expectNoSidewaysScroll(page);

    await page.goto("/scholarships/reviewed");
    await expect(rows(page)).toContainText(`Approved by ${admin.name}, `);
    await expect(rows(page).getByTestId("application-told")).toHaveText("Not told yet");
    await expectNoSidewaysScroll(page);
    if (!isMobile) {
      await rows(page).getByRole("link").click();
      await page.getByRole("button", { name: "Copy message" }).click();
      await expect(page.getByTestId("message-told")).toHaveText(new RegExp(`^Message: .+ by ${admin.name}$`));
      await page.goto("/scholarships/reviewed");
      await expect(rows(page).getByTestId("application-told")).toHaveText(new RegExp(`^Message: .+ by ${admin.name}$`));
    }
    await page.goto("/scholarships");
    await expect(rows(page)).toHaveCount(0);

    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("history-payment")).toContainText("Covered by scholarship");
    const entry = page.getByTestId("change-history-entry").filter({ hasText: "Covered a course with a scholarship" });
    await expect(entry).toContainText(admin.name);
    await expect(entry).toContainText("Scholarship application approved");
    await expect(page.getByRole("main")).not.toContainText(PRIVATE_ANSWER);
  });

  test("two Admins with the page open: the second reads who decided", async ({ page }) => {
    const { path, registration } = await apply();
    await signInAs(page);
    await page.goto(path);
    await approveElsewhere(page, path);
    await approveButton(page).click();
    await expect(message(page)).toContainText(/Already decided\. Approved by .+\. Nothing was changed\./);
    await expect(page.getByTestId("application-decision")).toBeVisible();
    await expect(approveButton(page)).toHaveCount(0);
    expect(await db.auditEntry.count({ where: { entityId: registration.id, action: "registration.coverByScholarship" } })).toBe(1);
  });

  test("a receipt that came in meanwhile: refused once, and then the page says it", async ({ page }) => {
    const { path, registration } = await apply();
    await signInAs(page);
    await page.goto(path);
    await addReceipt(tag, registration);
    await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "PENDING_REVIEW" } });
    await approveButton(page).click();
    await expect(message(page)).toContainText(
      "This changed since you opened it. The student sent a receipt meanwhile. Nothing was approved. Check it again.",
    );
    await expect(page.getByTestId("application-receipt")).toContainText("To review");
    await approveButton(page).click();
    await expect(message(page)).toContainText("Application approved.");
    await expect(page.getByTestId("application-receipt")).toContainText(GIVE_BACK);
  });
});

test.describe("its receipt in Payment review", () => {
  test("can't be reviewed any more, also from a page that was open; the page says to give the money back", async ({ page }) => {
    const { path, receipt, registration } = await applyWithReceipt();
    await signInAs(page, "ASSISTANT");
    await page.goto("/payments");
    const waiting = page.getByTestId("receipt-row").filter({ hasText: tag });
    await expect(waiting).toHaveCount(1);
    await page.goto(`/payments/receipts/${receipt.id}`);
    const approveReceipt = page.getByRole("button", { name: "Approve", exact: true });
    await expect(approveReceipt).toBeEnabled({ timeout: 15_000 });
    await approveElsewhere(page, path);
    await approveReceipt.click();

    await expect(page.getByTestId("receipt-message")).toContainText("A scholarship covers this course now. Nothing was changed.");
    await expect(page.getByTestId("covered-receipt")).toHaveText(GIVE_BACK);
    await expect(page.getByTestId("receipt-status")).toHaveText("Covered by scholarship");
    for (const name of ["Approve", "Approve & next", "Decline", "Back to review", "Undo approval"]) {
      await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
    }
    await expectNoSidewaysScroll(page);
    await page.goto("/payments");
    await expect(waiting).toHaveCount(0);
    expect((await stored(registration.id)).payments).toMatchObject([{ status: "PENDING" }]);
  });
});

test("nothing is cut off at 360, 768, 1024 and 1280px, on the lists, the page and its receipt", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(90_000);
  const admin = await createTestStaff("ADMIN", { name: `Weyzero Alemnesh Gebremariam ${tag}` });
  const long = "Woldegebrielhaileselassie".repeat(4);
  const { student, receipt, path } = await applyWithReceipt("Gebremedhin-Woldegabriel Haileselassie", { needReason: `${long} ${"ለቤተሰቤ የምረዳው እኔ ብቻ ነኝ። ".repeat(40)}` });
  await db.student.update({
    where: { id: student.id },
    data: { email: `gebremedhin.woldegabriel.haileselassie.${tag}@very-long-domain-name.example.com`.toLowerCase() },
  });
  await db.scholarshipGrant.create({ data: { studentId: student.id, courseId: place.course.id, percent: 100 } });
  await signInAndWait(page, admin);
  const atEveryWidth = async (address: string, shown: string) => {
    await page.goto(address);
    for (const width of [360, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByTestId(shown).filter({ hasText: tag }).first()).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectNothingCut(page.getByRole("main"));
    }
  };
  await atEveryWidth("/scholarships", "scholarship-row");
  await atEveryWidth(path, "application-page");
  await approveButton(page).click();
  await expect(message(page)).toContainText("Application approved.");
  await atEveryWidth(path, "application-page");
  await atEveryWidth("/scholarships/reviewed", "scholarship-row");
  await atEveryWidth(`/payments/receipts/${receipt.id}`, "receipt-page");
});

test.describe("on the student page", () => {
  test("another course: it stays covered; a cancel says that the scholarship stays", async ({ page }) => {
    const { path, student, registration } = await applyWithReceipt();
    const later = await createTestTerm(testTermLabel(tag, "Spring", 1), [place.course.id], { fee: 2000 });
    await signInAs(page);
    await page.goto(path);
    await approveButton(page).click();
    await expect(message(page)).toContainText("Application approved.");
    await page.goto(`/students/${student.id}`);

    await page.getByRole("button", { name: /^Change course or term/ }).click();
    const change = page.getByRole("dialog", { name: "Change course or term" });
    await pickOption(dropdown(change, "termId"), later.id);
    await expect(change).toContainText("It stays covered by the scholarship. Nothing is due.");
    await expect(change).toContainText("The receipt stays with it.");
    await expect(change).not.toContainText(/paid|birr\./);
    await change.getByRole("button", { name: "Save change" }).click();
    await expect(page.getByTestId("history-message")).toContainText("Changed to ");
    await expect(page.getByTestId("history-payment")).toContainText("Covered by scholarship");
    expect(await stored(registration.id)).toMatchObject({ amountDue: 0, paymentStatus: "COVERED_BY_SCHOLARSHIP" });

    await page.getByRole("button", { name: /^Cancel registration/ }).first().click();
    const cancel = page.getByRole("dialog", { name: "Cancel this registration?" });
    for (const text of [
      "Their receipt is deleted too. Give the money back outside the site first.",
      "Their scholarship application is deleted too.",
      "The scholarship itself stays.",
    ]) {
      await expect(cancel).toContainText(text);
    }
    await expect(cancel.getByRole("checkbox")).toHaveCount(0); // "Also delete this student"
    await cancel.getByRole("textbox").fill("Moved away.");
    await cancel.getByRole("button", { name: "Cancel registration" }).click();
    await expect(page.getByTestId("cancelled-message")).toBeVisible();
    await expect(page.getByTestId("change-history-entry").filter({ hasText: "Cancelled a registration" })).toContainText("Covered by scholarship");
    expect(await db.scholarshipGrant.findMany({ where: { studentId: student.id } })).toMatchObject([{ status: "ACTIVE", registrationId: null }]);
  });
});

test.describe("the student never sees it", () => {
  const forms = [
    { form: "new", choice: "NEW_STUDENT" },
    { form: "existing", choice: "NEXT_COURSE" },
  ] as const;
  const mainText = async (page: Page, address: string) => {
    await page.goto(address);
    await expect(heading(page)).toBeVisible();
    return page.getByRole("main").innerText();
  };

  for (const { form, choice } of forms) {
    for (const withReceipt of [false, true]) {
      test(`${form} form, ${withReceipt ? "with" : "without"} a receipt: the whole thank-you page reads the same, in both languages`, async ({ page }) => {
        await ensureSupportContacts();
        const { registration, path } = await apply("Hidden", { choice, paymentStatus: withReceipt ? "PENDING_REVIEW" : "AWAITING_SCHOLARSHIP" });
        if (withReceipt) await addReceipt(tag, registration);
        const thanks = (lang: string) => `/register/${form}/thanks/${registration.editToken}?lang=${lang}`;
        const statusLines = page.getByTestId("thanks-status-line");
        const expected = { am: "", en: "" };
        for (const lang of LANGS) {
          await page.goto(thanks(lang));
          expected[lang] = await statusLines.innerText();
          expect(expected[lang]).toBe(COPY[lang].newForm.thanks[withReceipt ? "statusBoth" : "statusScholarship"]);
        }
        // The page once the edit link has ended, which is all an approval may do.
        const live = registration.editTokenExpiresAt!;
        await db.registration.update({ where: { id: registration.id }, data: { editTokenExpiresAt: new Date(Date.now() - 60_000) } });
        const ended = { am: await mainText(page, thanks("am")), en: await mainText(page, thanks("en")) };
        await db.registration.update({ where: { id: registration.id }, data: { editTokenExpiresAt: live } });

        await approveElsewhere(page, path);
        for (const lang of LANGS) {
          expect(await mainText(page, thanks(lang))).toBe(ended[lang]);
          await expect(statusLines).toHaveText(expected[lang]);
          expect(await page.content()).not.toMatch(/COVERED_BY|covered/i);
        }
      });
    }
  }

  for (const lang of LANGS) {
    test(`${lang}: the payment page reads the same after a declined receipt, and quietly takes no new one`, async ({ page }) => {
      await ensureSupportContacts();
      const { registration, path } = await apply("Declined");
      await addDeclinedReceipt(tag, registration, (await createTestStaff("ASSISTANT")).id);
      const { paymentToken } = await stored(registration.id);
      const address = `/register/payment/${paymentToken}?lang=${lang}`;
      const before = await mainText(page, address);
      await approveElsewhere(page, path);
      expect(await mainText(page, address)).toBe(before);
      expect(await page.content()).not.toMatch(/covered/i);

      await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
      await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("send-receipt").click();
      await expect(page.getByTestId("payment-status")).toHaveText(COPY[lang].newForm.thanks.received);
      await expect(page.getByTestId("payment-form")).toHaveCount(0);
      await expect(page.getByRole("main")).not.toContainText(/scholarship|ስኮላርሺፕ|covered/i);
      expect((await stored(registration.id)).payments).toMatchObject([{ status: "DECLINED" }]);
    });
  }

  test("an edit that was open is refused as after an approved receipt", async ({ page }) => {
    await ensureSupportContacts();
    const covered = await apply("Covered", { paymentToken: newPaymentToken() });
    const paid = await createRegistration(tag, place, { name: "Paid", paymentStatus: "PENDING_REVIEW", wantsScholarship: true });
    const errorAfter = async (editToken: string, end: () => Promise<unknown>) => {
      await page.goto(`/register/new/thanks/${editToken}?lang=en`);
      await page.getByTestId("cancel-registration").click();
      await end();
      await page.getByTestId("confirm-cancel").click();
      const error = page.getByTestId("cancel-error");
      await expect(error).toBeVisible();
      return error.innerText();
    };
    const afterReceipt = await errorAfter(paid.registration.editToken!, () =>
      db.registration.update({ where: { id: paid.registration.id }, data: { paymentStatus: "APPROVED" } }),
    );
    expect(await errorAfter(covered.registration.editToken!, () => approveElsewhere(page, covered.path))).toBe(afterReceipt);
    expect((await stored(covered.registration.id)).paymentStatus).toBe("COVERED_BY_SCHOLARSHIP");
  });
});
