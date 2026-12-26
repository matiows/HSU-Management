import type { Prisma } from "@prisma/client";
import { COURSE_CHANGE } from "@/lib/course-change-rules";

// What is left of a registration that staff cancelled (Slice 7): its entry in the audit history,
// written by `registration-cancel.ts`. Everything that still has to know about it reads it here.

export const STAFF_CANCEL = "registration.staffCancel";

/** Written in the entry's `before`. Never a token or a message in here: this stays for ever. */
export type CancelledBefore = {
  studentId: string;
  termId: string;
  courseId: string;
  /** In English and in Amharic, and the term's label: as they were, for the message to the student. */
  course: string;
  courseAm: string;
  term: string;
  choice: string;
  paymentStatus: string;
  amountDue: number;
  /** How many there were; all declined. */
  receipts: number;
  enrolledOnHsuAt: Date | null;
  wantsScholarship: boolean;
  claimsSponsorship: boolean;
  feedbackAnswers: Prisma.JsonValue;
};

/** The names of what was cancelled, or null when staff never cancelled a registration with this id. */
export async function staffCancelled(
  tx: Prisma.TransactionClient,
  registrationId: string,
): Promise<Pick<CancelledBefore, "studentId" | "course" | "courseAm" | "term"> | null> {
  const entry = await tx.auditEntry.findFirst({
    where: { action: STAFF_CANCEL, entityType: "Registration", entityId: registrationId },
    select: { before: true },
  });
  return entry && (entry.before as Pick<CancelledBefore, "studentId" | "course" | "courseAm" | "term">);
}

/**
 * When these students were marked as enrolled on HSU in registrations that staff cancelled since, or
 * changed to another course or term: they have an account there (`isNewToHsu`). By student id. Read it
 * together with their registrations.
 */
export async function endedHsuMarks(tx: Prisma.TransactionClient, studentIds: readonly string[]): Promise<Map<string, Date[]>> {
  if (studentIds.length === 0) return new Map();
  const entries = await tx.$queryRaw<{ studentId: string; marked: string }[]>`
    SELECT "before"->>'studentId' AS "studentId", "before"->>'enrolledOnHsuAt' AS "marked"
    FROM "AuditEntry"
    WHERE "action" IN (${STAFF_CANCEL}, ${COURSE_CHANGE}) AND "entityType" = 'Registration'
      AND "before"->>'studentId' = ANY(${studentIds}) AND "before"->>'enrolledOnHsuAt' IS NOT NULL`;
  const marks = new Map<string, Date[]>();
  for (const { studentId, marked } of entries) marks.set(studentId, [...(marks.get(studentId) ?? []), new Date(marked)]);
  return marks;
}
