import type { CourseResult, PaymentReviewStatus, PaymentStatus, RegistrationChoice, StudentSource } from "@prisma/client";
import { isPastCourse } from "@/lib/payment-rules";
import { fail, ok, type Result } from "@/lib/result";
import { formatCourseResult } from "@/lib/student-directory-rules";

/**
 * Staff cancel a registration (Slice 7): when it is refused, and what the popup says. Pure: safe in
 * client components. The database part is in `registration-cancel.ts`.
 */

export const CANCEL_REASON_MAX = 500;

/** For staff only: it is in the student's change history, never in a message or on a student page. */
export function parseCancelReason(written: string): Result<string> {
  const reason = written.trim();
  if (!reason) return fail("Write the reason.");
  if (reason.length > CANCEL_REASON_MAX) return fail(`Keep the reason under ${CANCEL_REASON_MAX} characters.`);
  return ok(reason);
}

/** What decides whether a registration can be cancelled. */
export type CancelStanding = {
  choice: RegistrationChoice;
  paymentStatus: PaymentStatus;
  result: CourseResult;
  /** The status of each receipt. */
  receipts: readonly PaymentReviewStatus[];
  lateSubmissions: number;
};

/**
 * Why a registration can't be cancelled, or null. Nothing may be deleted that somebody still needs:
 * a receipt nobody has looked at, money that was accepted, a result, or late work. Covered by a
 * scholarship can be cancelled (`docs/slices/slice-8/spec.md`), also with a receipt: nobody can review
 * that one any more, and the money goes back anyway. The popup says so.
 */
export function whyNotCancelled({ choice, paymentStatus, result, receipts, lateSubmissions }: CancelStanding): string | null {
  if (isPastCourse(choice)) return "This is a past course from the student's history, not a registration.";
  if (result !== "UNSET") return `This course already has a result: ${formatCourseResult(result)}. Cancelling would erase it.`;
  if (paymentStatus !== "COVERED_BY_SCHOLARSHIP") {
    if (paymentStatus === "PENDING_REVIEW" || receipts.includes("PENDING")) {
      return "A receipt is waiting for review. Approve or decline it first.";
    }
    if (paymentStatus === "APPROVED" || receipts.includes("APPROVED")) {
      return "The payment was approved, so this registration can't be cancelled.";
    }
  }
  if (lateSubmissions > 0) return "The student already sent late work for this course, so this registration can't be cancelled.";
  return null;
}

/** What the popup's sentences were built from. The server compares it with how the registration stands by then. */
export type CancelSeen = {
  termCourseId: string;
  enrolled: boolean;
  declinedReceipts: number;
  /** Waiting or approved: only a covered registration can be cancelled with one. */
  moneyReceipts: number;
  hasApplication: boolean;
  /** By a scholarship. */
  covered: boolean;
};

/** In the popup when `enrolled`: the site can't do that for them. */
export const ENROLLED_WARNING = "This student is enrolled on HSU. Remove them there too.";

/** The popup's sentences about what goes with the registration. */
export function alsoDeleted({
  declinedReceipts,
  moneyReceipts,
  hasApplication,
  covered,
  scholarshipEnded = false,
}: Omit<CancelSeen, "termCourseId" | "enrolled"> & { scholarshipEnded?: boolean }): string[] {
  return [
    ...(moneyReceipts > 0 ? ["Their receipt is deleted too. Give the money back outside the site first."] : []),
    ...(declinedReceipts === 1 ? ["Their declined receipt is deleted too."] : []),
    ...(declinedReceipts > 1 ? [`Their ${declinedReceipts} declined receipts are deleted too.`] : []),
    ...(hasApplication ? ["Their scholarship application is deleted too."] : []),
    ...(covered ? [scholarshipEnded ? "The scholarship itself has ended already." : "The scholarship itself stays."] : []),
  ];
}

/** Why what was confirmed isn't true any more, or null: then nothing is cancelled and staff look again. */
export function changedSince(seen: CancelSeen, now: CancelSeen & { courseNameEn: string; termLabel: string }): string | null {
  const changes = [
    ...placeAndMarkChanges(seen, now),
    ...coverChanges(seen, now),
    ...(now.moneyReceipts !== seen.moneyReceipts ? ["Their receipts were reviewed or sent meanwhile."] : []),
    ...(now.declinedReceipts !== seen.declinedReceipts ? [declinedNow(now.declinedReceipts)] : []),
    ...(now.hasApplication && !seen.hasApplication ? ["The student applied for a scholarship meanwhile."] : []),
    ...(!now.hasApplication && seen.hasApplication ? ["There is no scholarship application any more."] : []),
  ];
  return changes.length > 0 ? `This registration changed. ${changes.join(" ")}` : null;
}

/** The part that "Change course or term" (`course-change-rules.ts`) says too. */
export function placeAndMarkChanges(
  seen: { termCourseId: string; enrolled: boolean },
  now: { termCourseId: string; enrolled: boolean; courseNameEn: string; termLabel: string },
): string[] {
  return [
    ...(now.termCourseId !== seen.termCourseId ? [`It is for ${now.courseNameEn}, ${now.termLabel} now.`] : []),
    ...(now.enrolled && !seen.enrolled ? ["The student was marked as enrolled on HSU meanwhile."] : []),
    ...(!now.enrolled && seen.enrolled ? ["The student isn't marked as enrolled on HSU any more."] : []),
  ];
}

/** Said by "Change course or term" too. */
export function coverChanges(seen: { covered: boolean }, now: { covered: boolean }): string[] {
  if (now.covered === seen.covered) return [];
  return [now.covered ? "A scholarship covers the course now." : "The scholarship doesn't cover the course any more."];
}

function declinedNow(count: number): string {
  if (count === 0) return "There are no declined receipts any more.";
  return count === 1 ? "There is 1 declined receipt now." : `There are ${count} declined receipts now.`;
}

/** What else is on file about a student, besides the registration that is being cancelled. */
export type StudentRecords = {
  source: StudentSource;
  otherRegistrations: number;
  /** A payment was approved once, also one that was undone or whose registration was cancelled since. */
  wasApproved: boolean;
  /** Scholarships, applications, late submissions and files. */
  otherRecords: number;
};

/** "Also delete this student (fake or test entry)": only for somebody from the New form with nothing else on file. */
export function canDeleteStudentToo({ source, otherRegistrations, wasApproved, otherRecords }: StudentRecords): boolean {
  return source === "NEW_FORM" && otherRegistrations === 0 && !wasApproved && otherRecords === 0;
}
