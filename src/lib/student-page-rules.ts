/**
 * Staff student page: Existing-form feedback on the course-history row it is about, and
 * the "I already have a scholarship" flag (Slice 6). Pure, safe in client components.
 */

/** Label of a SPONSORSHIP_CLAIM_MISMATCH flag on the student page and its history row. */
export const SCHOLARSHIP_CLAIM_LABEL = "Claims a scholarship: none on file";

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

/** A flag's note after a staff resolve: the optional resolve note is appended. */
export function noteAfterResolve(note: string | null, resolveNote: string | null | undefined): string | null {
  const trimmed = resolveNote?.trim() ?? "";
  if (!trimmed) return note;
  return `${note ?? ""}\nResolved: ${trimmed}`.trim();
}
