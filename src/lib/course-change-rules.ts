import type { CourseResult, PaymentStatus, RegistrationChoice } from "@prisma/client";
import { coverChanges, placeAndMarkChanges } from "@/lib/cancel-rules";
import { formatDay } from "@/lib/catalog-rules";
import { courseCardsForTerm, furthestCourse, type CardRegistration } from "@/lib/existing-student-rules";
import { feeSnapshot, type CatalogCourseRef } from "@/lib/new-student-rules";
import { birr, isPastCourse, paymentState } from "@/lib/payment-rules";
import { formatCourseResult } from "@/lib/student-directory-rules";
import { hasEnded, hasStarted, soonestFirst, type SavedTerm } from "@/lib/term-rules";

/**
 * Staff change the course or term of a registration (Slice 7): what can be picked, what goes with it,
 * and what the popup says. Pure: safe in client components. The database part is in `course-change.ts`.
 */

/** In the audit history, with from and to. `cancelled-registrations.ts` and `receipt-warnings.ts` read it again: never rename. */
export const COURSE_CHANGE = "registration.changeCourse";

const NOT_CHANGEABLE = "so the course and term can't be changed.";

/**
 * Why a registration can't be changed, or null. Past courses came through no form (staff delete them
 * and add them again); a result or late work belongs to the course as it is.
 */
export function whyNotChanged(registration: {
  choice: RegistrationChoice;
  result: CourseResult;
  lateSubmissions: number;
}): string | null {
  const { choice, result, lateSubmissions } = registration;
  if (isPastCourse(choice)) return "This is a past course from the student's history, not a registration.";
  if (result !== "UNSET") return `This course already has a result: ${formatCourseResult(result)}, ${NOT_CHANGEABLE}`;
  if (lateSubmissions > 0) return `The student already sent late work for this course, ${NOT_CHANGEABLE}`;
  return null;
}

// ---------- What can be picked ----------

type Course = CatalogCourseRef & { nameEn: string };
type TermCourse = { id: string; course: Course };
type Term = SavedTerm & { id: string; fee: number };

/** What decides whether a course in a term can be picked. */
export type PickFacts = {
  /** What the registration is for now. */
  currentTermCourseId: string;
  /** The student's other registrations, past courses included. */
  others: readonly { termId: string; courseId: string; result: CourseResult }[];
  now: Date;
};

/** Why a registration can't be changed into this course of this term, or null. Registration being closed is no reason. */
export function whyNotInto({ term, termCourse }: { term: Term; termCourse: TermCourse }, { currentTermCourseId, others, now }: PickFacts): string | null {
  const { id, course } = termCourse;
  if (hasEnded(term, now)) return `${term.label} is over.`;
  if (!course.active) return `${course.nameEn} is retired.`;
  if (id === currentTermCourseId) return `The registration is already for ${course.nameEn}, ${term.label}.`;
  if (others.some((other) => other.termId === term.id)) return `The student already has a course in ${term.label}.`;
  if (others.some((other) => other.courseId === course.id && other.result === "PASSED")) return `The student already passed ${course.nameEn}.`;
  return null;
}

export type OfferedCourse = { termCourseId: string; courseId: string; nameEn: string };
export type OfferedTerm = { id: string; label: string; note: string; fee: number; courses: OfferedCourse[] };

/**
 * What the popup offers: exactly what the server accepts. Only courses that a term already has: adding
 * one to a term is for Admins, and can open its registration.
 */
export function offeredTerms({ terms, ...facts }: PickFacts & { terms: readonly (Term & { termCourses: TermCourse[] })[] }): OfferedTerm[] {
  return soonestFirst(terms).flatMap((term) => {
    const courses = term.termCourses
      .filter((termCourse) => whyNotInto({ term, termCourse }, facts) === null)
      .sort((a, b) => a.course.sequence - b.course.sequence)
      .map(({ id, course }) => ({ termCourseId: id, courseId: course.id, nameEn: course.nameEn }));
    if (courses.length === 0) return [];
    const when = hasStarted(term, facts.now) ? "Running now" : `Starts ${formatDay(term.startsOn)}`;
    return [{ id: term.id, label: term.label, note: `${when} · Fee ${birr(term.fee)}`, fee: term.fee, courses }];
  });
}

// ---------- What goes with it ----------

/**
 * The choice on record, which the result flags go by. Only another term: it stays, or a result that
 * came in since would no longer wait for staff. Another course: worked out as if this registration
 * didn't exist yet, which is what the Existing form would write for that course. Staff can also pick a
 * course that form wouldn't offer: one taken before is a retake, and any other follows the furthest
 * course, like the next one does.
 */
export function choiceAfterChange(
  others: { catalog: CatalogCourseRef[]; registrations: CardRegistration[] },
  from: { courseId: string; choice: RegistrationChoice },
  courseId: string,
): RegistrationChoice {
  if (courseId === from.courseId) return from.choice;
  const [card] = courseCardsForTerm({ ...others, termCourseIds: [courseId] });
  if (card) return card.choice;
  if (others.registrations.some((registration) => registration.courseId === courseId)) return "RETAKE";
  return furthestCourse(others)?.result === "FAILED" ? "CONTINUE_AFTER_FAIL" : "NEXT_COURSE";
}

/** Paid, or covered by a scholarship: the amount stays as it is (what was paid, or nothing), whatever the new term costs. */
export function isSettled(paymentStatus: PaymentStatus): boolean {
  const state = paymentState(paymentStatus);
  return state === "PAID" || state === "COVERED";
}

/** Another term: whoever hasn't paid owes that term's fee. In the same term nothing changes, as when a student edits. */
export function feesAfterChange(
  registration: { termId: string; paymentStatus: PaymentStatus; feeAmount: number; amountDue: number },
  term: { id: string; fee: number },
): { feeAmount: number; amountDue: number } {
  const { termId, paymentStatus, feeAmount, amountDue } = registration;
  return term.id === termId || isSettled(paymentStatus) ? { feeAmount, amountDue } : feeSnapshot(term.fee);
}

// ---------- The popup ----------

/** What the popup's sentences were built from. The server compares it with how the registration stands by then. */
export type ChangeSeen = {
  termCourseId: string;
  enrolled: boolean;
  paid: boolean;
  /** By a scholarship. */
  covered: boolean;
  amountDue: number;
};

type AmountSeen = Pick<ChangeSeen, "amountDue" | "paid" | "covered">;

/** When `enrolled`: the site can't do that for them. */
export function enrolledWarning(courseNameEn: string, termLabel: string): string {
  return `This student is enrolled on HSU for ${courseNameEn}, ${termLabel}. Take them out of it there too. The tick is removed here, so they are in “Not enrolled” again.`;
}

/** What will be due in another term, as `feesAfterChange` works it out. */
export function amountAfterChange({ termId, seen }: { termId: string; seen: AmountSeen }, term: { id: string; fee: number }): number {
  return seen.paid || seen.covered || term.id === termId ? seen.amountDue : feeSnapshot(term.fee).amountDue;
}

/** The amount due after the change, as the popup says it. */
export function amountText({ amountDue, paid, covered }: AmountSeen, next: number): string {
  if (covered) return "It stays covered by the scholarship. Nothing is due.";
  if (paid) return `It stays paid. The amount stays ${birr(next)}.`;
  return next === amountDue
    ? `The amount due stays ${birr(next)}.`
    : `The amount due changes from ${amountDue.toLocaleString("en-US")} to ${birr(next)}.`;
}

/** Why what was confirmed isn't true any more, or null: then nothing is changed and staff look again. */
export function changedSince(seen: ChangeSeen, now: ChangeSeen & { courseNameEn: string; termLabel: string }): string | null {
  const changes = [
    ...placeAndMarkChanges(seen, now),
    ...coverChanges(seen, now),
    // A scholarship that came meanwhile says it all: that nothing is due, and that it is no payment.
    ...(!now.covered ? amountChanges(seen, now) : []),
  ];
  return changes.length > 0 ? `This registration changed. ${changes.join(" ")}` : null;
}

function amountChanges(seen: ChangeSeen, now: ChangeSeen): string[] {
  return [
    ...(now.paid && !seen.paid ? ["The payment was approved meanwhile."] : []),
    ...(!now.paid && seen.paid ? ["The payment isn't approved any more."] : []),
    ...(now.amountDue !== seen.amountDue ? [`The amount due is ${birr(now.amountDue)} now.`] : []),
  ];
}
