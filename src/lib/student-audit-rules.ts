import { formatAddis } from "@/lib/catalog-rules";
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
  "registration.approveReceipt": "Approved a receipt",
  "registration.declineReceipt": "Declined a receipt",
  "registration.backToReview": "Put a receipt back to review",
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

/**
 * What else the change history says: the reason for a decline, which leaves the receipt on "Back to
 * review", and the course an HSU mark was about.
 */
export function studentAuditDetail(action: string, after: unknown): string | null {
  if (!after || typeof after !== "object") return null;
  const stored = after as Record<string, unknown>;
  if (action === "registration.declineReceipt") {
    return reasonText({ reviewReason: text(stored.reviewReason), reviewMessage: text(stored.reviewMessage) });
  }
  if (action === "registration.markEnrolled" || action === "registration.markNotEnrolled") {
    const [course, term] = [text(stored.course), text(stored.term)];
    return course && term && `${course} · ${term}`;
  }
  return null;
}

export function formatStudentAuditWhen(date: Date): string {
  return formatAddis(date);
}
