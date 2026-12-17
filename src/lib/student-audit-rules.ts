import { formatAddis } from "@/lib/catalog-rules";

export const STUDENT_HISTORY_PAGE_SIZE = 20;

const ACTION_LABELS: Record<string, string> = {
  "student.setStatus": "Changed status",
  "student.updateProfile": "Updated profile",
  "registration.setResult": "Set course result",
  "registration.addHistory": "Added past course history",
  "registration.deleteHistory": "Deleted staff-added history",
  "staffFlag.resolve": "Resolved a result conflict",
};

/** Plain-English label for a student-related audit action. */
export function formatStudentAuditAction(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export function formatStudentAuditWhen(date: Date): string {
  return formatAddis(date);
}
