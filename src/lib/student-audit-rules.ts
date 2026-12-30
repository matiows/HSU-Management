import type { PaymentStatus, StudentStatus } from "@prisma/client";
import { formatAddis } from "@/lib/catalog-rules";
import { birr, PAYMENT_STATE_LABELS, paymentState } from "@/lib/payment-rules";
import { GIVE_SCHOLARSHIP, waitingText } from "@/lib/scholarship-give-rules";
import { APPLICATION_BACK, COVER, COVER_WHY_LABELS, DECLINE_APPLICATION } from "@/lib/scholarship-review-rules";
import { END_SCHOLARSHIP, FATE_IN_HISTORY, UNDO_SCHOLARSHIP } from "@/lib/scholarship-undo-rules";
import { reasonText } from "@/lib/staff-message-texts";
import { formatStudentStatus } from "@/lib/student-directory-rules";

export const STUDENT_HISTORY_PAGE_SIZE = 20;

const ACTION_LABELS: Record<string, string> = {
  "student.setStatus": "Changed status",
  "student.updateProfile": "Updated profile",
  "student.newForm.edit": "Edited New-form details",
  "student.newForm.cancel": "Cancelled New-form registration",
  "registration.setResult": "Set course result",
  "registration.addHistory": "Added past course history",
  "registration.deleteHistory": "Deleted staff-added history",
  "registration.newForm.edit": "Edited New-form registration",
  "registration.newForm.cancel": "Cancelled New-form registration",
  "registration.existingForm.edit": "Edited Existing-form registration",
  "registration.existingForm.cancel": "Cancelled Existing-form registration",
  "registration.staffCancel": "Cancelled a registration",
  "registration.changeCourse": "Changed the course or term",
  "registration.approveReceipt": "Approved a receipt",
  "registration.declineReceipt": "Declined a receipt",
  "registration.backToReview": "Put a receipt back to review",
  "registration.undoApproval": "Undid the approval of a receipt",
  [COVER]: "Covered a course with a scholarship",
  [GIVE_SCHOLARSHIP]: "Gave a scholarship",
  [DECLINE_APPLICATION]: "Declined a scholarship application",
  [APPLICATION_BACK]: "Put a scholarship application back to review",
  [UNDO_SCHOLARSHIP]: "Undid the scholarship for a course",
  [END_SCHOLARSHIP]: "Ended a scholarship",
  "registration.studentMessage": "Copied or opened a message to the student",
  "registration.sendPaymentLink": "Sent a payment link",
  "registration.paymentPage.receipt": "Uploaded a receipt",
  "registration.markEnrolled": "Marked as enrolled on HSU",
  "registration.markNotEnrolled": "Marked as not enrolled on HSU",
  "staffFlag.resolve": "Marked a result conflict as checked",
  "staffFlag.resolveScholarshipClaim": "Marked a scholarship claim as checked",
};

/** Plain-English label for a student-related audit action. */
export function formatStudentAuditAction(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

const fields = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

const COVERED: PaymentStatus = "COVERED_BY_SCHOLARSHIP";

const courseText = ({ course, term }: Record<string, unknown>): string | null =>
  text(course) && text(term) && `${course} · ${term}`;

/** The course is all there is to say. */
const ONLY_THE_COURSE = ["registration.markEnrolled", "registration.markNotEnrolled", DECLINE_APPLICATION, APPLICATION_BACK];

/**
 * What else the change history says: the reason for a decline, which leaves the receipt on "Back to
 * review", or for undoing an approval, the course an HSU mark or an application was about, why which course was covered
 * by a scholarship, or for which course one waits, what an undo took back and why, or why a scholarship ended,
 * from what to what a registration was changed, what became of the scholarship that covered it, and everything
 * about one that was cancelled: nothing else is left of it.
 */
export function studentAuditDetail(action: string, after: unknown, before?: unknown): string | null {
  const stored = fields(after);
  if (action === "registration.declineReceipt") {
    return reasonText({ reviewReason: text(stored.reviewReason), reviewMessage: text(stored.reviewMessage) });
  }
  const reason = text(stored.reason);
  if (action === "registration.undoApproval") return reason && `Reason: ${reason}`;
  if (ONLY_THE_COURSE.includes(action)) return courseText(stored);
  if (action === COVER) {
    const why = Object.hasOwn(COVER_WHY_LABELS, String(stored.why)) ? COVER_WHY_LABELS[stored.why as keyof typeof COVER_WHY_LABELS] : null;
    return [why, courseText(stored)].filter(Boolean).join("\n") || null;
  }
  if (action === UNDO_SCHOLARSHIP) {
    const fate = Object.hasOwn(FATE_IN_HISTORY, String(stored.scholarship)) && FATE_IN_HISTORY[stored.scholarship as keyof typeof FATE_IN_HISTORY];
    return lines(courseText(stored), fate, statusText(fields(before), stored), reason && `Reason: ${reason}`);
  }
  if (action === END_SCHOLARSHIP) {
    return lines(text(stored.waitedFor) && `It was waiting for ${stored.waitedFor}`, reason && `Reason: ${reason}`);
  }
  if (action === GIVE_SCHOLARSHIP) return text(stored.course) && waitingText(String(stored.course), false);
  if (action === "registration.changeCourse") return courseChangeText(fields(before), stored);
  if (action === "registration.existingForm.edit") return studentEditText(fields(before), stored);
  if (action === "registration.paymentPage.receipt") return lines(coverText(fields(before), stored), statusText(fields(before), stored));
  if (action === "registration.existingForm.cancel") {
    const gone = fields(before);
    return courseText(gone) && lines(courseText(gone), cancelledStanding(gone), statusText(gone, stored));
  }
  if (action === "registration.newForm.cancel") return statusText(fields(before), stored);
  if (action === "registration.staffCancel") {
    const gone = fields(before);
    return [courseText(gone), reason && `Reason: ${reason}`, cancelledStanding(gone)].filter(Boolean).join("\n") || null;
  }
  return null;
}

const lines = (...parts: (string | null | false)[]): string | null => parts.filter(Boolean).join("\n") || null;

/** What the student changed on their edit link, and what followed from it. */
function studentEditText(from: Record<string, unknown>, to: Record<string, unknown>): string | null {
  const [old, now] = [courseText(from), courseText(to)];
  const ticked = typeof to.claimsSponsorship === "boolean" && to.claimsSponsorship !== from.claimsSponsorship;
  return lines(
    old && now && old !== now && `From: ${old}\nTo: ${now}`,
    ticked && `${to.claimsSponsorship ? "Ticked" : "Took back"} “I already have a scholarship”`,
    to.hasReceipt === true && from.hasReceipt === false && "Sent a receipt",
    coverText(from, to),
    amountText(from, to),
    statusText(from, to),
  );
}

/** Only for a course that a scholarship covered: that it came to be covered has an entry of its own (`COVER`). */
function coverText(from: Record<string, unknown>, to: Record<string, unknown>): string | null {
  if (from.paymentStatus !== COVERED) return null;
  return to.paymentStatus === COVERED ? "Still covered by the scholarship" : "Not covered by the scholarship any more";
}

function statusText({ studentStatus: from }: Record<string, unknown>, { studentStatus: to }: Record<string, unknown>): string | null {
  const [old, now] = [text(from), text(to)];
  return old && now && old !== now
    ? `Student's status: from ${formatStudentStatus(old as StudentStatus)} to ${formatStudentStatus(now as StudentStatus)}`
    : null;
}

function amountText({ amountDue: from }: Record<string, unknown>, { amountDue: to }: Record<string, unknown>): string | null {
  return typeof from === "number" && typeof to === "number" && from !== to ? `Amount due: from ${from.toLocaleString("en-US")} to ${birr(to)}` : null;
}

function courseChangeText(from: Record<string, unknown>, to: Record<string, unknown>): string | null {
  const [old, now] = [courseText(from), courseText(to)];
  if (!old || !now) return null;
  return lines(`From: ${old}`, `To: ${now}`, amountText(from, to));
}

/** How a cancelled registration stood, e.g. "Receipt declined · 2 receipts deleted · Was enrolled on HSU". */
function cancelledStanding({ paymentStatus, receipts, enrolledOnHsuAt }: Record<string, unknown>): string {
  const state = PAYMENT_STATE_LABELS[paymentState(paymentStatus as PaymentStatus)];
  const count = Number(receipts) || 0;
  return [state, count > 0 && `${count} receipt${count === 1 ? "" : "s"} deleted`, enrolledOnHsuAt && "Was enrolled on HSU"]
    .filter(Boolean)
    .join(" · ");
}

export function formatStudentAuditWhen(date: Date): string {
  return formatAddis(date);
}
