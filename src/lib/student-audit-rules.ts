import { formatAddis } from "@/lib/catalog-rules";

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
  "registration.sendPaymentLink": "Sent a payment link",
  "registration.paymentPage.receipt": "Uploaded a receipt",
  "staffFlag.resolve": "Marked a result conflict as checked",
  "staffFlag.resolveScholarshipClaim": "Marked a scholarship claim as checked",
};

/** Plain-English label for a student-related audit action. */
export function formatStudentAuditAction(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export function formatStudentAuditWhen(date: Date): string {
  return formatAddis(date);
}
