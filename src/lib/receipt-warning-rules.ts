import type { RegistrationChoice, StudentSource } from "@prisma/client";
import { isPastCourse } from "@/lib/payment-rules";

/**
 * What staff are warned about on a receipt (Slice 7): the same file came in before, or the student
 * chose their course with nothing on file. Both only warn; the reviewer decides. Never on a student
 * page. Pure: safe in client components. The database part is in `receipt-warnings.ts`.
 */

export const USED_BEFORE = "This receipt was already used";
/** On its row in "To review". */
export const USED_BEFORE_MARK = "Already used";

export const CHECK_COURSE = "No past courses on file. Check that this is the right course.";

/**
 * Whether the only registration a student has now was made with the Existing form. No column says it,
 * but this is certain:
 * - The New form makes the student and their first registration in one go. So for a student from
 *   elsewhere it can't be the New form, and for a student from the New form it is their first one.
 * - A registration never goes without an entry in the history that names the student. So `goneEntries`,
 *   when something was done to other registrations of theirs, tells whether there ever was another one.
 * - Both forms used at once, and one of the two cancelled since: the New form always writes "New
 *   student", and the Existing form never does while another course is on file. So `choice` is what the
 *   form wrote, not what it became when staff changed the course.
 */
export function madeWithExistingForm({
  source,
  choice,
  registeredAt,
  goneEntries,
}: {
  source: StudentSource;
  choice: RegistrationChoice;
  registeredAt: Date;
  goneEntries: readonly Date[];
}): boolean {
  if (isPastCourse(choice)) return false;
  if (source !== "NEW_FORM") return true;
  if (goneEntries.length === 0) return false;
  return goneEntries.some((at) => at < registeredAt) || choice !== "NEW_STUDENT";
}
