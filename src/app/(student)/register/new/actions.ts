"use server";

import {
  primaryEmailTaken,
  primaryPhoneTaken,
  submitNewStudentForm,
  type NewFormSubmitResult,
} from "@/lib/new-student";
import {
  isValidEmailShape,
  isValidNewStudentPhone,
  parseNewStudentBasicInfo,
} from "@/lib/new-student-rules";
import { getSettings } from "@/lib/settings";
import type { NextOpening } from "@/lib/term-rules";

export type DuplicateCheckResult =
  | { ok: true; duplicate: false }
  | {
      ok: true;
      duplicate: true;
      contacts: {
        supportEmail: string | null;
        supportPhone: string | null;
        supportTelegram: string | null;
      };
    }
  | { ok: false; error: "phone" | "email" };

async function contactsFromSettings() {
  const settings = await getSettings();
  return {
    supportEmail: settings.supportEmail,
    supportPhone: settings.supportPhone,
    supportTelegram: settings.supportTelegram,
  };
}

/** Blur check for one primary field (phone or email). */
export async function checkNewFormDuplicateAction(input: {
  phone?: string;
  email?: string;
}): Promise<DuplicateCheckResult> {
  const phone = input.phone?.trim() ?? "";
  const email = input.email?.trim() ?? "";

  if (phone) {
    if (!isValidNewStudentPhone(phone)) return { ok: false, error: "phone" };
    if (await primaryPhoneTaken(phone)) {
      return { ok: true, duplicate: true, contacts: await contactsFromSettings() };
    }
  }

  if (email) {
    if (!isValidEmailShape(email)) return { ok: false, error: "email" };
    if (await primaryEmailTaken(email)) {
      return { ok: true, duplicate: true, contacts: await contactsFromSettings() };
    }
  }

  return { ok: true, duplicate: false };
}

export type SubmitFormState =
  | { ok: true; thankYouPath: string }
  | {
      ok: false;
      code: "UNAVAILABLE" | "DUPLICATE" | "VALIDATION" | "INELIGIBLE_TERM";
      error: string;
      contacts: {
        supportEmail: string | null;
        supportPhone: string | null;
        supportTelegram: string | null;
      };
      nextOpening?: NextOpening | null;
    };

export async function submitNewFormAction(input: {
  firstName: string;
  middleName: string;
  lastName: string;
  phone: string;
  email: string;
  termId: string;
  wantsScholarship?: boolean;
  bankAccountId?: string | null;
  tempReceiptPath?: string | null;
  originalReceiptName?: string | null;
  receiptMimeType?: string | null;
  scholarshipAnswers?: import("@/lib/scholarship-rules").ScholarshipAnswers | null;
}): Promise<SubmitFormState> {
  const parsed = parseNewStudentBasicInfo(input);
  if (!parsed.ok) {
    return {
      ok: false,
      code: "VALIDATION",
      error: parsed.error,
      contacts: await contactsFromSettings(),
    };
  }

  const result: NewFormSubmitResult = await submitNewStudentForm({
    ...input,
    termId: input.termId,
    wantsScholarship: input.wantsScholarship,
    bankAccountId: input.bankAccountId,
    tempReceiptPath: input.tempReceiptPath,
    originalReceiptName: input.originalReceiptName,
    receiptMimeType: input.receiptMimeType,
    scholarshipAnswers: input.scholarshipAnswers,
  });

  if (!result.ok) {
    return {
      ok: false,
      code: result.code,
      error: result.error,
      contacts: result.contacts,
      nextOpening: result.nextOpening,
    };
  }

  return { ok: true, thankYouPath: result.value.thankYouPath };
}
