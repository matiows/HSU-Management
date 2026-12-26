"use server";

import {
  cancelExistingFormByToken,
  editExistingFormByToken,
  type ExistingCancelResult,
  type ExistingEditInput,
  type ExistingEditResult,
} from "@/lib/existing-student-edit";

/** Not sent by a page from before this check: then nothing is compared. */
const seen = (termCourseId: string | undefined) => (termCourseId ? String(termCourseId) : undefined);

export async function editExistingThanksAction(token: string, input: ExistingEditInput): Promise<ExistingEditResult> {
  return editExistingFormByToken(String(token ?? ""), {
    termId: String(input.termId ?? ""),
    courseId: String(input.courseId ?? ""),
    seenTermCourseId: seen(input.seenTermCourseId),
    hasScholarship: Boolean(input.hasScholarship),
    bankAccountId: input.bankAccountId ?? null,
    tempReceiptPath: input.tempReceiptPath ?? null,
    originalReceiptName: input.originalReceiptName ?? null,
    receiptMimeType: input.receiptMimeType ?? null,
  });
}

export async function cancelExistingThanksAction(token: string, seenTermCourseId: string): Promise<ExistingCancelResult> {
  return cancelExistingFormByToken(String(token ?? ""), undefined, seen(seenTermCourseId));
}
