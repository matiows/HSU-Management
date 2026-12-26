import type { CourseResult, RegistrationChoice, StudentSource } from "@prisma/client";
import { formatAddis, type TermDates } from "@/lib/catalog-rules";
import { addisToday, halfwayDay } from "@/lib/date-rules";
import { isPastCourse } from "@/lib/payment-rules";
import { formatCourseResult } from "@/lib/student-directory-rules";
import { compareTerms, soonestFirst, termName, type TermStart } from "@/lib/term-rules";

/**
 * The mark "Enrolled on HSU" (Slice 7): staff enroll a student on HSU by hand and tick them off here.
 * Pure: safe in client components.
 */

export type EnrollmentTab = "waiting" | "enrolled";

/** The page's address; the picked term stays in it, so a reload or the Back button keeps it. */
export function enrollmentHref(
  tab: EnrollmentTab,
  { term, page = 1, message }: { term?: string; page?: number; message?: string } = {},
): string {
  const query = new URLSearchParams();
  if (term) query.set("term", term);
  if (page > 1) query.set("page", String(page));
  if (message) query.set("message", message);
  const path = tab === "enrolled" ? "/enrollment/enrolled" : "/enrollment";
  return query.size ? `${path}?${query}` : path;
}

// ---------- Which term ----------

/**
 * The term the page opens on: the running term through its halfway day, then the next one; between
 * two terms the next one. That is simply the first term whose halfway day hasn't passed. Without a
 * next term it is the last one there is. Never asks whether registration is open.
 */
export function enrollmentTerm<T extends TermDates>(terms: readonly T[], now: Date): T | null {
  const today = addisToday(now);
  const inOrder = soonestFirst(terms);
  return inOrder.find((term) => halfwayDay(term.startsOn, term.endsOn) >= today) ?? inOrder.at(-1) ?? null;
}

/** The term right before this one, or null. */
export function termBefore<T extends TermStart>(terms: readonly T[], term: TermStart): T | null {
  return soonestFirst(terms).findLast((other) => compareTerms(other, term) < 0) ?? null;
}

export function waitingBeforeText(count: number, term: { season: string; seasonNumber: number }): string {
  return `${count} ${count === 1 ? "student is" : "students are"} still waiting in ${termName(term)}`;
}

// ---------- New to HSU ----------

type HsuRegistration = {
  choice: RegistrationChoice;
  result: CourseResult;
  enrolledOnHsuAt: Date | null;
  term: TermStart;
};

/**
 * Whether the student has no account on HSU yet, so HSU emails them their username: they came from
 * the New form, and none of their `others` (their other registrations) shows that they were there
 * before this one. `endedMarks`: when they were marked as enrolled in registrations that staff cancelled
 * since, or changed to another course or term, because their account on HSU stayed. Never by what the registration says: students
 * loaded from Populi can have "New student" there.
 */
export function isNewToHsu(
  source: StudentSource,
  registration: HsuRegistration,
  others: readonly HsuRegistration[],
  endedMarks: readonly Date[] = [],
): boolean {
  if (source !== "NEW_FORM") return false;
  const since = registration.enrolledOnHsuAt;
  if (endedMarks.some((marked) => !since || marked < since)) return false;
  return !others.some((other) => {
    if (!other.enrolledOnHsuAt && other.result === "UNSET" && !isPastCourse(other.choice)) return false;
    // Once this one is marked, only what came before it counts: the message about it stays the same.
    if (!since) return true;
    return other.enrolledOnHsuAt ? other.enrolledOnHsuAt < since : compareTerms(other.term, registration.term) <= 0;
  });
}

// ---------- Marking ----------

/** A student picked in the list, with the course in a term (`termCourseId`) and the name staff had in front of them. */
export type PickedStudent = { registrationId: string; termCourseId: string; name: string };

/** Reads them as a browser sent them. One that can't be read makes it nobody: never mark only a part of what was picked. */
export function pickedStudents(sent: unknown): PickedStudent[] {
  if (!Array.isArray(sent)) return [];
  const read = sent.flatMap((student) => {
    const { registrationId, termCourseId, name } = (student ?? {}) as Record<string, unknown>;
    if (typeof registrationId !== "string" || typeof termCourseId !== "string" || typeof name !== "string") return [];
    return [{ registrationId, termCourseId, name }];
  });
  return read.length === sent.length ? read : [];
}

/** "Marked by Sara, 3 Jan 2027, 4:05 PM" */
export function markedText({ by, at }: { by: { name: string } | null; at: Date }): string {
  return `Marked by ${by?.name ?? "a staff member"}, ${formatAddis(at)}`;
}

/** How a registration stands at the moment somebody marks it. */
export type MarkStanding = {
  choice: RegistrationChoice;
  result: CourseResult;
  enrolledOnHsuAt: Date | null;
  enrolledOnHsuBy: { name: string } | null;
  termCourseId: string;
  courseNameEn: string;
  termLabel: string;
};

const cancelled = (name: string) => `${name}'s registration was cancelled.`;
const hasResult = (name: string, result: CourseResult) =>
  `${name} already has a result for this course: ${formatCourseResult(result)}.`;

/**
 * Why a student can't be marked as enrolled now, or null. `seen` is the course in a term
 * (`termCourseId`) staff had in front of them: that is the one they enrolled the student in on HSU.
 */
export function whyNotMarked(name: string, now: MarkStanding | null, seen: string): string | null {
  if (!now) return cancelled(name);
  if (now.enrolledOnHsuAt) {
    return `${name} is already marked as enrolled. ${markedText({ by: now.enrolledOnHsuBy, at: now.enrolledOnHsuAt })}.`;
  }
  if (isPastCourse(now.choice)) return `${name}'s course was added to their history by staff, so there is nothing to mark.`;
  if (now.result !== "UNSET") return hasResult(name, now.result);
  if (now.termCourseId !== seen) return `${name}'s registration changed: it is now for ${now.courseNameEn}, ${now.termLabel}.`;
  return null;
}

/** The same for taking the mark away. A finished course keeps it: without the mark it would be in neither list. */
export function whyNotUnmarked(name: string, now: MarkStanding | null): string | null {
  if (!now) return cancelled(name);
  if (!now.enrolledOnHsuAt) return `${name} is already marked as not enrolled.`;
  return now.result === "UNSET" ? null : hasResult(name, now.result);
}

const REASONS_SHOWN = 5;

/** One message for everyone who stood in the way: all are saved, or none. */
export function refusalText(reasons: readonly string[]): string {
  const more = reasons.length - REASONS_SHOWN;
  return [...reasons.slice(0, REASONS_SHOWN), ...(more > 0 ? [`And ${more} more.`] : []), "Nothing was changed."].join(" ");
}
