"use server";

import {
  cancelExistingFormByToken,
  editExistingFormByToken,
  type ExistingCancelResult,
  type ExistingEditInput,
  type ExistingEditResult,
} from "@/lib/existing-student-edit";

export async function editExistingThanksAction(token: string, input: ExistingEditInput): Promise<ExistingEditResult> {
  return editExistingFormByToken(String(token ?? ""), {
    termId: String(input.termId ?? ""),
    courseId: String(input.courseId ?? ""),
    hasScholarship: Boolean(input.hasScholarship),
    bankAccountId: input.bankAccountId ?? null,
    tempReceiptPath: input.tempReceiptPath ?? null,
    originalReceiptName: input.originalReceiptName ?? null,
    receiptMimeType: input.receiptMimeType ?? null,
  });
}

export async function cancelExistingThanksAction(token: string): Promise<ExistingCancelResult> {
  return cancelExistingFormByToken(String(token ?? ""));
}
