import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { enrollmentMessage, listEnrolled, listWaiting, markEnrolled } from "@/lib/enrollment";
import { getExistingPickState, searchExistingStudents, submitExistingStudentForm } from "@/lib/existing-student";
import { cancelExistingFormByToken, getExistingThankYouByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, getThankYouByToken, submitNewStudentForm } from "@/lib/new-student";
import { getPaymentPage, submitPaymentReceipt } from "@/lib/payment-page";
import { approveReceipt, getReceipt } from "@/lib/payments";
import { ALREADY_CANCELLED, cancelRegistration, cancelledMessage } from "@/lib/registration-cancel";
import { laterRegistrationIdFromNote } from "@/lib/result-conflict-rules";
import type { Result } from "@/lib/result";
import { ensurePrivateBucket } from "@/lib/storage";
import { recordStudentMessage } from "@/lib/student-messages";
import { getStudentPage, listDirectory, listStudentChangeHistory, resolveResultConflict, resolveScholarshipClaim, saveStudentResults, setRegistrationResult, setStudentStatus } from "@/lib/students";
import { undoApproval, undoOffer } from "@/lib/undo-approval";
import { createStaff, db, resetDatabase } from "./helpers";
import { addHistory, createCatalog, createStudent, createTermWith, objectExists, receipt, type Courses } from "./existing-helpers";
import {
  FORMS,
  decline,
  declined,
  existingForm,
  linkSent,
  load,
  meanwhile,
  newForm,
  nextNow,
  sendReceipt,
  storedReceipts,
  type Made,
  type Term,
} from "./registered-helpers";

/** Slice 7 ticket 05: staff cancel a registration, and an Admin can delete a fake student with it. */

const storage = vi.hoisted(() => ({ isDown: false }));
vi.mock("@/lib/supabase", async (original) => {
  const real = await original<typeof import("@/lib/supabase")>();
  return {
    ...real,
    createAdminClient: () => {
      if (storage.isDown) throw new Error("Storage is down.");
      return real.createAdminClient();
    },
  };
});

assertLocalSupabase(process.env);

const ROUNDS = 6;
const REASON = "Never paid, and no answer to three messages.";
const CANCEL_ONLY = "Only Assistants, Admins and Super Admins can cancel a registration.";
const DELETE_ONLY = "Only Admins and Super Admins can delete a student.";
const KEPT = "This student can't be deleted, because there is more on file about them. Nothing was cancelled. Try again without deleting the student.";
const RECEIPT_WAITS = "A receipt is waiting for review. Approve or decline it first. Nothing was cancelled.";

let courses: Courses;
let term: Term;
const place = () => ({ term, courses });

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  storage.isDown = false;
  await resetDatabase();
  courses = await createCatalog();
  term = await createTermWith([courses.bible.id, courses.science.id, courses.apologetics.id], {
    open: true,
    fee: 1700,
    label: "2026-2027: Winter 1 (test-cancel)",
    startsOn: "2027-01-04",
  });
});

type Input = Partial<Parameters<typeof cancelRegistration>[2]>;

/** As the popup sends it: what it was built from, read now unless given. */
async function cancel(actorId: string, registrationId: string, { seen, ...input }: Input = {}) {
  return cancelRegistration(actorId, registrationId, {
    reason: REASON,
    deleteStudent: false,
    ...input,
    seen: seen ?? (await seenNow(registrationId)),
  });
}

async function seenNow(registrationId: string) {
  const registration = await load(registrationId);
  return {
    termCourseId: registration?.termCourseId ?? "",
    enrolled: Boolean(registration?.enrolledOnHsuAt),
    declinedReceipts: registration?.payments.filter((payment) => payment.status === "DECLINED").length ?? 0,
    moneyReceipts: registration?.payments.filter((payment) => payment.status !== "DECLINED").length ?? 0,
    hasApplication: Boolean(registration?.scholarshipApplications.length),
    covered: registration?.paymentStatus === "COVERED_BY_SCHOLARSHIP",
  };
}

const cancelEntries = (registrationId: string) =>
  db.auditEntry.findMany({ where: { action: "registration.staffCancel", entityId: registrationId } });
const studentExists = async (id: string) => (await db.student.count({ where: { id } })) === 1;
const mark = async (student: Made) => {
  const result = await markEnrolled((await createStaff("TEACHER")).id, [{ ...student, name: "x" }], nextNow());
  if (!result.ok) throw new Error(result.error);
};

/** Nothing is left of a registration, or all of it still is. */
async function expectWholeOrGone(registrationId: string, firstName: string): Promise<boolean> {
  const registration = await load(registrationId);
  const files = await storedReceipts(firstName);
  if (registration) {
    expect(files).toEqual(registration.payments.map((payment) => payment.receiptFile.path).sort());
    expect(await cancelEntries(registrationId)).toHaveLength(0);
    return false;
  }
  expect(files).toEqual([]);
  expect(await db.paymentSubmission.count({ where: { registrationId } })).toBe(0);
  expect(await db.studentMessage.count({ where: { registrationId } })).toBe(0);
  expect(await db.staffFlag.count({ where: { OR: [{ registrationId }, { note: { contains: registrationId } }] } })).toBe(0);
  return true;
}

describe("cancelRegistration", () => {
  it.each(["ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const)("%s: removes it with everything that belongs to it, and keeps the student as they were", async (role) => {
    const actor = await createStaff(role);
    const student = await declined(place(), "existing", { applied: true });
    await db.staffFlag.create({ data: { type: "RETAKE_SCHOLARSHIP_REVIEW", registrationId: student.registrationId } });
    await sendReceipt(student.paymentToken);
    await decline(student.registrationId);
    await mark(student);
    const receiptId = (await load(student.registrationId))!.payments[1].id;
    await recordStudentMessage(actor.id, { registrationId: student.registrationId, receiptId, kind: "paymentDeclined" });
    await db.student.update({ where: { id: student.studentId }, data: { status: "DEFERRED" } });
    const paths = (await load(student.registrationId))!.payments.map((payment) => payment.receiptFile.path);
    expect(await Promise.all(paths.map(objectExists))).toEqual([true, true]);
    const before = (await load(student.registrationId))!;
    expect(before).toMatchObject({ flags: [{}], messages: [{}], scholarshipApplications: [{}] });

    expect(await cancel(actor.id, student.registrationId)).toEqual({ ok: true, value: { studentId: student.studentId, studentDeleted: false } });

    expect(await expectWholeOrGone(student.registrationId, student.basic.firstName)).toBe(true);
    expect(await db.scholarshipApplication.count()).toBe(0);
    expect(await db.scholarshipApplicationCourse.count()).toBe(0);
    expect(await db.storedFile.count()).toBe(0);
    expect(await db.student.findUniqueOrThrow({ where: { id: student.studentId } })).toMatchObject({ status: "DEFERRED", firstName: student.basic.firstName });

    const [entry, ...more] = await cancelEntries(student.registrationId);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      staffUserId: actor.id,
      entityType: "Registration",
      before: {
        studentId: student.studentId,
        termId: term.id,
        courseId: courses.science.id,
        course: "Science and Religion",
        term: term.label,
        choice: "NEXT_COURSE",
        paymentStatus: "DECLINED",
        amountDue: 1700,
        receipts: 2,
        enrolledOnHsuAt: before.enrolledOnHsuAt!.toISOString(),
        wantsScholarship: true,
        claimsSponsorship: false,
      },
      after: { studentId: student.studentId, cancelled: true, reason: REASON },
    });
    const everything = JSON.stringify(await db.auditEntry.findMany());
    for (const secret of [before.editToken!, before.paymentToken!, "wasn't accepted"]) expect(everything).not.toContain(secret);

    const [line] = (await listStudentChangeHistory(student.studentId)).entries;
    expect(line).toMatchObject({
      summary: "Cancelled a registration",
      staffName: actor.name,
      detail: `Science and Religion · ${term.label}\nReason: ${REASON}\nReceipt declined · 2 receipts deleted · Was enrolled on HSU`,
    });
  });

  it("the older lines about it stay in the student's change history", async () => {
    const student = await declined(place(), "existing", { claims: true });
    const [teacher, admin] = [await createStaff("TEACHER"), await createStaff("ADMIN")];
    expect((await resolveScholarshipClaim(admin.id, (await load(student.registrationId))!.flags[0].id)).ok).toBe(true);
    await setRegistrationResult(teacher.id, student.registrationId, "PASSED");
    await setRegistrationResult(teacher.id, student.registrationId, "UNSET");
    const lines = async () => (await listStudentChangeHistory(student.studentId)).entries.map((entry) => entry.summary);
    const before = ["Set course result", "Set course result", "Marked a scholarship claim as checked", "Declined a receipt"];
    expect(await lines()).toEqual(before);
    await cancel(admin.id, student.registrationId);
    expect(await lines()).toEqual(["Cancelled a registration", ...before]);
  });

  it("without a reason nothing happens", async () => {
    const student = await declined(place());
    const admin = await createStaff("ADMIN");
    for (const reason of ["", "  \n "]) {
      expect(await cancel(admin.id, student.registrationId, { reason })).toEqual({ ok: false, error: "Write the reason." });
    }
    expect((await cancel(admin.id, student.registrationId, { reason: "x".repeat(501) })).ok).toBe(false);
    expect(await expectWholeOrGone(student.registrationId, student.basic.firstName)).toBe(false);
  });

  it("is refused for a Teacher, a deactivated account and an unknown one", async () => {
    const student = await declined(place());
    const gone = await createStaff("ADMIN");
    await db.staffUser.update({ where: { id: gone.id }, data: { active: false } });
    for (const actorId of [(await createStaff("TEACHER")).id, gone.id, "nobody"]) {
      expect(await cancel(actorId, student.registrationId)).toEqual({ ok: false, error: CANCEL_ONLY });
    }
    expect(await load(student.registrationId)).not.toBeNull();
  });

  it("is refused, with the reason why: a receipt waits, the payment was approved, or the course has a result", async () => {
    const admin = await createStaff("ADMIN");
    const refused = async (registrationId: string, error: string) => {
      expect(await cancel(admin.id, registrationId)).toEqual({ ok: false, error });
      expect(await load(registrationId)).not.toBeNull();
    };
    const waiting = await existingForm(place());
    await refused(waiting.registrationId, RECEIPT_WAITS);
    await approveReceipt(admin.id, (await load(waiting.registrationId))!.payments[0].id, 1700);
    await refused(waiting.registrationId, "The payment was approved, so this registration can't be cancelled. Nothing was cancelled.");

    const finished = await declined(place());
    const teacher = await createStaff("TEACHER");
    for (const [result, label] of [["PASSED", "Passed"], ["FAILED", "Failed"]] as const) {
      await setRegistrationResult(teacher.id, finished.registrationId, result);
      await refused(finished.registrationId, `This course already has a result: ${label}. Cancelling would erase it. Nothing was cancelled.`);
    }
    expect(await db.auditEntry.count({ where: { action: "registration.staffCancel" } })).toBe(0);
  });

  it("is refused for late work, which it doesn't know how to remove, and for past courses", async () => {
    const admin = await createStaff("ADMIN");
    const student = await declined(place());
    const file = await db.storedFile.create({
      data: { kind: "LATE_WORK", bucket: "x", path: "x", fileName: "x", originalName: "x", mimeType: "x", sizeBytes: 1, studentId: student.studentId },
    });
    await db.lateSubmission.create({
      data: { studentId: student.studentId, registrationId: student.registrationId, week: 1, assignmentType: "EXAM", lateReason: "x", fileId: file.id },
    });
    expect(await cancel(admin.id, student.registrationId)).toEqual({
      ok: false,
      error: "The student already sent late work for this course, so this registration can't be cancelled. Nothing was cancelled.",
    });
    const past = await db.registration.findFirstOrThrow({ where: { studentId: student.studentId, choice: "IMPORTED_HISTORY" } });
    expect((await cancel(admin.id, past.id)).ok).toBe(false);
    expect(await load(student.registrationId)).not.toBeNull();
    expect(await load(past.id)).not.toBeNull();
  });

  it("covered by a scholarship (Slice 8): cancelled; the scholarship itself stays", async () => {
    const admin = await createStaff("ADMIN");
    const student = await existingForm(place(), { applied: true, withReceipt: false });
    const [application] = (await load(student.registrationId))!.scholarshipApplications;
    await db.registration.update({ where: { id: student.registrationId }, data: { paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0 } });
    const grant = await db.scholarshipGrant.create({
      data: { studentId: student.studentId, courseId: courses.science.id, percent: 100, applicationId: application.id },
    });
    expect((await cancel(admin.id, student.registrationId)).ok).toBe(true);
    expect(await db.scholarshipGrant.findUniqueOrThrow({ where: { id: grant.id } })).toMatchObject({ status: "ACTIVE", applicationId: null });
  });

  it("a registration that is gone already", async () => {
    const student = await declined(place());
    const admin = await createStaff("ADMIN");
    const seen = { termCourseId: student.termCourseId, enrolled: false, declinedReceipts: 1, moneyReceipts: 0, hasApplication: false, covered: false };
    expect((await cancel(admin.id, student.registrationId)).ok).toBe(true);
    expect(await cancel(admin.id, student.registrationId, { seen })).toEqual({ ok: false, error: ALREADY_CANCELLED });
    expect(ALREADY_CANCELLED).toBe("This registration was already cancelled. Nothing was changed.");
    expect(await cancelEntries(student.registrationId)).toHaveLength(1);
  });

  it("the student's other courses stay, but no flag of theirs names the cancelled one any more", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await declined(place());
    const bible = await db.registration.findFirstOrThrow({ where: { studentId: student.studentId, choice: "IMPORTED_HISTORY" } });
    await setRegistrationResult(teacher.id, bible.id, "FAILED"); // contradicts "Next course"
    const other = await db.staffFlag.create({ data: { type: "RESULT_CONFLICT", registrationId: bible.id, note: "later:somebody-else\nConflicts with x" } });
    const flags = () => db.staffFlag.findMany({ where: { registrationId: bible.id }, orderBy: { createdAt: "asc" } });
    expect((await flags()).map((flag) => laterRegistrationIdFromNote(flag.note))).toEqual([student.registrationId, "somebody-else"]);

    expect((await cancel((await createStaff("ADMIN")).id, student.registrationId)).ok).toBe(true);
    expect((await flags()).map((flag) => flag.id)).toEqual([other.id]);
    expect((await getStudentPage(student.studentId))!.history.map((row) => row.id)).toEqual([bible.id]);
  });

  it("counts also when the files can't be removed from Storage", async () => {
    const student = await declined(place());
    const admin = await createStaff("ADMIN");
    const complained = vi.spyOn(console, "error").mockImplementation(() => {});
    storage.isDown = true;
    expect((await cancel(admin.id, student.registrationId)).ok).toBe(true);
    storage.isDown = false;
    expect(await load(student.registrationId)).toBeNull();
    expect(await cancelEntries(student.registrationId)).toHaveLength(1);
    // Noted for whoever runs the site, without anything about the student.
    expect(complained).toHaveBeenCalledOnce();
    expect(JSON.stringify(complained.mock.calls)).not.toContain(student.basic.firstName);
    complained.mockRestore();
  });
});

describe("what was confirmed is what happens", () => {
  it.each([
    ["enrolled on HSU meanwhile", { enrolled: false }, "The student was marked as enrolled on HSU meanwhile."],
    ["another declined receipt", { declinedReceipts: 0 }, "There is 1 declined receipt now."],
    ["an application meanwhile", { hasApplication: false }, "The student applied for a scholarship meanwhile."],
    ["another course or term", { termCourseId: "other" }, "It is for Science and Religion, 2026-2027: Winter 1 (test-cancel) now."],
  ])("%s: refused, and says what is different", async (_what, over, text) => {
    const student = await declined(place(), "existing", { applied: true });
    await mark(student);
    const admin = await createStaff("ADMIN");
    const seen = { termCourseId: student.termCourseId, enrolled: true, declinedReceipts: 1, moneyReceipts: 0, hasApplication: true, covered: false };
    expect(await cancel(admin.id, student.registrationId, { seen: { ...seen, ...over } })).toEqual({
      ok: false,
      error: `This registration changed. ${text} Nothing was cancelled. Check it again.`,
    });
    expect(await load(student.registrationId)).not.toBeNull();
    expect((await cancel(admin.id, student.registrationId, { seen })).ok).toBe(true);
  });
});

describe("the student afterwards", () => {
  it.each(FORMS)("%s form: the edit link and the payment link say it isn't valid any more", async (form) => {
    const student = await declined(place(), form);
    await cancel((await createStaff("ADMIN")).id, student.registrationId);
    const thanks = form === "new" ? getThankYouByToken : getExistingThankYouByToken;
    expect((await thanks(student.editToken, nextNow())).status).toBe("missing");
    expect((await getPaymentPage(student.paymentToken, nextNow())).status).toBe("missing");
    expect(await submitPaymentReceipt(student.paymentToken, await receipt(), nextNow())).toEqual({ ok: false, code: "CLOSED" });
    expect(await storedReceipts(student.basic.firstName)).toEqual([]);
    const gone = form === "new" ? cancelNewFormByToken : cancelExistingFormByToken;
    expect(await gone(student.editToken, nextNow())).toMatchObject({ ok: false, code: "MISSING" });
    expect(await studentExists(student.studentId)).toBe(true);
  });

  const offered = async (studentId: string) => {
    const state = await getExistingPickState(studentId, nextNow());
    if (state.kind !== "ok") throw new Error(state.kind);
    return state.terms[0].cards.map((card) => card.courseId);
  };

  it("the Existing form offers the course again", async () => {
    const student = await declined(place());
    const pick = async () => (await getExistingPickState(student.studentId, nextNow())).kind;
    expect(await pick()).not.toBe("ok"); // registered for the only open term
    await cancel((await createStaff("ADMIN")).id, student.registrationId);
    expect(await offered(student.studentId)).toEqual([courses.science.id]); // they passed Bible Study
  });

  it("with nothing else on file every course, also for somebody who came through the New form; and they can register again", async () => {
    const student = await declined(place(), "new");
    await cancel((await createStaff("ADMIN")).id, student.registrationId);
    expect(await offered(student.studentId)).toEqual([courses.bible.id, courses.science.id, courses.apologetics.id]);
    const again = await existingForm(place(), {}, student.studentId, courses.apologetics.id);
    expect(await load(again.registrationId)).toMatchObject({ studentId: student.studentId, paymentStatus: "PENDING_REVIEW" });
  });
});

describe("“Also delete this student”", () => {
  const withStudent = (actorId: string, registrationId: string) => cancel(actorId, registrationId, { deleteStudent: true });

  it.each(["ADMIN", "SUPER_ADMIN"] as const)("%s: the student is gone, and the audit history still says who, when, why and which student", async (role) => {
    const actor = await createStaff(role);
    const student = await declined(place(), "new", { applied: true });
    const bystander = await newForm(place());
    const before = (await load(student.registrationId))!;
    expect(await withStudent(actor.id, student.registrationId)).toEqual({ ok: true, value: { studentId: student.studentId, studentDeleted: true } });

    expect(await studentExists(student.studentId)).toBe(false);
    expect(await expectWholeOrGone(student.registrationId, student.basic.firstName)).toBe(true);
    expect((await listDirectory()).rows.map((row) => row.id)).toEqual([bystander.studentId]);
    expect(await getStudentPage(student.studentId)).toBeNull();
    // Nor can anybody pick them on the Existing form any more.
    expect(await searchExistingStudents(student.basic.firstName, "test")).toEqual({ kind: "results", results: [], more: false });

    expect(await cancelEntries(student.registrationId)).toMatchObject([{ staffUserId: actor.id, after: { reason: REASON } }]);
    const entries = await db.auditEntry.findMany({ where: { entityType: "Student", entityId: student.studentId } });
    expect(entries).toMatchObject([
      {
        staffUserId: actor.id,
        action: "student.staffDelete",
        before: { ...student.basic, email: student.basic.email.toLowerCase(), source: "NEW_FORM", status: "PROSPECTIVE" },
        after: { deleted: true, reason: REASON },
      },
    ]);
    expect(entries[0].createdAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(JSON.stringify(await db.auditEntry.findMany())).not.toContain(before.paymentToken);
    expect(await cancelledMessage(actor.id, student.registrationId, student.studentId)).toBeNull();
    // Their phone and email are free again.
    const again = await submitNewStudentForm({ ...student.basic, termId: term.id, ...(await receipt()) }, nextNow());
    expect(again.ok).toBe(true);
  });

  it("an Assistant can cancel but not delete: refused as a whole", async () => {
    const assistant = await createStaff("ASSISTANT");
    const student = await declined(place(), "new");
    expect(await withStudent(assistant.id, student.registrationId)).toEqual({ ok: false, error: `${DELETE_ONLY} Nothing was cancelled.` });
    expect(await expectWholeOrGone(student.registrationId, student.basic.firstName)).toBe(false);
    expect((await cancel(assistant.id, student.registrationId)).ok).toBe(true);
    expect(await studentExists(student.studentId)).toBe(true);
  });

  it.each([
    ["loaded from Populi", async (student: Made) => db.student.update({ where: { id: student.studentId }, data: { source: "CSV_IMPORT" } })],
    ["added by staff", async (student: Made) => db.student.update({ where: { id: student.studentId }, data: { source: "STAFF" } })],
    ["has another course", async (student: Made) => addHistory(student.studentId, courses.bible.id, "PASSED", "2026-01-01")],
    ["has a scholarship", async (student: Made) => db.scholarshipGrant.create({ data: { studentId: student.studentId, courseId: courses.bible.id, percent: 100 } })],
    [
      "applied for a scholarship outside this registration",
      async (student: Made) => db.scholarshipApplication.create({ data: { studentId: student.studentId, answers: {} } }),
    ],
    [
      "has a file of their own",
      async (student: Made) =>
        db.storedFile.create({
          data: { kind: "LATE_WORK", bucket: "x", path: "x", fileName: "x", originalName: "x", mimeType: "x", sizeBytes: 1, studentId: student.studentId },
        }),
    ],
    ["had this payment approved once, and undone since", async (student: Made) => approvedOnce(student)],
  ])("not for somebody who %s: refused as a whole", async (_why, more) => {
    const student = await declined(place(), "new");
    await more(student);
    const admin = await createStaff("ADMIN");
    expect(await withStudent(admin.id, student.registrationId)).toEqual({ ok: false, error: KEPT });
    expect(await studentExists(student.studentId)).toBe(true);
    expect(await expectWholeOrGone(student.registrationId, student.basic.firstName)).toBe(false);
    expect(await db.auditEntry.count({ where: { action: "student.staffDelete" } })).toBe(0);
  });

  /** Approved, then undone: only the audit history still knows. */
  async function approvedOnce({ registrationId, paymentToken }: Made & { paymentToken?: string }) {
    await sendReceipt(paymentToken ?? (await load(registrationId))!.paymentToken!);
    const waiting = (await load(registrationId))!.payments.find((payment) => payment.status === "PENDING")!;
    const admin = await createStaff("ADMIN");
    expect((await approveReceipt(admin.id, waiting.id, 1700)).ok).toBe(true);
    const { approvedAt, status } = (await undoOffer(admin.id, waiting.id))!;
    const seen = { approvedAt, from: status.from, to: status.to };
    expect((await undoApproval(admin.id, waiting.id, { reason: "Wrong student.", seen })).ok).toBe(true);
    await decline(registrationId);
  }

  it("nor when that was on a registration that staff cancelled since", async () => {
    const admin = await createStaff("ADMIN");
    const student = await declined(place(), "new");
    await approvedOnce(student);
    expect((await cancel(admin.id, student.registrationId)).ok).toBe(true);
    const again = await existingForm(place(), {}, student.studentId, courses.bible.id);
    await decline(again.registrationId);
    expect(await withStudent(admin.id, again.registrationId)).toEqual({ ok: false, error: KEPT });
    expect(await studentExists(student.studentId)).toBe(true);
  });

  it("somebody who was cancelled before, with nothing approved, can go with the next one", async () => {
    const admin = await createStaff("ADMIN");
    const student = await declined(place(), "new");
    await cancel(admin.id, student.registrationId);
    const again = await existingForm(place(), {}, student.studentId, courses.bible.id);
    await decline(again.registrationId);
    expect(await withStudent(admin.id, again.registrationId)).toMatchObject({ ok: true, value: { studentDeleted: true } });
    expect(await studentExists(student.studentId)).toBe(false);
  });
});

describe("message 6: the registration was cancelled", () => {
  it("is ready after the cancel, without the reason, and stays so; told is remembered in the history", async () => {
    const assistant = await createStaff("ASSISTANT");
    const student = await declined(place(), "new");
    expect(await cancelledMessage(assistant.id, student.registrationId, student.studentId)).toBeNull(); // not cancelled
    await cancel(assistant.id, student.registrationId);

    const message = (await cancelledMessage(assistant.id, student.registrationId, student.studentId))!;
    const name = `${student.basic.firstName} Bekele Ayele`;
    expect(message).toMatchObject({
      about: { registrationId: student.registrationId, receiptId: null, kind: "registrationCancelled" },
      courseNameEn: "Bible Study",
      termLabel: term.label,
      email: student.basic.email.toLowerCase(),
      phone: student.basic.phone,
      told: null,
      texts: {
        am: {
          subject: "መጽሐፍ ቅዱስ ጥናት · St. Philip College",
          body: `ሰላም ${name}፣ ለመጽሐፍ ቅዱስ ጥናት (${term.label}) ያደረጉት ምዝገባ ተሰርዟል። ጥያቄ ካለዎት ያነጋግሩን።`,
        },
        en: {
          subject: "Bible Study · St. Philip College",
          body: `Hello ${name}, your registration for Bible Study (${term.label}) has been cancelled. If you have any questions, contact us.`,
        },
      },
    });
    expect(JSON.stringify(message)).not.toContain(REASON);

    expect(await recordStudentMessage(assistant.id, message.about)).toEqual({ ok: true, value: { studentId: student.studentId } });
    expect((await cancelledMessage(assistant.id, student.registrationId, student.studentId))!.told).toMatchObject({ by: assistant.name });
    expect((await listStudentChangeHistory(student.studentId)).entries[0]).toMatchObject({
      summary: "Copied or opened a message to the student",
      staffName: assistant.name,
    });
    expect(await db.studentMessage.count()).toBe(0); // there is no registration to keep it with
    // Contact details changed since: the message goes to the new address.
    await db.student.update({ where: { id: student.studentId }, data: { email: null } });
    expect((await cancelledMessage(assistant.id, student.registrationId, student.studentId))!.email).toBeNull();
  });

  it("not for a Teacher, another student, a registration that is still there, or one the student cancelled themselves", async () => {
    const admin = await createStaff("ADMIN");
    const teacher = await createStaff("TEACHER");
    const [cancelled, there, own] = [await declined(place()), await declined(place()), await declined(place())];
    await cancel(admin.id, cancelled.registrationId);
    expect((await cancelExistingFormByToken(own.editToken, nextNow())).ok).toBe(true);
    const about = (student: Made) => ({ registrationId: student.registrationId, receiptId: null, kind: "registrationCancelled" });

    expect(await cancelledMessage(teacher.id, cancelled.registrationId, cancelled.studentId)).toBeNull();
    expect((await recordStudentMessage(teacher.id, about(cancelled))).ok).toBe(false);
    expect(await cancelledMessage(admin.id, cancelled.registrationId, there.studentId)).toBeNull();
    for (const student of [there, own]) {
      expect(await cancelledMessage(admin.id, student.registrationId, student.studentId)).toBeNull();
      expect(await recordStudentMessage(admin.id, about(student))).toEqual({ ok: false, error: "This message could not be found." });
    }
    expect(await db.auditEntry.count({ where: { action: "registration.studentMessage" } })).toBe(0);
  });
});

describe("“New to HSU” after a cancel", () => {
  it("somebody who was enrolled on HSU, cancelled and registered again has an account there by now", async () => {
    const admin = await createStaff("ADMIN");
    const student = await declined(place(), "new");
    const newToHsu = async () => Object.fromEntries((await listWaiting(term.id)).rows.map((row) => [row.studentId, row.newToHsu]));
    expect(await newToHsu()).toEqual({ [student.studentId]: true });
    await mark(student);
    await cancel(admin.id, student.registrationId);
    const again = await existingForm(place(), {}, student.studentId, courses.bible.id);
    expect(await newToHsu()).toEqual({ [student.studentId]: false });

    await mark(again);
    expect((await listEnrolled(term.id)).rows).toMatchObject([{ studentId: student.studentId, newToHsu: false }]);
    const message = (await enrollmentMessage(admin.id, again.registrationId))!;
    expect(message.texts.en.body).not.toContain("HSU has emailed you your username");
  });

  it("somebody who was never enrolled there still needs one", async () => {
    const student = await declined(place(), "new");
    await cancel((await createStaff("ADMIN")).id, student.registrationId);
    await existingForm(place(), {}, student.studentId, courses.bible.id);
    expect((await listWaiting(term.id)).rows).toMatchObject([{ studentId: student.studentId, newToHsu: true }]);
  });
});

describe("at the same moment: exactly one of the two counts", () => {
  /** Moving a file in Storage takes the student's side a while longer. */
  const WITH_FILE = 25;

  /** Runs both at once, first the one and then the other a little ahead. */
  async function race<A, B>(round: number, one: () => Promise<A>, two: () => Promise<B>, step = 4): Promise<[A, B]> {
    const ahead = ((round % ROUNDS) - 2) * step; // ms: from two well ahead to one well ahead
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
    return Promise.all([wait(-ahead).then(one), wait(ahead).then(two)]);
  }

  it("a receipt sent through the payment link isn't lost", async () => {
    const admin = await createStaff("ADMIN");
    for (let round = 0; round < ROUNDS * 2; round++) {
      const student = await declined(place());
      const upload = await receipt();
      const seen = await seenNow(student.registrationId);
      const [cancelled, sent] = await race(
        round,
        () => cancel(admin.id, student.registrationId, { seen }),
        () => submitPaymentReceipt(student.paymentToken, upload, nextNow()),
        WITH_FILE,
      );
      expect(cancelled.ok).toBe(!sent.ok);
      if (!cancelled.ok) expect(cancelled.error).toBe(RECEIPT_WAITS);
      expect(await expectWholeOrGone(student.registrationId, student.basic.firstName)).toBe(cancelled.ok);
      if (sent.ok) expect(await load(student.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", payments: [{}, { status: "PENDING" }] });
    }
  });

  it("whoever holds the registration first counts: a receipt, a decline taken back, an approval, a result, a mark", async () => {
    const admin = await createStaff("ADMIN");
    const staff = await createStaff("SUPER_ADMIN");
    const first: [string, (student: Made) => (tx: Prisma.TransactionClient) => Promise<unknown>, string][] = [
      [
        "receipt",
        ({ registrationId, studentId }) => async (tx) => {
          const file = await tx.storedFile.create({
            data: { kind: "PAYMENT_RECEIPT", bucket: "x", path: randomUUID(), fileName: "x", originalName: "x", mimeType: "x", sizeBytes: 1, studentId },
          });
          await tx.paymentSubmission.create({ data: { registrationId, receiptFileId: file.id, amountExpected: 1700 } });
          await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: "PENDING_REVIEW" } });
        },
        RECEIPT_WAITS,
      ],
      [
        "approval",
        ({ registrationId }) => async (tx) => {
          await tx.paymentSubmission.updateMany({ where: { registrationId }, data: { status: "APPROVED" } });
          await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: "APPROVED" } });
        },
        "The payment was approved, so this registration can't be cancelled. Nothing was cancelled.",
      ],
      [
        "result",
        ({ registrationId }) => (tx) => tx.registration.update({ where: { id: registrationId }, data: { result: "PASSED" } }),
        "This course already has a result: Passed. Cancelling would erase it. Nothing was cancelled.",
      ],
      [
        "mark",
        ({ registrationId }) => (tx) => tx.registration.update({ where: { id: registrationId }, data: { enrolledOnHsuAt: new Date(), enrolledOnHsuById: staff.id } }),
        "This registration changed. The student was marked as enrolled on HSU meanwhile. Nothing was cancelled. Check it again.",
      ],
    ];
    for (const [what, change, error] of first) {
      const student = await declined(place());
      const result = await meanwhile(student.registrationId, () => cancel(admin.id, student.registrationId), change(student));
      expect([what, result]).toEqual([what, { ok: false, error }]);
      expect(await load(student.registrationId)).not.toBeNull();
    }
  });

  it("back to review and approved, while it is being cancelled", async () => {
    const { backToReview } = await import("@/lib/payments");
    const [admin, assistant] = [await createStaff("ADMIN"), await createStaff("ASSISTANT")];
    for (let round = 0; round < ROUNDS * 2; round++) {
      const student = await declined(place());
      const receiptId = (await load(student.registrationId))!.payments[0].id;
      const seen = await seenNow(student.registrationId);
      const [cancelled, back] = await race(
        round,
        () => cancel(admin.id, student.registrationId, { seen }),
        async () => {
          const result = await backToReview(assistant.id, receiptId);
          return result.ok ? approveReceipt(assistant.id, receiptId, 1700) : result;
        },
      );
      expect(cancelled.ok).toBe(!back.ok);
      expect(await expectWholeOrGone(student.registrationId, student.basic.firstName)).toBe(cancelled.ok);
      if (!cancelled.ok) expect(cancelled.error).toMatch(/^(A receipt is waiting|The payment was approved|This registration changed)/);
      const { status } = await db.student.findUniqueOrThrow({ where: { id: student.studentId } });
      expect(status).toBe("ACTIVE");
    }
  });

  it("a result for the same course: saved, or the course is gone; never an error", async () => {
    const [admin, teacher] = [await createStaff("ADMIN"), await createStaff("TEACHER")];
    for (let round = 0; round < ROUNDS * 2; round++) {
      const student = await declined(place());
      const { registrationId } = student;
      const seen = await seenNow(registrationId);
      const save = (): Promise<Result<unknown>> =>
        round % 4 < 2
          ? setRegistrationResult(teacher.id, registrationId, "PASSED")
          : saveStudentResults(teacher.id, student.studentId, [{ registrationId, result: "FAILED" }]);
      const [cancelled, saved] = await race(round, () => cancel(admin.id, registrationId, { seen }), save);
      expect(cancelled.ok).toBe(!saved.ok);
      if (!saved.ok) expect(saved.error).toMatch(/^(That course history row was not found|One of these course history rows no longer exists)/);
      expect(await expectWholeOrGone(registrationId, student.basic.firstName)).toBe(cancelled.ok);
    }
  });

  it("a result for an earlier course never leaves a flag about the cancelled one", async () => {
    const [admin, teacher] = [await createStaff("ADMIN"), await createStaff("TEACHER")];
    for (let round = 0; round < ROUNDS * 3; round++) {
      const student = await declined(place());
      const bible = await db.registration.findFirstOrThrow({ where: { studentId: student.studentId, choice: "IMPORTED_HISTORY" } });
      const seen = await seenNow(student.registrationId);
      const [cancelled, saved] = await race(
        round,
        () => cancel(admin.id, student.registrationId, { seen }),
        () => setRegistrationResult(teacher.id, bible.id, "FAILED"),
      );
      expect([cancelled.ok, saved.ok]).toEqual([true, true]);
      expect(await db.staffFlag.count({ where: { registrationId: bible.id } })).toBe(0);
    }
  });

  it("the mark “enrolled on HSU”", async () => {
    const [admin, teacher] = [await createStaff("ADMIN"), await createStaff("TEACHER")];
    for (let round = 0; round < ROUNDS * 2; round++) {
      const student = await declined(place());
      const seen = await seenNow(student.registrationId);
      const [cancelled, marked] = await race(
        round,
        () => cancel(admin.id, student.registrationId, { seen }),
        () => markEnrolled(teacher.id, [{ ...student, name: "Sara" }]),
      );
      expect(cancelled.ok).toBe(!marked.ok);
      if (!marked.ok) expect(marked.error).toBe("Sara's registration was cancelled. Nothing was changed.");
      if (!cancelled.ok) expect(cancelled.error).toContain("marked as enrolled on HSU meanwhile");
    }
  });

  it.each(FORMS)("%s form: the student's own cancel; its history says once who did it", async (form) => {
    const admin = await createStaff("ADMIN");
    const own = form === "new" ? cancelNewFormByToken : cancelExistingFormByToken;
    for (let round = 0; round < ROUNDS * 2; round++) {
      const student = await declined(place(), form);
      const seen = await seenNow(student.registrationId);
      const deleteStudent = form === "new" && round % 2 === 0;
      const [byStaff, byStudent] = await race(
        round,
        () => cancel(admin.id, student.registrationId, { seen, deleteStudent }),
        () => own(student.editToken, nextNow()),
      );
      expect(byStaff.ok).toBe(!byStudent.ok);
      if (!byStaff.ok) expect(byStaff.error).toBe(ALREADY_CANCELLED);
      if (!byStudent.ok) expect(byStudent.code).toBe("MISSING");
      expect(await load(student.registrationId)).toBeNull();
      expect(await storedReceipts(student.basic.firstName)).toEqual([]);
      const cancels = await db.auditEntry.count({ where: { entityId: student.registrationId, action: { contains: "ancel" } } });
      expect(cancels).toBe(1);
      expect(await studentExists(student.studentId)).toBe(form === "existing" || (byStaff.ok && !deleteStudent));
    }
  });

  it("five people cancel the same one: one counts, the others read that it is done", async () => {
    const people = await Promise.all([...Array(5)].map(() => createStaff("ASSISTANT")));
    for (let round = 0; round < ROUNDS; round++) {
      const student = await declined(place());
      const seen = await seenNow(student.registrationId);
      const results = await Promise.all(people.map((person) => cancel(person.id, student.registrationId, { seen })));
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      for (const result of results) if (!result.ok) expect(result.error).toBe(ALREADY_CANCELLED);
      expect(await cancelEntries(student.registrationId)).toHaveLength(1);
    }
  });

  it("a second registration through the Existing form, while the student is being deleted: one of the two, cleanly", async () => {
    const admin = await createStaff("ADMIN");
    const later = await createTermWith([courses.bible.id, courses.science.id], {
      open: true,
      fee: 1700,
      label: "2026-2027: Winter 2 (test-cancel)",
      startsOn: "2027-03-08",
    });
    for (let round = 0; round < ROUNDS * 3; round++) {
      const student = await declined(place(), "new");
      const upload = await receipt();
      const seen = await seenNow(student.registrationId);
      const [deleted, registered] = await race(
        round,
        () => cancel(admin.id, student.registrationId, { seen, deleteStudent: true }),
        () =>
          submitExistingStudentForm(
            {
              studentId: student.studentId,
              termId: later.id,
              courseId: courses.bible.id,
              considerMe: false,
              hasScholarship: false,
              bankAccountId: null,
              scholarshipAnswers: null,
              feedback: null,
              ...upload,
            },
            nextNow(),
          ),
        WITH_FILE,
      );
      const others = await db.registration.count({ where: { studentId: student.studentId, termId: later.id } });
      expect(await studentExists(student.studentId)).toBe(!deleted.ok);
      expect(others).toBe(registered.ok ? 1 : 0);
      if (deleted.ok) {
        expect(registered.ok).toBe(false);
        // No file is left behind by the one that lost.
        expect(await storedReceipts(student.basic.firstName)).toEqual([]);
      } else {
        expect(deleted.error).toMatch(/^This student can't be deleted/);
        expect(await load(student.registrationId)).not.toBeNull();
      }
    }
  });

  it("a second registration that is just being saved keeps the student: the delete waits for it, and is refused", async () => {
    const admin = await createStaff("ADMIN");
    const student = await declined(place(), "new");
    const later = await createTermWith([courses.bible.id], { label: "2026-2027: Winter 4 (test-cancel)", startsOn: "2027-07-08" });
    let deleting: ReturnType<typeof cancel> | undefined;
    await db.$transaction(async (tx) => {
      await tx.registration.create({
        data: { studentId: student.studentId, termId: later.id, termCourseId: later.termCourses[0].id, choice: "NEXT_COURSE", feeAmount: 1600, amountDue: 1600 },
      });
      deleting = cancel(admin.id, student.registrationId, { deleteStudent: true });
      deleting.catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 800));
    });
    expect(await deleting).toEqual({ ok: false, error: KEPT });
    expect(await db.registration.count({ where: { studentId: student.studentId } })).toBe(2);
    expect(await expectWholeOrGone(student.registrationId, student.basic.firstName)).toBe(false);
  });

  it("a second registration that arrives while the student is being deleted finds nobody, and leaves no file", async () => {
    const student = await declined(place(), "new");
    const upload = await receipt();
    let submitted: ReturnType<typeof submitExistingStudentForm> | undefined;
    const later = await createTermWith([courses.bible.id], { open: true, fee: 1700, label: "2026-2027: Winter 3 (test-cancel)", startsOn: "2027-05-08" });
    await db.registration.update({ where: { id: student.registrationId }, data: { result: "FAILED" } });
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Student" WHERE "id" = ${student.studentId} FOR UPDATE`;
      submitted = submitExistingStudentForm(
        {
          studentId: student.studentId,
          termId: later.id,
          courseId: courses.bible.id,
          considerMe: false,
          hasScholarship: false,
          bankAccountId: null,
          scholarshipAnswers: null,
          feedback: null,
          ...upload,
        },
        nextNow(),
      );
      submitted.catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const { payments } = (await load(student.registrationId))!;
      await tx.paymentSubmission.deleteMany({ where: { registrationId: student.registrationId } });
      await tx.storedFile.deleteMany({ where: { id: { in: payments.map((payment) => payment.receiptFileId) } } });
      await tx.registration.delete({ where: { id: student.registrationId } });
      await tx.student.delete({ where: { id: student.studentId } });
    });
    expect(await submitted).toMatchObject({ ok: false, code: "MISSING" });
    expect(await storedReceipts(student.basic.firstName)).toHaveLength(1); // only the one this test left out
  });

  it("a status change while the student is being deleted is refused, not an error", async () => {
    const [admin, teacher] = [await createStaff("ADMIN"), await createStaff("TEACHER")];
    for (let round = 0; round < ROUNDS * 2; round++) {
      const student = await declined(place(), "new");
      const seen = await seenNow(student.registrationId);
      const [deleted, changed] = await race(
        round,
        () => cancel(admin.id, student.registrationId, { seen, deleteStudent: true }),
        () => setStudentStatus(teacher.id, student.studentId, "DEFERRED"),
      );
      expect(deleted.ok).toBe(true);
      if (!changed.ok) expect(changed.error).toBe("That student is not in the directory.");
      expect(await studentExists(student.studentId)).toBe(false);
    }
  });

  it("marking a result conflict as checked while the course it names is cancelled: gone, not an error", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await declined(place());
    const bible = await db.registration.findFirstOrThrow({ where: { studentId: student.studentId, choice: "IMPORTED_HISTORY" } });
    await setRegistrationResult(teacher.id, bible.id, "FAILED"); // contradicts "Next course"
    const flag = await db.staffFlag.findFirstOrThrow({ where: { registrationId: bible.id } });
    let checking: ReturnType<typeof resolveResultConflict> | undefined;
    await db.$transaction(async (tx) => {
      // As the cancel does, before it is done.
      await tx.staffFlag.delete({ where: { id: flag.id } });
      checking = resolveResultConflict(teacher.id, flag.id);
      checking.catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(await checking).toEqual({ ok: false, error: "That conflict flag was not found." });
  });

  it("sending the payment link", async () => {
    const { sendPaymentLink } = await import("@/lib/payment-link");
    const admin = await createStaff("ADMIN");
    for (let round = 0; round < ROUNDS; round++) {
      const student = await existingForm(place(), { claims: true, withReceipt: false });
      const { flags } = (await load(student.registrationId))!;
      const seen = await seenNow(student.registrationId);
      const [cancelled, sent] = await race(
        round,
        () => cancel(admin.id, student.registrationId, { seen }),
        () => sendPaymentLink(admin.id, flags[0].id),
      );
      // The link doesn't stand in the way of a cancel; a cancel leaves nothing to send.
      expect(cancelled.ok).toBe(true);
      if (!sent.ok) expect(sent.error).toBe("That scholarship claim flag was not found.");
      expect(await load(student.registrationId)).toBeNull();
    }
  });
});

describe("registrations are cancelled while people open the pages", () => {
  /** Registers and removes students without a break while `read` runs over and over. */
  async function whileStudentsComeAndGo(read: (made: { studentId: string; receiptId: string; token: string }) => Promise<unknown>) {
    const assistant = await createStaff("ASSISTANT");
    let isReading = true;
    let newest = { studentId: "", receiptId: "", token: "" };
    const comeAndGo = async () => {
      while (isReading) {
        const student = await createStudent({ firstName: `Hana${randomUUID().slice(0, 6)}`, source: "NEW_FORM" });
        const token = randomUUID();
        const registration = await db.registration.create({
          data: {
            studentId: student.id,
            termId: term.id,
            termCourseId: term.termCourses[0].id,
            choice: "NEW_STUDENT",
            feeAmount: 1700,
            amountDue: 1700,
            paymentStatus: "DECLINED",
            paymentToken: token,
            editToken: token,
            editTokenExpiresAt: new Date("2030-01-01"),
          },
        });
        const file = await db.storedFile.create({
          data: { kind: "PAYMENT_RECEIPT", bucket: "x", path: randomUUID(), fileName: "x", originalName: "x", mimeType: "x", sizeBytes: 1, studentId: student.id },
        });
        const payment = await db.paymentSubmission.create({
          data: { registrationId: registration.id, receiptFileId: file.id, amountExpected: 1700, status: "DECLINED", reviewedById: assistant.id, reviewedAt: nextNow() },
        });
        newest = { studentId: student.id, receiptId: payment.id, token };
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 6));
        await db.$transaction([
          db.paymentSubmission.delete({ where: { id: payment.id } }),
          db.storedFile.delete({ where: { id: file.id } }),
          db.registration.delete({ where: { id: registration.id } }),
          db.student.delete({ where: { id: student.id } }),
        ]);
      }
    };
    const students = Promise.all([comeAndGo(), comeAndGo(), comeAndGo()]);
    try {
      for (let i = 0; i < 150; i++) await Promise.all([1, 2, 3, 4].map(() => read(newest)));
    } finally {
      isReading = false;
      await students;
    }
  }

  it("the student page and its history", () =>
    whileStudentsComeAndGo(({ studentId }) => Promise.all([getStudentPage(studentId), listStudentChangeHistory(studentId)])));

  it("the student directory", () => whileStudentsComeAndGo(() => listDirectory()));

  it("the student's own pages: thank-you and payment", () =>
    whileStudentsComeAndGo(({ token }) =>
      Promise.all([getThankYouByToken(token, nextNow()), getExistingThankYouByToken(token, nextNow()), getPaymentPage(token, nextNow())]),
    ));

  it("reviewing a receipt says that it was cancelled, never an error", async () => {
    const teacher = await createStaff("ASSISTANT");
    const { declineReceipt, receiptFileLink } = await import("@/lib/payments");
    await whileStudentsComeAndGo(async ({ receiptId }) => {
      const [declinedAgain] = await Promise.all([
        declineReceipt(teacher.id, receiptId, 1700, { reason: "unreadable", ownWords: "" }),
        receiptFileLink(teacher.id, receiptId),
        getReceipt(receiptId),
      ]);
      expect(declinedAgain.ok).toBe(false);
    });
  });
});

it("somebody linked to a claim keeps nothing after a cancel: the box “Scholarship claims” is gone too", async () => {
  const student = await linkSent(place());
  await cancel((await createStaff("ADMIN")).id, student.registrationId);
  const page = (await getStudentPage(student.studentId))!;
  expect(page.scholarshipClaims).toEqual([]);
  expect(page.history.map((row) => row.courseNameEn)).toEqual(["Bible Study"]);
});
