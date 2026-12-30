import type { Prisma, StaffUser, Student } from "@prisma/client";
import { cancelActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import {
  canDeleteStudentToo,
  changedSince,
  parseCancelReason,
  whyNotCancelled,
  type CancelSeen,
} from "@/lib/cancel-rules";
import { STAFF_CANCEL, staffCancelled, type CancelledBefore } from "@/lib/cancelled-registrations";
import { db, readAtOnce } from "@/lib/db";
import { fullStudentName } from "@/lib/existing-student-rules";
import { isPastCourse } from "@/lib/payment-rules";
import { canDeleteStudent } from "@/lib/permissions";
import { deleteRegistrationRows, deleteUndoneScholarships, lockRegistration, lockStudentWhole, receiptRows, removeStoredObjects } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { messageTexts } from "@/lib/staff-message-texts";
import type { ReadyMessage, StudentMessageKind } from "@/lib/student-message-rules";

// Staff cancel a registration (Slice 7), from "Not paid" and the student page: the popup, the cancel
// itself, and the message to the student. The rules are in `cancel-rules.ts`. A student cancels their
// own through their edit link (`new-student.ts`, `existing-student-edit.ts`).

export const ALREADY_CANCELLED = "This registration was already cancelled. Nothing was changed.";
const DELETE_ONLY = "Only Admins and Super Admins can delete a student. Nothing was cancelled.";
const KEEP_STUDENT =
  "This student can't be deleted, because there is more on file about them. Nothing was cancelled. Try again without deleting the student.";

// ---------- The popup ----------

/** What `cancelOffer` needs. */
export const cancelSelect = {
  id: true,
  studentId: true,
  termCourseId: true,
  choice: true,
  paymentStatus: true,
  result: true,
  enrolledOnHsuAt: true,
  payments: { select: { status: true } },
  scholarshipApplications: { select: { id: true } },
  grant: { select: { status: true } },
  _count: { select: { lateSubmissions: true } },
  term: { select: { id: true, label: true } },
  termCourse: { select: { course: { select: { id: true, nameEn: true, nameAm: true } } } },
} satisfies Prisma.RegistrationSelect;

type Cancellable = Prisma.RegistrationGetPayload<{ select: typeof cancelSelect }>;

/** Everything the popup says, built from the registration as it is now. */
export type CancelOffer = {
  registrationId: string;
  courseNameEn: string;
  termLabel: string;
  /** Why it can't be cancelled; null when it can. */
  refused: string | null;
  /** Goes back to the server with the cancel: only what staff read is done. */
  seen: CancelSeen;
  /** The scholarship that covers it was ended: it doesn't go on after the cancel. */
  scholarshipEnded: boolean;
  canDeleteStudent: boolean;
};

const standing = ({ choice, paymentStatus, result, payments, _count }: Cancellable) => ({
  choice,
  paymentStatus,
  result,
  receipts: payments.map((payment) => payment.status),
  lateSubmissions: _count.lateSubmissions,
});

const seenNow = ({ termCourseId, paymentStatus, enrolledOnHsuAt, payments, scholarshipApplications }: Cancellable): CancelSeen => ({
  termCourseId,
  enrolled: enrolledOnHsuAt !== null,
  declinedReceipts: payments.filter((payment) => payment.status === "DECLINED").length,
  moneyReceipts: payments.filter((payment) => payment.status !== "DECLINED").length,
  hasApplication: scholarshipApplications.length > 0,
  covered: paymentStatus === "COVERED_BY_SCHOLARSHIP",
});

/** `deletable` comes from `deletableWith`. null where there is no "Cancel registration" at all: a past or a finished course. */
export function cancelOffer(registration: Cancellable, deletable: ReadonlySet<string>): CancelOffer | null {
  if (isPastCourse(registration.choice) || registration.result !== "UNSET") return null;
  return {
    registrationId: registration.id,
    courseNameEn: registration.termCourse.course.nameEn,
    termLabel: registration.term.label,
    refused: whyNotCancelled(standing(registration)),
    seen: seenNow(registration),
    scholarshipEnded: registration.grant?.status === "REVOKED",
    canDeleteStudent: deletable.has(registration.id),
  };
}

/**
 * The registrations whose student could be deleted with them (`canDeleteStudentToo`): everything that
 * is on file about the student hangs on this one. Only an Admin or Super Admin gets to do it.
 */
export async function deletableWith(
  tx: Prisma.TransactionClient,
  registrations: readonly { id: string; studentId: string }[],
): Promise<Set<string>> {
  const studentIds = registrations.map(({ studentId }) => studentId);
  const students = await tx.student.findMany({
    where: { id: { in: studentIds }, source: "NEW_FORM" },
    select: {
      id: true,
      source: true,
      registrations: { select: { id: true } },
      scholarshipApplications: { select: { registrationId: true } },
      files: { select: { payment: { select: { registrationId: true } } } },
      // One that an Admin took back was never given: it goes with the student.
      _count: { select: { grants: { where: { undoneAt: null } }, lateSubmissions: true } },
    },
  });
  if (students.length === 0) return new Set();
  // Also an approval that was undone, or on a registration that was cancelled since.
  const approvals = await tx.$queryRaw<{ studentId: string }[]>`
    SELECT DISTINCT "before"->>'studentId' AS "studentId" FROM "AuditEntry"
    WHERE "action" = 'registration.approveReceipt' AND "before"->>'studentId' = ANY(${studentIds})`;
  const approved = new Set(approvals.map(({ studentId }) => studentId));
  const byId = new Map(students.map((student) => [student.id, student]));
  const deletable = registrations.filter(({ id, studentId }) => {
    const student = byId.get(studentId);
    if (!student) return false;
    const elsewhere = [
      ...student.scholarshipApplications,
      ...student.files.map((file) => ({ registrationId: file.payment?.registrationId })),
    ].filter(({ registrationId }) => registrationId !== id);
    return canDeleteStudentToo({
      source: student.source,
      otherRegistrations: student.registrations.filter((other) => other.id !== id).length,
      wasApproved: approved.has(studentId),
      otherRecords: elsewhere.length + student._count.grants + student._count.lateSubmissions,
    });
  });
  return new Set(deletable.map(({ id }) => id));
}

// ---------- Cancelling ----------

export type CancelInput = {
  /** For staff only; it is in the student's change history. */
  reason: string;
  /** "Also delete this student (fake or test entry)". */
  deleteStudent: boolean;
  /** What the popup's sentences were built from (`CancelOffer.seen`). */
  seen: CancelSeen;
};

/**
 * Assistant, Admin or Super Admin cancels a registration: it goes with its receipts, messages, flags
 * and scholarship application, and the course no longer counts as taken. A scholarship that covers it
 * stays with the student. The student stays, as they were, unless an Admin deletes them too. All of it or
 * nothing, decided under the registration's lock, so of everything that happens at the same moment one
 * thing counts.
 */
export async function cancelRegistration(
  actorId: string,
  registrationId: string,
  { reason: written, deleteStudent, seen }: CancelInput,
): Promise<Result<{ studentId: string; studentDeleted: boolean }>> {
  const actor = await cancelActor(actorId);
  if (!actor.ok) return actor;
  if (deleteStudent && !canDeleteStudent(actor.value.role)) return fail(DELETE_ONLY);
  const reason = parseCancelReason(written);
  if (!reason.ok) return reason;

  let storagePaths: string[] = [];
  const cancelled = await db.$transaction(async (tx) => {
    if (!(await lockRegistration(tx, registrationId))) return fail(ALREADY_CANCELLED);
    const registration = await tx.registration.findUniqueOrThrow({
      where: { id: registrationId },
      select: { ...cancelSelect, amountDue: true, wantsScholarship: true, claimsSponsorship: true, feedbackAnswers: true },
    });
    const refused = whyNotCancelled(standing(registration));
    if (refused) return fail(`${refused} Nothing was cancelled.`);
    const { course } = registration.termCourse;
    const changed = changedSince(seen, { ...seenNow(registration), courseNameEn: course.nameEn, termLabel: registration.term.label });
    if (changed) return fail(`${changed} Nothing was cancelled. Check it again.`);

    const { studentId } = registration;
    let student: Student | null = null;
    if (deleteStudent) {
      // After the registration, as `approveReceipt`. A new registration of this student either came
      // first and is counted below, or waits for this lock and then finds no student.
      await lockStudentWhole(tx, studentId);
      if (!(await deletableWith(tx, [registration])).has(registrationId)) return fail(KEEP_STUDENT);
      student = await tx.student.findUniqueOrThrow({ where: { id: studentId } });
    }

    const receipts = await receiptRows(tx, registrationId);
    const before: CancelledBefore = {
      studentId,
      termId: registration.term.id,
      courseId: course.id,
      course: course.nameEn,
      courseAm: course.nameAm,
      term: registration.term.label,
      choice: registration.choice,
      paymentStatus: registration.paymentStatus,
      amountDue: registration.amountDue,
      receipts: receipts.paymentIds.length,
      enrolledOnHsuAt: registration.enrolledOnHsuAt,
      wantsScholarship: registration.wantsScholarship,
      claimsSponsorship: registration.claimsSponsorship,
      feedbackAnswers: registration.feedbackAnswers,
    };
    await auditedChangeIn(
      tx,
      { staffUserId: actor.value.id, action: STAFF_CANCEL, entityType: "Registration", entityId: registrationId },
      async () => {
        await deleteRegistrationRows(tx, {
          registrationId,
          paymentIds: receipts.paymentIds,
          fileIds: receipts.fileIds,
          scholarshipIds: registration.scholarshipApplications.map(({ id }) => id),
        });
        await tx.registration.delete({ where: { id: registrationId } });
        return { before, after: { studentId, cancelled: true, reason: reason.value }, result: undefined };
      },
    );
    if (student) await deleteStudentIn(tx, actor.value, student, reason.value);
    storagePaths = receipts.storagePaths;
    return ok({ studentId, studentDeleted: student !== null });
  });

  if (cancelled.ok) await removeFiles(storagePaths);
  return cancelled;
}

/** No page shows this entry, as the student's page is gone: it is how anybody can still find out. */
async function deleteStudentIn(tx: Prisma.TransactionClient, actor: StaffUser, student: Student, reason: string) {
  const { id, title, firstName, middleName, lastName, phone, email, source, status } = student;
  await auditedChangeIn(
    tx,
    { staffUserId: actor.id, action: "student.staffDelete", entityType: "Student", entityId: id },
    async () => {
      await deleteUndoneScholarships(tx, id);
      await tx.student.delete({ where: { id } });
      return {
        before: { title, firstName, middleName, lastName, phone, email, source, status },
        after: { deleted: true, reason },
        result: undefined,
      };
    },
  );
}

/** After the cancel went through: files that can't be removed now don't undo it. */
async function removeFiles(paths: string[]) {
  try {
    await removeStoredObjects(paths);
  } catch {
    // Paths hold the student's name, so they stay out of the log.
    console.error(`Cancelled a registration, but ${paths.length} receipt file(s) could not be removed from Storage.`);
  }
}

// ---------- Telling the student ----------

const MESSAGE = "registrationCancelled" satisfies StudentMessageKind;

/**
 * Message 6 for a registration of this student that staff cancelled, for whoever may cancel; null
 * otherwise. Nothing of the registration is left, so it is made from the audit entry of the cancel:
 * it can't be made for one that was never cancelled. Never with the reason.
 */
export async function cancelledMessage(
  actorId: string,
  registrationId: string,
  studentId: string,
): Promise<(ReadyMessage & { courseNameEn: string; termLabel: string }) | null> {
  if (!(await cancelActor(actorId)).ok) return null;
  return readAtOnce(async (tx) => {
    const cancelled = await staffCancelled(tx, registrationId);
    if (cancelled?.studentId !== studentId) return null;
    const student = await tx.student.findUnique({ where: { id: studentId } });
    if (!student) return null;
    const told = await tx.auditEntry.findFirst({
      where: { action: "registration.studentMessage", entityId: registrationId, after: { path: ["message"], equals: MESSAGE } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, staffUser: { select: { name: true } } },
    });
    return {
      about: { registrationId, receiptId: null, kind: MESSAGE },
      texts: messageTexts(MESSAGE, {
        name: fullStudentName(student),
        courseNameAm: cancelled.courseAm,
        courseNameEn: cancelled.course,
        termLabel: cancelled.term,
        // Not in this message.
        amountDue: 0,
        link: "",
        reason: null,
      }),
      email: student.email?.trim() || null,
      phone: student.phone?.trim() || null,
      told: told && { at: told.createdAt, by: told.staffUser?.name ?? "a staff member" },
      courseNameEn: cancelled.course,
      termLabel: cancelled.term,
    };
  });
}
