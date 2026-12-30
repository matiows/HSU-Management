import type { StaffRole } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelExistingFormByToken, editExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { listNotPaid } from "@/lib/not-paid";
import { getReceipt } from "@/lib/payments";
import { coveredMessage, studentScholarship } from "@/lib/scholarship-giving";
import { endScholarship } from "@/lib/scholarship-undo";
import { END_SCHOLARSHIP } from "@/lib/scholarship-undo-rules";
import { getApplication, listCoveredBySite, listToReview } from "@/lib/scholarships";
import { ensurePrivateBucket } from "@/lib/storage";
import { getStudentPage } from "@/lib/students";
import { moved } from "./course-change-helpers";
import { createCatalog, createTermWith, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { existingForm, newForm, nextNow, type Term } from "./registered-helpers";
import {
  appliedToo,
  covered,
  END_REASON,
  ending,
  endOffer,
  give,
  given,
  grantsOf,
  hasEnded,
  historyOf,
  NOTE,
  offeredTo,
  onScholarship,
  staffCancel,
  standsAt,
  statusOf,
  takenBack,
  ticked,
} from "./scholarship-helpers";

/** Slice 8 ticket 05: an Admin ends a scholarship. What is covered stays covered, later courses aren't. */

assertLocalSupabase(process.env);

const COVERED = "COVERED_BY_SCHOLARSHIP";
const SPRING = "2026-2027: Spring 1 (test-end)";
let courses: Courses;
let term: Term;
let nextTerm: Term;
const place = () => ({ term, courses });
const admin = () => createStaff("ADMIN");
const entries = () => db.auditEntry.findMany({ where: { action: END_SCHOLARSHIP } });

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  const every = [courses.bible.id, courses.science.id, courses.apologetics.id];
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-end)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: SPRING, startsOn: "2027-03-01" });
});

describe("ending a scholarship", () => {
  it("what is covered stays covered; the next registration with the tick is a normal claim, and the box says when and by whom it ended", async () => {
    const { studentId, registrationId: first } = await onScholarship(courses.bible);
    const made = await ticked(place(), studentId, courses.science);
    const before = [await standsAt(first), await standsAt(made.registrationId), await statusOf(studentId)];
    const hanna = await db.staffUser.create({ data: { email: "hanna@end.local", name: "Hanna End", role: "ADMIN" } });
    expect(await endOffer(hanna.id, studentId)).toMatchObject({ waitsFor: null });
    expect(await (await ending(studentId, { actorId: hanna.id, reason: `  ${END_REASON}\n` }))()).toEqual({ ok: true, value: { studentId } });

    expect([await standsAt(first), await standsAt(made.registrationId), await statusOf(studentId)]).toEqual(before);
    const rows = await grantsOf(studentId);
    expect(rows.map(({ registrationId }) => registrationId)).toEqual([first, made.registrationId]);
    expect(rows).toEqual(rows.map(() => expect.objectContaining({ status: "REVOKED", revokedById: hanna.id, revokedAt: expect.any(Date), undoneAt: null })));
    const section = (await studentScholarship(hanna.id, studentId))!;
    expect(section).toMatchObject({ hasScholarship: false, text: expect.stringMatching(/^No scholarship now\. The last one ended .+, by Hanna End\.$/), waiting: null, end: null });
    expect(section.covered.map(({ registrationId }) => registrationId)).toEqual([made.registrationId, first]);
    expect((await historyOf(studentId))[0]).toEqual(["Hanna End", "Ended a scholarship", `Reason: ${END_REASON}`]);
    expect((await listCoveredBySite(1)).rows.map(({ registrationId }) => registrationId)).toEqual([made.registrationId]);

    const next = await ticked({ term: nextTerm, courses }, studentId, courses.apologetics);
    expect(await standsAt(next.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 2000, openClaims: 1 });
    const [claim] = (await getStudentPage(studentId))!.scholarshipClaims;
    expect(claim).toMatchObject({ label: "Had a scholarship that ended", detail: expect.stringMatching(/^It ended .+, by Hanna End\.$/) });
    expect((await listToReview(1)).rows).toMatchObject([{ kind: "claim", studentId }]);
  });

  it("one that waits for a course they haven't registered for ends too, and the popup and the history name that course", async () => {
    const student = await db.student.create({ data: { firstName: "Liya", lastName: "Waits", source: "CSV_IMPORT" } });
    const { id } = await admin();
    expect((await give(id, student.id, { courseId: courses.bible.id })).ok).toBe(true);
    expect(await endOffer(id, student.id)).toMatchObject({ waitsFor: "Bible Study" });
    await hasEnded(student.id, id);
    expect(await studentScholarship(id, student.id)).toMatchObject({ waiting: null, covered: [], end: null });
    expect((await historyOf(student.id))[0][2]).toBe(`It was waiting for Bible Study\nReason: ${END_REASON}`);
    const made = await ticked(place(), student.id, courses.bible);
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", openClaims: 1 });
  });

  it("only an Admin or Super Admin, also on the server, and only with a reason", async () => {
    const { studentId, grantId } = await onScholarship(courses.bible);
    for (const role of ["ASSISTANT", "TEACHER"] satisfies StaffRole[]) {
      const { id } = await createStaff(role);
      expect((await studentScholarship(id, studentId))!.end).toBeNull();
      expect(await endScholarship(id, studentId, { reason: END_REASON, firstId: grantId! })).toEqual({ ok: false, error: "Only Admins and Super Admins can review scholarships." });
    }
    expect(await (await ending(studentId, { reason: " \n" }))()).toEqual({ ok: false, error: "Write the reason." });
    expect(await (await ending(studentId, { reason: "x".repeat(501) }))()).toEqual({ ok: false, error: "Keep the reason under 500 characters." });
    expect([await entries(), (await grantsOf(studentId))[0].status]).toEqual([[], "ACTIVE"]);
    expect((await (await ending(studentId, { actorId: (await createStaff("SUPER_ADMIN")).id }))()).ok).toBe(true);
  });

  it("ended or undone since the popup was opened, or another one by now: nothing is ended, and it says why", async () => {
    const { studentId } = await onScholarship(courses.bible);
    const { id } = await admin();
    const click = await ending(studentId, { actorId: id });
    await hasEnded(studentId);
    expect(await click()).toEqual({ ok: false, error: expect.stringMatching(/^This scholarship was already ended by Test ADMIN, .+\. Nothing was changed\.$/) });
    const next = await given(await ticked(place(), studentId, courses.science));
    expect(await click()).toEqual({ ok: false, error: "This changed since you opened it. The student has another scholarship by now. Nothing was ended. Check it again." });
    const second = await ending(studentId, { actorId: id });
    await takenBack(next.registrationId);
    expect(await second()).toEqual({ ok: false, error: expect.stringMatching(/^This scholarship was undone by Test ADMIN, .+\. Nothing was changed\.$/) });
    expect(await endScholarship(id, studentId, { reason: END_REASON, firstId: "gone" })).toEqual({ ok: false, error: "The student has no scholarship any more. Nothing was changed." });
    expect(await endScholarship(id, "gone", { reason: END_REASON, firstId: "gone" })).toEqual({ ok: false, error: "That student is not in the directory." });
    expect(await entries()).toHaveLength(1);
  });
});

describe("after it ended", () => {
  it("an application that waits stays in To review; approving it gives a new scholarship", async () => {
    const { studentId } = await onScholarship(courses.bible);
    const asked = await appliedToo(place(), studentId, courses.science.id);
    const { id } = await admin();
    expect((await getApplication(id, asked.applicationId))!.scholarship).toEqual({ courseNameEn: "Bible Study" });
    await hasEnded(studentId, id);
    expect((await listToReview(1)).rows).toMatchObject([{ kind: "application", studentId }]);
    expect((await getApplication(id, asked.applicationId))!).toMatchObject({ status: "PENDING", scholarship: null });
    await covered(asked, id);
    const rows = await grantsOf(studentId);
    expect(rows.map(({ status, carriedFromId }) => [status, carriedFromId])).toEqual([["REVOKED", null], ["ACTIVE", null]]);
    expect((await studentScholarship(id, studentId))!).toMatchObject({ hasScholarship: true, end: { firstId: rows[1].id } });
  });

  it("an Admin can give a new one, for a course they are registered for or the next one", async () => {
    const { studentId } = await onScholarship(courses.bible);
    const { id } = await admin();
    await hasEnded(studentId, id);
    expect((await offeredTo(id, studentId)).options.map((option) => option.courseNameEn)).toEqual(["Science and Religion"]);
    expect((await give(id, studentId, { courseId: courses.science.id })).ok).toBe(true);
    const made = await ticked(place(), studentId, courses.science);
    expect((await standsAt(made.registrationId))!.paymentStatus).toBe(COVERED);
    expect((await grantsOf(studentId)).map(({ status }) => status)).toEqual(["REVOKED", "ACTIVE", "ACTIVE"]);
  });

  it("a covered course can still be moved by staff, changed and cancelled by the student, cancelled by staff, and undone", async () => {
    const make = async () => {
      const { studentId } = await onScholarship(courses.bible);
      const made = await ticked(place(), studentId, courses.science);
      await hasEnded(studentId);
      return made;
    };
    const one = await make();
    await moved(one.registrationId, nextTerm, courses.apologetics);
    expect(await standsAt(one.registrationId)).toMatchObject({ paymentStatus: COVERED, amountDue: 0 });
    await takenBack(one.registrationId);
    expect(await standsAt(one.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 2000, openClaims: 1 });
    const two = await make();
    expect(await editExistingFormByToken(two.editToken, { termId: nextTerm.id, courseId: courses.science.id, hasScholarship: true }, nextNow())).toEqual({ ok: true });
    expect((await standsAt(two.registrationId))!.paymentStatus).toBe(COVERED);
    expect(await cancelExistingFormByToken(two.editToken, nextNow())).toEqual({ ok: true });
    const three = await make();
    expect((await staffCancel((await admin()).id, three.registrationId)).ok).toBe(true);
    for (const { studentId } of [two, three]) {
      const section = (await studentScholarship((await admin()).id, studentId))!;
      expect(section).toMatchObject({ waiting: null, end: null, text: expect.stringMatching(/^No scholarship now/) });
    }
  });

  it("the popup of “Cancel registration” doesn't say that the scholarship stays, once it ended", async () => {
    const made = await given(await newForm(place()));
    const cancelOf = async () => (await getStudentPage(made.studentId))!.history.find(({ id }) => id === made.registrationId)!.cancel!;
    expect(await cancelOf()).toMatchObject({ scholarshipEnded: false });
    await hasEnded(made.studentId);
    expect(await cancelOf()).toMatchObject({ scholarshipEnded: true });
  });

  it("the warning on a receipt that waits goes away, and there is no message to send", async () => {
    const { studentId } = await onScholarship(courses.bible);
    const made = await existingForm(place(), {}, studentId);
    const { id } = await db.paymentSubmission.findFirstOrThrow({ where: { registrationId: made.registrationId } });
    expect((await getReceipt(id))!.needsAdmin).toBe(true);
    await hasEnded(studentId);
    expect((await getReceipt(id))!.needsAdmin).toBe(false);
    expect((await getStudentPage(studentId))!.history.find((row) => row.id === made.registrationId)!.receiptNeedsAdmin).toBe(false);
    expect(await coveredMessage((await admin()).id, made.registrationId)).toBeNull();
    expect((await listNotPaid()).rows).toEqual([]);
  });

  it("the note stays out of the history, for everybody", async () => {
    const made = await given(await existingForm(place(), { claims: true }));
    await hasEnded(made.studentId);
    expect(JSON.stringify([await historyOf(made.studentId), await db.auditEntry.findMany()])).not.toContain(NOTE);
  });
});
