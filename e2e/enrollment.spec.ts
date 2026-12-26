import { randomBytes } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  createTestStaff,
  createTestTerm,
  dropdown,
  expectBeside,
  expectBoxesFit,
  expectContactsOnceAtBottom,
  expectNoSidewaysScroll,
  expectPicked,
  expectTapArea,
  openSidebar,
  pickOption,
  scrollToEnd,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";
import { ensureSupportContacts } from "./existing-helpers";
import { createRegistration, createTermAndCourse, paymentDb as db, removePaymentData, type TestTerm } from "./payment-helpers";

/**
 * Slice 7 ticket 04: the page "HSU enrollment", the mark on the student page, and what the student
 * sees. Which term the page opens on depends on every term: `enrollment-term.global.spec.ts`.
 */

const LANGS = ["am", "en"] as const;
const FORMS = ["new", "existing"] as const;
const READ_ONLY = {
  am: "ይህ ምላሽ ከአሁን በኋላ አይስተካከልም። ማጠቃለያው ከታች ይገኛል።",
  en: "This response can no longer be edited. The summary is below.",
};
const SITE = "https://learn.holysophia.net";

let tag: string;
let place: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  place = await createTermAndCourse(tag);
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const waitingPath = () => `/enrollment?term=${place.term.id}`;
const enrolledPath = () => `/enrollment/enrolled?term=${place.term.id}`;
const rows = (page: Page) => page.getByTestId("enrollment-row");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });
const tick = (page: Page, name: string) => page.getByRole("checkbox", { name: `Select ${name} ${tag}`, exact: true });
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const box = (scope: Page | Locator) => scope.getByTestId("student-message-box");
const told = (scope: Page | Locator) => scope.getByTestId("message-told");
const tab = (page: Page, name: RegExp) => page.getByRole("navigation", { name: "HSU enrollment" }).getByRole("link", { name });
const done = (page: Page) => page.getByTestId("enrollment-message").getByTestId("form-success");
const refused = (page: Page) => page.getByTestId("enrollment-message").getByTestId("form-error");

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const register = (name: string, options: Parameters<typeof createRegistration>[2] = {}) =>
  createRegistration(tag, place, { name, choice: "NEXT_COURSE", source: "CSV_IMPORT", ...options });
const load = (id: string) => db.registration.findUniqueOrThrow({ where: { id } });

/** Marked straight in the database, as a colleague would have. */
async function marked(id: string, staffId: string, at = new Date()) {
  await db.registration.update({ where: { id }, data: { enrolledOnHsuAt: at, enrolledOnHsuById: staffId } });
}

test("“Not enrolled”: everyone who registered, oldest first, with how to reach them and what they paid", async ({ page }) => {
  await register("Third", { paymentStatus: "APPROVED", createdAt: minutesAgo(1) });
  await register("First", { paymentStatus: "NOT_SUBMITTED", createdAt: minutesAgo(3) });
  await register("Second", { paymentStatus: "PENDING_REVIEW", createdAt: minutesAgo(2), source: "NEW_FORM", choice: "NEW_STUDENT" });
  await register("Past", { choice: "STAFF_SELECTED" });
  await register("Imported", { choice: "IMPORTED_HISTORY" });
  await register("Passed", { result: "PASSED" });
  await register("Failed", { result: "FAILED" });

  await signInAndWait(page, await createTestStaff("TEACHER"));
  const nav = await openSidebar(page);
  await nav.getByRole("link", { name: "HSU enrollment" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "HSU enrollment" })).toBeVisible();
  await expect(page).toHaveURL("/enrollment");

  await page.goto(waitingPath());
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).getByTestId("enrollment-name")).toHaveText([`First ${tag}`, `Second ${tag}`, `Third ${tag}`]);
  await expect(rows(page).getByTestId("enrollment-payment")).toHaveText(["Not paid", "Receipt to review", "Paid"]);
  await expect(tab(page, /^Not enrolled/)).toHaveText("Not enrolled 3");
  await expect(tab(page, /^Not enrolled/)).toHaveAttribute("aria-current", "page");
  const second = row(page, "Second");
  await expect(second).toContainText("0911 000 111");
  await expect(second).toContainText(`second.${tag}@example.com`.toLowerCase());
  await expect(second).toContainText(place.course.nameEn);
  await expect(second.getByTestId("new-to-hsu")).toHaveText("New to HSU");
  await expect(page.getByTestId("new-to-hsu")).toHaveCount(1);
  await expectNoSidewaysScroll(page);

  await second.getByRole("link", { name: `Second ${tag}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Second ${tag}` })).toBeVisible();
});

test("the picked term stays in the address: reload, tabs and the Back button keep it", async ({ page }) => {
  const other = await createTestTerm(testTermLabel(tag), [place.course.id]);
  await register("Here");
  await createRegistration(tag, { ...place, term: other, termCourse: await db.termCourse.findFirstOrThrow({ where: { termId: other.id } }) }, { name: "There" });
  await signInAndWait(page, await createTestStaff("ASSISTANT"));
  await page.goto(`/enrollment?term=${other.id}`);
  const picker = dropdown(page, "term");
  await expectPicked(picker, other.id);
  await pickOption(picker, place.term.id);
  await expect(page).toHaveURL(waitingPath());
  await expect(rows(page)).toHaveText([new RegExp(`Here ${tag}`)]);
  await page.reload();
  await expectPicked(picker, place.term.id);
  await expect(rows(page)).toHaveText([new RegExp(`Here ${tag}`)]);
  await expectBoxesFit(page.getByRole("main"));

  await pickOption(picker, other.id);
  await expect(rows(page)).toHaveText([new RegExp(`There ${tag}`)]);
  await tab(page, /^Enrolled/).click();
  await expect(page).toHaveURL(`/enrollment/enrolled?term=${other.id}`);
  await expect(page.getByText("Nobody is marked as enrolled in this term yet.")).toBeVisible();
  await expectPicked(picker, other.id);
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(waitingPath());
  await expectPicked(picker, place.term.id);
  await expect(rows(page)).toHaveText([new RegExp(`Here ${tag}`)]);
});

test("ticking several: they leave the list together and wait in “Enrolled” with their message", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const a = await register("Abebe", { createdAt: minutesAgo(3), paymentStatus: "NOT_SUBMITTED" });
  const b = await register("Bekele", { createdAt: minutesAgo(2), paymentStatus: "APPROVED" });
  await register("Chaltu", { createdAt: minutesAgo(1) });
  const teacher = await createTestStaff("TEACHER");
  await signInAndWait(page, teacher);
  await page.goto(waitingPath());

  const mark = button(page, /^Mark .*enrolled/);
  await expect(mark).toBeDisabled();
  await tick(page, "Abebe").check();
  await expect(mark).toHaveText("Mark as enrolled (1)");
  await page.getByRole("checkbox", { name: /^Select all on this page/ }).check();
  await expect(mark).toHaveText("Mark as enrolled (3)");
  await tick(page, "Chaltu").uncheck();
  await expect(mark).toHaveText("Mark as enrolled (2)");
  await expectTapArea(mark);
  await mark.click();

  await expect(rows(page).getByTestId("enrollment-name")).toHaveText([`Chaltu ${tag}`]);
  await expect(done(page)).toHaveText("2 students marked as enrolled. Each has a message to send in “Enrolled”.");
  await expectBeside(done(page), mark);
  await expect(tab(page, /^Not enrolled/)).toHaveText("Not enrolled 1");
  await expect(box(page)).toHaveCount(0);
  await expect(tick(page, "Chaltu")).not.toBeChecked();
  await expect(mark).toBeDisabled();
  for (const { registration } of [a, b]) {
    expect(await load(registration.id)).toMatchObject({ enrolledOnHsuById: teacher.id, paymentStatus: registration.paymentStatus });
  }

  await tab(page, /^Enrolled/).click();
  await expect(rows(page)).toHaveCount(2);
  for (const name of ["Abebe", "Bekele"]) {
    await expect(row(page, name)).toContainText(new RegExp(`Marked by ${teacher.name}, \\d+ \\w{3} \\d{4}, \\d+:\\d{2} [AP]M`));
    await expect(row(page, name).getByTestId("enrollment-told")).toHaveText("Not told yet");
  }

  // The message opens in its own row, and copying it is remembered.
  await row(page, "Bekele").getByRole("link", { name: `Open the message for Bekele ${tag}` }).click();
  await expect(box(page)).toHaveCount(1);
  const open = row(page, "Bekele");
  await expect(box(open)).toBeInViewport();
  await box(open).getByRole("button", { name: "English" }).click();
  await expect(box(open).getByRole("textbox", { name: "Message" })).toHaveValue(
    new RegExp(`^Hello Bekele ${tag}, you're enrolled in .* on HSU\\. The course starts on \\d+ \\w{3} \\d{4}\\. Sign in here to find it: ${SITE}$`),
  );
  await box(open).getByRole("button", { name: "Copy message" }).click();
  await expect(told(open)).toHaveText(new RegExp(`^Message: \\d+ \\w{3} by ${teacher.name}$`));
  await expect(open.getByTestId("enrollment-told")).toHaveText(new RegExp(`^Message: \\d+ \\w{3} by ${teacher.name}$`));
  await expect(row(page, "Abebe").getByTestId("enrollment-told")).toHaveText("Not told yet");
  expect(await db.studentMessage.findMany({ where: { registrationId: b.registration.id } })).toMatchObject([
    { kind: "enrolledOnHsu", receiptId: null, staffUserId: teacher.id },
  ]);
  await expectNoSidewaysScroll(page);
  await page.reload();
  await expect(box(row(page, "Bekele"))).toBeVisible();
  await row(page, "Bekele").getByRole("link", { name: `Close the message for Bekele ${tag}` }).click();
  await expect(box(page)).toHaveCount(0);
});

test("ticking one: the message is right there, in both languages, and stays through a reload", async ({ page }) => {
  const { registration } = await register("Hanna");
  await register("Other");
  await signInAndWait(page, await createTestStaff("ADMIN"));
  await page.goto(waitingPath());
  await tick(page, "Hanna").check();
  await button(page, "Mark as enrolled (1)").click();
  const message = page.getByTestId("enrolled-message");
  await expect(message).toContainText(`Hanna ${tag} is marked as enrolled.`);
  await expect(box(message)).toBeInViewport();
  await expect(rows(page).getByTestId("enrollment-name")).toHaveText([`Other ${tag}`]);
  await expect(told(page)).toHaveText("Not told yet");
  await expect(box(page).getByRole("textbox", { name: "Message" })).toHaveValue(
    new RegExp(`^ሰላም Hanna ${tag}፣ ለ.* በHSU ተመዝግበዋል። ኮርሱ በ\\d+ \\w{3} \\d{4} ይጀምራል። ኮርሱን ለማግኘት በዚህ ሊንክ ይግቡ፦ ${SITE}$`),
  );
  await expect(box(page)).toContainText(`Course ${tag} · St. Philip College`.replace("Course", "ኮርስ"));
  await expect(box(page).getByRole("link", { name: "Open in email app" })).toHaveAttribute(
    "href",
    new RegExp(`^mailto:hanna\\.${tag.toLowerCase()}@example\\.com\\?subject=`),
  );
  expect((await load(registration.id)).enrolledOnHsuAt).not.toBeNull();
  await page.reload();
  await expect(box(page)).toBeVisible();
  await expect(page.getByTestId("enrolled-message")).toContainText(`Hanna ${tag} is marked as enrolled.`);

  // The next one replaces it.
  await tick(page, "Other").check();
  await button(page, "Mark as enrolled (1)").click();
  await expect(page.getByTestId("enrolled-message")).toContainText(`Other ${tag} is marked as enrolled.`);
  await expect(page.getByText("Nobody in this term is waiting to be enrolled.")).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("someone new to HSU gets the longer message", async ({ page }) => {
  await register("Fresh", { source: "NEW_FORM", choice: "NEW_STUDENT" });
  await signInAndWait(page, await createTestStaff("TEACHER"));
  await page.goto(waitingPath());
  await tick(page, "Fresh").check();
  await button(page, "Mark as enrolled (1)").click();
  const field = box(page).getByRole("textbox", { name: "Message" });
  await expect(field).toHaveValue(/HSU username-ዎን፣ እንዲሁም password የሚፈጥሩበትን ሊንክ በኢሜይል ልኮልዎታል።/);
  await box(page).getByRole("button", { name: "English" }).click();
  await expect(field).toHaveValue(/HSU has emailed you your username and a link to create your password\./);
});

test("“Mark as not enrolled” brings them back, and a new mark starts at “Not told yet”", async ({ page }) => {
  const { registration } = await register("Hanna");
  const teacher = await createTestStaff("TEACHER");
  await marked(registration.id, teacher.id, minutesAgo(5));
  await db.studentMessage.create({ data: { registrationId: registration.id, kind: "enrolledOnHsu", staffUserId: teacher.id } });
  await signInAndWait(page, teacher);
  await page.goto(enrolledPath());
  await expect(row(page, "Hanna").getByTestId("enrollment-told")).toContainText("Message: ");
  await tick(page, "Hanna").check();
  await button(page, "Mark as not enrolled (1)").click();
  await expect(done(page)).toHaveText("1 student marked as not enrolled.");
  await expect(rows(page)).toHaveCount(0);
  await tab(page, /^Not enrolled/).click();
  await expect(rows(page)).toHaveCount(1);
  await tick(page, "Hanna").check();
  await button(page, "Mark as enrolled (1)").click();
  await expect(told(page)).toHaveText("Not told yet");
});

test("somebody was first: nothing is saved, the message says why, and the others stay ticked", async ({ page }) => {
  const teacher = await createTestStaff("TEACHER");
  const colleague = await createTestStaff("ADMIN");
  const [fine, taken, gone] = [await register("Fine"), await register("Taken"), await register("Gone")];
  await signInAndWait(page, teacher);
  await page.goto(waitingPath());
  for (const name of ["Fine", "Taken", "Gone"]) await tick(page, name).check();
  await marked(taken.registration.id, colleague.id);
  await db.registration.delete({ where: { id: gone.registration.id } });
  const mark = button(page, /^Mark as enrolled/);
  await mark.click();
  await expect(refused(page)).toContainText(`Taken ${tag} is already marked as enrolled. Marked by ${colleague.name}`);
  await expect(refused(page)).toContainText(`Gone ${tag}'s registration was cancelled.`);
  await expect(refused(page)).toContainText("Nothing was changed.");
  await expectBeside(refused(page), mark);
  expect(await load(fine.registration.id)).toMatchObject({ enrolledOnHsuAt: null });
  expect(await load(taken.registration.id)).toMatchObject({ enrolledOnHsuById: colleague.id });

  // The list is up to date again and the rest is one press away.
  await expect(rows(page).getByTestId("enrollment-name")).toHaveText([`Fine ${tag}`]);
  await expect(tick(page, "Fine")).toBeChecked();
  await expect(mark).toHaveText("Mark as enrolled (1)");
  await mark.click();
  await expect(page.getByTestId("enrolled-message")).toContainText(`Fine ${tag}`);
  await expect(refused(page)).toHaveCount(0);
});

test("Assistants see all of it and can't change any of it", async ({ page }) => {
  const teacher = await createTestStaff("TEACHER");
  const waiting = await register("Waiting", { source: "NEW_FORM", choice: "NEW_STUDENT" });
  const enrolled = await register("Enrolled");
  await marked(enrolled.registration.id, teacher.id);
  await signInAndWait(page, await createTestStaff("ASSISTANT"));
  const nothingToPress = async () => {
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(button(page, /^Mark as/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: /the message for/ })).toHaveCount(0);
    await expect(box(page)).toHaveCount(0);
  };
  await page.goto(waitingPath());
  await expect(row(page, "Waiting")).toContainText("New to HSU");
  await nothingToPress();
  // Also not with the address of a message.
  await page.goto(`${enrolledPath()}&message=${enrolled.registration.id}`);
  await expect(row(page, "Enrolled")).toContainText(`Marked by ${teacher.name}`);
  await expect(row(page, "Enrolled").getByTestId("enrollment-told")).toHaveText("Not told yet");
  await nothingToPress();
  await page.goto(`/students/${enrolled.student.id}?enrolled=${enrolled.registration.id}`);
  await expect(page.getByTestId("history-enrollment")).toContainText(`Marked by ${teacher.name}`);
  await nothingToPress();
  await page.goto(`/students/${waiting.student.id}`);
  await expect(page.getByTestId("history-enrollment")).toContainText("Not enrolled");
  await nothingToPress();
});

test("the student page: marked there too, with who and when, the message, and the change history", async ({ page }) => {
  const { registration, student } = await register("Hanna", { paymentStatus: "NOT_SUBMITTED" });
  const teacher = await createTestStaff("TEACHER");
  await signInAndWait(page, teacher);
  await page.goto(`/students/${student.id}`);
  const line = page.getByTestId("history-enrollment");
  const history = page.getByTestId("change-history-entry");
  await expect(line).toContainText("Not enrolled");
  const mark = line.getByRole("button", { name: `Mark as enrolled: ${place.course.nameEn}` });
  if (test.info().project.name === "phone") await expectTapArea(mark);
  await mark.click();
  await expect(line).toContainText(new RegExp(`Marked by ${teacher.name}, \\d+ \\w{3} \\d{4}, \\d+:\\d{2} [AP]M`));
  await expect(line).toContainText("Not told yet");
  await expect(box(page)).toHaveCount(1);
  await expect(box(page)).toBeInViewport();
  await expect(box(page).getByRole("textbox", { name: "Message" })).toHaveValue(/በHSU ተመዝግበዋል።/);
  // The change-history panel keeps the entries it opened with; a reload shows the new one, and the message is still there.
  await page.reload();
  await expect(box(page)).toHaveCount(1);
  await expect(history.first()).toContainText("Marked as enrolled on HSU");
  await expect(history.first()).toContainText(teacher.name);
  await expect(history.first()).toContainText(`${place.course.nameEn} · ${place.term.label}`);
  await expectNoSidewaysScroll(page);

  await line.getByRole("button", { name: `Mark as not enrolled: ${place.course.nameEn}` }).click();
  await expect(line).toContainText("Not enrolled");
  await expect(box(page)).toHaveCount(0);
  await page.reload();
  await expect(history.first()).toContainText("Marked as not enrolled on HSU");
  expect(await load(registration.id)).toMatchObject({ enrolledOnHsuAt: null, enrolledOnHsuById: null });

  // Somebody else marks them while this page is open.
  const colleague = await createTestStaff("ADMIN");
  await marked(registration.id, colleague.id);
  await line.getByRole("button", { name: /^Mark as enrolled/ }).click();
  await expect(line.getByTestId("form-error")).toContainText(`already marked as enrolled. Marked by ${colleague.name}`);
  await expect(line.getByRole("button", { name: /^Mark as not enrolled/ })).toBeVisible();
});

test("the student page: a past course and a finished one that nobody marked have no such line", async ({ page }) => {
  for (const options of [{ choice: "STAFF_SELECTED" }, { choice: "IMPORTED_HISTORY" }, { result: "PASSED" }] as const) {
    const { student } = await register("Past", options);
    if (page.url() === "about:blank") await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("history-row")).toHaveCount(1);
    await expect(page.getByTestId("history-enrollment")).toHaveCount(0);
  }
});

test("a finished course keeps its mark: no box, and the result in its place", async ({ page }) => {
  const teacher = await createTestStaff("TEACHER");
  const { registration, student } = await register("Done", { result: "PASSED" });
  await marked(registration.id, teacher.id);
  await signInAndWait(page, teacher);
  await page.goto(enrolledPath());
  await expect(row(page, "Done")).toContainText("Passed");
  await expect(row(page, "Done").getByRole("checkbox")).toHaveCount(0);
  await expect(row(page, "Done").getByTestId("enrollment-told")).toHaveCount(0);
  await expect(row(page, "Done").getByRole("link", { name: /message/ })).toHaveCount(0);
  await page.goto(`/students/${student.id}`);
  await expect(page.getByTestId("history-enrollment")).toContainText(`Marked by ${teacher.name}`);
  await expect(button(page, /^Mark as/)).toHaveCount(0);
});

test("the student: both forms' links only show, with the contacts; without the mark they change it again; paying still works", async ({ page }) => {
  test.setTimeout(90_000);
  await ensureSupportContacts();
  const teacher = await createTestStaff("TEACHER");
  const paymentToken = randomBytes(32).toString("base64url");
  // Open for registration, or the Existing form's link would be read-only anyway.
  await db.term.update({ where: { id: place.term.id }, data: { opensAt: minutesAgo(60) } });
  const { registration } = await register("Hanna", { paymentToken, paymentStatus: "NOT_SUBMITTED" });
  const change = page.getByTestId("edit-response").or(page.getByTestId("cancel-registration"));
  for (const isMarked of [true, false]) {
    if (isMarked) await marked(registration.id, teacher.id);
    else await db.registration.update({ where: { id: registration.id }, data: { enrolledOnHsuAt: null, enrolledOnHsuById: null } });
    for (const form of FORMS) {
      for (const lang of LANGS) {
        await page.goto(`/register/${form}/thanks/${registration.editToken}?lang=${lang}`);
        await expect(page.getByTestId("thanks-summary")).toBeVisible();
        if (isMarked) {
          await expect(page.getByRole("main")).toContainText(READ_ONLY[lang]);
          await expect(change).toHaveCount(0);
          await expectContactsOnceAtBottom(page);
        } else {
          await expect(page.getByRole("main")).not.toContainText(READ_ONLY[lang]);
          await expect(page.getByTestId("cancel-registration")).toBeVisible();
        }
        // Who marked them is nowhere, also not in the page's data.
        const source = await page.content();
        for (const who of [teacher.name, teacher.id]) expect(source.includes(who), `"${who}" in the page`).toBe(false);
        await expectNoSidewaysScroll(page);
      }
    }
    await page.goto(`/register/payment/${paymentToken}?lang=en`);
    await expect(page.getByTestId("payment-form")).toBeVisible();
    const source = await page.content();
    for (const who of [teacher.name, teacher.id]) expect(source.includes(who), `"${who}" in the page`).toBe(false);
  }
});

test("more than one page: the list says so, and the count is everybody", async ({ page }) => {
  test.setTimeout(90_000);
  const students = await Promise.all(
    Array.from({ length: 52 }, (_, index) =>
      db.student.create({ data: { firstName: `P${String(index).padStart(2, "0")}`, lastName: tag, source: "CSV_IMPORT" } }),
    ),
  );
  await db.registration.createMany({
    data: students.map((student, index) => ({
      studentId: student.id,
      termId: place.term.id,
      termCourseId: place.termCourse.id,
      choice: "NEXT_COURSE" as const,
      feeAmount: 1600,
      amountDue: 1600,
      createdAt: minutesAgo(200 - index),
    })),
  });
  await signInAndWait(page, await createTestStaff("TEACHER"));
  await page.goto(waitingPath());
  await expect(rows(page)).toHaveCount(50);
  await expect(tab(page, /^Not enrolled/)).toHaveText("Not enrolled 52");
  await expect(page.getByTestId("page-info")).toContainText("Showing 1–50 of 52");
  await page.getByRole("link", { name: "Next", exact: true }).click();
  await expect(page).toHaveURL(`${waitingPath()}&page=2`);
  await expect(rows(page).getByTestId("enrollment-name")).toHaveText([`P50 ${tag}`, `P51 ${tag}`]);
  // The whole last page at once: the message stays although that page is gone.
  await page.getByRole("checkbox", { name: "Select all on this page (2)" }).check();
  await button(page, "Mark as enrolled (2)").click();
  await expect(done(page)).toContainText("2 students marked as enrolled.");
  await expect(rows(page)).toHaveCount(50);
  await expect(page.getByTestId("page-info")).toContainText("Showing 1–50 of 50");
  await scrollToEnd(page);
  await expectNoSidewaysScroll(page);
});

test("nothing is cut off at 360, 768, 1024 and 1280px", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(120_000);
  const teacher = await createTestStaff("TEACHER", { name: `Weyzero Alemnesh Gebremariam ${tag}` });
  const long = await register("Gebremedhin-Woldegabriel Haileselassie", { source: "NEW_FORM", choice: "NEW_STUDENT", paymentStatus: "AWAITING_SCHOLARSHIP" });
  await db.student.update({
    where: { id: long.student.id },
    data: { email: `gebremedhin.woldegabriel.haileselassie.${tag}@very-long-domain-name.example.com`.toLowerCase(), phone: "+251 911 000 111 / 0922 333 444" },
  });
  const none = await register("Nobody");
  await db.student.update({ where: { id: none.student.id }, data: { email: null, phone: null } });
  await signInAndWait(page, teacher);

  const check = async (path: string, testId: string) => {
    await page.goto(path);
    for (const width of [360, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByTestId(testId).first()).toBeVisible();
      await expectNoSidewaysScroll(page);
      const cut = await page.getByTestId(testId).first().evaluate((root) =>
        [root, ...root.querySelectorAll<HTMLElement>("*")].flatMap((el) => {
          const area = el.getBoundingClientRect();
          if (!area.width || getComputedStyle(el).position === "absolute") return [];
          const name = `${el.tagName} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
          if (area.right > window.innerWidth + 0.5) return [`${name} sticks out of the screen`];
          if (getComputedStyle(el).overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) return [`${name} is cut off`];
          return [];
        }),
      );
      expect(cut, `${path} at ${width}px`).toEqual([]);
    }
  };
  await check(waitingPath(), "enrollment-page");
  await expect(row(page, "Nobody")).toContainText("Not on file");
  for (const { registration } of [long, none]) await marked(registration.id, teacher.id);
  await check(`${enrolledPath()}&message=${long.registration.id}`, "enrollment-page");
  await check(`/students/${long.student.id}?enrolled=${long.registration.id}`, "course-history");
});
