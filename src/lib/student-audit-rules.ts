import type { PaymentStatus } from "@prisma/client";
import { formatAddis } from "@/lib/catalog-rules";
import { birr, PAYMENT_STATE_LABELS, paymentState } from "@/lib/payment-rules";
import { GIVE_SCHOLARSHIP, waitingText } from "@/lib/scholarship-give-rules";
import { APPLICATION_BACK, COVER, COVER_WHY_LABELS, DECLINE_APPLICATION } from "@/lib/scholarship-review-rules";
import { reasonText } from "@/lib/staff-message-texts";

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

const courseText = ({ course, term }: Record<string, unknown>): string | null =>
  text(course) && text(term) && `${course} · ${term}`;

/** The course is all there is to say. */
const ONLY_THE_COURSE = ["registration.markEnrolled", "registration.markNotEnrolled", DECLINE_APPLICATION, APPLICATION_BACK];

/**
 * What else the change history says: the reason for a decline, which leaves the receipt on "Back to
 * review", or for undoing an approval, the course an HSU mark or an application was about, why which course was covered
 * by a scholarship, or for which course one waits, from what to what a registration was changed, and everything
 * about one that staff cancelled: nothing else is left of it.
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
  if (action === GIVE_SCHOLARSHIP) return text(stored.course) && waitingText(String(stored.course), false);
  if (action === "registration.changeCourse") return courseChangeText(fields(before), stored);
  if (action === "registration.staffCancel") {
    const gone = fields(before);
    return [courseText(gone), reason && `Reason: ${reason}`, cancelledStanding(gone)].filter(Boolean).join("\n") || null;
  }
  return null;
}

function courseChangeText(from: Record<string, unknown>, to: Record<string, unknown>): string | null {
  const [old, now] = [courseText(from), courseText(to)];
  if (!old || !now) return null;
  const lines = [`From: ${old}`, `To: ${now}`];
  if (typeof from.amountDue === "number" && typeof to.amountDue === "number" && from.amountDue !== to.amountDue) {
    lines.push(`Amount due: from ${from.amountDue.toLocaleString("en-US")} to ${birr(to.amountDue)}`);
  }
  return lines.join("\n");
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
