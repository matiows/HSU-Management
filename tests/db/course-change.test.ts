import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { changeCourse } from "@/lib/course-change";
import { enrollmentMessage, listEnrolled, listWaiting } from "@/lib/enrollment";
import { assertLocalSupabase } from "@/lib/local-only";
import { listNotPaid, notPaidMessage } from "@/lib/not-paid";
import { getPaymentPage } from "@/lib/payment-page";
import { approveReceipt, declineReceipt, getReceipt, listReceiptsToReview } from "@/lib/payments";
import { laterRegistrationIdFromNote } from "@/lib/result-conflict-rules";
import { ensurePrivateBucket } from "@/lib/storage";
import { recordStudentMessage } from "@/lib/student-messages";
import {
  batchSetRegistrationResults,
  getStudentPage,
  listStudentChangeHistory,
  resolveResultConflict,
  saveStudentResults,
  setRegistrationResult,
} from "@/lib/students";
import { undoApproval, undoOffer } from "@/lib/undo-approval";
import { CHANGE, approve, change, changeEntries, inputFor, moved, offerFor, placeOf, somebody, tick } from "./course-change-helpers";
import { addHistory, createCatalog, createTermWith, otherFile, registerIn, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { UNREADABLE, declined, existingForm, linkSent, load, newForm, nextNow, storedReceipts, type Made, type Term } from "./registered-helpers";

/** Slice 7 ticket 08: staff change the course or term of a registration. */

assertLocalSupabase(process.env);

const SITE = "https://college.example";
const AGAIN = "Nothing was changed. Check it again.";

let courses: Courses;
let term: Term;
/** Not open for registration, another fee. */
let closed: Term;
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
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-change)", startsOn: "2027-01-04" });
  closed = await createTermWith(every, { fee: 2000, label: "2026-2027: Winter 2 (test-change)", startsOn: "2027-03-01" });
});

const statusOf = async (studentId: string) => (await db.student.findUniqueOrThrow({ where: { id: studentId } })).status;
/** Everything but `updatedAt`, to see that nothing changed. */
const standing = async (id: string) => {
  const { updatedAt: _updatedAt, ...rest } = (await load(id))!;
  return rest;
};

describe("who, and what is saved", () => {
  it.each(["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const)("a %s changes the course; receipt, payment, links and messages stay", async (role) => {
    const actor = await createStaff(role);
    const made = await declined(place());
    await recordStudentMessage((await createStaff("ASSISTANT")).id, { registrationId: made.registrationId, receiptId: null, kind: "notPaidYet" }, nextNow());
    const before = (await load(made.registrationId))!;

    expect(await change(actor.id, made.registrationId, term, courses.apologetics)).toEqual({
      ok: true,
      value: { studentId: made.studentId, courseNameEn: "Apologetics", termLabel: term.label, tickRemoved: false },
    });
    const { updatedAt: _was, ...unchanged } = before;
    expect(await standing(made.registrationId)).toEqual({ ...unchanged, termCourseId: placeOf(term, courses.apologetics) });
    expect(await storedReceipts(made.basic.firstName)).toEqual([before.payments[0].receiptFile.path]);

    const [entry, ...more] = await changeEntries(made.registrationId);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      staffUserId: actor.id,
      entityType: "Registration",
      before: { studentId: made.studentId, termId: term.id, courseId: courses.science.id, course: "Science and Religion", term: term.label, amountDue: 1700, choice: "NEXT_COURSE" },
      after: { studentId: made.studentId, termId: term.id, courseId: courses.apologetics.id, course: "Apologetics", term: term.label, amountDue: 1700, choice: "NEXT_COURSE" },
    });
    // Nothing secret stays in the history for ever.
    expect(JSON.stringify(entry)).not.toContain(made.editToken);
    expect(JSON.stringify(entry)).not.toContain(made.paymentToken);
  });

  it("nobody else: not a deactivated account", async () => {
    const actor = await createStaff("ADMIN");
    const made = await existingForm(place());
    const input = await inputFor(made.registrationId, term, courses.apologetics);
    await db.staffUser.update({ where: { id: actor.id }, data: { active: false } });
    const before = await standing(made.registrationId);
    expect(await changeCourse(actor.id, made.registrationId, input)).toEqual({ ok: false, error: "Only active staff can change a course or term." });
    expect(await changeCourse("nobody", made.registrationId, input)).toMatchObject({ ok: false });
    expect(await standing(made.registrationId)).toEqual(before);
  });

  it("the change history on the student page says who, when, and from what to what", async () => {
    const actor = await createStaff("TEACHER");
    const made = await existingForm(place());
    await moved(made.registrationId, closed, courses.apologetics, actor.id);
    const { entries } = await listStudentChangeHistory(made.studentId, 1);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      summary: "Changed the course or term",
      detail: `From: Science and Religion · ${term.label}\nTo: Apologetics · ${closed.label}\nAmount due: from 1,700 to 2,000 birr`,
    });
    expect(JSON.stringify(entries[0])).toContain(actor.name);
  });

  it("no message for the student, and their status stays", async () => {
    const made = await existingForm(place());
    const before = await statusOf(made.studentId);
    await moved(made.registrationId, closed, courses.apologetics);
    expect(await db.studentMessage.count()).toBe(0);
    expect(await statusOf(made.studentId)).toBe(before);
    expect(await db.auditEntry.count({ where: { action: { not: CHANGE } } })).toBe(0);
  });
});

describe("what can be picked", () => {
  const pickable = async (registrationId: string) =>
    (await offerFor(registrationId))!.terms.map(({ label, courses: list }) => [label, list.map(({ nameEn }) => nameEn)]);

  it("running and coming terms, open for registration or not; without passed courses and without terms they have a course in", async () => {
    const other = await createTermWith([courses.bible.id, courses.science.id], { label: "2026-2027: Winter 3 (test-change)", startsOn: "2027-05-01" });
    const running = await createTermWith([courses.apologetics.id], { label: "2026-2027: Winter 0 (test-change)", startsOn: "2026-10-01" });
    await createTermWith([courses.science.id], { label: "2025-2026: Winter 4 (test-change)", startsOn: "2026-08-01" }); // over
    const made = await existingForm(place()); // passed Bible Study, now in Science and Religion
    expect(await pickable(made.registrationId)).toEqual([
      [running.label, ["Apologetics"]],
      [term.label, ["Apologetics"]],
      [closed.label, ["Science and Religion", "Apologetics"]],
      [other.label, ["Science and Religion"]],
    ]);

    await registerIn(made.studentId, closed, courses.apologetics.id);
    await db.course.update({ where: { id: courses.apologetics.id }, data: { active: false } });
    expect(await pickable(made.registrationId)).toEqual([[other.label, ["Science and Religion"]]]);
  });

  it("no offer for a past or a finished course; late work is a reason why not", async () => {
    const made = await existingForm(place());
    const past = await db.registration.findFirstOrThrow({ where: { studentId: made.studentId, choice: "IMPORTED_HISTORY" } });
    expect(await offerFor(past.id)).toBeNull();
    expect((await offerFor(made.registrationId))!.refused).toBeNull();

    const file = await db.storedFile.create({
      data: { kind: "LATE_WORK", bucket: "x", path: "late", fileName: "x", originalName: "x", mimeType: "x", sizeBytes: 1, studentId: made.studentId },
    });
    const input = await inputFor(made.registrationId, term, courses.apologetics);
    await db.lateSubmission.create({
      data: { studentId: made.studentId, registrationId: made.registrationId, week: 1, assignmentType: "EXAM", lateReason: "x", fileId: file.id },
    });
    const why = "The student already sent late work for this course, so the course and term can't be changed.";
    expect((await offerFor(made.registrationId))!.refused).toBe(why);
    expect(await changeCourse((await createStaff()).id, made.registrationId, input)).toEqual({ ok: false, error: `${why} Nothing was changed.` });

    await db.registration.update({ where: { id: made.registrationId }, data: { result: "FAILED" } });
    expect(await offerFor(made.registrationId)).toBeNull();
  });

  it("the server refuses everything else, and changes nothing", async () => {
    const actor = await createStaff("TEACHER");
    const made = await existingForm(place());
    const over = await createTermWith([courses.apologetics.id], { label: "2025-2026: Winter 4 (test-change)", startsOn: "2026-08-01" });
    const taken = await createTermWith([courses.bible.id, courses.apologetics.id], { label: "2026-2027: Winter 3 (test-change)", startsOn: "2027-05-01" });
    await registerIn(made.studentId, taken, courses.bible.id);
    const before = await standing(made.registrationId);

    const refused = async (where: Term, course: { id: string }) => {
      const result = await change(actor.id, made.registrationId, where, course);
      return result.ok ? null : result.error;
    };
    expect(await refused(over, courses.apologetics)).toBe(`${over.label} is over. Nothing was changed.`);
    expect(await refused(taken, courses.apologetics)).toBe(`The student already has a course in ${taken.label}. Nothing was changed.`);
    expect(await refused(closed, courses.bible)).toBe("The student already passed Bible Study. Nothing was changed.");
    expect(await refused(term, courses.science)).toBe(`The registration is already for Science and Religion, ${term.label}. Nothing was changed.`);
    await db.course.update({ where: { id: courses.apologetics.id }, data: { active: false } });
    expect(await refused(closed, courses.apologetics)).toBe("Apologetics is retired. Nothing was changed.");
    expect(await change(actor.id, made.registrationId, closed, courses.science, { termCourseId: "gone" })).toEqual({
      ok: false,
      error: "That course isn't in that term any more. Nothing was changed.",
    });
    expect(await standing(made.registrationId)).toEqual(before);
    expect(await changeEntries(made.registrationId)).toEqual([]);
  });

  it.each(["PASSED", "FAILED"] as const)("refused once the course has a result: %s", async (result) => {
    const made = await existingForm(place());
    const input = await inputFor(made.registrationId, closed, courses.science);
    await setRegistrationResult((await createStaff("TEACHER")).id, made.registrationId, result);
    const before = await standing(made.registrationId);
    expect(await changeCourse((await createStaff("ADMIN")).id, made.registrationId, input)).toEqual({
      ok: false,
      error: `This course already has a result: ${result === "PASSED" ? "Passed" : "Failed"}, so the course and term can't be changed. Nothing was changed.`,
    });
    expect(await standing(made.registrationId)).toEqual(before);
  });
});

describe("the fee", () => {
  it("not paid: they owe the new term's fee; payment page, list and message say so", async () => {
    const admin = await createStaff("ADMIN");
    const made = await linkSent(place());
    await moved(made.registrationId, closed, courses.science);
    expect(await load(made.registrationId)).toMatchObject({ termId: closed.id, feeAmount: 2000, amountDue: 2000, paymentStatus: "NOT_SUBMITTED", paymentToken: made.paymentToken });
    expect(await getPaymentPage(made.paymentToken, nextNow())).toMatchObject({ status: "upload", amountDue: 2000, summary: { termLabel: closed.label } });
    expect((await listNotPaid()).rows).toMatchObject([{ registrationId: made.registrationId, termLabel: closed.label }]);
    const { body } = (await notPaidMessage(admin.id, made.registrationId, SITE))!.texts.en;
    expect(body).toContain("2,000");
    expect(body).toContain(closed.label);
    expect(body).not.toContain("1,700");
  });

  it("another course in the same term: the amount stays, also when the term's fee was changed since", async () => {
    await db.term.update({ where: { id: term.id }, data: { fee: 1700 } });
    const made = await existingForm(place());
    await db.term.update({ where: { id: term.id }, data: { fee: 1900 } });
    await moved(made.registrationId, term, courses.apologetics);
    expect(await load(made.registrationId)).toMatchObject({ feeAmount: 1700, amountDue: 1700, payments: [{ amountExpected: 1700 }] });
  });

  it("a receipt that waits: the reviewer compares it with the new fee, and is refused with the old one", async () => {
    const assistant = await createStaff("ASSISTANT");
    const made = await existingForm(place());
    const [{ id }] = await listReceiptsToReview();
    await moved(made.registrationId, closed, courses.science);
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", payments: [{ status: "PENDING", amountExpected: 2000 }] });
    expect(await getReceipt(id)).toMatchObject({ amountDue: 2000, termLabel: closed.label, courseNameEn: "Science and Religion" });
    expect(await listReceiptsToReview()).toMatchObject([{ id, termLabel: closed.label }]);
    expect(await approveReceipt(assistant.id, id, 1700)).toEqual({
      ok: false,
      error: "This registration changed: the amount due is now 2,000 birr. Check the receipt again.",
    });
    expect((await approveReceipt(assistant.id, id, 2000)).ok).toBe(true);
  });

  it("the reviewer still had the old course on screen, at the same fee: refused too", async () => {
    const assistant = await createStaff("ASSISTANT");
    const made = await existingForm(place());
    const [{ id }] = await listReceiptsToReview();
    const seen = (await getReceipt(id))!.termCourseId;
    expect(seen).toBe(made.termCourseId);
    await moved(made.registrationId, term, courses.apologetics);
    const error = `This registration changed: it is for Apologetics, ${term.label} now. Check the receipt again.`;
    expect(await approveReceipt(assistant.id, id, 1700, nextNow(), seen)).toEqual({ ok: false, error });
    expect(await declineReceipt(assistant.id, id, 1700, UNREADABLE, nextNow(), seen)).toEqual({ ok: false, error });
    expect((await approveReceipt(assistant.id, id, 1700, nextNow(), (await getReceipt(id))!.termCourseId)).ok).toBe(true);
  });

  it("declined: the old receipt keeps its amount, the student owes the new fee", async () => {
    const made = await declined(place());
    await moved(made.registrationId, closed, courses.science);
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "DECLINED", amountDue: 2000, payments: [{ status: "DECLINED", amountExpected: 1700 }] });
    expect(await getPaymentPage(made.paymentToken, nextNow())).toMatchObject({ status: "declined", amountDue: 2000 });
  });

  it("approved: stays approved, with the amount as it was paid, and the student's status isn't touched", async () => {
    const made = await existingForm(place());
    await db.student.update({ where: { id: made.studentId }, data: { status: "PROSPECTIVE" } });
    await approve(made);
    await db.student.update({ where: { id: made.studentId }, data: { status: "DEFERRED" } });
    const [payment] = (await load(made.registrationId))!.payments;
    await moved(made.registrationId, closed, courses.science);
    expect(await load(made.registrationId)).toMatchObject({ termId: closed.id, paymentStatus: "APPROVED", feeAmount: 1700, amountDue: 1700, payments: [payment] });
    expect(await statusOf(made.studentId)).toBe("DEFERRED");
    expect(await db.auditEntry.count({ where: { action: { in: ["student.setStatus", "registration.approveReceipt"] } } })).toBe(1);
  });

  it("an approval undone after the move: the amount as it was paid; undone before the move: the new fee", async () => {
    const admin = await createStaff("ADMIN");
    const undo = async (receiptId: string) => {
      const offer = (await undoOffer(admin.id, receiptId))!;
      return undoApproval(admin.id, receiptId, { reason: "Wrong student.", seen: { approvedAt: offer.approvedAt, ...offer.status } });
    };
    const [one, two] = [await existingForm(place()), await existingForm(place(), { upload: { bytes: otherFile() } })];
    for (const made of [one, two]) await db.student.update({ where: { id: made.studentId }, data: { status: "PROSPECTIVE" } });
    const [first, second] = [await approve(one), await approve(two)];

    await moved(one.registrationId, closed, courses.science);
    expect((await undo(first)).ok).toBe(true);
    expect(await load(one.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", amountDue: 1700, payments: [{ status: "PENDING", amountExpected: 1700 }] });

    expect((await undo(second)).ok).toBe(true);
    await moved(two.registrationId, closed, courses.science);
    expect(await load(two.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", amountDue: 2000, payments: [{ status: "PENDING", amountExpected: 2000 }] });

    // Both go back to the status from before the approval: the move doesn't stand in the way.
    expect([await statusOf(one.studentId), await statusOf(two.studentId)]).toEqual(["PROSPECTIVE", "PROSPECTIVE"]);
    // The next review is about that amount.
    const assistant = await createStaff("ASSISTANT");
    expect((await approveReceipt(assistant.id, first, 1700)).ok).toBe(true);
    expect((await approveReceipt(assistant.id, second, 2000)).ok).toBe(true);
  });
});

describe("enrolled on HSU", () => {
  it("the tick is removed: “Not enrolled” in the new term, and told again only once ticked again", async () => {
    const teacher = await createStaff("TEACHER");
    const made = await existingForm(place());
    await tick(made);
    await recordStudentMessage(teacher.id, { registrationId: made.registrationId, receiptId: null, kind: "enrolledOnHsu" }, nextNow());
    const offer = (await offerFor(made.registrationId))!;
    expect(offer.seen.enrolled).toBe(true);

    expect(await moved(made.registrationId, closed, courses.apologetics, teacher.id)).toMatchObject({ tickRemoved: true });
    expect(await load(made.registrationId)).toMatchObject({ enrolledOnHsuAt: null, enrolledOnHsuById: null });
    expect((await listEnrolled(term.id)).total + (await listEnrolled(closed.id)).total + (await listWaiting(term.id)).total).toBe(0);
    expect((await listWaiting(closed.id)).rows).toMatchObject([{ registrationId: made.registrationId, courseNameEn: "Apologetics" }]);

    // The history has both: the course they were enrolled in, and the change.
    const unmarked = await db.auditEntry.findFirstOrThrow({ where: { action: "registration.markNotEnrolled" } });
    expect(unmarked).toMatchObject({ staffUserId: teacher.id, after: { course: "Science and Religion", term: term.label } });
    expect((await changeEntries(made.registrationId))[0].before).toMatchObject({ enrolledOnHsuAt: expect.any(String) });

    await tick(made);
    expect((await listEnrolled(closed.id)).rows).toMatchObject([{ told: "Not told yet" }]);
    expect((await enrollmentMessage(teacher.id, made.registrationId, nextNow()))!.texts.en.body).toContain("Apologetics");
  });

  it("not enrolled: nothing about HSU in the history", async () => {
    const made = await existingForm(place());
    expect(await moved(made.registrationId, term, courses.apologetics)).toMatchObject({ tickRemoved: false });
    expect(await db.auditEntry.count({ where: { action: "registration.markNotEnrolled" } })).toBe(0);
  });

  it("a new student who was enrolled already isn't “New to HSU” any more", async () => {
    const teacher = await createStaff("TEACHER");
    const [was, never] = [await newForm(place()), await newForm(place(), { upload: { bytes: otherFile() } })];
    await tick(was);
    for (const made of [was, never]) await moved(made.registrationId, closed, courses.science);
    const rows = (await listWaiting(closed.id)).rows.map(({ registrationId, newToHsu }) => [registrationId, newToHsu]);
    expect(rows).toEqual([[was.registrationId, false], [never.registrationId, true]]);

    for (const made of [was, never]) await tick(made);
    const body = async (made: Made) => (await enrollmentMessage(teacher.id, made.registrationId, nextNow()))!.texts.en.body;
    expect((await body(never)).length).toBeGreaterThan((await body(was)).length); // how to get their account
  });
});

describe("the recorded choice, the result flags and the scholarship application", () => {
  const openFlags = (registrationId: string) => db.staffFlag.findMany({ where: { registrationId, type: "RESULT_CONFLICT", resolved: false } });

  it("a New-form registration in another term stays “New student”; in another course it is “Next course”", async () => {
    const made = await newForm(place());
    await moved(made.registrationId, closed, courses.bible);
    expect((await load(made.registrationId))!.choice).toBe("NEW_STUDENT");
    await moved(made.registrationId, closed, courses.science);
    expect((await load(made.registrationId))!.choice).toBe("NEXT_COURSE");
    await moved(made.registrationId, term, courses.bible);
    expect((await load(made.registrationId))!.choice).toBe("NEW_STUDENT");
  });

  it("“Retake” becomes “Continue after fail”, and back", async () => {
    const student = await somebody();
    await addHistory(student.id, courses.bible.id, "FAILED", "2026-01-01");
    const made = await existingForm(place(), {}, student.id, courses.bible.id);
    expect((await load(made.registrationId))!.choice).toBe("RETAKE");
    await moved(made.registrationId, term, courses.science);
    expect((await load(made.registrationId))!.choice).toBe("CONTINUE_AFTER_FAIL");
    await moved(made.registrationId, term, courses.bible);
    expect((await load(made.registrationId))!.choice).toBe("RETAKE");
    expect((await getStudentPage(student.id))!.conflicts).toEqual([]);
  });

  it("a conflict that no longer holds is resolved on the earlier course", async () => {
    const teacher = await createStaff("TEACHER");
    const made = await existingForm(place()); // Science, because Bible Study was passed
    const bible = await db.registration.findFirstOrThrow({ where: { studentId: made.studentId, choice: "IMPORTED_HISTORY" } });
    await setRegistrationResult(teacher.id, bible.id, "FAILED"); // a late correction
    expect(await openFlags(bible.id)).toHaveLength(1);

    await moved(made.registrationId, closed, courses.bible, teacher.id); // they take it again instead
    expect((await load(made.registrationId))!.choice).toBe("RETAKE");
    expect(await openFlags(bible.id)).toEqual([]);
    expect(await db.staffFlag.findMany({ where: { registrationId: bible.id } })).toMatchObject([{ resolved: true, resolvedById: teacher.id }]);
  });

  it("only another term: a late result still waits for staff, who read the new term", async () => {
    const teacher = await createStaff("TEACHER");
    const made = await existingForm(place()); // Science, because Bible Study was passed
    const bible = await db.registration.findFirstOrThrow({ where: { studentId: made.studentId, choice: "IMPORTED_HISTORY" } });
    await setRegistrationResult(teacher.id, bible.id, "FAILED"); // a late correction
    const [flag] = await openFlags(bible.id);

    await moved(made.registrationId, closed, courses.science);
    expect((await load(made.registrationId))!.choice).toBe("NEXT_COURSE");
    const [now, ...more] = await openFlags(bible.id);
    expect(more).toEqual([]);
    expect(now.id).toBe(flag.id);
    expect(now.note).toContain(closed.label);
    expect((await getStudentPage(made.studentId))!.conflicts).toHaveLength(1);
  });

  it("a conflict that still holds names the new course and term; it stays one flag", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await somebody();
    const bible = await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    const science = await addHistory(student.id, courses.science.id, "PASSED", "2026-03-01");
    const made = await existingForm(place(), {}, student.id, courses.apologetics.id); // Next course
    await setRegistrationResult(teacher.id, bible.id, "FAILED");
    const [flag] = await openFlags(bible.id);
    expect(flag.note).toContain(`Apologetics · ${term.label}`);

    await moved(made.registrationId, closed, courses.apologetics, teacher.id); // still after Science was passed: Next course
    const [now, ...more] = await openFlags(bible.id);
    expect(more).toEqual([]);
    expect(now.id).toBe(flag.id);
    expect(now.note).toContain(`Conflicts with Apologetics · ${closed.label}`);
    expect(laterRegistrationIdFromNote(now.note)).toBe(made.registrationId);
    expect(await openFlags(science.id)).toEqual([]);
  });

  it("a new conflict is raised on the earlier course; one that staff checked isn't raised again", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await somebody();
    const bible = await addHistory(student.id, courses.bible.id, "FAILED", "2026-01-01");
    await addHistory(student.id, courses.science.id, "PASSED", "2026-03-01");
    const made = await existingForm(place(), {}, student.id, courses.bible.id); // Retake: no conflict with the fail
    expect(await openFlags(bible.id)).toEqual([]);

    await moved(made.registrationId, term, courses.apologetics); // Next course, and Bible Study is still failed
    expect((await load(made.registrationId))!.choice).toBe("NEXT_COURSE");
    const [flag, ...more] = await openFlags(bible.id);
    expect(more).toEqual([]);
    expect(flag.note).toContain(`Conflicts with Apologetics · ${term.label} — Next course`);

    expect((await resolveResultConflict(teacher.id, flag.id, "We know.")).ok).toBe(true);
    await moved(made.registrationId, closed, courses.apologetics);
    expect(await openFlags(bible.id)).toEqual([]);
  });

  it("failed once and passed later: a plain move raises nothing", async () => {
    const student = await somebody();
    await addHistory(student.id, courses.bible.id, "FAILED", "2026-01-01");
    await addHistory(student.id, courses.bible.id, "PASSED", "2026-03-01");
    const made = await existingForm(place(), {}, student.id, courses.science.id);
    await moved(made.registrationId, closed, courses.science);
    await moved(made.registrationId, closed, courses.apologetics);
    expect(await db.staffFlag.count()).toBe(0);
  });

  it("moved before the course that has the result: that one no longer looks at it", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await somebody();
    const middle = await createTermWith([courses.bible.id], { label: "2026-2027: Winter 5 (test-change)", startsOn: "2027-02-01" });
    const bible = await registerIn(student.id, middle, courses.bible.id);
    const made = await registerIn(student.id, closed, courses.science.id); // Next course, later
    await setRegistrationResult(teacher.id, bible.id, "FAILED");
    expect(await openFlags(bible.id)).toHaveLength(1);
    await moved(made.id, term, courses.science); // now before Bible Study
    expect(await openFlags(bible.id)).toEqual([]);
  });

  it("a scholarship claim keeps its flag, and an application moves to the new course", async () => {
    const claims = await existingForm(place(), { claims: true, withReceipt: false });
    await moved(claims.registrationId, closed, courses.apologetics);
    expect(await load(claims.registrationId)).toMatchObject({ claimsSponsorship: true, paymentStatus: "AWAITING_SCHOLARSHIP", flags: [{ type: "SPONSORSHIP_CLAIM_MISMATCH", resolved: false }] });

    const applied = await existingForm(place(), { applied: true, withReceipt: false });
    const [application] = (await load(applied.registrationId))!.scholarshipApplications;
    await moved(applied.registrationId, closed, courses.apologetics);
    expect(await load(applied.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 2000, scholarshipApplications: [application] });
    expect(await db.scholarshipApplicationCourse.findMany({ where: { applicationId: application.id } })).toMatchObject([{ courseId: courses.apologetics.id }]);
  });
});

describe("what the popup said is what happens", () => {
  it("refused with what is different by now", async () => {
    const actor = await createStaff("TEACHER");
    const made = await existingForm(place());
    const input = await inputFor(made.registrationId, closed, courses.apologetics);
    const refused = async () => {
      const before = await standing(made.registrationId);
      const result = await changeCourse(actor.id, made.registrationId, input, nextNow());
      expect(await standing(made.registrationId)).toEqual(before);
      return result.ok ? null : result.error;
    };
    await tick(made);
    expect(await refused()).toBe(`This registration changed. The student was marked as enrolled on HSU meanwhile. ${AGAIN}`);
    await db.registration.update({ where: { id: made.registrationId }, data: { enrolledOnHsuAt: null, enrolledOnHsuById: null } });
    await db.term.update({ where: { id: closed.id }, data: { fee: 2200 } });
    expect(await refused()).toBe(`The amount due would be 2,200 birr now. ${AGAIN}`);
    await db.term.update({ where: { id: closed.id }, data: { fee: 2000 } });
    await approve(made);
    expect(await refused()).toBe(`This registration changed. The payment was approved meanwhile. ${AGAIN}`);
    await db.registration.update({ where: { id: made.registrationId }, data: { termCourseId: placeOf(term, courses.bible) } });
    expect(await refused()).toContain(`It is for Bible Study, ${term.label} now.`);
    expect(await changeEntries(made.registrationId)).toEqual([]);
    expect(await changeCourse(actor.id, "gone", input)).toEqual({ ok: false, error: "This registration was already cancelled. Nothing was changed." });
  });

  it("a result picked for the old course isn't saved for the new one", async () => {
    const teacher = await createStaff("TEACHER");
    const made = await existingForm(place());
    await moved(made.registrationId, term, courses.apologetics);
    const save = (termCourseId: string) => saveStudentResults(teacher.id, made.studentId, [{ registrationId: made.registrationId, result: "PASSED", termCourseId }]);
    expect(await save(made.termCourseId)).toEqual({
      ok: false,
      error: `This registration changed: it is for Apologetics, ${term.label} now. Nothing was saved. Reload the page and try again.`,
    });
    expect((await load(made.registrationId))!.result).toBe("UNSET");
    expect((await save(placeOf(term, courses.apologetics))).ok).toBe(true);
    expect((await load(made.registrationId))!.result).toBe("PASSED");
  });

  it("the batch skips somebody who isn't in the course any more", async () => {
    const teacher = await createStaff("TEACHER");
    const made = await existingForm(place());
    await moved(made.registrationId, closed, courses.science);
    expect(await batchSetRegistrationResults(teacher.id, { courseId: courses.science.id, termId: term.id, studentIds: [made.studentId], result: "PASSED" })).toEqual({
      ok: true,
      value: { updated: 0, skipped: 1 },
    });
  });
});
