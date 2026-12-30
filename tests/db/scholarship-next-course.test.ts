import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listWaiting } from "@/lib/enrollment";
import { cancelExistingFormByToken, editExistingFormByToken, getExistingThankYouByToken, type ExistingEditInput } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken } from "@/lib/new-student";
import { sendPaymentLink } from "@/lib/payment-link";
import { getPaymentPage } from "@/lib/payment-page";
import { countReceiptsToReview, listReceiptsToReview } from "@/lib/payments";
import { coveredMessage, studentScholarship } from "@/lib/scholarship-giving";
import { COVER } from "@/lib/scholarship-review-rules";
import { countToReview, listToReview } from "@/lib/scholarships";
import { ensurePrivateBucket } from "@/lib/storage";
import { getStudentPage, setStudentStatus } from "@/lib/students";
import { undoApproval, undoOffer } from "@/lib/undo-approval";
import { approve as approveReceipt, moved, offerFor, tick } from "./course-change-helpers";
import { addHistory, createCatalog, createStudent, createTermWith, receipt, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { decline, existingForm, load, newForm, nextNow, sendReceipt, type Made, type Term } from "./registered-helpers";
import {
  appliedToo,
  cancelSeen,
  claimOf,
  covered,
  END_REASON,
  given,
  grantsOf,
  historyOf,
  hasEnded,
  onScholarship,
  standsAt,
  staffCancel,
  statusOf,
  ticked,
} from "./scholarship-helpers";

/** Slice 8 ticket 04: a student with a scholarship registers for the next course, and the site covers it. */

assertLocalSupabase(process.env);

const COVERED = "COVERED_BY_SCHOLARSHIP";
const FORM = "Existing student form";
const WINTER = "2026-2027: Winter 1 (test-next)";
const SPRING = "2026-2027: Spring 1 (test-next)";

let courses: Courses;
let term: Term;
let nextTerm: Term;
const place = () => ({ term, courses });
const next = () => ({ term: nextTerm, courses });

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  const every = [courses.bible.id, courses.science.id, courses.apologetics.id];
  term = await createTermWith(every, { open: true, fee: 1700, label: WINTER, startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: SPRING, startsOn: "2027-03-01" });
});

const IS_COVERED = { paymentStatus: COVERED, amountDue: 0, scholarshipPercent: 100, claimsSponsorship: true, openClaims: 0 };
const WAITS = { paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1700, feeAmount: 1700, scholarshipPercent: 0, claimsSponsorship: true, openClaims: 1 };
const NEEDS_RECEIPT = { paymentStatus: "PENDING_REVIEW", amountDue: 1700, feeAmount: 1700, scholarshipPercent: 0, claimsSponsorship: false, openClaims: 0 };

/** As the edit form sends it: everything as it is, unless changed. */
async function edit(made: Made, change: { term?: Term; course?: { id: string }; tick?: boolean; withReceipt?: boolean } = {}) {
  const now = (await load(made.registrationId))!;
  const current = await db.termCourse.findUniqueOrThrow({ where: { id: now.termCourseId } });
  const input: ExistingEditInput = {
    termId: change.term?.id ?? now.termId,
    courseId: change.course?.id ?? current.courseId,
    hasScholarship: change.tick ?? now.claimsSponsorship,
    ...(change.withReceipt ? await receipt() : {}),
  };
  return editExistingFormByToken(made.editToken, input, nextNow());
}
async function edited(...args: Parameters<typeof edit>) {
  expect(await edit(...args)).toEqual({ ok: true });
}
async function cancelled(made: Made) {
  expect(await cancelExistingFormByToken(made.editToken, nextNow())).toEqual({ ok: true });
}
const claimText = async ({ studentId, registrationId }: Pick<Made, "studentId" | "registrationId">) => {
  const page = (await getStudentPage(studentId))!;
  return page.history.find(({ id }) => id === registrationId)!.scholarshipClaim;
};
const section = async (studentId: string) => (await studentScholarship((await createStaff("ADMIN")).id, studentId))!;

describe("Submit", () => {
  it("the next course is covered at once, by the site, and nobody sees a claim", async () => {
    const student = await onScholarship(courses.bible, { status: "DEFERRED" });
    const made = await ticked(place(), student.studentId, courses.science);

    expect(await standsAt(made.registrationId)).toEqual({ ...IS_COVERED, feeAmount: 1700, choice: "NEXT_COURSE" });
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
    const [, grant, ...more] = await grantsOf(made.studentId);
    expect(more).toEqual([]);
    expect(grant).toMatchObject({
      status: "ACTIVE",
      courseId: courses.science.id,
      registrationId: made.registrationId,
      carriedFromId: student.grantId,
      grantedById: null,
      note: null,
      paymentStatusBefore: "AWAITING_SCHOLARSHIP",
      studentStatusBefore: "DEFERRED",
    });
    // Raised and answered in the same moment, by nobody: an undo finds it again.
    const claim = await claimOf(made.registrationId);
    expect(claim).toMatchObject({ resolved: true, resolvedById: null, resolvedAt: grant.createdAt });
    const [entry, ...others] = await db.auditEntry.findMany({ where: { entityId: made.registrationId } });
    expect(others).toEqual([]);
    expect(entry).toMatchObject({ action: COVER, actorLabel: FORM, staffUserId: null, after: { why: "ticked", grantId: grant.id, closedClaims: [claim.id] } });
    expect((await historyOf(made.studentId))[0]).toEqual([
      FORM,
      "Covered a course with a scholarship",
      `The student ticked “I already have a scholarship”, and has one\nScience and Religion · ${WINTER}`,
    ]);
    expect([await countToReview(), (await listToReview(1)).rows]).toEqual([0, []]);
    expect((await getStudentPage(made.studentId))!.scholarshipClaims).toEqual([]);
    expect(await claimText(made)).toBeNull();
  });

  it("the next course after a failed one, and the first course of all", async () => {
    const failed = await onScholarship(courses.bible, { result: "FAILED" });
    expect(await standsAt((await ticked(place(), failed.studentId, courses.science)).registrationId)).toMatchObject({ ...IS_COVERED, choice: "CONTINUE_AFTER_FAIL" });

    const { id: studentId } = await createStudent({ firstName: "Lidia" });
    await given({ studentId, registrationId: "" }, { courseId: courses.bible.id });
    const first = await ticked(place(), studentId, courses.bible);
    expect(await standsAt(first.registrationId)).toMatchObject({ ...IS_COVERED, choice: "NEW_STUDENT" });
    expect((await grantsOf(studentId)).map(({ carriedFromId, grantedById, registrationId }) => [carriedFromId !== null, grantedById !== null, registrationId])).toEqual([
      [false, true, null],
      [true, false, first.registrationId],
    ]);
  });

  it("nothing on file: only the course an Admin gave it for; for any other they decide", async () => {
    // Most students came without their past courses, so the form lets them pick any.
    const { id: studentId } = await createStudent({ firstName: "Lidia" });
    await given({ studentId, registrationId: "" }, { courseId: courses.bible.id });
    const made = await ticked(place(), studentId, courses.apologetics);
    expect(await standsAt(made.registrationId)).toEqual({ ...WAITS, choice: "NEXT_COURSE" });
    expect(await claimText(made)).toBe("Has a scholarship, but it doesn't cover this course yet");
    await edited(made, { course: courses.bible });
    expect(await standsAt(made.registrationId)).toEqual({ ...IS_COVERED, feeAmount: 1700, choice: "NEW_STUDENT" });
    await edited(made, { course: courses.science });
    expect(await standsAt(made.registrationId)).toEqual({ ...WAITS, choice: "NEXT_COURSE" });
  });

  it("a Graduated student stays Graduated", async () => {
    const student = await onScholarship(courses.bible, { status: "GRADUATED" });
    const made = await ticked(place(), student.studentId, courses.science);
    expect([(await standsAt(made.registrationId))!.paymentStatus, await statusOf(made.studentId)]).toEqual([COVERED, "GRADUATED"]);
  });

  it("a repeated course isn't: the claim waits for the Admin and says so", async () => {
    const student = await onScholarship(courses.bible, { result: "FAILED", status: "DEFERRED" });
    const made = await ticked(place(), student.studentId, courses.bible);
    expect(await standsAt(made.registrationId)).toEqual({ ...WAITS, choice: "RETAKE" });
    expect([await statusOf(made.studentId), await countToReview()]).toEqual(["DEFERRED", 1]);
    expect(await claimText(made)).toBe("Has a scholarship, but this is a repeated course");
    expect(await grantsOf(made.studentId)).toHaveLength(1);
  });

  it("a repeated course that an Admin gave it for is, also after a cancel, and once more", async () => {
    const { id: studentId } = await createStudent({ firstName: "Lidia" });
    await addHistory(studentId, courses.bible.id, "FAILED", "2026-01-01");
    // The popup offers the next course only; the one for a repeat comes from an Admin who covered it.
    const repeat = await given(await ticked(place(), studentId, courses.bible));
    expect((await staffCancel((await createStaff("ADMIN")).id, repeat.registrationId)).ok).toBe(true);
    for (let time = 0; time < 2; time++) {
      const made = await ticked(place(), studentId, courses.bible);
      expect(await standsAt(made.registrationId)).toEqual({ ...IS_COVERED, feeAmount: 1700, choice: "RETAKE" });
      await cancelled(made);
    }
  });

  it("a repeat isn't covered only because the site covered that course once", async () => {
    const student = await onScholarship(courses.bible);
    await cancelled(await ticked(place(), student.studentId, courses.science));
    // They paid for it then, and failed.
    await addHistory(student.studentId, courses.science.id, "FAILED", "2026-06-01");
    const made = await ticked(place(), student.studentId, courses.science);
    expect(await standsAt(made.registrationId)).toEqual({ ...WAITS, choice: "RETAKE" });
    expect(await claimText(made)).toBe("Has a scholarship, but this is a repeated course");
  });

  it("not with a receipt: an Admin decides, and the claim says both", async () => {
    const student = await onScholarship(courses.bible, { status: "DEFERRED" });
    const made = await ticked(place(), student.studentId, courses.science, { withReceipt: true });
    expect(await standsAt(made.registrationId)).toMatchObject({ ...WAITS, paymentStatus: "PENDING_REVIEW" });
    expect([await claimText(made), await statusOf(made.studentId)]).toEqual(["Has a scholarship and sent a receipt", "DEFERRED"]);
    const failed = await onScholarship(courses.bible, { result: "FAILED" });
    expect(await claimText(await ticked(place(), failed.studentId, courses.bible, { withReceipt: true }))).toBe(
      "Has a scholarship and sent a receipt, but this is a repeated course",
    );
  });

  it("not without the tick, not with an application, and not by one that ended", async () => {
    const paying = await onScholarship(courses.bible);
    const paid = await existingForm(place(), {}, paying.studentId);
    expect(await standsAt(paid.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", amountDue: 1700, openClaims: 0 });
    const applying = await onScholarship(courses.bible);
    const asked = await appliedToo(place(), applying.studentId, courses.science.id);
    expect(await standsAt(asked.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1700, openClaims: 0 });
    const gone = await onScholarship(courses.bible);
    await hasEnded(gone.studentId);
    const made = await ticked(place(), gone.studentId, courses.science);
    expect(await standsAt(made.registrationId)).toEqual({ ...WAITS, choice: "NEXT_COURSE" });
    expect(await claimText(made)).toBe("Had a scholarship that ended");
    for (const { studentId } of [paying, applying, gone]) expect(await grantsOf(studentId)).toHaveLength(1);
  });

  it("without one everything is as before: one claim, no line in the history, no status changed", async () => {
    const { id: studentId } = await createStudent({ firstName: "Lidia", status: "DEFERRED" });
    await addHistory(studentId, courses.bible.id, "PASSED", "2026-01-01");
    const made = await ticked(place(), studentId, courses.science);
    expect(await standsAt(made.registrationId)).toEqual({ ...WAITS, choice: "NEXT_COURSE" });
    expect([await statusOf(studentId), await db.auditEntry.count(), await claimText(made)]).toEqual(["DEFERRED", 0, "Says they have a scholarship, but none is on file"]);
  });
});

describe("the edit link", () => {
  const covering = async (over?: Parameters<typeof onScholarship>[1]) => {
    const student = await onScholarship(courses.bible, over);
    return { ...(await ticked(place(), student.studentId, courses.science)), student };
  };

  it("another term: stays covered, nothing is due, the full fee is the new term's; also once the scholarship ended", async () => {
    const made = await covering();
    await edited(made, { term: nextTerm });
    expect(await standsAt(made.registrationId)).toEqual({ ...IS_COVERED, feeAmount: 2000, choice: "NEXT_COURSE" });
    await hasEnded(made.studentId);
    await edited(made, { term });
    expect(await standsAt(made.registrationId)).toEqual({ ...IS_COVERED, feeAmount: 1700, choice: "NEXT_COURSE" });
    expect(await grantsOf(made.studentId)).toHaveLength(2);
    expect((await historyOf(made.studentId)).slice(0, 3)).toEqual([
      [FORM, "Edited Existing-form registration", `From: Science and Religion · ${SPRING}\nTo: Science and Religion · ${WINTER}\nStill covered by the scholarship`],
      ["Test ADMIN", "Ended a scholarship", `Reason: ${END_REASON}`],
      [FORM, "Edited Existing-form registration", `From: Science and Religion · ${WINTER}\nTo: Science and Religion · ${SPRING}\nStill covered by the scholarship`],
    ]);
  });

  it("another next course: the same row moves along", async () => {
    const { studentId } = await onScholarship(courses.bible);
    const made = await ticked(place(), studentId, courses.science);
    const rows = await grantsOf(studentId);
    // Staff add since that they passed Science before, so the one after it is their next.
    await addHistory(studentId, courses.science.id, "PASSED", "2026-06-01");
    await edited(made, { course: courses.apologetics, term: nextTerm });
    expect(await standsAt(made.registrationId)).toEqual({ ...IS_COVERED, feeAmount: 2000, choice: "NEXT_COURSE" });
    expect(await grantsOf(studentId)).toEqual([rows[0], { ...rows[1], courseId: courses.apologetics.id }]);
    expect((await historyOf(studentId))[0][2]).toBe(
      `From: Science and Religion · ${WINTER}\nTo: Apologetics · ${SPRING}\nStill covered by the scholarship`,
    );
    expect(await db.auditEntry.count({ where: { action: COVER, entityId: made.registrationId } })).toBe(1);
  });

  it("a course it doesn't cover: the claim waits for the Admin, the full amount is due, the status goes back; and covered again", async () => {
    const made = await covering({ result: "FAILED", status: "DEFERRED" });
    const claim = await claimOf(made.registrationId);
    await edited(made, { course: courses.bible });
    expect(await standsAt(made.registrationId)).toEqual({ ...WAITS, choice: "RETAKE" });
    expect(await statusOf(made.studentId)).toBe("DEFERRED");
    // The same claim, open again: one is enough.
    expect((await load(made.registrationId))!.flags).toMatchObject([{ id: claim.id, resolved: false, resolvedAt: null, resolvedById: null }]);
    expect(await claimText(made)).toBe("Has a scholarship, but this is a repeated course");
    // The row that covered it waits for the course it covered.
    expect((await grantsOf(made.studentId))[1]).toMatchObject({ status: "ACTIVE", registrationId: null, courseId: courses.science.id });
    expect(await section(made.studentId)).toMatchObject({ hasScholarship: true, waiting: { text: "Will cover Science and Religion when they register." } });

    await edited(made, { course: courses.science });
    expect(await standsAt(made.registrationId)).toEqual({ ...IS_COVERED, feeAmount: 1700, choice: "CONTINUE_AFTER_FAIL" });
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
    const rows = await grantsOf(made.studentId);
    expect(rows.map(({ registrationId, carriedFromId }) => [registrationId, carriedFromId])).toEqual([
      [made.student.registrationId, null],
      [null, rows[0].id],
      [made.registrationId, rows[1].id],
    ]);
    expect((await historyOf(made.studentId)).slice(0, 3)).toEqual([
      [FORM, "Covered a course with a scholarship", `The student ticked “I already have a scholarship”, and has one\nScience and Religion · ${WINTER}`],
      [FORM, "Edited Existing-form registration", `From: Bible Study · ${WINTER}\nTo: Science and Religion · ${WINTER}`],
      [
        FORM,
        "Edited Existing-form registration",
        `From: Science and Religion · ${WINTER}\nTo: Bible Study · ${WINTER}\nNot covered by the scholarship any more\nAmount due: from 0 to 1,700 birr\nStudent's status: from Active to Deferred`,
      ],
    ]);
    // And back once more, after several edits in a row.
    await edited(made, { course: courses.bible, term: nextTerm });
    expect(await standsAt(made.registrationId)).toEqual({ ...WAITS, amountDue: 2000, feeAmount: 2000, choice: "RETAKE" });
    expect(await statusOf(made.studentId)).toBe("DEFERRED");
  });

  it("from a repeat whose claim waits to the next course: covered now, and the claim closes", async () => {
    const student = await onScholarship(courses.bible, { result: "FAILED" });
    const made = await ticked(place(), student.studentId, courses.bible);
    const claim = await claimOf(made.registrationId);
    expect(await countToReview()).toBe(1);
    await edited(made, { course: courses.science });
    expect(await standsAt(made.registrationId)).toMatchObject(IS_COVERED);
    expect(await claimOf(made.registrationId)).toMatchObject({ id: claim.id, resolved: true, resolvedById: null });
    expect(await countToReview()).toBe(0);
  });

  it("unticked: a receipt is needed, for the full amount, and nothing covers the course any more; ticked again it stays so", async () => {
    const made = await covering({ status: "DEFERRED" });
    expect(await edit(made, { tick: false })).toMatchObject({ ok: false, code: "VALIDATION", error: "RECEIPT_REQUIRED" });
    expect(await standsAt(made.registrationId)).toMatchObject(IS_COVERED);
    await edited(made, { tick: false, withReceipt: true });
    expect(await standsAt(made.registrationId)).toEqual({ ...NEEDS_RECEIPT, choice: "NEXT_COURSE" });
    expect((await load(made.registrationId))!.payments).toMatchObject([{ status: "PENDING", amountExpected: 1700 }]);
    expect(await claimOf(made.registrationId)).toMatchObject({ resolved: true, note: "Unticked by the student on the Existing student form." });
    expect([await statusOf(made.studentId), await countReceiptsToReview(), (await listReceiptsToReview()).length]).toEqual(["DEFERRED", 1, 1]);
    expect((await grantsOf(made.studentId))[1]).toMatchObject({ status: "ACTIVE", registrationId: null, courseId: courses.science.id });
    expect((await historyOf(made.studentId))[0][2]).toBe(
      "Took back “I already have a scholarship”\nSent a receipt\nNot covered by the scholarship any more\nAmount due: from 0 to 1,700 birr\nStudent's status: from Active to Deferred",
    );
    // They are registered for that course: the section doesn't say that it waits for them to register.
    expect((await section(made.studentId)).waiting?.text).toBe("It is for Science and Religion. They are registered for that course, but it isn't covered yet.");

    // With their receipt on file an Admin decides.
    await edited(made, { tick: true });
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", amountDue: 1700, claimsSponsorship: true, openClaims: 1 });
    expect(await claimText(made)).toBe("Has a scholarship and sent a receipt");
  });

  it("ticked by an edit, once the receipt was declined: covered", async () => {
    const student = await onScholarship(courses.bible);
    const made = await existingForm(place(), {}, student.studentId);
    await decline(made.registrationId);
    await edited(made, { tick: true });
    expect(await standsAt(made.registrationId)).toMatchObject(IS_COVERED);
    expect((await grantsOf(made.studentId))[1]).toMatchObject({ registrationId: made.registrationId, paymentStatusBefore: "AWAITING_SCHOLARSHIP" });
    // Unticked again it still needs a new receipt.
    expect(await edit(made, { tick: false })).toMatchObject({ ok: false, error: "RECEIPT_REQUIRED" });
  });

  it("nothing changed: nothing written, also not when a scholarship was given since; the next change covers it", async () => {
    const { id: studentId } = await createStudent({ firstName: "Lidia" });
    await addHistory(studentId, courses.bible.id, "PASSED", "2026-01-01");
    const made = await ticked(place(), studentId, courses.science);
    await given(made, { courseId: courses.apologetics.id });
    const before = [await load(made.registrationId), await db.auditEntry.count()];
    await edited(made);
    expect([await load(made.registrationId), await db.auditEntry.count()]).toEqual(before);
    await edited(made, { term: nextTerm });
    expect(await standsAt(made.registrationId)).toMatchObject({ ...IS_COVERED, feeAmount: 2000 });
  });

  it("ends when an Admin covers the course, never when the site did", async () => {
    const made = await covering();
    expect(await getExistingThankYouByToken(made.editToken, nextNow())).toMatchObject({ status: "editable", edit: { hasScholarship: true, fee: 1700 } });
    const student = await onScholarship(courses.bible, { result: "FAILED" });
    const byAdmin = await given(await ticked(place(), student.studentId, courses.bible));
    expect(await getExistingThankYouByToken(byAdmin.editToken, nextNow())).toMatchObject({ status: "readonly", edit: null });
    expect(await edit(byAdmin, { term: nextTerm })).toMatchObject({ ok: false, code: "EXPIRED" });
    expect(await cancelExistingFormByToken(byAdmin.editToken, nextNow())).toMatchObject({ ok: false, code: "EXPIRED" });
  });

  it("a payment link was sent before: covered by an edit, the claim that staff answered stays answered, and nothing new is raised", async () => {
    const student = await onScholarship(courses.bible, { result: "FAILED" });
    const made = await ticked(place(), student.studentId, courses.bible);
    expect((await sendPaymentLink((await createStaff("ADMIN")).id, (await claimOf(made.registrationId)).id, nextNow())).ok).toBe(true);
    await edited(made, { course: courses.science });
    expect(await standsAt(made.registrationId)).toMatchObject(IS_COVERED);
    await edited(made, { course: courses.bible });
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "NOT_SUBMITTED", amountDue: 1700, scholarshipPercent: 0, openClaims: 0 });
  });
});

describe("the payment page of a course the site covered", () => {
  it("takes a receipt as from anybody else: then an Admin decides, and no money gets lost", async () => {
    const student = await onScholarship(courses.bible, { result: "FAILED", status: "DEFERRED" });
    const made = await ticked(place(), student.studentId, courses.bible);
    await sendPaymentLink((await createStaff("ADMIN")).id, (await claimOf(made.registrationId)).id, nextNow());
    const { paymentToken } = (await load(made.registrationId))!;
    await edited(made, { course: courses.science });
    expect(await getPaymentPage(paymentToken!, nextNow())).toMatchObject({ status: "upload", amountDue: 1700 });
    expect(await sendReceipt(paymentToken!)).toEqual({ ok: true });
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", amountDue: 1700, scholarshipPercent: 0 });
    expect((await load(made.registrationId))!.payments).toMatchObject([{ status: "PENDING", amountExpected: 1700 }]);
    expect([await statusOf(made.studentId), await countReceiptsToReview()]).toEqual(["DEFERRED", 1]);
    expect((await grantsOf(made.studentId))[1]).toMatchObject({ status: "ACTIVE", registrationId: null });
    expect((await historyOf(made.studentId))[0]).toEqual([
      "Payment page",
      "Uploaded a receipt",
      "Not covered by the scholarship any more\nStudent's status: from Active to Deferred",
    ]);
  });
});

describe("cancelling within the 48 hours", () => {
  it("the scholarship stays, the status goes back, and the course is covered when they register again", async () => {
    const student = await onScholarship(courses.bible, { status: "DEFERRED" });
    const made = await ticked(place(), student.studentId, courses.science);
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
    await cancelled(made);
    expect([await load(made.registrationId), await statusOf(made.studentId)]).toEqual([null, "DEFERRED"]);
    expect((await grantsOf(made.studentId))[1]).toMatchObject({ status: "ACTIVE", registrationId: null, courseId: courses.science.id });
    expect((await section(made.studentId)).waiting?.text).toBe("Will cover Science and Religion when they register.");
    expect((await historyOf(made.studentId))[0]).toEqual([
      FORM,
      "Cancelled Existing-form registration",
      `Science and Religion · ${WINTER}\nCovered by scholarship\nStudent's status: from Active to Deferred`,
    ]);
    const again = await ticked(place(), student.studentId, courses.science);
    expect(await standsAt(again.registrationId)).toMatchObject(IS_COVERED);
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
  });

  it("without a scholarship the status isn't touched", async () => {
    const { id: studentId } = await createStudent({ firstName: "Lidia", status: "DEFERRED" });
    await addHistory(studentId, courses.bible.id, "PASSED", "2026-01-01");
    await cancelled(await ticked(place(), studentId, courses.science));
    expect(await statusOf(studentId)).toBe("DEFERRED");
    expect((await historyOf(studentId))[0][2]).toBe(`Science and Religion · ${WINTER}\nWaiting for scholarship`);
  });
});

describe("the student's status, once nothing covers the course any more", () => {
  /** Both ways out: a cancel, and an edit that unticks. */
  const OUT = {
    cancel: cancelled,
    untick: (made: Made) => edited(made, { tick: false, withReceipt: true }),
  };
  const WAYS = Object.keys(OUT) as (keyof typeof OUT)[];

  it.each(WAYS)("%s: stays when staff set it since, also when they set it back", async (way) => {
    const student = await onScholarship(courses.bible, { status: "DEFERRED" });
    const made = await ticked(place(), student.studentId, courses.science);
    const teacher = await createStaff("TEACHER");
    for (const status of ["NOT_ACTIVE", "ACTIVE"] as const) expect((await setStudentStatus(teacher.id, made.studentId, status)).ok).toBe(true);
    await OUT[way](made);
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
  });

  it.each(WAYS)("%s: stays while another payment or another scholarship keeps them Active", async (way) => {
    const student = await onScholarship(courses.bible, { status: "DEFERRED" });
    const made = await ticked(place(), student.studentId, courses.science);
    await approveReceipt(await existingForm(next(), {}, student.studentId, courses.apologetics.id));
    await OUT[way](made);
    expect(await statusOf(made.studentId)).toBe("ACTIVE");

    const other = await onScholarship(courses.bible, { status: "DEFERRED" });
    const first = await ticked(place(), other.studentId, courses.science);
    const second = await ticked(next(), other.studentId, courses.apologetics);
    expect((await standsAt(second.registrationId))!.paymentStatus).toBe(COVERED);
    await OUT[way](first);
    expect(await statusOf(other.studentId)).toBe("ACTIVE");
  });

  it("“Undo approval” still sees the right thing after it", async () => {
    const admin = await createStaff("ADMIN");
    const { id: studentId } = await createStudent({ firstName: `Lidia${randomUUID().slice(0, 8)}`, status: "DEFERRED" });
    await addHistory(studentId, courses.bible.id, "PASSED", "2026-01-01");
    const paid = await existingForm(place(), {}, studentId);
    const receiptId = await approveReceipt(paid);
    await given(paid, { courseId: courses.apologetics.id });
    const made = await ticked(next(), studentId, courses.apologetics);
    expect((await undoOffer(admin.id, receiptId))!.status).toMatchObject({ to: "ACTIVE", why: "COVERED_SINCE" });
    await edited(made, { tick: false, withReceipt: true });
    const offer = (await undoOffer(admin.id, receiptId))!;
    expect(offer.status).toEqual({ from: "ACTIVE", to: "DEFERRED", why: null });
    expect((await undoApproval(admin.id, receiptId, { reason: "Wrong student.", seen: { approvedAt: offer.approvedAt, from: "ACTIVE", to: "DEFERRED" } })).ok).toBe(true);
    expect(await statusOf(studentId)).toBe("DEFERRED");
  });
});

describe("what staff do with a course the site covered", () => {
  const covering = async () => {
    const student = await onScholarship(courses.bible, { status: "DEFERRED" });
    return ticked(place(), student.studentId, courses.science);
  };

  it("the section says that the site did it, and the message can be sent", async () => {
    const made = await covering();
    const { text, waiting, covered: list, note } = await section(made.studentId);
    expect(text).toMatch(/^Has a scholarship since .+, given by Test ADMIN\.$/);
    expect([waiting, note]).toEqual([null, null]);
    expect(list).toMatchObject([
      { registrationId: made.registrationId, courseNameEn: "Science and Religion", termLabel: WINTER, given: expect.stringMatching(/^Covered .+ by the site$/), told: "Not told yet", note: null },
      { courseNameEn: "Bible Study", given: expect.stringMatching(/by Test ADMIN$/) },
    ]);
    const message = (await coveredMessage((await createStaff("ADMIN")).id, made.registrationId))!;
    expect(message.about.kind).toBe("scholarshipCovers");
  });

  it("HSU enrollment, another course by staff, and a staff cancel", async () => {
    const made = await covering();
    const row = (await listWaiting(term.id)).rows.find(({ registrationId }) => registrationId === made.registrationId)!;
    expect(row.paymentState).toBe("COVERED");
    await tick(made);
    expect(await getExistingThankYouByToken(made.editToken, nextNow())).toMatchObject({ status: "readonly" });
    expect((await offerFor(made.registrationId))!.seen).toMatchObject({ covered: true, amountDue: 0 });
    await moved(made.registrationId, nextTerm, courses.apologetics);
    expect(await standsAt(made.registrationId)).toMatchObject({ ...IS_COVERED, feeAmount: 2000 });
    // Not enrolled any more, and still covered by the site: the student's own link works again.
    expect(await getExistingThankYouByToken(made.editToken, nextNow())).toMatchObject({ status: "editable" });
    expect((await staffCancel((await createStaff("ASSISTANT")).id, made.registrationId, await cancelSeen(made.registrationId))).ok).toBe(true);
    // As with any course that staff cancel: the student stays as they were.
    expect([await load(made.registrationId), await statusOf(made.studentId)]).toEqual([null, "ACTIVE"]);
    expect((await grantsOf(made.studentId))[1]).toMatchObject({ status: "ACTIVE", registrationId: null, courseId: courses.apologetics.id });
  });

  it("the section never promises a course that it wouldn't cover", async () => {
    // Covered by the site, cancelled, paid for and failed since: a repeat is for an Admin.
    const student = await onScholarship(courses.bible);
    await cancelled(await ticked(place(), student.studentId, courses.science));
    expect((await section(student.studentId)).waiting?.text).toBe("Will cover Science and Religion when they register.");
    const past = await addHistory(student.studentId, courses.science.id, "FAILED", "2026-06-01");
    expect(await section(student.studentId)).toMatchObject({ hasScholarship: true, waiting: null });
    // Nor one they passed since.
    await db.registration.update({ where: { id: past.id }, data: { result: "PASSED" } });
    expect(await section(student.studentId)).toMatchObject({ hasScholarship: true, waiting: null });
  });
});

describe("the New form's address, opened with the link of a covered course", () => {
  const covering = async () => {
    const student = await onScholarship(courses.bible, { status: "DEFERRED" });
    return ticked(place(), student.studentId, courses.science);
  };
  const basic = { firstName: "Marta", middleName: "Tadesse", lastName: "Wolde", phone: "0911223345", email: "marta@example.com" };

  it("another term keeps it covered; a cancel gives the status back", async () => {
    const made = await covering();
    expect(await editNewFormByToken(made.editToken, { ...basic, termId: nextTerm.id }, nextNow())).toEqual({ ok: true });
    expect(await standsAt(made.registrationId)).toMatchObject({ ...IS_COVERED, feeAmount: 2000 });
    expect(await cancelNewFormByToken(made.editToken, nextNow())).toMatchObject({ ok: true });
    expect(await statusOf(made.studentId)).toBe("DEFERRED");
  });

  it("the New form itself is as before: covered by an Admin, its link has ended", async () => {
    const made = await newForm(place(), { withReceipt: true });
    await given(made);
    expect(await editNewFormByToken(made.editToken, { ...made.basic, termId: nextTerm.id }, nextNow())).toMatchObject({ ok: false, code: "EXPIRED" });
  });
});

describe("an approved application", () => {
  it("goes on by itself too", async () => {
    const made = await covered(await appliedToo(place(), (await createStudent({ firstName: "Lidia" })).id, courses.bible.id));
    await db.registration.update({ where: { id: made.registrationId }, data: { result: "PASSED" } });
    const on = await ticked(next(), made.studentId, courses.science);
    expect(await standsAt(on.registrationId)).toMatchObject({ ...IS_COVERED, feeAmount: 2000 });
  });
});
