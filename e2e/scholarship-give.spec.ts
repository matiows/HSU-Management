import { expect, test, type Page } from "@playwright/test";
import { amStaffMessages } from "../src/i18n/am";
import { addPastRegistration } from "./existing-helpers";
import {
  createTestCourses,
  createTestStaff,
  dropdown,
  expectBeside,
  expectNoSidewaysScroll,
  expectNothingCut,
  expectPicked,
  expectTapArea,
  openDropdown,
  pickOption,
  signInAndWait,
  testTag,
} from "./helpers";
import {
  addApplication,
  addReceipt,
  createRegistration,
  createTermAndCourse,
  paymentDb as db,
  removePaymentData,
  type TestTerm,
} from "./payment-helpers";
import { approveElsewhere, signInAs } from "./scholarship-helpers";

/** Slice 8 ticket 03: an Admin gives a scholarship without an application, from the student's page or from their claim. */

const NOTE = "Had one before this site.";
const NONE = "Says they have a scholarship, but none is on file";
const WAITS = "An application for this course waits for review. Decide it there: nothing is given here.";
const MONEY_BACK = "A receipt for this course waits for review. If you give the scholarship, give the money back outside the site.";
const ONLY_ONE = "They have a scholarship already, so a second one can't be given.";

let tag: string;
let place: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  place = await createTermAndCourse(tag);
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

type Options = Parameters<typeof createRegistration>[2];
/** Registered with this site, and still to pay. */
const register = (name = "Holder", options: Options = {}) =>
  createRegistration(tag, place, { name, choice: "NEXT_COURSE", paymentStatus: "NOT_SUBMITTED", ...options });
const claims = (name = "Claimer", options: Options = {}) =>
  register(name, { claimsSponsorship: true, paymentStatus: "AWAITING_SCHOLARSHIP", ...options });
/** The scholarship they have, or had. */
const hasOne = (studentId: string, grantedById: string, more: Partial<Parameters<typeof db.scholarshipGrant.create>[0]["data"]> = {}) =>
  db.scholarshipGrant.create({
    data: { studentId, courseId: place.course.id, percent: 100, grantedById, note: "Kept from before.", createdAt: new Date("2026-10-05T09:00:00Z"), ...more } as never,
  });

const section = (page: Page) => page.locator("#scholarship");
const standing = (page: Page) => section(page).getByTestId("scholarship-standing");
const waiting = (page: Page) => section(page).getByTestId("scholarship-waiting");
const covered = (page: Page) => section(page).getByTestId("scholarship-covered");
const result = (page: Page) => section(page).getByTestId("scholarship-message");
const claimBox = (page: Page) => page.getByTestId("scholarship-claim-flag");
const refused = (page: Page) => page.getByTestId("flags-message").getByTestId("form-error");
const messageBox = (page: Page) => page.getByTestId("student-message-box");
const giveButton = (page: Page) => section(page).getByRole("button", { name: "Give scholarship" });
const popup = (page: Page) => page.getByRole("dialog", { name: "Give a scholarship" });
const samePopup = (page: Page) => page.getByRole("dialog", { name: "Cover with their scholarship" });
const today = () => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Addis_Ababa" }).format(new Date());

/** Writes the note and gives it, in the open popup. */
async function giveIt(page: Page, note = NOTE) {
  await popup(page).getByLabel("Note").fill(note);
  await popup(page).getByRole("button", { name: "Give scholarship" }).click();
}

test.describe("the section “Scholarship”", () => {
  // One after theirs, so that the popup always asks which course: other tests' courses come and go meanwhile.
  test.beforeEach(async () => {
    await createTestCourses([{ tag: `${tag}Z`, nameEn: `After ${tag}` }]);
  });

  test("for the course they take next: it waits, there is no message, and no second one", async ({ page, isMobile }) => {
    const [first, next] = await createTestCourses([
      { tag: `${tag}A`, nameEn: `First ${tag}` },
      { tag: `${tag}B`, nameEn: `Next ${tag}` },
    ]);
    const student = await db.student.create({ data: { firstName: "Waiter", lastName: tag, source: "CSV_IMPORT", status: "NOT_ACTIVE" } });
    await addPastRegistration(tag, student.id, first.id, "PASSED");
    const admin = await signInAs(page);
    await page.goto(`/students/${student.id}`);
    await expect(standing(page)).toHaveText("No scholarship on file.");
    await expect(page.getByRole("main")).not.toContainText("Scholarship details come later");
    if (isMobile) await expectTapArea(giveButton(page));

    await giveButton(page).click();
    await expect(popup(page)).toContainText(`Waiter ${tag}`);
    await expect(popup(page)).toContainText(`${next.nameEn} · not registered yet`);
    await expect(popup(page)).toContainText(`Will cover ${next.nameEn} when they register. Nothing changes until then, and there is no message for the student.`);
    await popup(page).getByRole("button", { name: "Give scholarship" }).click();
    await expect(popup(page).getByTestId("field-error")).toHaveText("Write a short note.");
    await giveIt(page);

    await expect(result(page)).toHaveText(`Scholarship given. It will cover ${next.nameEn} when they register.`);
    await expect(result(page)).toBeInViewport();
    await expect(standing(page)).toHaveText(`Has a scholarship since ${today()}, given by ${admin.name}.`);
    await expect(waiting(page)).toHaveText(`Will cover ${next.nameEn} when they register.`);
    await expect(section(page).getByTestId("scholarship-note")).toContainText(NOTE);
    await expect(section(page)).toContainText(ONLY_ONE);
    await expect(section(page).getByRole("button")).toHaveText(["End scholarship"]);
    await expect(messageBox(page)).toHaveCount(0);
    await expectNoSidewaysScroll(page);
    expect(await db.scholarshipGrant.findMany({ where: { studentId: student.id } })).toMatchObject([
      { courseId: next.id, registrationId: null, status: "ACTIVE", percent: 100, grantedById: admin.id, note: NOTE },
    ]);

    await page.reload();
    const entry = page.getByTestId("change-history-entry").filter({ hasText: "Gave a scholarship" });
    await expect(entry).toContainText(admin.name);
    await expect(entry).toContainText(`Will cover ${next.nameEn} when they register.`);
    await expect(page.getByTestId("change-history")).not.toContainText(NOTE);
  });

  test("for a course they are registered for: covered at once, and message 4 is ready", async ({ page, context, isMobile }) => {
    if (!isMobile) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const { student, registration, studentName } = await register();
    const admin = await signInAs(page, "SUPER_ADMIN");
    await page.goto(`/students/${student.id}`);
    await giveButton(page).click();
    // Also the course after it is offered, so the Admin picks.
    await popup(page).getByRole("button", { name: "Give scholarship" }).click();
    await expect(popup(page)).toContainText("Pick a course.");
    const list = await openDropdown(dropdown(popup(page), "course"));
    await expect(list.getByRole("option").first()).toContainText(place.course.nameEn);
    await expect(list.getByRole("option").first()).toContainText(`Registered · ${place.term.label}`);
    await page.keyboard.press("Escape");
    await pickOption(dropdown(popup(page), "course"), registration.id);
    await expect(popup(page)).toContainText(`${place.course.nameEn} is covered at once: the student doesn't have to pay 1,600 birr.`);
    await expect(popup(page)).toContainText("You get a message to send to the student.");
    await giveIt(page);

    await expect(popup(page)).toBeHidden();
    await expect(result(page)).toHaveText(`The scholarship covers ${place.course.nameEn}. The message for the student is below.`);
    const row = covered(page);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(`${place.course.nameEn} · ${place.term.label}`);
    await expect(row).toContainText(`Covered ${today()} by ${admin.name}`);
    await expect(row.getByTestId("scholarship-told")).toHaveText("Not told yet");
    await expect(row.getByTestId("scholarship-note")).toContainText(NOTE);
    await expect(section(page)).toContainText(ONLY_ONE);
    await expect(page.getByTestId("history-payment")).toContainText("Covered by scholarship");
    // The box "Status" follows: with the old one still in it, "Save status" would take Active back.
    const statusForm = page.getByTestId("status-form");
    await expectPicked(dropdown(statusForm, "status"), "ACTIVE");
    await expect(statusForm.getByRole("button", { name: "Save status" })).toBeDisabled();

    const field = messageBox(page).getByRole("textbox", { name: "Message" });
    await expect(field).toBeInViewport({ ratio: 1 });
    const inAmharic = amStaffMessages.texts.scholarshipCovers
      .replace("{name}", studentName)
      .replace("{course}", place.course.nameAm)
      .replace("{term}", place.term.label);
    await expect(field).toHaveValue(inAmharic);
    await messageBox(page).getByRole("button", { name: "English" }).click();
    await expect(field).toHaveValue(
      `Hello ${studentName}, your scholarship covers ${place.course.nameEn} (${place.term.label}). You don't have to pay anything for this course.`,
    );
    await expectNoSidewaysScroll(page);
    expect(await db.registration.findUniqueOrThrow({ where: { id: registration.id }, include: { student: true } })).toMatchObject({
      paymentStatus: "COVERED_BY_SCHOLARSHIP",
      amountDue: 0,
      student: { status: "ACTIVE" },
    });

    // It stays after a reload, and closes and opens again from its course.
    await page.reload();
    await expect(field).toHaveValue(inAmharic);
    await row.getByRole("link", { name: /^Close the message/ }).click();
    await expect(messageBox(page)).toHaveCount(0);
    await row.getByRole("link", { name: /^Open the message/ }).click();
    await expect(field).toBeInViewport();
    if (!isMobile) {
      await messageBox(page).getByRole("button", { name: "Copy message" }).click();
      await expect(row.getByTestId("scholarship-told")).toHaveText(new RegExp(`^Message: .+ by ${admin.name}$`));
    }
    const entry = page.getByTestId("change-history-entry").filter({ hasText: "Covered a course with a scholarship" });
    await expect(entry).toContainText(admin.name);
    await expect(entry).toContainText(place.course.nameEn);
    await expect(entry).toContainText("Given by an Admin, without an application");
  });

  test("a receipt that waits: the popup says it first, and the receipt then says that the money goes back", async ({ page }) => {
    const { student, registration } = await register("Payer", { paymentStatus: "PENDING_REVIEW" });
    const receipt = await addReceipt(tag, registration);
    await signInAs(page);
    await page.goto(`/students/${student.id}`);
    await giveButton(page).click();
    await expect(popup(page).getByTestId("give-receipt")).toHaveCount(0);
    await pickOption(dropdown(popup(page), "course"), registration.id);
    // Before everything else in the popup.
    await expect(popup(page).locator("h2 + *")).toHaveText(MONEY_BACK);
    await giveIt(page);
    await expect(covered(page)).toHaveCount(1);
    await page.goto(`/payments/receipts/${receipt.id}`);
    await expect(page.getByTestId("covered-receipt")).toHaveText("Covered by a scholarship. Give the money back outside the site.");
  });

  test("an application for that course waits: the Admin is sent there, also when it came in meanwhile", async ({ page }) => {
    const { student, registration } = await register("Applicant");
    await signInAs(page);
    await page.goto(`/students/${student.id}`);
    // Applied after the page was opened.
    const application = await addApplication(registration, place.course.id);
    await db.registration.update({ where: { id: registration.id }, data: { wantsScholarship: true, paymentStatus: "AWAITING_SCHOLARSHIP" } });
    await giveButton(page).click();
    await pickOption(dropdown(popup(page), "course"), registration.id);
    await giveIt(page);
    await expect(result(page)).toHaveText("An application for this course waits for review. Decide it there. Nothing was given.");
    expect(await db.scholarshipGrant.count({ where: { studentId: student.id } })).toBe(0);

    // What was typed and picked is still there, but now there is nothing to give.
    await giveButton(page).click();
    await expect(popup(page)).toContainText(WAITS);
    await expect(popup(page).getByRole("button", { name: "Give scholarship" })).toHaveCount(0);
    await expect(popup(page).getByLabel("Note")).toHaveCount(0);
    await popup(page).getByRole("link", { name: "Open application" }).click();
    await expect(page).toHaveURL(`/scholarships/applications/${application.id}`);
  });

  test("a course from an approved application keeps its own message, on its own page", async ({ page }) => {
    const { student, registration } = await register("Approved", { paymentStatus: "AWAITING_SCHOLARSHIP", wantsScholarship: true });
    const application = await addApplication(registration, place.course.id);
    await signInAs(page);
    await approveElsewhere(page, `/scholarships/applications/${application.id}`);
    await page.goto(`/students/${student.id}?covered=${registration.id}`);
    await expect(covered(page).getByTestId("scholarship-told")).toHaveText("Not told yet");
    await expect(messageBox(page)).toHaveCount(0);
    await expect(covered(page).getByRole("link", { name: /message/i })).toHaveCount(0);
    await covered(page).getByRole("link", { name: "Open application" }).click();
    await expect(page).toHaveURL(`/scholarships/applications/${application.id}`);
    await expect(messageBox(page)).toBeVisible();
  });

  test("signed out while the popup was open: the sign-in page comes, and nothing is given", async ({ page }) => {
    const { student, registration } = await register();
    await signInAs(page);
    await page.goto(`/students/${student.id}`);
    await giveButton(page).click();
    await pickOption(dropdown(popup(page), "course"), registration.id);
    await page.context().clearCookies();
    await giveIt(page);
    await expect(page).toHaveURL(/\/\?next=/);
    await expect(page.getByRole("textbox", { name: "Password" })).toBeVisible();
    expect(await db.scholarshipGrant.count({ where: { studentId: student.id } })).toBe(0);
  });

  test("two Admins with the page open: the second gives nothing and reads what changed", async ({ page, browser }) => {
    const { student, registration } = await register();
    await signInAs(page);
    await page.goto(`/students/${student.id}`);
    await giveButton(page).click();
    await pickOption(dropdown(popup(page), "course"), registration.id);

    const other = await browser.newPage({ baseURL: "http://127.0.0.1:3210" });
    const first = await signInAs(other);
    await other.goto(`/students/${student.id}`);
    await giveButton(other).click();
    await pickOption(dropdown(popup(other), "course"), registration.id);
    await giveIt(other);
    await expect(covered(other)).toHaveCount(1);
    await other.close();

    await giveIt(page);
    await expect(result(page).getByTestId("form-error")).toHaveText(
      new RegExp(`^A scholarship covers this course by now: given by ${first.name}, .+\\. Nothing was changed\\.$`),
    );
    await expect(result(page)).toBeInViewport();
    await expect(covered(page)).toHaveCount(1);
    expect(await db.scholarshipGrant.count({ where: { studentId: student.id } })).toBe(1);
  });

  for (const role of ["TEACHER", "ASSISTANT"] as const) {
    test(`${role}: sees the scholarship and its courses, not the note, and gives none`, async ({ page }) => {
      const admin = await createTestStaff("ADMIN");
      const { student, registration } = await register("Shown", { paymentStatus: "COVERED_BY_SCHOLARSHIP" });
      const without = await register("Without");
      await hasOne(student.id, admin.id, { registrationId: registration.id, note: NOTE });
      await signInAs(page, role);
      await page.goto(`/students/${student.id}?covered=${registration.id}`);
      await expect(standing(page)).toHaveText(`Has a scholarship since 5 Oct 2026, given by ${admin.name}.`);
      await expect(covered(page)).toContainText(`Covered 5 Oct 2026 by ${admin.name}`);
      await expect(covered(page).getByTestId("scholarship-told")).toHaveText("Not told yet");
      await expect(section(page).getByRole("button")).toHaveCount(0);
      await expect(section(page).getByRole("link")).toHaveCount(0);
      await expect(messageBox(page)).toHaveCount(0);
      expect(await page.content()).not.toContain(NOTE);
      await page.goto(`/students/${without.student.id}`);
      await expect(standing(page)).toHaveText("No scholarship on file.");
      await expect(section(page).getByRole("button")).toHaveCount(0);
    });
  }
});

test.describe("the claims box", () => {
  test("given from the box: the claimed course is filled in, the claim closes, and the message is in view", async ({ page, isMobile }) => {
    const { student, registration } = await claims();
    const admin = await signInAs(page);
    await page.goto(`/students/${student.id}`);
    await expect(claimBox(page)).toContainText(NONE);
    await expect(page.getByTestId("history-scholarship-claim")).toHaveText(NONE);
    const give = claimBox(page).getByRole("button", { name: "Give scholarship" });
    const send = claimBox(page).getByRole("button", { name: "Send payment link" });
    await expectBeside(give, send, 12);
    await expect(page.getByTestId("send-link-hint")).toHaveText(
      "Send payment link: The registration then waits for payment. You get a message with the link to send to the student.",
    );
    if (isMobile) await expectTapArea(claimBox(page).getByRole("button"));

    await give.click();
    await expect(popup(page)).toContainText(`${place.course.nameEn} · ${place.term.label}`);
    await expect(dropdown(popup(page), "course")).toHaveCount(0);
    await giveIt(page);
    await expect(page.getByTestId("scholarship-claim-list")).toHaveCount(0);
    await expect(page.getByTestId("history-scholarship-claim")).toHaveCount(0);
    await expect(result(page)).toContainText(`The scholarship covers ${place.course.nameEn}.`);
    await expect(messageBox(page).getByRole("textbox", { name: "Message" })).toBeInViewport({ ratio: 1 });
    await expect(covered(page).getByTestId("scholarship-told")).toHaveText("Not told yet");
    expect(await db.staffFlag.findMany({ where: { registrationId: registration.id } })).toMatchObject([{ resolved: true, resolvedById: admin.id }]);
    await page.reload();
    await expect(page.getByTestId("change-history-entry").filter({ hasText: "Covered a course with a scholarship" })).toContainText(
      "Given for “I already have a scholarship”",
    );
  });

  test("with a receipt: beside “Mark as checked”, and the money goes back", async ({ page, isMobile }) => {
    const { student, registration } = await claims("Paid", { paymentStatus: "PENDING_REVIEW" });
    await addReceipt(tag, registration);
    await signInAs(page);
    await page.goto(`/students/${student.id}`);
    const give = claimBox(page).getByRole("button", { name: "Give scholarship" });
    await expectBeside(give, claimBox(page).getByRole("button", { name: "Mark as checked" }), 12);
    if (isMobile) await expectTapArea(claimBox(page).getByRole("button"));
    await give.click();
    await expect(popup(page).locator("h2 + *")).toHaveText(MONEY_BACK);
    await giveIt(page);
    await expect(covered(page)).toHaveCount(1);
    await expect(page.getByTestId("scholarship-claim-list")).toHaveCount(0);
  });

  test("has one, but repeats a course: the box says so, and the same scholarship can cover it", async ({ page }) => {
    const { student, registration } = await claims("Repeater", { choice: "RETAKE" });
    const admin = await signInAs(page);
    const old = await hasOne(student.id, admin.id);
    await page.goto(`/students/${student.id}`);
    const label = "Has a scholarship, but this is a repeated course";
    await expect(claimBox(page)).toContainText(label);
    await expect(claimBox(page)).toContainText(`Since 5 Oct 2026, given by ${admin.name}.`);
    await expect(page.getByTestId("history-scholarship-claim")).toHaveText(label);
    await expect(page.getByRole("main")).not.toContainText(NONE);

    // The link is still possible, and its message is true for them.
    await claimBox(page).getByRole("button", { name: "Send payment link" }).click();
    const link = page.getByRole("dialog", { name: "Send the payment link?" });
    await expect(link).toContainText(`The student has a scholarship, but it doesn't cover ${place.course.nameEn} · ${place.term.label}.`);
    await expect(link).not.toContainText("No scholarship was found");
    await link.getByRole("button", { name: "Cancel" }).click();

    await claimBox(page).getByRole("button", { name: "Cover with their scholarship" }).click();
    await expect(samePopup(page)).toContainText("It is the scholarship they already have, not a second one.");
    await samePopup(page).getByLabel("Note").fill("Was ill last term.");
    await samePopup(page).getByRole("button", { name: "Cover this course" }).click();
    await expect(covered(page)).toHaveCount(1);
    await expect(standing(page)).toHaveText(`Has a scholarship since 5 Oct 2026, given by ${admin.name}.`);
    await expect(messageBox(page)).toBeVisible();
    expect(await db.scholarshipGrant.findUniqueOrThrow({ where: { registrationId: registration.id } })).toMatchObject({ carriedFromId: old.id, status: "ACTIVE" });
  });

  test("had one that ended: the box says when and by whom, and the message with the payment link is true for them", async ({ page }) => {
    const { student } = await claims("Former");
    const ender = await createTestStaff("ADMIN");
    await hasOne(student.id, ender.id, { status: "REVOKED", revokedAt: new Date("2026-12-01T09:00:00Z"), revokedById: ender.id });
    await signInAs(page);
    await page.goto(`/students/${student.id}`);
    await expect(claimBox(page)).toContainText("Had a scholarship that ended");
    await expect(claimBox(page)).toContainText(`It ended 1 Dec 2026, by ${ender.name}.`);
    await expect(standing(page)).toHaveText(`No scholarship now. The last one ended 1 Dec 2026, by ${ender.name}.`);
    await expect(claimBox(page).getByRole("button", { name: "Give scholarship" })).toBeVisible();

    await claimBox(page).getByRole("button", { name: "Send payment link" }).click();
    const link = page.getByRole("dialog", { name: "Send the payment link?" });
    await expect(link).toContainText(`The student's scholarship ended, so it doesn't cover ${place.course.nameEn} · ${place.term.label}.`);
    await link.getByRole("button", { name: "Send payment link" }).click();
    await messageBox(page).getByRole("button", { name: "English" }).click();
    await expect(messageBox(page).getByRole("textbox")).toHaveValue(
      new RegExp(`^Hello .+, your scholarship doesn't cover ${place.course.nameEn} \\(.+\\)\\. To continue your registration, pay `),
    );
  });

  test("answered with a link meanwhile: nothing is given, and the reason stays when the box is gone", async ({ page }) => {
    const { student, registration } = await claims();
    const other = await createTestStaff("ADMIN");
    await signInAs(page);
    await page.goto(`/students/${student.id}`);
    await claimBox(page).getByRole("button", { name: "Give scholarship" }).click();
    await db.staffFlag.updateMany({ where: { registrationId: registration.id }, data: { resolved: true, resolvedById: other.id, resolvedAt: new Date() } });
    await giveIt(page);
    await expect(refused(page)).toHaveText(new RegExp(`^This claim was answered meanwhile by ${other.name}, .+\\. Nothing was given\\. Check it again\\.$`));
    await expect(refused(page)).toBeInViewport();
    await expect(page.getByTestId("scholarship-claim-list")).toHaveCount(0);
    expect(await db.scholarshipGrant.count({ where: { studentId: student.id } })).toBe(0);
  });
});

test("nothing is cut off at 360, 768, 1024 and 1280px, with three covered courses, a long note, a claim and a receipt", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(90_000);
  const long = "Woldegebrielhaileselassie".repeat(4);
  const admin = await createTestStaff("ADMIN", { name: `Weyzero Alemnesh Gebremariam ${tag}` });
  const { student, registration } = await claims("Gebremedhin-Woldegabriel Haileselassie", { paymentStatus: "PENDING_REVIEW", choice: "RETAKE" });
  await addReceipt(tag, registration);
  const courses = await createTestCourses(
    ["One", "Two", "Three"].map((name, i) => ({ tag: `${tag}${i}`, nameEn: `${name}: Introduction to the Teachings of the Ethiopian Orthodox Church` })),
  );
  let carriedFromId: string | undefined;
  for (const [index, course] of courses.entries()) {
    const past = await addPastRegistration(tag, student.id, course.id, "PASSED", new Date(Date.UTC(2021 + index, 0, 1)));
    await db.registration.update({ where: { id: past.id }, data: { choice: "NEXT_COURSE", paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0 } });
    const grant = await hasOne(student.id, admin.id, {
      courseId: course.id,
      registrationId: past.id,
      carriedFromId,
      createdAt: new Date(Date.UTC(2021 + index, 0, 2)),
      note: index ? `${long} ${"የቤተ ክርስቲያን አገልጋይ ነው። ".repeat(12)}`.slice(0, 500) : "Short.",
    });
    carriedFromId = grant.id;
  }
  await signInAndWait(page, admin);
  await page.goto(`/students/${student.id}`);
  const atEveryWidth = async () => {
    for (const width of [360, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(covered(page).first()).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectNothingCut(page.getByRole("main"));
    }
  };
  await expect(covered(page)).toHaveCount(3);
  await atEveryWidth();
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await claimBox(page).getByRole("button", { name: "Cover with their scholarship" }).click();
    await expectNothingCut(samePopup(page));
    await samePopup(page).getByRole("button", { name: "Cancel" }).click();
  }
  await claimBox(page).getByRole("button", { name: "Cover with their scholarship" }).click();
  await samePopup(page).getByLabel("Note").fill(long.repeat(4));
  await samePopup(page).getByRole("button", { name: "Cover this course" }).click();
  await expect(messageBox(page)).toBeVisible();
  await expect(covered(page)).toHaveCount(4);
  await atEveryWidth();
});
