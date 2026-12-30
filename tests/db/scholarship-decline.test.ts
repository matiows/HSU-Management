import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelExistingFormByToken, editExistingFormByToken, getExistingThankYouByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken, getThankYouByToken } from "@/lib/new-student";
import { listNotPaid, notPaidMessage } from "@/lib/not-paid";
import { getPaymentPage } from "@/lib/payment-page";
import { getReceipt, listReceiptsToReview } from "@/lib/payments";
import { APPLICATION_BACK, DECLINE_APPLICATION } from "@/lib/scholarship-review-rules";
import { applicationMessage, countToReview, declineApplication, getApplication, listReviewed, listToReview, putApplicationBack } from "@/lib/scholarships";
import { ensurePrivateBucket } from "@/lib/storage";
import { recordStudentMessage } from "@/lib/student-messages";
import { listStudentChangeHistory } from "@/lib/students";
import { approve as approveLastReceipt, moved } from "./course-change-helpers";
import { createCatalog, createTermWith, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { FORMS, UNREADABLE, decline, load, nextNow, sendReceipt, type Term } from "./registered-helpers";
import {
  applied,
  approve,
  backAgain,
  backSeen,
  covered,
  declineIt,
  grantsOf,
  pageSeen,
  putBack,
  staffCancel,
  statusOf,
  turnedDown,
  type Applied,
} from "./scholarship-helpers";

/** Slice 8 ticket 02: an Admin declines an application, and can take that back. */

assertLocalSupabase(process.env);

type Form = (typeof FORMS)[number];

const SITE = "https://college.example";
const ADMINS_ONLY = "Only Admins and Super Admins can review scholarships.";
const CANCELLED = "This registration was cancelled.";
const PAY = "scholarshipDeclined";
const WITH_RECEIPT = "scholarshipDeclinedWithReceipt";

let courses: Courses;
let term: Term;
let nextTerm: Term;
const place = () => ({ term, courses });

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  const every = [courses.bible.id, courses.science.id, courses.apologetics.id];
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-turned-down)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-turned-down)", startsOn: "2027-03-01" });
});

const entriesOf = (registrationId: string, action: string) =>
  db.auditEntry.findMany({ where: { action, entityId: registrationId }, orderBy: { createdAt: "asc" } });
const notPaidRow = async (registrationId: string) => (await listNotPaid()).rows.find((row) => row.registrationId === registrationId) ?? null;
const toldInReviewed = async (applicationId: string) => (await listReviewed(1)).rows.find(({ id }) => id === applicationId)?.told;
const token = async ({ registrationId }: Applied) => (await load(registrationId))!.paymentToken!;
const messageOf = (adminId: string, { applicationId }: Applied) => applicationMessage(adminId, applicationId, SITE);

/** Somebody copies the message that is ready. */
async function tell(adminId: string, made: Applied, now = nextNow()) {
  const message = (await messageOf(adminId, made))!;
  const result = await recordStudentMessage(adminId, message.about, now);
  if (!result.ok) throw new Error(result.error);
  return message;
}

describe("who may", () => {
  it.each(["TEACHER", "ASSISTANT"] as const)("a %s declines nothing, puts nothing back and reads no message", async (role) => {
    const made = await applied(place());
    const admin = await createStaff("ADMIN");
    const staff = await createStaff(role);
    expect(await declineApplication(staff.id, made.applicationId, await pageSeen(admin.id, made.applicationId))).toEqual({ ok: false, error: ADMINS_ONLY });
    expect((await load(made.registrationId))!.paymentStatus).toBe("AWAITING_SCHOLARSHIP");

    await turnedDown(made);
    const { seen, decidedAt } = await backSeen(admin.id, made.applicationId);
    expect(await putApplicationBack(staff.id, made.applicationId, seen, decidedAt)).toEqual({ ok: false, error: ADMINS_ONLY });
    expect(await messageOf(staff.id, made)).toBeNull();
    for (const kind of [PAY, WITH_RECEIPT]) {
      expect(await recordStudentMessage(staff.id, { registrationId: made.registrationId, receiptId: null, kind })).toEqual({ ok: false, error: ADMINS_ONLY });
    }
  });
});

describe("declining", () => {
  it.each(FORMS)("%s form, no receipt: waits for payment with its link, in “Not paid”, message 2 ready", async (form) => {
    const made = await applied(place(), form);
    const before = await statusOf(made.studentId);
    const admin = await createStaff("ADMIN");
    const now = nextNow();
    expect(await declineIt(admin.id, made.applicationId, undefined, now)).toEqual({
      ok: true,
      value: { studentId: made.studentId, registrationId: made.registrationId },
    });
    const registration = (await load(made.registrationId))!;
    expect(registration).toMatchObject({
      paymentStatus: "NOT_SUBMITTED",
      amountDue: 1700,
      scholarshipPercent: 0,
      paymentToken: expect.any(String),
      scholarshipApplications: [{ status: "DECLINED", reviewedById: admin.id, reviewedAt: now }],
    });
    expect(await statusOf(made.studentId)).toBe(before);
    expect(await grantsOf(made.studentId)).toEqual([]);
    expect(await notPaidRow(made.registrationId)).toMatchObject({ paymentState: "NOT_PAID", told: "Not told yet" });
    expect(await getPaymentPage(registration.paymentToken!, nextNow())).toMatchObject({ status: "upload", amountDue: 1700 });

    const message = (await messageOf(admin.id, made))!;
    expect(message).toMatchObject({ about: { registrationId: made.registrationId, receiptId: null, kind: PAY }, told: null });
    expect(message.texts.en.body).toContain("wasn't approved this time. To keep your registration, pay 1,700 birr");
    expect(message.texts.am.body).toContain(`${SITE}/register/payment/${registration.paymentToken}`);
  });

  it("a receipt that waits: nothing changes on the registration, it stays in “To review”, message 3 ready", async () => {
    const made = await applied(place(), "existing", { withReceipt: true });
    const before = (await load(made.registrationId))!;
    const admin = await createStaff("SUPER_ADMIN");
    expect((await declineIt(admin.id, made.applicationId)).ok).toBe(true);
    const { scholarshipApplications, ...after } = (await load(made.registrationId))!;
    expect({ ...after, scholarshipApplications: null }).toEqual({ ...before, scholarshipApplications: null });
    expect(scholarshipApplications).toMatchObject([{ status: "DECLINED" }]);
    expect((await listReceiptsToReview()).map(({ id }) => id)).toEqual([before.payments[0].id]);
    expect(await notPaidRow(made.registrationId)).toBeNull();
    // The reviewer isn't told to wait for a scholarship any more.
    expect((await getReceipt(before.payments[0].id))!.openScholarship).toEqual({ applied: false, claims: false });
    const message = (await messageOf(admin.id, made))!;
    expect(message.about.kind).toBe(WITH_RECEIPT);
    expect(message.texts.en.body).toContain("so you don't need to pay again.");
    expect(JSON.stringify(message.texts)).not.toContain(SITE);
  });

  it("a receipt that was approved: it stays paid, and nothing is asked for", async () => {
    const made = await applied(place(), "existing", { withReceipt: true });
    await approveLastReceipt(made);
    await db.student.update({ where: { id: made.studentId }, data: { status: "GRADUATED" } });
    await turnedDown(made);
    const admin = await createStaff("ADMIN");
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "APPROVED", amountDue: 1700, payments: [{ status: "APPROVED" }] });
    expect(await statusOf(made.studentId)).toBe("GRADUATED");
    expect(await getApplication(admin.id, made.applicationId)).toMatchObject({ afterDecline: "Already paid: nothing to ask for.", receipt: { note: null } });
    expect((await messageOf(admin.id, made))!.about.kind).toBe(WITH_RECEIPT);
    expect(await notPaidRow(made.registrationId)).toBeNull();
  });

  it("a receipt that was declined before: like no receipt, with the same link", async () => {
    const made = await applied(place(), "existing", { withReceipt: true });
    await decline(made.registrationId);
    const link = await token(made);
    await turnedDown(made);
    const admin = await createStaff("ADMIN");
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "DECLINED", paymentToken: link });
    const message = (await messageOf(admin.id, made))!;
    expect(message.about.kind).toBe(PAY);
    expect(message.texts.en.body).toContain(link);
    expect(await notPaidRow(made.registrationId)).toMatchObject({ paymentState: "DECLINED" });
  });

  it("one line in History that says who and for which course, never the answers or the link", async () => {
    const made = await applied(place());
    const admin = await createStaff("ADMIN");
    await turnedDown(made, admin.id);
    expect(await entriesOf(made.registrationId, DECLINE_APPLICATION)).toMatchObject([
      {
        staffUserId: admin.id,
        entityType: "Registration",
        before: { studentId: made.studentId, applicationId: made.applicationId, applicationStatus: "PENDING", paymentStatus: "AWAITING_SCHOLARSHIP" },
        after: { studentId: made.studentId, applicationId: made.applicationId, applicationStatus: "DECLINED", paymentStatus: "NOT_SUBMITTED" },
      },
    ]);
    const { entries } = await listStudentChangeHistory(made.studentId);
    expect(entries.find(({ action }) => action === DECLINE_APPLICATION)).toMatchObject({
      summary: "Declined a scholarship application",
      detail: `Science and Religion · ${term.label}`,
      staffName: admin.name,
    });
    const everything = JSON.stringify(await db.auditEntry.findMany());
    for (const secret of ["Need help with the fee.", "Want to study carefully.", await token(made)]) expect(everything).not.toContain(secret);
  });

  it("leaves “To review” for “Reviewed”, with who and when", async () => {
    const made = await applied(place());
    expect(await countToReview()).toBe(1);
    await turnedDown(made);
    expect([await countToReview(), (await listToReview(1)).rows]).toEqual([0, []]);
    expect((await listReviewed(1)).rows).toMatchObject([
      { id: made.applicationId, status: "DECLINED", reviewedBy: { name: "Test ADMIN" }, reviewedAt: expect.any(Date), told: "Not told yet" },
    ]);
  });
});

describe("what the popup said is what happens", () => {
  const changedText = (what: string) => `This changed since you opened it. ${what} Nothing was declined. Check it again.`;

  it.each([
    ["the term was changed", (id: string): Promise<unknown> => moved(id, nextTerm, courses.science), (): string => `It is for Science and Religion, ${nextTerm.label} now.`],
    ["the receipt was approved", (id: string): Promise<unknown> => approveLastReceipt({ registrationId: id }), (): string => "Their receipt was approved meanwhile."],
    ["the receipt was declined", (id: string): Promise<unknown> => decline(id), (): string => "Their receipt was declined meanwhile."],
    ["the amount changed", (id: string): Promise<unknown> => db.registration.update({ where: { id }, data: { amountDue: 1800 } }), (): string => "The amount due is 1,800 birr now."],
  ] as const)("%s: nothing is declined, and the next try counts", async (_what, meanwhile, text) => {
    const made = await applied(place(), "existing", { withReceipt: true });
    const admin = await createStaff("ADMIN");
    const seen = await pageSeen(admin.id, made.applicationId);
    await meanwhile(made.registrationId);
    const before = await load(made.registrationId);
    expect(await declineIt(admin.id, made.applicationId, seen)).toEqual({ ok: false, error: changedText(text()) });
    expect(await load(made.registrationId)).toEqual(before);
    expect(await entriesOf(made.registrationId, DECLINE_APPLICATION)).toEqual([]);
    expect((await declineIt(admin.id, made.applicationId)).ok).toBe(true);
  });

  it("decided already, or cancelled: says so", async () => {
    const admin = await createStaff("ADMIN");
    const at = new Date("2027-01-03T13:05:00.000Z");
    const one = await applied(place());
    const seen = await pageSeen(admin.id, one.applicationId);
    await turnedDown(one, undefined, at);
    const already = { ok: false, error: "Already decided. Declined by Test ADMIN, 3 Jan 2027, 4:05 PM. Nothing was changed." };
    expect(await declineIt(admin.id, one.applicationId, seen)).toEqual(already);
    expect(await approve(admin.id, one.applicationId, seen)).toEqual(already);

    const two = await applied(place());
    const before = await pageSeen(admin.id, two.applicationId);
    await staffCancel(admin.id, two.registrationId);
    expect(await declineIt(admin.id, two.applicationId, before)).toEqual({ ok: false, error: CANCELLED });
  });
});

describe("“Back to review”", () => {
  it("without a receipt: waits for the scholarship again, leaves “Not paid”, and History keeps both", async () => {
    const made = await turnedDown(await applied(place()));
    const link = await token(made);
    const admin = await createStaff("ADMIN");
    expect(await putBack(admin.id, made.applicationId)).toEqual({ ok: true, value: { studentId: made.studentId, registrationId: made.registrationId } });
    expect(await load(made.registrationId)).toMatchObject({
      paymentStatus: "AWAITING_SCHOLARSHIP",
      paymentToken: link,
      scholarshipApplications: [{ status: "PENDING", reviewedById: null, reviewedAt: null }],
    });
    expect((await listToReview(1)).rows).toMatchObject([{ id: made.applicationId, kind: "application" }]);
    expect((await listReviewed(1)).rows).toEqual([]);
    expect(await notPaidRow(made.registrationId)).toBeNull();
    expect(await messageOf(admin.id, made)).toBeNull();
    expect(await entriesOf(made.registrationId, DECLINE_APPLICATION)).toHaveLength(1);
    expect(await entriesOf(made.registrationId, APPLICATION_BACK)).toMatchObject([
      {
        staffUserId: admin.id,
        before: { studentId: made.studentId, applicationStatus: "DECLINED", paymentStatus: "NOT_SUBMITTED", reviewedById: expect.any(String), reviewedAt: expect.any(String) },
        after: { studentId: made.studentId, applicationStatus: "PENDING", paymentStatus: "AWAITING_SCHOLARSHIP" },
      },
    ]);

    // The payment page takes nothing meanwhile; after another decline the same link works again.
    expect(await getPaymentPage(link, nextNow())).toMatchObject({ status: "received" });
    expect(await sendReceipt(link)).toEqual({ ok: false, code: "CLOSED" });
    await turnedDown(made);
    expect(await token(made)).toBe(link);
    expect(await sendReceipt(link)).toEqual({ ok: true });
  });

  it.each([
    ["waits", async () => {}, "PENDING_REVIEW"],
    ["was approved", (id: string) => approveLastReceipt({ registrationId: id }), "APPROVED"],
    ["was declined", (id: string) => decline(id), "DECLINED"],
  ] as const)("a receipt that came in after the decline and %s: the payment stays as it is", async (_what, review, paymentStatus) => {
    const made = await turnedDown(await applied(place()));
    expect(await sendReceipt(await token(made))).toEqual({ ok: true });
    await review(made.registrationId);
    const { payments } = (await load(made.registrationId))!;
    const admin = await createStaff("ADMIN");
    expect(await getApplication(admin.id, made.applicationId)).toMatchObject({ canGoBack: true, receipt: { id: payments[0].id } });
    await backAgain(made, admin.id);
    const after = (await load(made.registrationId))!;
    expect(after).toMatchObject({ paymentStatus, scholarshipApplications: [{ status: "PENDING" }] });
    expect(after.payments).toEqual(payments);
    // The Admin reads what an approval now means for the money.
    expect((await getApplication(admin.id, made.applicationId))!.receipt!.note).toContain("back outside the site.");
    expect((await approve(admin.id, made.applicationId)).ok).toBe(true);
  });

  it("the course was changed in between: the application is for the course they have now", async () => {
    const made = await turnedDown(await applied(place()));
    await moved(made.registrationId, nextTerm, courses.apologetics);
    const forCourses = () => db.scholarshipApplicationCourse.findMany({ where: { applicationId: made.applicationId }, select: { courseId: true } });
    await backAgain(made);
    expect(await forCourses()).toEqual([{ courseId: courses.apologetics.id }]);
    // It waits, so it follows the next change by itself.
    await moved(made.registrationId, nextTerm, courses.science);
    expect(await forCourses()).toEqual([{ courseId: courses.science.id }]);
  });

  it("refused: put back already, decided again, covered by now, or cancelled", async () => {
    const admin = await createStaff("ADMIN");
    const one = await turnedDown(await applied(place()));
    const page = await backSeen(admin.id, one.applicationId);
    await backAgain(one);
    expect(await putBack(admin.id, one.applicationId, page)).toEqual({
      ok: false,
      error: expect.stringMatching(/^This application was already put back to review by Test ADMIN, .+\. Nothing was changed\.$/),
    });
    await turnedDown(one, undefined, new Date("2027-01-03T13:05:00.000Z"));
    expect(await putBack(admin.id, one.applicationId, page)).toEqual({
      ok: false,
      error: "This application was decided again since you opened it. Declined by Test ADMIN, 3 Jan 2027, 4:05 PM. Nothing was changed.",
    });
    await backAgain(one);
    await covered(one);
    expect(await putBack(admin.id, one.applicationId, page)).toMatchObject({ ok: false, error: expect.stringMatching(/^Already decided\. Approved by Test ADMIN/) });

    const two = await turnedDown(await applied(place()));
    const declinedPage = await backSeen(admin.id, two.applicationId);
    // As ticket 03 will: a scholarship given without the application.
    await db.registration.update({ where: { id: two.registrationId }, data: { paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0 } });
    expect(await putBack(admin.id, two.applicationId, declinedPage)).toEqual({ ok: false, error: "A scholarship covers this course now. Nothing was changed." });
    expect((await getApplication(admin.id, two.applicationId))!.canGoBack).toBe(false);

    const three = await turnedDown(await applied(place()));
    const gone = await backSeen(admin.id, three.applicationId);
    await staffCancel(admin.id, three.registrationId);
    expect(await putBack(admin.id, three.applicationId, gone)).toEqual({ ok: false, error: CANCELLED });
  });

  it("the student was told already: the page says so, also once it waits again, until they hear that it was approved", async () => {
    const made = await turnedDown(await applied(place()));
    const admin = await createStaff("ADMIN");
    const toldDeclined = async () => (await getApplication(admin.id, made.applicationId))!.toldDeclined;
    expect(await toldDeclined()).toBeNull();
    const at = nextNow();
    await tell(admin.id, made, at);
    expect(await toldDeclined()).toEqual({ at, by: admin.name });
    await backAgain(made);
    expect(await toldDeclined()).toEqual({ at, by: admin.name });
    await covered(made);
    await tell(admin.id, made);
    expect(await toldDeclined()).toBeNull();
  });
});

describe("the student's pages after a decline", () => {
  const thanks = (form: Form, { editToken }: Applied) =>
    form === "new" ? getThankYouByToken(editToken, nextNow()) : getExistingThankYouByToken(editToken, nextNow());
  /** An edit and a cancel, as each form's page sends them. */
  const tries = {
    new: async ({ editToken, basic }: Applied) => [
      await editNewFormByToken(editToken, { ...basic, termId: term.id }, nextNow()),
      await cancelNewFormByToken(editToken, nextNow()),
    ],
    existing: async ({ editToken }: Applied) => [
      await editExistingFormByToken(editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: false }, nextNow()),
      await cancelExistingFormByToken(editToken, nextNow()),
    ],
  };

  it.each(FORMS)("%s form, no receipt: only that the payment is missing, with the link; back to review it reads as before", async (form) => {
    const made = await applied(place(), form);
    const before = await thanks(form, made);
    expect(before).toMatchObject({ status: "editable", statusLines: ["scholarship"], paymentPath: null });
    await turnedDown(made);
    const after = await thanks(form, made);
    expect(after).toMatchObject({ status: "readonly", statusLines: ["unpaid"], paymentPath: `/register/payment/${await token(made)}` });
    expect(JSON.stringify(after)).not.toMatch(/declin|scholarshipApplication/i);
    await backAgain(made);
    expect(await thanks(form, made)).toEqual(before);
  });

  it.each(FORMS)("%s form, with a receipt: only about the receipt", async (form) => {
    const made = await applied(place(), form, { withReceipt: true });
    const before = await thanks(form, made);
    expect(before).toMatchObject({ statusLines: ["both"] });
    await turnedDown(made);
    expect(await thanks(form, made)).toMatchObject({ status: "readonly", statusLines: ["receipt"], paymentPath: null });
    await backAgain(made);
    expect(await thanks(form, made)).toEqual(before);
  });

  it.each(FORMS)("%s form: the edit link has ended, in the words of an approved receipt, and works again with “Back to review”", async (form) => {
    const paid = await applied(place(), form, { withReceipt: true });
    await approveLastReceipt(paid);
    const made = await turnedDown(await applied(place(), form));
    const before = await load(made.registrationId);
    expect(await tries[form](made)).toEqual(await tries[form](paid));
    expect(await load(made.registrationId)).toEqual(before);
    await backAgain(made);
    expect(await tries[form](made)).toMatchObject([{ ok: true }, { ok: true }]);
    expect(await load(made.registrationId)).toBeNull();
  });
});

describe("told or not told yet", () => {
  it("a second decline starts over: in “Reviewed”, on the page and in “Not paid”", async () => {
    const made = await turnedDown(await applied(place()));
    const admin = await createStaff("ADMIN");
    const everywhere = async () => [
      await toldInReviewed(made.applicationId),
      (await messageOf(admin.id, made))!.told,
      (await notPaidRow(made.registrationId))!.told,
      (await notPaidMessage(admin.id, made.registrationId, SITE))!.told,
    ];
    expect(await everywhere()).toEqual(["Not told yet", null, "Not told yet", null]);
    const at = new Date("2027-01-03T08:00:00.000Z");
    await tell(admin.id, made, at);
    const told = { at, by: admin.name };
    expect(await everywhere()).toEqual([`Message: 3 Jan by ${admin.name}`, told, `Message: 3 Jan by ${admin.name}`, told]);

    await backAgain(made);
    await turnedDown(made, undefined, new Date("2027-01-05T08:00:00.000Z"));
    expect(await everywhere()).toEqual(["Not told yet", null, "Not told yet", null]);
  });

  it("“Not paid”: a reminder there counts there, and doesn't say that they know of the decline", async () => {
    const made = await turnedDown(await applied(place()));
    const assistant = await createStaff("ASSISTANT");
    const reminder = (await notPaidMessage(assistant.id, made.registrationId, SITE))!;
    expect(reminder.about.kind).toBe("notPaidYet");
    expect((await recordStudentMessage(assistant.id, reminder.about, nextNow())).ok).toBe(true);
    expect((await notPaidRow(made.registrationId))!.told).toContain("Message: ");
    expect(await toldInReviewed(made.applicationId)).toBe("Not told yet");
  });

  it("told, and then the student sends a receipt: nothing new to tell", async () => {
    const made = await turnedDown(await applied(place()));
    const admin = await createStaff("ADMIN");
    await tell(admin.id, made, new Date("2027-01-03T08:00:00.000Z"));
    expect(await sendReceipt(await token(made))).toEqual({ ok: true });
    expect(await messageOf(admin.id, made)).toBeNull();
    expect(await toldInReviewed(made.applicationId)).toBe(`Message: 3 Jan by ${admin.name}`);
  });

  it("nobody told them, and the student sends a receipt: message 3, still “Not told yet”", async () => {
    const made = await turnedDown(await applied(place()));
    const admin = await createStaff("ADMIN");
    expect(await sendReceipt(await token(made))).toEqual({ ok: true });
    expect(await messageOf(admin.id, made)).toMatchObject({ about: { kind: WITH_RECEIPT }, told: null });
    expect(await toldInReviewed(made.applicationId)).toBe("Not told yet");
  });

  it("told that their receipt is reviewed, and then that one is declined: the receipt has its own message", async () => {
    const made = await turnedDown(await applied(place(), "existing", { withReceipt: true }));
    const admin = await createStaff("ADMIN");
    await tell(admin.id, made, new Date("2027-01-03T08:00:00.000Z"));
    await decline(made.registrationId, UNREADABLE, new Date("2027-01-04T08:00:00.000Z"));
    expect(await messageOf(admin.id, made)).toBeNull();
    expect(await toldInReviewed(made.applicationId)).toBe(`Message: 3 Jan by ${admin.name}`);
    expect((await notPaidRow(made.registrationId))!.told).toBe("Not told yet");
    expect((await notPaidMessage(admin.id, made.registrationId, SITE))!.about.kind).toBe("paymentDeclined");
  });
});

describe("since when they wait in “Not paid”", () => {
  it("without a receipt: since the last decline of the application", async () => {
    const made = await turnedDown(await applied(place()));
    const first = (await notPaidRow(made.registrationId))!.waitingSince;
    expect(first).toEqual((await entriesOf(made.registrationId, DECLINE_APPLICATION))[0].createdAt);
    await backAgain(made);
    await turnedDown(made);
    const last = (await notPaidRow(made.registrationId))!.waitingSince;
    expect(last).toEqual((await entriesOf(made.registrationId, DECLINE_APPLICATION))[1].createdAt);
    expect(last.getTime()).toBeGreaterThan(first.getTime());
  });

  it("with a declined receipt: since whichever was declined last, and what they were told is about that", async () => {
    const [receiptAt, applicationAt] = [new Date("2027-01-02T08:00:00.000Z"), new Date("2027-01-05T08:00:00.000Z")];
    const made = await applied(place(), "existing", { withReceipt: true });
    const receiptId = await decline(made.registrationId, UNREADABLE, receiptAt);
    const admin = await createStaff("ADMIN");
    await recordStudentMessage(admin.id, { registrationId: made.registrationId, receiptId, kind: "paymentDeclined" }, new Date("2027-01-03T08:00:00.000Z"));
    const row = async () => {
      const { waitingSince, told } = (await notPaidRow(made.registrationId))!;
      return { waitingSince, told, box: (await notPaidMessage(admin.id, made.registrationId, SITE))!.told?.at ?? null };
    };
    const aboutReceipt = { waitingSince: receiptAt, told: `Message: 3 Jan by ${admin.name}`, box: new Date("2027-01-03T08:00:00.000Z") };
    expect(await row()).toEqual(aboutReceipt);
    await turnedDown(made, undefined, applicationAt);
    expect(await row()).toEqual({ waitingSince: applicationAt, told: "Not told yet", box: null });
    await tell(admin.id, made, new Date("2027-01-06T08:00:00.000Z"));
    expect(await row()).toEqual({ waitingSince: applicationAt, told: `Message: 6 Jan by ${admin.name}`, box: new Date("2027-01-06T08:00:00.000Z") });
    await backAgain(made);
    expect(await row()).toEqual(aboutReceipt);
  });
});

describe("cancelling after a decline", () => {
  it("staff cancel it: the declined application goes too", async () => {
    const made = await turnedDown(await applied(place()));
    expect((await staffCancel((await createStaff("ASSISTANT")).id, made.registrationId)).ok).toBe(true);
    expect([await load(made.registrationId), await db.scholarshipApplication.count(), await db.scholarshipApplicationCourse.count()]).toEqual([null, 0, 0]);
  });
});
