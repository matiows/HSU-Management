import type { Messages } from "@/i18n";
import { closedText } from "@/lib/closed-message";
import type { NextOpening } from "@/lib/term-rules";

/** Every error code the New form's submit, edit and cancel actions return. */
export type NewFormAnyErrorCode =
  | "UNAVAILABLE"
  | "DUPLICATE"
  | "VALIDATION"
  | "INELIGIBLE_TERM"
  | "EXPIRED"
  | "MOVED"
  | "MISSING";

/**
 * What the student reads for a server error, in their language. The server's
 * own `error` text is English and never shown.
 */
export function newFormErrorText(
  { code, error, nextOpening }: { code: NewFormAnyErrorCode; error: string; nextOpening?: NextOpening | null },
  t: Messages,
): string {
  switch (code) {
    case "DUPLICATE":
      return t.newForm.duplicate.message;
    case "UNAVAILABLE":
      return closedText(t.newForm.closed.body, nextOpening, t);
    case "INELIGIBLE_TERM":
    case "MOVED":
      return t.existingForm.errors.choiceChanged;
    case "EXPIRED":
      return t.existingForm.thanks.expired;
    case "MISSING":
      return t.newForm.thanks.missing;
    case "VALIDATION":
      return validationText(error, t.newForm.errors);
    default:
      return t.newForm.errors.generic;
  }
}

function validationText(error: string, errors: Messages["newForm"]["errors"]): string {
  switch (error) {
    case "Enter your first name.":
      return errors.firstName;
    case "Enter your middle name or last name.":
      return errors.middleOrLast;
    case "Enter your phone number.":
    case "Enter a phone number with at least 9 digits.":
      return errors.phone;
    case "Enter your email address.":
    case "Enter a valid email address.":
      return errors.email;
    case "Upload a receipt, or apply for a scholarship.":
      return errors.receiptRequired;
    case "Please answer all scholarship questions.":
      return errors.scholarshipIncomplete;
    case "The receipt upload is missing. Please upload again.":
      return errors.receiptUploadFailed;
    default:
      return errors.generic;
  }
}
