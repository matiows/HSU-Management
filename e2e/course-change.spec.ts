import { expect, test, type Page } from "@playwright/test";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";
import { ensureSupportContacts } from "./existing-helpers";
import {
  createTestCourses,
  createTestStaff,
  createTestTerm,
  currentDates,
  dropdown,
  dropdownChoices,
  expectBoxesFit,
  expectMessageType,
  expectNoSidewaysScroll,
  expectPicked,
  expectTapArea,
  pickOption,
  saveResults,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";
import {
  addReceipt,
  createRegistration,
  createTermAndCourse,
  paymentDb as db,
  removePaymentData,
  type TestTerm,
} from "./payment-helpers";

/** Slice 7 ticket 08: staff change the course or term of a registration, on the student page. */

const COPY = { am, en };

let tag: string;
/** What the student is registered for: "Course <tag>", fee 1600. */
let place: TestTerm;
/** A later term, fee 2000, with the same course and one more, "Science <tag>". */
let later: TestTerm["term"];
let science: TestTerm["course"];

test.beforeEach(async () => {
  tag = testTag();
  place = await createTermAndCourse(tag);
  [science] = await createTestCourses([{ tag: `${tag}B`, nameEn: `Science ${tag}` }]);
  later = await createTestTerm(testTermLabel(tag, "Spring", 1), [place.course.id, science.id], { fee: 2000 });
});

test.afterEach(async () => {
  await db.lateSubmission.deleteMany({ where: { student: { lastName: tag } } });
  await removePaymentData(tag);
});

const popup = (page: Page) => page.getByRole("dialog", { name: "Change course or term" });
const refusal = (page: Page) => page.getByRole("dialog", { name: "This registration can't be changed" });
const inPopup = (page: Page, name: string) => popup(page).getByRole("button", { name, exact: true });
const termBox = (page: Page) => dropdown(popup(page), "termId");
const courseBox = (page: Page) => dropdown(popup(page), "termCourseId");
const changeButtons = (page: Page) => page.getByRole("button", { name: /^Change course or term/ });
const message = (page: Page) => page.getByTestId("history-message");
const historyRow = (page: Page, text: string) => page.getByTestId("history-row").filter({ hasText: text });
const entries = (page: Page) => page.getByTestId("change-history-entry");

/** A phone number that no other test has: the forms refuse one that is taken. */
const ownPhone = (studentId: string) =>
  db.student.update({ where: { id: studentId }, data: { phone: `09${String(Number.parseInt(tag, 16) % 1e8).padStart(8, "0")}` } });
const openForStudents = () =>
  db.term.updateMany({ where: { id: { in: [place.term.id, later.id] } }, data: { opensAt: new Date(Date.now() - 60_000) } });

const register = (name = "Mover", options: Parameters<typeof createRegistration>[2] = {}) =>
  createRegistration(tag, place, { name, choice: "NEXT_COURSE", source: "CSV_IMPORT", paymentStatus: "NOT_SUBMITTED", ...options });
const termCourse = (termId: string, courseId: string) =>
  db.termCourse.findUniqueOrThrow({ where: { termId_courseId: { termId, courseId } } });
const stored = (id: string) => db.registration.findUniqueOrThrow({ where: { id } });

/** Another course of the same student, in a term of its own. */
async function alsoIn(studentId: string, course: { id: string }, result: "PASSED" | "FAILED" | "UNSET", label: string, dates = {}) {
  const term = await createTestTerm(label, [course.id], dates);
  const { id: termCourseId } = await termCourse(term.id, course.id);
  await db.registration.create({
    data: { studentId, termId: term.id, termCourseId, choice: "IMPORTED_HISTORY", feeAmount: 0, amountDue: 0, result },
  });
  return term;
}

async function openStudent(page: Page, studentId: string, role: Parameters<typeof createTestStaff>[0] = "ASSISTANT") {
  const staff = await createTestStaff(role);
  await signInAndWait(page, staff);
  await page.goto(`/students/${studentId}`);
  return staff;
}

async function enrolledOnHsu(id: string) {
  const staff = await createTestStaff("TEACHER");
  await db.registration.update({ where: { id }, data: { enrolledOnHsuAt: new Date(), enrolledOnHsuById: staff.id } });
}

/** Staff somewhere else change it meanwhile. */
async function movedMeanwhile(id: string, to: { id: string }, course: { id: string }) {
  const { id: termCourseId } = await termCourse(to.id, course.id);
  await db.registration.update({ where: { id }, data: { termId: to.id, termCourseId, feeAmount: 2000, amountDue: 2000 } });
}

test("another term and course: what it costs then, both on the page, and who changed what in the history", async ({ page, isMobile }) => {
  const { registration, student, studentName } = await register();
  await addReceipt(tag, registration);
  await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "PENDING_REVIEW" } });
  const assistant = await openStudent(page, student.id);
  if (isMobile) await expectTapArea(changeButtons(page));
  await changeButtons(page).click();

  await expect(popup(page)).toContainText(studentName);
  await expect(popup(page)).toContainText(`Now: ${place.course.nameEn} · ${place.term.label}`);
  await expect(popup(page)).toContainText("The receipt and the payment stay with it.");
  await expect(popup(page)).toContainText("The site doesn't tell the student.");
  await expect(popup(page)).not.toContainText(/enrolled|amount/i);

  // Nothing picked: nothing happens. Their own term has no other course, so it isn't in the list.
  await inPopup(page, "Save change").click();
  await expect(popup(page)).toContainText("Pick a term.");
  await expect(popup(page)).toBeVisible();
  expect((await dropdownChoices(termBox(page))).filter((text) => text.includes(tag))).toEqual([
    expect.stringMatching(new RegExp(`^${later.label.replace(/[()]/g, "\\$&")} Starts \\d+ \\w+ \\d{4} · Fee 2,000 birr$`)),
  ]);

  // Another term: the same course first, and then the other one.
  await pickOption(termBox(page), later.id);
  await expectPicked(courseBox(page), (await termCourse(later.id, place.course.id)).id);
  await expect(popup(page)).toContainText("The amount due changes from 1,600 to 2,000 birr.");
  const toScience = await termCourse(later.id, science.id);
  await pickOption(courseBox(page), toScience.id);
  await expectNoSidewaysScroll(page);
  await inPopup(page, "Save change").click();

  await expect(popup(page)).toHaveCount(0);
  await expect(message(page)).toHaveText(`Changed to ${science.nameEn} · ${later.label}.`);
  await expect(message(page)).toBeInViewport();
  await expect(historyRow(page, science.nameEn)).toContainText(later.label);
  await expect(page.getByTestId("history-row")).toHaveCount(1);
  await expect(page.getByTestId("history-payment")).toContainText("Receipt to review");
  expect(await stored(registration.id)).toMatchObject({ termCourseId: toScience.id, amountDue: 2000, paymentStatus: "PENDING_REVIEW" });
  expect(await db.paymentSubmission.count({ where: { registrationId: registration.id, amountExpected: 2000 } })).toBe(1);

  await expect(entries(page)).toHaveCount(1);
  await expect(entries(page)).toContainText("Changed the course or term");
  await expect(entries(page)).toContainText(`From: ${place.course.nameEn} · ${place.term.label}`);
  await expect(entries(page)).toContainText(`To: ${science.nameEn} · ${later.label}`);
  await expect(entries(page)).toContainText("Amount due: from 1,600 to 2,000 birr");
  await expect(entries(page)).toContainText(assistant.name);
  await expect(page.getByTestId("student-message-box")).toHaveCount(0);

  // The reviewer compares the same receipt with the new fee.
  await page.getByRole("link", { name: "Open receipt" }).click();
  await expect(page.getByRole("main")).toContainText(later.label);
  await expect(page.getByRole("main")).toContainText("2,000 Birr");
  await expect(page.getByRole("main")).not.toContainText(place.term.label);
});

test("only another course, in the same term: a Teacher, and an amount that stays", async ({ page }) => {
  await db.termCourse.create({ data: { termId: place.term.id, courseId: science.id } });
  const { registration, student } = await register();
  await openStudent(page, student.id, "TEACHER");
  await changeButtons(page).click();
  await expectPicked(termBox(page), place.term.id);
  await inPopup(page, "Save change").click();
  await expect(popup(page)).toContainText("Pick a course.");
  expect(await dropdownChoices(courseBox(page))).toEqual([science.nameEn]);
  await pickOption(courseBox(page), (await termCourse(place.term.id, science.id)).id);
  await expect(popup(page)).toContainText("The amount due stays 1,600 birr.");
  await expect(popup(page)).not.toContainText(/receipt|payment/i); // there is none yet

  // Closed by mistake: nothing is done.
  await inPopup(page, "Keep as it is").click();
  await expect(popup(page)).toHaveCount(0);
  expect((await stored(registration.id)).termCourseId).toBe(place.termCourse.id);

  await changeButtons(page).click();
  await pickOption(courseBox(page), (await termCourse(place.term.id, science.id)).id);
  await inPopup(page, "Save change").click();
  await expect(message(page)).toHaveText(`Changed to ${science.nameEn} · ${place.term.label}.`);
  await expect(entries(page).first()).not.toContainText("Amount due");
});

test("what is offered: running and later terms, also closed ones; no passed course, and no term they have a course in", async ({ page }) => {
  const [retired] = await createTestCourses([{ tag: `${tag}R`, nameEn: `Retired ${tag}` }]);
  await db.course.update({ where: { id: retired.id }, data: { active: false } });
  await db.termCourse.create({ data: { termId: later.id, courseId: retired.id } });
  const running = await createTestTerm(testTermLabel(tag, "Summer", 1), [science.id], currentDates());
  const over = await createTestTerm(testTermLabel(tag, "Summer", 2), [science.id], {
    startsOn: new Date("2020-01-01"),
    endsOn: new Date("2020-02-28"),
  });
  const { registration, student } = await register();
  const taken = await alsoIn(student.id, science, "UNSET", testTermLabel(tag, "Winter", 1));
  await openStudent(page, student.id, "SUPER_ADMIN");
  await changeButtons(page).click();
  const offered = async () => (await dropdownChoices(termBox(page))).filter((text) => text.includes(tag)).join("\n");
  const terms = await offered();
  expect(terms).toContain(`${running.label} Running now · Fee 1,600 birr`);
  expect(terms).toContain(later.label);
  for (const { label } of [over, taken]) expect(terms).not.toContain(label);
  await pickOption(termBox(page), later.id);
  expect(await dropdownChoices(courseBox(page))).toEqual([place.course.nameEn, science.nameEn]);
  await expect(popup(page)).toContainText("Courses the student passed");

  // Once they passed the other course, it is gone, and the running term with it.
  await db.registration.updateMany({ where: { studentId: student.id, id: { not: registration.id } }, data: { result: "PASSED" } });
  await page.reload();
  await changeButtons(page).click();
  expect(await offered()).not.toContain(running.label);
  await pickOption(termBox(page), later.id);
  expect(await dropdownChoices(courseBox(page))).toEqual([place.course.nameEn]);
});

test("enrolled on HSU: the popup says so first, the tick goes, and the student is in “Not enrolled” of the new term", async ({ page }) => {
  const { registration, student, studentName } = await register("Mover", { paymentStatus: "APPROVED" });
  await enrolledOnHsu(registration.id);
  await openStudent(page, student.id, "ADMIN");
  await expect(page.getByTestId("history-enrollment")).toContainText("Enrolled");
  await changeButtons(page).click();
  const warning = popup(page).locator('[data-type="warning"]');
  await expect(warning).toHaveText(
    `This student is enrolled on HSU for ${place.course.nameEn}, ${place.term.label}. Take them out of it there too. The tick is removed here, so they are in “Not enrolled” again.`,
  );
  await expectMessageType(warning, "warning");
  await pickOption(termBox(page), later.id);
  await expect(popup(page)).toContainText("It stays paid. The amount stays 1,600 birr.");
  await inPopup(page, "Save change").click();

  await expect(message(page)).toHaveText(
    `Changed to ${place.course.nameEn} · ${later.label}. The student is in “Not enrolled” again. Take them out of the old course on HSU.`,
  );
  await expect(page.getByTestId("history-enrollment")).toContainText("Not enrolled");
  await expect(page.getByTestId("history-payment")).toContainText("Paid");
  await expect(entries(page)).toHaveCount(2);
  expect(await stored(registration.id)).toMatchObject({ enrolledOnHsuAt: null, enrolledOnHsuById: null, amountDue: 1600, paymentStatus: "APPROVED" });

  await page.goto(`/enrollment?term=${later.id}`);
  await expect(page.getByTestId("enrollment-row").filter({ hasText: studentName })).toHaveCount(1);
  await page.goto(`/enrollment?term=${place.term.id}`);
  await expect(page.getByTestId("enrollment-page")).toBeVisible();
  await expect(page.getByTestId("enrollment-row").filter({ hasText: studentName })).toHaveCount(0);
});

test("refused with the reason why, and no button for a finished or a past course", async ({ page }) => {
  const late = await register("Late");
  const { receiptFileId } = await addReceipt(tag, late.registration);
  const work = await db.lateSubmission.create({
    data: {
      studentId: late.student.id,
      registrationId: late.registration.id,
      week: 1,
      assignmentType: "EXAM",
      lateReason: "Test",
      fileId: receiptFileId!,
    },
  });
  await openStudent(page, late.student.id);
  await changeButtons(page).click();
  await expect(refusal(page)).toContainText("The student already sent late work for this course, so the course and term can't be changed.");
  await expect(refusal(page).getByRole("button")).toHaveText(["Close"]);
  await expectNoSidewaysScroll(page);
  await refusal(page).getByRole("button", { name: "Close" }).click();
  await expect(refusal(page)).toHaveCount(0);
  await db.lateSubmission.delete({ where: { id: work.id } });

  const finished = await register("Finished", { result: "FAILED" });
  const past = await register("Past", { choice: "STAFF_SELECTED" });
  for (const { student } of [finished, past]) {
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("course-history")).toBeVisible();
    await expect(changeButtons(page)).toHaveCount(0);
  }
});

test("something changed while the popup was open: refused, and the new state shows", async ({ page }) => {
  test.setTimeout(60_000);
  const { registration, student } = await register();
  await openStudent(page, student.id);
  const refused = message(page).getByTestId("form-error");

  // Ticked as enrolled meanwhile: the warning wasn't read yet.
  await changeButtons(page).click();
  await pickOption(termBox(page), later.id);
  await enrolledOnHsu(registration.id);
  await inPopup(page, "Save change").click();
  await expect(refused).toHaveText(
    "This registration changed. The student was marked as enrolled on HSU meanwhile. Nothing was changed. Check it again.",
  );
  await expect(refused).toBeInViewport();
  await expect(popup(page)).toHaveCount(0);
  expect((await stored(registration.id)).termId).toBe(place.term.id);
  await changeButtons(page).click();
  await expect(popup(page).locator('[data-type="warning"]')).toContainText("is enrolled on HSU");

  // A colleague moved it first: the page shows where it is now, and offers from there.
  await pickOption(termBox(page), later.id);
  await movedMeanwhile(registration.id, later, science);
  await inPopup(page, "Save change").click();
  await expect(refused).toContainText(`It is for ${science.nameEn}, ${later.label} now.`);
  await expect(historyRow(page, science.nameEn)).toContainText(later.label);
  await changeButtons(page).click();
  await expect(popup(page)).toContainText(`Now: ${science.nameEn} · ${later.label}`);
  await expectPicked(termBox(page), later.id);

  // Finished meanwhile: the button goes with the refusal.
  await pickOption(courseBox(page), (await termCourse(later.id, place.course.id)).id);
  await db.registration.update({ where: { id: registration.id }, data: { result: "PASSED" } });
  await inPopup(page, "Save change").click();
  await expect(refused).toHaveText("This course already has a result: Passed, so the course and term can't be changed. Nothing was changed.");
  await expect(changeButtons(page)).toHaveCount(0);
  await expectNoSidewaysScroll(page);
});

test("cancelled meanwhile: says so, and the row is gone", async ({ page }) => {
  const { registration, student } = await register();
  await openStudent(page, student.id);
  await changeButtons(page).click();
  await pickOption(termBox(page), later.id);
  await db.registration.delete({ where: { id: registration.id } });
  await inPopup(page, "Save change").click();
  await expect(message(page)).toHaveText("This registration was already cancelled. Nothing was changed.");
  await expect(page.getByTestId("history-empty")).toBeVisible();
});

test("the site can't be reached: the popup stays, with what was picked", async ({ page }) => {
  const { registration, student } = await register();
  await openStudent(page, student.id);
  let online = false;
  await page.route("**/students/**", (route) => (route.request().method() === "POST" && !online ? route.abort() : route.continue()));
  await changeButtons(page).click();
  await pickOption(termBox(page), later.id);
  await inPopup(page, "Save change").click();
  await expect(popup(page).getByTestId("form-error")).toHaveText("Nothing was saved. Check your connection and try again.");
  await expectPicked(termBox(page), later.id);
  expect((await stored(registration.id)).termId).toBe(place.term.id);
  online = true;
  await inPopup(page, "Save change").click();
  await expect(message(page)).toContainText(`Changed to ${place.course.nameEn} · ${later.label}.`);
});

test("a result picked for the old course isn't saved on the new one", async ({ page }) => {
  const { registration, student } = await register();
  await openStudent(page, student.id, "TEACHER");
  const result = dropdown(page.getByTestId("history-row"), "result");

  // Picked, and then changed by themselves: the pick was about the other course.
  await pickOption(result, "PASSED");
  await expect(page.getByTestId("save-results-form")).toContainText("Save 1 result");
  await changeButtons(page).click();
  await pickOption(termBox(page), later.id);
  await inPopup(page, "Save change").click();
  await expect(message(page)).toContainText("Changed to");
  await expectPicked(result, "UNSET");
  await expect(page.getByTestId("result-changed")).toHaveCount(0);
  await expect(page.getByTestId("save-results-form").getByRole("button")).toBeDisabled();

  // Changed by a colleague after this page was opened: refused, and the new course shows.
  await pickOption(result, "PASSED");
  await movedMeanwhile(registration.id, later, science);
  await saveResults(page);
  await expect(page.getByTestId("save-results-form").getByTestId("form-error")).toHaveText(
    `This registration changed: it is for ${science.nameEn}, ${later.label} now. Nothing was saved. Reload the page and try again.`,
  );
  expect((await stored(registration.id)).result).toBe("UNSET");
  await page.reload();
  await expect(historyRow(page, science.nameEn)).toHaveCount(1);
  await expectPicked(result, "UNSET");
});

test("a receipt open on another screen: approving or declining it is refused once the course is another one", async ({ page }) => {
  await db.termCourse.create({ data: { termId: place.term.id, courseId: science.id } });
  const { registration } = await register("Mover", { paymentStatus: "PENDING_REVIEW" });
  const receipt = await addReceipt(tag, registration);
  await signInAndWait(page, await createTestStaff("ASSISTANT"));
  await page.goto(`/payments/receipts/${receipt.id}`);
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await expect(approve).toBeEnabled({ timeout: 15_000 });
  // The same term, so the same amount.
  const { id: termCourseId } = await termCourse(place.term.id, science.id);
  await db.registration.update({ where: { id: registration.id }, data: { termCourseId } });
  await approve.click();
  await expect(page.getByTestId("form-error")).toHaveText(
    `This registration changed: it is for ${science.nameEn}, ${place.term.label} now. Check the receipt again.`,
  );
  await expect(page.getByRole("main")).toContainText(science.nameEn);
  expect((await stored(registration.id)).paymentStatus).toBe("PENDING_REVIEW");
});

for (const lang of ["am", "en"] as const) {
  test(`the student's own link shows the new course, and an old page of it changes nothing (${lang})`, async ({ page }) => {
    test.setTimeout(60_000);
    await ensureSupportContacts();
    const { registration, student } = await register("Mover", { source: "NEW_FORM", choice: "NEW_STUDENT", paymentStatus: "PENDING_REVIEW" });
    await addReceipt(tag, registration);
    await ownPhone(student.id);
    const changed = COPY[lang].existingForm.errors.choiceChanged;
    const courseName = (course: { nameAm: string; nameEn: string }) => (lang === "am" ? course.nameAm : course.nameEn);
    const summary = page.getByTestId("thanks-summary");

    // Opened before staff change it: a correction isn't saved over the change, but what was typed stays.
    await page.goto(`/register/new/thanks/${registration.editToken}?lang=${lang}`);
    await expect(summary).toContainText(place.term.label);
    await page.getByTestId("edit-response").click();
    await page.getByTestId("edit-first-name").fill("Corrected");
    await movedMeanwhile(registration.id, later, science);
    await page.getByTestId("save-edit").click();
    await expect(page.getByTestId("edit-error")).toHaveText(changed);
    await expect(summary).toContainText(later.label);
    await expect(summary).toContainText(courseName(science));
    await expect(page.getByTestId("edit-first-name")).toHaveValue("Corrected");
    await expectNoSidewaysScroll(page);
    await page.getByTestId("save-edit").click();
    await expect(page.getByTestId("edit-saved")).toBeVisible();
    await expect(summary).toContainText("Corrected");
    expect((await stored(registration.id)).termId).toBe(later.id);

    // Cancelling an old page: first they see what it is now.
    await movedMeanwhile(registration.id, later, place.course);
    await page.getByTestId("cancel-registration").click();
    await page.getByTestId("confirm-cancel").click();
    await expect(page.getByTestId("cancel-error")).toHaveText(changed);
    await expect(summary).toContainText(courseName(place.course));
    expect(await db.registration.count({ where: { id: registration.id } })).toBe(1);
    await expectNoSidewaysScroll(page);
  });

  test(`Existing form: the same, and the course staff picked is among theirs to keep (${lang})`, async ({ page }) => {
    test.setTimeout(60_000);
    await ensureSupportContacts();
    await openForStudents();
    const { registration, student } = await register("Mover", { paymentStatus: "PENDING_REVIEW" });
    // They failed the course before, so by itself the form offers only that one again.
    const dates = { startsOn: new Date("2020-01-01"), endsOn: new Date("2020-02-28") };
    await alsoIn(student.id, place.course, "FAILED", testTermLabel(tag, "Summer", 1), dates);
    await addReceipt(tag, registration);
    const changed = COPY[lang].existingForm.errors.choiceChanged;
    const courseName = (course: { nameAm: string; nameEn: string }) => (lang === "am" ? course.nameAm : course.nameEn);
    const summary = page.getByTestId("thanks-summary");
    await page.goto(`/register/existing/thanks/${registration.editToken}?lang=${lang}`);
    await expect(summary).toContainText(place.term.label);
    await page.getByTestId("edit-response").click();
    await movedMeanwhile(registration.id, later, science);
    await page.getByTestId("save-edit").click();
    await expect(page.getByTestId("edit-error")).toHaveText(changed);
    await expect(summary).toContainText(later.label);
    await expect(summary).toContainText(courseName(science));
    expect((await stored(registration.id)).termId).toBe(later.id);

    // The course that staff picked is among the choices, and picked.
    await page.getByTestId("edit-response").click();
    const card = page.getByTestId("course-card").filter({ hasText: courseName(science) });
    await expect(card).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("save-edit").click();
    await expect(page.getByTestId("edit-saved")).toBeVisible();

    // Loaded again: the refresh after the save could otherwise still bring the next change to this page.
    await page.reload();
    await expect(summary).toContainText(courseName(science));
    await movedMeanwhile(registration.id, later, place.course);
    await page.getByTestId("cancel-registration").click();
    await page.getByTestId("confirm-cancel").click();
    await expect(page.getByTestId("cancel-error")).toHaveText(changed);
    await expect(summary).toContainText(courseName(place.course));
    expect(await db.registration.count({ where: { id: registration.id } })).toBe(1);
    await expectNoSidewaysScroll(page);
  });
}

test("three courses with long names, at every width: the row, and the popup with the warning", async ({ page }) => {
  test.setTimeout(90_000);
  const LONG = "Science, Religion and the Early Church Fathers in the Ethiopian Tradition";
  const [longCourse, other] = await createTestCourses([
    { tag: `${tag}L`, nameEn: `${LONG} ${tag}` },
    { tag: `${tag}M`, nameEn: `Apologetics and ${LONG} ${tag}` },
  ]);
  await db.termCourse.createMany({ data: [longCourse, other].map((course) => ({ termId: later.id, courseId: course.id })) });
  const { registration, student } = await register("Mekonnen Woldegebriel", { paymentStatus: "PENDING_REVIEW" });
  await addReceipt(tag, registration);
  await movedMeanwhile(registration.id, later, longCourse);
  await enrolledOnHsu(registration.id);
  const old = { startsOn: new Date("2020-01-01"), endsOn: new Date("2020-02-28") };
  await alsoIn(student.id, place.course, "FAILED", testTermLabel(tag, "Summer", 1), old);
  await alsoIn(student.id, science, "FAILED", testTermLabel(tag, "Summer", 2), old);
  await openStudent(page, student.id, "ADMIN");
  await expect(page.getByTestId("history-row")).toHaveCount(3);
  await expect(changeButtons(page)).toHaveCount(1);

  for (const width of [360, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await expectNoSidewaysScroll(page);
    await changeButtons(page).click();
    await pickOption(termBox(page), later.id);
    await pickOption(courseBox(page), (await termCourse(later.id, other.id)).id);
    await expectBoxesFit(popup(page));
    expect(await popup(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await inPopup(page, "Save change").scrollIntoViewIfNeeded();
    await expect(inPopup(page, "Save change")).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysScroll(page);
    await inPopup(page, "Keep as it is").click();
    await expect(popup(page)).toHaveCount(0);
  }
});
