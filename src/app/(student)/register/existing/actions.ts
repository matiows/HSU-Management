"use server";

import { headers } from "next/headers";
import {
  getExistingPickState,
  searchExistingStudents,
  submitExistingStudentForm,
  type ExistingFormErrorCode,
  type ExistingFormSubmitInput,
  type ExistingPickState,
  type ExistingSearchOutcome,
} from "@/lib/existing-student";
import type { SupportContacts } from "@/lib/registration-submit";
import { clientAddressFrom } from "@/lib/search-limit";

/** Find-yourself search, limited per device / network. */
export async function searchExistingAction(query: string): Promise<ExistingSearchOutcome> {
  const address = clientAddressFrom(await headers());
  return searchExistingStudents(String(query ?? ""), address);
}

/** The student clicked their name: who they are, and whether they can register. */
export async function pickExistingAction(studentId: string): Promise<ExistingPickState> {
  return getExistingPickState(String(studentId ?? ""));
}

export type ExistingSubmitState =
  | { ok: true; thankYouPath: string }
  | { ok: false; code: ExistingFormErrorCode; error: string; contacts: SupportContacts };

/** Final submit; the server re-checks everything (`submitExistingStudentForm`). */
export async function submitExistingFormAction(input: ExistingFormSubmitInput): Promise<ExistingSubmitState> {
  const result = await submitExistingStudentForm({
    studentId: String(input.studentId ?? ""),
    termId: String(input.termId ?? ""),
    courseId: String(input.courseId ?? ""),
    feedback: input.feedback ?? null,
    considerMe: Boolean(input.considerMe),
    hasScholarship: Boolean(input.hasScholarship),
    bankAccountId: input.bankAccountId ?? null,
    tempReceiptPath: input.tempReceiptPath ?? null,
    originalReceiptName: input.originalReceiptName ?? null,
    receiptMimeType: input.receiptMimeType ?? null,
    scholarshipAnswers: input.scholarshipAnswers ?? null,
  });
  if (!result.ok) return { ok: false, code: result.code, error: result.error, contacts: result.contacts };
  return { ok: true, thankYouPath: result.value.thankYouPath };
}
