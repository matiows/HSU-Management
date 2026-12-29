import type { PaymentState } from "@/lib/payment-rules";

/**
 * Staff student page: Existing-form feedback on the course-history row it is about, and
 * the "I already have a scholarship" flag (Slice 6). Pure, safe in client components.
 */

/** Label of a SPONSORSHIP_CLAIM_MISMATCH flag on the student page and its history row. */
export const SCHOLARSHIP_CLAIM_LABEL = "Says they have a scholarship, but none is on file";

/** The part of the student page with these flags, for a link to it. */
export const CLAIMS_SECTION = "scholarship-claims";

/** Under every "Mark as checked" button: the button only hides the flag (UI fixes 09). */
export const MARK_CHECKED_HINT =
  "This only removes the reminder. It doesn't change the registration or message the student.";

/** Under the "Send payment link" button of a scholarship claim (Slice 7). */
export const SEND_LINK_HINT =
  "The registration then waits for payment. You get a message with the link to send to the student.";

/** A claim without a receipt is answered with a payment link; "Mark as checked" is for one that came with a receipt. */
export function claimNeedsPaymentLink(state: PaymentState): boolean {
  return state === "WAITING_FOR_SCHOLARSHIP" || state === "NOT_PAID";
}

const CLAIM_RECEIPT: Record<PaymentState, string> = {
  PAID: "Receipt approved",
  COVERED: "Covered by scholarship",
  TO_REVIEW: "Receipt uploaded, waiting for review",
  DECLINED: "Receipt declined",
  NOT_PAID: "No receipt uploaded",
  WAITING_FOR_SCHOLARSHIP: "No receipt uploaded",
};

/**
 * Receipt and hold lines of a scholarship claim. The student was told the registration "stays on
 * hold until you pay", so it is on hold exactly while there is no good receipt (owner, 20 Dec 2026),
 * and no scholarship either.
 */
export function claimPaymentLines(state: PaymentState): { receipt: string; hold: string; onHold: boolean } {
  const receipt = CLAIM_RECEIPT[state];
  if (state === "COVERED") return { receipt, hold: "Not on hold: a scholarship covers the course", onHold: false };
  const onHold = state !== "PAID" && state !== "TO_REVIEW";
  return { receipt, hold: onHold ? "On hold until they pay or a scholarship is found" : "Not on hold: they paid", onHold };
}

/** `Registration.feedbackAnswers` as the Existing form stores it. */
export type StoredFeedback = { aboutRegistrationId: string; rating: number | null; comment: string | null };

/** Reads stored feedback; anything malformed or empty → `null`. */
export function readStoredFeedback(value: unknown): StoredFeedback | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.aboutRegistrationId !== "string" || !raw.aboutRegistrationId) return null;
  const rating =
    typeof raw.rating === "number" && Number.isInteger(raw.rating) && raw.rating >= 1 && raw.rating <= 5
      ? raw.rating
      : null;
  const comment = typeof raw.comment === "string" && raw.comment.trim() ? raw.comment.trim() : null;
  if (rating === null && comment === null) return null;
  return { aboutRegistrationId: raw.aboutRegistrationId, rating, comment };
}

export function formatFeedbackRating(rating: number | null): string {
  return rating === null ? "No rating" : `${rating}/5`;
}

/** Feedback shown on a history row, with the registration it came with. */
export type HistoryFeedback = {
  fromRegistrationId: string;
  fromTermLabel: string;
  fromCourseNameEn: string;
  rating: number | null;
  ratingLabel: string;
  comment: string | null;
};

/** Groups each registration's stored feedback under the registration it is about. */
export function feedbackByAboutRegistration(
  registrations: { id: string; termLabel: string; courseNameEn: string; feedbackAnswers: unknown }[],
): Map<string, HistoryFeedback[]> {
  const grouped = new Map<string, HistoryFeedback[]>();
  for (const reg of registrations) {
    const feedback = readStoredFeedback(reg.feedbackAnswers);
    if (!feedback) continue;
    const list = grouped.get(feedback.aboutRegistrationId) ?? [];
    list.push({
      fromRegistrationId: reg.id,
      fromTermLabel: reg.termLabel,
      fromCourseNameEn: reg.courseNameEn,
      rating: feedback.rating,
      ratingLabel: formatFeedbackRating(feedback.rating),
      comment: feedback.comment,
    });
    grouped.set(feedback.aboutRegistrationId, list);
  }
  return grouped;
}

/** A flag's note after "Mark as checked": the optional note is appended (stored as before). */
export function noteAfterResolve(note: string | null, resolveNote: string | null | undefined): string | null {
  const trimmed = resolveNote?.trim() ?? "";
  if (!trimmed) return note;
  return `${note ?? ""}\nResolved: ${trimmed}`.trim();
}
