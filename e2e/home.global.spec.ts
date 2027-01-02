import { randomUUID } from "node:crypto";
import type { PaymentStatus, StaffRole } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import {
  CHECK_WIDTHS,
  createTestStaff,
  dropdown,
  expectNoSidewaysScroll,
  expectNothingCut,
  expectPicked,
  expectTapArea,
  openSidebar,
  signInAndWait,
  testTag,
} from "./helpers";
import { addWarning, ago, currentAndNextTerm, day, dayText, endedTerm, expectMenu, putAway, registeredLinks, sentences, waitingLinks } from "./home-helpers";
import {
  addApplication,
  addDeclinedReceipt,
  addReceipt,
  createRegistration,
  newPaymentToken,
  paymentDb as db,
  removePaymentData,
  type TestTerm,
} from "./payment-helpers";

/**
 * Dashboard tickets 01 and 02: the numbers on Home, with nothing else in the lists. Each test moves everything that is
 * there out of the way, so this runs alone in the "global-state" project and sets 360px itself.
 */

const NOTHING = "Nothing is waiting right now.";
const FAILED = "The numbers can't be shown right now. Reload the page to try again.";
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 360, height: 740 };

let tag: string;
let putBack: () => Promise<void>;
let current: TestTerm;
let next: TestTerm;
let ended: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  putBack = await putAway();
  // Past its halfway day: HSU enrollment opens on the next term by itself.
  ({ current, next } = await currentAndNextTerm(tag));
  ended = await endedTerm(tag, current.course);
});

test.afterEach(async () => {
  await db.staffUser.deleteMany({ where: { name: { contains: tag } } });
  await removePaymentData(tag);
  await putBack();
});

/** Ticked off on HSU, so they wait nowhere unless asked for. */
async function student(name: string, place: TestTerm, { toEnroll = false, ...options }: Parameters<typeof createRegistration>[2] & { toEnroll?: boolean } = {}) {
  const made = await createRegistration(tag, place, { name, paymentStatus: "APPROVED", ...options });
  if (!toEnroll) await db.registration.update({ where: { id: made.registration.id }, data: { enrolledOnHsuAt: new Date() } });
  return made.registration;
}

const receiptFrom = async (name: string, days: number) => addReceipt(tag, await student(name, current, { paymentStatus: "PENDING_REVIEW" }), { createdAt: ago(days) });
const goHome = async (page: Page) => {
  await (await openSidebar(page)).getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL("/home");
};
const dayMonth = (date: Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(date);

/** 2 receipts, 2 to decide, 1 not told, still to enroll in both terms, 2 results missing, 3 warnings, 1 not paid, 1 temporary password. */
async function everythingWaits() {
  const { id: adminId } = await createTestStaff("ADMIN");
  await receiptFrom("Receipt", 2);
  await receiptFrom("Older", 4);
  await addApplication(await student("Applicant", current, { paymentStatus: "AWAITING_SCHOLARSHIP" }), current.course.id, { createdAt: ago(3) });
  const claims = await student("Claims", current, { paymentStatus: "AWAITING_SCHOLARSHIP", claimsSponsorship: true });
  await db.staffFlag.updateMany({ where: { registrationId: claims.id }, data: { createdAt: ago(5) } });
  const covered = await student("Covered", current, { paymentStatus: "COVERED_BY_SCHOLARSHIP" });
  await db.scholarshipGrant.create({
    data: { studentId: covered.studentId, registrationId: covered.id, courseId: current.course.id, percent: 100, createdAt: ago(6) },
  });
  await student("Running", current, { toEnroll: true, createdAt: ago(20) });
  for (const [name, days] of [["Next", 1], ["Nextagain", 7]] as const) await student(name, next, { toEnroll: true, createdAt: ago(days) });
  for (const name of ["Missing", "Missingtoo"]) await student(name, ended);
  await createRegistration(tag, ended, { name: "Neverpaid", paymentStatus: "PENDING_REVIEW" }); // no receipt: waits nowhere
  const failed = await student("Twice", ended, { result: "FAILED" });
  for (const [term, days] of [[current, 9], [next, 11]] as const) await addWarning(failed, { courseNameEn: current.course.nameEn, termLabel: term.term.label }, ago(days));
  await addWarning(await student("Once", ended, { result: "PASSED" }), { courseNameEn: current.course.nameEn, termLabel: current.term.label }, ago(10));
  await addDeclinedReceipt(tag, await student("Declined", current), adminId, { at: ago(8) });
  await db.staffUser.create({ data: { name: `New ${tag}`, email: `new-${tag.toLowerCase()}@test.local`, role: "TEACHER", mustChangePassword: true } });
}

const ENROLL = ["1 student still to enroll on HSU in Fall 3, oldest waiting 20 days", "2 students still to enroll on HSU in Spring 1, oldest waiting 7 days"];
/** `ended` is over since 60 days. */
const RESULTS = [`2 results missing in Fall 1, ended ${dayText(day(-60))}`, "3 warnings about late results, oldest waiting 11 days"];
const EXPECTED: Record<StaffRole, string[]> = {
  TEACHER: [...ENROLL, ...RESULTS],
  ASSISTANT: ["2 receipts to review, oldest waiting 4 days", "1 student hasn't paid yet, oldest waiting 8 days"],
  ADMIN: [
    "2 receipts to review, oldest waiting 4 days",
    "2 scholarships to decide, oldest waiting 5 days",
    "1 student not told yet about their scholarship, oldest waiting 6 days",
    ...ENROLL,
    ...RESULTS,
    "1 student hasn't paid yet, oldest waiting 8 days",
  ],
  SUPER_ADMIN: [],
};
EXPECTED.SUPER_ADMIN = [...EXPECTED.ADMIN, "1 staff member still has a temporary password"];

/** What only Home says about a list: none of it may be in the page of somebody who doesn't get that line. */
const ONLY_FOR: [RegExp, StaffRole[]][] = [
  [/to review|haven't paid|hasn't paid|\/payments/, ["ASSISTANT", "ADMIN", "SUPER_ADMIN"]],
  [/to decide|not told yet|\/scholarships/, ["ADMIN", "SUPER_ADMIN"]],
  [/still to enroll|\/enrollment\?term=/, ["TEACHER", "ADMIN", "SUPER_ADMIN"]],
  [/results? missing|late results|result=MISSING|\/students\/late-results/, ["TEACHER", "ADMIN", "SUPER_ADMIN"]],
  [/temporary password|\/staff-accounts/, ["SUPER_ADMIN"]],
];

for (const role of ["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const) {
  test(`${role}: exactly their lines, and nothing about the others in what the page sends`, async ({ page }) => {
    test.setTimeout(60_000);
    await everythingWaits();
    await signInAndWait(page, await createTestStaff(role));
    for (const size of [DESKTOP, PHONE]) {
      await page.setViewportSize(size);
      await page.reload();
      await expect(waitingLinks(page)).toHaveCount(EXPECTED[role].length);
      expect(await sentences(page)).toEqual(EXPECTED[role]);
      await expect(registeredLinks(page)).toHaveCount(2);
      await expect(registeredLinks(page).first()).toHaveAccessibleName(`7 registered in Fall 3, ends ${dayMonth(current.term.endsOn)}`);
      await expect(registeredLinks(page).last()).toHaveAccessibleName(`2 registered in Spring 1, starts ${dayMonth(next.term.startsOn)}`);
      await expectNoSidewaysScroll(page);
    }
    // The first visit, and what a click in the menu fetches.
    const fetched = page.waitForResponse((response) => response.url().includes("/home?_rsc="));
    await page.goto("/account/password");
    await goHome(page);
    for (const sent of [await (await page.request.get("/home")).text(), await (await fetched).text()]) {
      expect(sent).toContain("registered in");
      for (const [words, roles] of ONLY_FOR) {
        if (roles.includes(role)) expect(sent).toMatch(words);
        else expect(sent).not.toMatch(words);
      }
    }
  });
}

test("every number is the list behind it", async ({ page }) => {
  test.setTimeout(60_000);
  await everythingWaits();
  await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
  const open = async (sentence: string) => {
    await page.getByTestId("home-page").getByRole("link", { name: sentence }).click();
    await expect(page).not.toHaveURL("/home");
  };
  const back = async () => {
    await goHome(page);
    await expect(waitingLinks(page)).toHaveCount(EXPECTED.SUPER_ADMIN.length);
  };

  await open("2 receipts to review");
  await expect(page.getByTestId("receipt-row")).toHaveCount(2);
  await expect(page.getByTestId("receipt-row").first()).toContainText("4 days");
  await back();
  await open("2 scholarships to decide");
  await expect(page.getByTestId("scholarship-row")).toHaveCount(2);
  await expect(page.getByTestId("scholarship-row").first()).toContainText("5 days");
  await back();
  await open("1 student not told yet");
  await expect(page.getByTestId("covered-row").filter({ hasText: "Not told yet" })).toHaveCount(1);
  await back();
  // HSU enrollment opens on Spring 1 by itself: each line has to name its term.
  for (const [line, place, count] of [["1 student still to enroll on HSU in Fall 3", current, 1], ["2 students still to enroll on HSU in Spring 1", next, 2]] as const) {
    await open(line);
    await expect(page).toHaveURL(`/enrollment?term=${place.term.id}`);
    await expectPicked(dropdown(page, "term"), place.term.id);
    await expect(page.getByTestId("enrollment-name")).toHaveCount(count);
    await back();
  }
  await open("2 results missing in Fall 1");
  await expect(page).toHaveURL(`/students?termId=${ended.term.id}&result=MISSING`);
  await expect(page.getByTestId("student-row")).toHaveCount(2);
  await expect(page.getByTestId("directory-page-info")).toContainText("of 2");
  await back();
  await open("3 warnings about late results");
  await expect(page).toHaveURL("/students/late-results");
  await expect(page.getByTestId("late-result-row")).toHaveCount(3);
  await expect(page.getByTestId("late-result-row").first()).toContainText("11 days");
  await back();
  await open("1 student hasn't paid yet");
  await expect(page.getByTestId("not-paid-name")).toHaveText([`Declined ${tag}`]);
  await expect(page.getByTestId("not-paid-row")).toContainText("Waiting 8 days");
  await back();
  await open("1 staff member still has a temporary password");
  await expect(page.getByTestId("staff-row").filter({ hasText: "Temporary password" })).toHaveCount(1);
  await back();
  for (const [line, count] of [["7 registered in Fall 3", 7], ["2 registered in Spring 1", 2]] as const) {
    await open(line);
    await expect(page.getByTestId("student-row")).toHaveCount(count);
    await back();
  }
});

for (const [size, viewport] of [["desktop", DESKTOP], ["360px", PHONE]] as const) {
  test(`the last receipt is approved: Home says that nothing waits (${size})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await receiptFrom("Last", 2);
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    expect(await sentences(page)).toEqual(["1 receipt to review, oldest waiting 2 days"]);
    await waitingLinks(page).click();
    await page.getByTestId("receipt-row").getByRole("link").click();
    await page.getByRole("button", { name: "Approve & next" }).click();
    await expect(page).toHaveURL("/payments");
    await expect(page.getByTestId("form-success")).toHaveText("All receipts are reviewed.");

    await goHome(page);
    await expect(page.getByTestId("home-waiting")).toContainText(NOTHING);
    await expect(waitingLinks(page)).toHaveCount(0);
    await expect(registeredLinks(page)).toHaveCount(2);
  });

  test(`a student registers while staff work: right with the Back button, in the menu and on a page that was kept (${size})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await receiptFrom("First", 2);
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    const shows = async (receipts: string, registered: string) => {
      await expect(waitingLinks(page)).toHaveAccessibleName(`${receipts} to review, oldest waiting 2 days`);
      await expect(registeredLinks(page).first()).toHaveAccessibleName(new RegExp(`^${registered} registered in Fall 3, `));
    };
    await shows("1 receipt", "1");

    await waitingLinks(page).click();
    await expect(page).toHaveURL("/payments");
    await receiptFrom("Second", 1);
    await page.goBack();
    await shows("2 receipts", "2");

    // Two pages further, and Back twice; then Forward and Back again.
    await registeredLinks(page).first().click();
    await expect(page).toHaveURL(/\/students/);
    await (await openSidebar(page)).getByRole("link", { name: "HSU enrollment" }).click();
    await expect(page).toHaveURL("/enrollment");
    await receiptFrom("Third", 1);
    await page.goBack();
    await expect(page).toHaveURL(/\/students/);
    await page.goBack();
    await shows("3 receipts", "3");
    await page.goForward();
    await expect(page).toHaveURL(/\/students/);
    await receiptFrom("Fourth", 1);
    await page.goBack();
    await shows("4 receipts", "4");

    // "Home" in the menu while Home is open.
    await receiptFrom("Fifth", 1);
    await goHome(page);
    await shows("5 receipts", "5");

    // Kept whole by the browser, as after Back from a receipt's file: nothing is built again then.
    await receiptFrom("Sixth", 1);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await shows("6 receipts", "6");

    // From a page that was loaded anew, so the browser left this one completely.
    await page.goto("/account/password");
    await receiptFrom("Seventh", 1);
    await page.goBack();
    await shows("7 receipts", "7");
  });
}

test("counting fails: Home opens and says so, and never that nothing waits", async ({ page }) => {
  await everythingWaits();
  for (const role of ["TEACHER", "SUPER_ADMIN"] as const) {
    await page.context().clearCookies();
    await signInAndWait(page, await createTestStaff(role));
    await expect(waitingLinks(page)).toHaveCount(EXPECTED[role].length);
    // The one table that every number needs, and signing in doesn't.
    await db.$executeRawUnsafe(`alter table "Registration" rename to "Registration_away"`);
    try {
      for (const size of [DESKTOP, PHONE]) {
        await page.setViewportSize(size);
        expect((await page.reload())!.status()).toBe(200);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome, Tester");
        const main = page.getByRole("main");
        await expect(main.getByTestId("home-failed")).toHaveText(FAILED);
        await expect(main).not.toContainText(NOTHING);
        await expect(main.getByRole("link")).toHaveCount(0);
        await expect(main).not.toContainText(/\d/);
        await expectNoSidewaysScroll(page);
      }
    } finally {
      await db.$executeRawUnsafe(`alter table "Registration_away" rename to "Registration"`);
    }
    await page.reload();
    await expect(page.getByTestId("home-failed")).toHaveCount(0);
    expect(await sentences(page)).toEqual(EXPECTED[role]);
  }
});

test("numbers of 3 digits, every line and both terms: nothing is cut off at any width", async ({ page }) => {
  test.setTimeout(60_000);
  const admin = await createTestStaff("ADMIN");
  const groups: [TestTerm, PaymentStatus, number][] = [
    [current, "PENDING_REVIEW", 118],
    [current, "AWAITING_SCHOLARSHIP", 101],
    [current, "COVERED_BY_SCHOLARSHIP", 102],
    [next, "NOT_SUBMITTED", 136],
    [ended, "APPROVED", 124],
  ];
  const people = groups.flatMap(([place, paymentStatus, count]) =>
    [...Array(count).keys()].map(() => ({ id: randomUUID(), studentId: randomUUID(), place, paymentStatus })),
  );
  const only = (status: PaymentStatus) => people.filter(({ paymentStatus }) => paymentStatus === status);
  await db.student.createMany({ data: people.map(({ studentId }) => ({ id: studentId, firstName: "Many", lastName: tag, source: "NEW_FORM" as const })) });
  await db.registration.createMany({
    data: people.map(({ id, studentId, place, paymentStatus }) => ({
      id,
      studentId,
      termId: place.term.id,
      termCourseId: place.termCourse.id,
      choice: "NEXT_COURSE" as const,
      feeAmount: 1600,
      amountDue: 1600,
      paymentStatus,
      paymentToken: paymentStatus === "NOT_SUBMITTED" ? newPaymentToken() : null,
      createdAt: ago(120),
    })),
  });
  await db.storedFile.createMany({
    data: only("PENDING_REVIEW").map(({ id, studentId }) => ({
      id,
      kind: "PAYMENT_RECEIPT" as const,
      bucket: "hsu-files",
      path: `HSU/e2e/${tag}/${id}.jpg`,
      fileName: `${id}.jpg`,
      originalName: "slip.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 1,
      studentId,
    })),
  });
  await db.paymentSubmission.createMany({
    data: only("PENDING_REVIEW").map(({ id }) => ({ registrationId: id, receiptFileId: id, amountExpected: 1600, createdAt: ago(119) })),
  });
  await db.staffFlag.createMany({
    data: only("AWAITING_SCHOLARSHIP").map(({ id }) => ({ type: "SPONSORSHIP_CLAIM_MISMATCH" as const, registrationId: id, createdAt: ago(118) })),
  });
  await db.staffFlag.createMany({
    data: only("APPROVED").map(({ id }) => ({ type: "RESULT_CONFLICT" as const, registrationId: id, createdAt: ago(115) })),
  });
  await db.scholarshipGrant.createMany({
    data: only("COVERED_BY_SCHOLARSHIP").map(({ id, studentId }) => ({ studentId, registrationId: id, courseId: current.course.id, percent: 100, createdAt: ago(117) })),
  });
  await db.auditEntry.createMany({
    data: only("NOT_SUBMITTED").map(({ id }) => ({
      staffUserId: admin.id,
      action: "registration.sendPaymentLink",
      entityType: "Registration",
      entityId: id,
      createdAt: ago(116),
    })),
  });
  await db.staffUser.createMany({
    data: [...Array(104).keys()].map((n) => ({ name: `New ${tag}`, email: `new-${n}-${tag.toLowerCase()}@test.local`, role: "TEACHER" as const, mustChangePassword: true })),
  });

  await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
  expect(await sentences(page)).toEqual([
    "118 receipts to review, oldest waiting 119 days",
    "101 scholarships to decide, oldest waiting 118 days",
    "102 students not told yet about their scholarship, oldest waiting 117 days",
    "321 students still to enroll on HSU in Fall 3, oldest waiting 120 days",
    "136 students still to enroll on HSU in Spring 1, oldest waiting 120 days",
    `124 results missing in Fall 1, ended ${dayText(ended.term.endsOn)}`,
    "124 warnings about late results, oldest waiting 115 days",
    "136 students haven't paid yet, oldest waiting 116 days",
    "104 staff members still have a temporary password",
  ]);
  await expectMenu(page, { hsuEnrollment: 321 + 136, paymentReview: 118, scholarshipReview: 101 + 102 });
  for (const width of CHECK_WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await expectNoSidewaysScroll(page);
    await expectNothingCut(page.getByRole("main"));
    await expectTapArea(registeredLinks(page));
    await expectTapArea(waitingLinks(page));
    // The number first, then what it is; how long next to it, or under it on a phone.
    for (const link of [registeredLinks(page).first(), waitingLinks(page).nth(2)]) {
      const [number, text, note] = await Promise.all(["line-count", "line-text", "line-note"].map(async (id) => (await link.getByTestId(id).boundingBox())!));
      expect(text.x).toBeGreaterThan(number.x + number.width);
      if (width >= 768) expect(note.x).toBeGreaterThan(text.x + text.width - 1);
      else expect(note.y).toBeGreaterThanOrEqual(text.y + text.height - 1);
    }
  }

  // Ticket 02: 50 warnings on a page.
  await waitingLinks(page).filter({ hasText: "about late results" }).click();
  await expect(page.getByTestId("late-result-row")).toHaveCount(50);
  await expect(page.getByRole("main")).toContainText("Showing 1–50 of 124");
  for (const to of [2, 3]) {
    await page.getByRole("link", { name: "Next" }).click();
    await expect(page).toHaveURL(`/students/late-results?page=${to}`);
  }
  await expect(page.getByTestId("late-result-row")).toHaveCount(24);
  await expect(page.getByRole("main")).toContainText("Showing 101–124 of 124");
});
