import type { GrantStatus, PaymentReviewStatus, PaymentStatus, RegistrationChoice } from "@prisma/client";
import { formatAddis, formatAddisDay } from "@/lib/catalog-rules";
import { courseCardsForTerm, furthestCourse, type CardRegistration } from "@/lib/existing-student-rules";
import type { CatalogCourseRef } from "@/lib/new-student-rules";
import { birr, isPastCourse, paymentState } from "@/lib/payment-rules";
import { fail, ok, type Result } from "@/lib/result";
import { moneyBackText } from "@/lib/scholarship-review-rules";
import { SCHOLARSHIP_CLAIM_LABEL } from "@/lib/student-page-rules";
import { newestTermFirst } from "@/lib/term-rules";

/**
 * Giving a scholarship without an application (Slice 8), and what staff read about the one a student has.
 * Pure: safe in client components. The database part is in `scholarship-giving.ts`.
 */

/** In the audit history, for a scholarship that waits for a course: never rename. One that covers a course is `COVER`. */
export const GIVE_SCHOLARSHIP = "student.giveScholarship";

// ---------- For which courses ----------

type NamedCourse = CatalogCourseRef & { nameEn: string };
type OnFile = {
  catalog: readonly NamedCourse[];
  registrations: readonly (CardRegistration & { choice: RegistrationChoice; paymentStatus: PaymentStatus })[];
};

/** Registered here, and still to be paid: never a past course, which wasn't paid here, and never one that is paid. */
export function canBeCovered({ choice, paymentStatus }: { choice: RegistrationChoice; paymentStatus: PaymentStatus }): boolean {
  const state = paymentState(paymentStatus);
  return !isPastCourse(choice) && state !== "PAID" && state !== "COVERED";
}

/** The one after the furthest course they took, as the Existing form offers it; for a student without courses the first one. */
export function nextCourse<T extends OnFile>({ catalog, registrations }: T): NamedCourse | null {
  const cards = courseCardsForTerm({
    catalog: [...catalog],
    registrations: [...registrations],
    termCourseIds: catalog.map(({ id }) => id),
  });
  const card = cards.find(({ kind }) => kind === "next" || kind === "starter");
  return catalog.find(({ id }) => id === card?.courseId) ?? null;
}

/**
 * What the popup offers, and what the server accepts: every course they are registered for and that still
 * has to be paid, and the next one, which then waits until they register. Somebody who has a scholarship
 * gets no second one: the same one can cover a course they are registered for, and the next course is
 * covered when they register.
 */
export function coursesToGive<T extends OnFile>({ hasScholarship, ...onFile }: T & { hasScholarship: boolean }): {
  registered: T["registrations"][number][];
  next: NamedCourse | null;
} {
  return {
    registered: newestTermFirst(onFile.registrations.filter(canBeCovered)),
    next: hasScholarship ? null : nextCourse(onFile),
  };
}

/** For the Admin, when nothing is offered to a student without a scholarship. */
export function nothingToGiveText({ catalog, registrations }: OnFile): string {
  const furthest = furthestCourse({ catalog: [...catalog], registrations: [...registrations] })?.course;
  const after = furthest ? ` after ${catalog.find(({ id }) => id === furthest.id)!.nameEn}` : "";
  return `Nothing to give a scholarship for: no course they are registered for still has to be paid, and there is no next course${after}.`;
}

// ---------- What is on file ----------

/** Who and when; `by` is null when the site did it itself. */
export type Given = { at: Date; by: string | null };

/** One row per course it covered or waits for, as stored. */
export type GrantRow = {
  id: string;
  status: GrantStatus;
  createdAt: Date;
  carriedFromId: string | null;
  registrationId: string | null;
  course: { id: string; nameEn: string };
  grantedBy: { name: string } | null;
  revokedAt: Date | null;
  revokedBy: { name: string } | null;
  /** Taken back as a mistake: it was never given. */
  undoneAt: Date | null;
};

export type Standing = {
  /** `id`: the newest row, where it stands now; `firstId`: the one it began with. */
  running: { id: string; firstId: string; since: Given; waitsFor: { id: string; nameEn: string } | null } | null;
  /** The last one that ended, when none is running. */
  ended: Given | null;
};

type Row = { id: string; createdAt: Date };
/** The same order as `RUNNING` reads them in. */
export const newestFirst = (a: Row, b: Row) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1);

/**
 * A student has one scholarship or none. It has a row per course, each carried on from the one before, so
 * the newest that wasn't ended says where it stands, and the first one since when they have it. A course
 * that was taken back counts for neither; it only still leads to the first one.
 */
export function scholarshipStanding(grants: readonly GrantRow[]): Standing {
  const [running] = grants.filter(({ status }) => status === "ACTIVE").sort(newestFirst);
  if (!running) {
    const [ended] = grants
      .filter(({ status, undoneAt }) => status === "REVOKED" && !undoneAt)
      .sort((a, b) => (b.revokedAt?.getTime() ?? 0) - (a.revokedAt?.getTime() ?? 0));
    return { running: null, ended: ended ? { at: ended.revokedAt ?? ended.createdAt, by: ended.revokedBy?.name ?? null } : null };
  }
  const byId = new Map(grants.map((grant) => [grant.id, grant]));
  let first = running;
  while (first.carriedFromId && byId.has(first.carriedFromId)) first = byId.get(first.carriedFromId)!;
  return {
    running: {
      id: running.id,
      firstId: first.id,
      since: { at: first.createdAt, by: first.grantedBy?.name ?? null },
      waitsFor: running.registrationId ? null : running.course,
    },
    ended: null,
  };
}

const givenBy = ({ by }: Given) => `given by ${by ?? "the site"}`;
const endedText = ({ at, by }: Given) => `ended ${formatAddisDay(at)}${by ? `, by ${by}` : ""}.`;

/** The first line of the section "Scholarship". */
export function standingText({ running, ended }: Standing): string {
  if (running) return `Has a scholarship since ${formatAddisDay(running.since.at)}, ${givenBy(running.since)}.`;
  return ended ? `No scholarship now. The last one ${endedText(ended)}` : "No scholarship on file.";
}

/** `registered`: for that course, and nothing covers it, e.g. staff moved them there. */
export function waitingText(courseNameEn: string, registered: boolean): string {
  return registered
    ? `It is for ${courseNameEn}. They are registered for that course, but it isn't covered yet.`
    : `Will cover ${courseNameEn} when they register.`;
}

export const coveredText = ({ at, by }: Given): string => `Covered ${formatAddisDay(at)} by ${by ?? "the site"}`;

// ---------- "I already have a scholarship" ----------

/**
 * What the site knows about such a claim: in the claims box and on its course in the history.
 * `detail`: since when and by whom, or when it ended.
 */
export function claimKnown(
  { running, ended }: Standing,
  registration: { choice: RegistrationChoice; paymentStatus: PaymentStatus },
): { label: string; detail: string | null } {
  if (running) {
    const detail = `Since ${formatAddisDay(running.since.at)}, ${givenBy(running.since)}.`;
    const state = paymentState(registration.paymentStatus);
    if (state === "COVERED") return { label: "Has a scholarship that covers this course", detail };
    // With a receipt nothing is covered by itself either.
    const known = state === "TO_REVIEW" || state === "PAID" ? "Has a scholarship and sent a receipt" : "Has a scholarship";
    if (registration.choice === "RETAKE") return { label: `${known}, but this is a repeated course`, detail };
    return { label: known === "Has a scholarship" ? `${known}, but it doesn't cover this course yet` : known, detail };
  }
  return ended ? { label: "Had a scholarship that ended", detail: `It ${endedText(ended)}` } : { label: SCHOLARSHIP_CLAIM_LABEL, detail: null };
}

const NOT_TRUE_FOR_THEM = "The message says that we couldn't find a scholarship. Change that before you send it.";

/** What the popup of "Send payment link" says about `place`, the course and the term. */
export function linkPopupText({ running, ended }: Standing, place: string): string[] {
  if (running) return [`The student has a scholarship, but it doesn't cover ${place}.`, NOT_TRUE_FOR_THEM];
  if (ended) return [`The student's scholarship ended, so it doesn't cover ${place}.`, NOT_TRUE_FOR_THEM];
  return [`No scholarship was found for ${place}.`];
}

/** For the Admin who gives a scholarship for a claim that isn't open any more. null: nobody answered it, the student took it back. */
export function claimAnsweredText(answered: { at: Date; by: string } | null): string {
  return answered ? `This claim was answered meanwhile by ${answered.by}, ${formatAddis(answered.at)}.` : "This claim isn't open any more.";
}

// ---------- The popup ----------

/** Somebody who has a scholarship gets no second one: the same one covers the course. */
export const giveWords = (hasScholarship: boolean) =>
  hasScholarship
    ? { button: "Cover with their scholarship", title: "Cover with their scholarship", confirm: "Cover this course" }
    : { button: "Give scholarship", title: "Give a scholarship", confirm: "Give scholarship" };

/** Once it is given, in the section. `registered`: covered at once, with a message to send. */
export const givenText = (courseNameEn: string, registered: boolean): string =>
  registered
    ? `The scholarship covers ${courseNameEn}. The message for the student is below.`
    : `Scholarship given. It will cover ${courseNameEn} when they register.`;

/** In the popup, in place of everything else, for a course somebody applied for. */
export const APPLICATION_WAITS_NOTE = "An application for this course waits for review. Decide it there: nothing is given here.";

export const GIVE_NOTE_HINT = "For example why. Only Admins and Super Admins can read it.";

export const GIVE_NOTE_MAX = 500;

/** Only for Admins: it stays with the scholarship, never in the history, a message or on a student page. */
export function parseGiveNote(written: string): Result<string> {
  const note = written.trim();
  if (!note) return fail("Write a short note.");
  if (note.length > GIVE_NOTE_MAX) return fail(`Keep the note under ${GIVE_NOTE_MAX} characters.`);
  return ok(note);
}

/** The first thing the popup says when they sent a receipt for the course; null without one. */
export function giveReceiptNote(receipt: PaymentReviewStatus | null, hasScholarship: boolean): string | null {
  if (!receipt) return null;
  const standing = receipt === "DECLINED" ? "Their receipt for this course was declined." : "A receipt for this course waits for review.";
  return `${standing} ${moneyBackText(receipt, hasScholarship ? "you cover the course" : "you give the scholarship")}`;
}

/** What happens then. `amountDue`: null for a course they aren't registered for yet. */
export function whatGivingDoes({ courseNameEn, amountDue }: { courseNameEn: string; amountDue: number | null }, hasScholarship: boolean): string[] {
  if (amountDue === null) {
    return [`Will cover ${courseNameEn} when they register. Nothing changes until then, and there is no message for the student.`];
  }
  return [
    ...(hasScholarship ? ["It is the scholarship they already have, not a second one."] : []),
    `${courseNameEn} is covered at once: the student doesn't have to pay ${birr(amountDue)}.`,
    "You get a message to send to the student.",
  ];
}

// ---------- What the Admin read ----------

/**
 * Why a scholarship can't wait for this course any more, or null. `next`: their next course by now.
 * `registeredIn`: the term they are registered in for this course. What changed about a course they are
 * registered for is `applicationChangedSince`.
 */
export function nextChangedSince(
  seen: { id: string; nameEn: string },
  { next, registeredIn }: { next: { id: string; nameEn: string } | null; registeredIn: string | null },
): string | null {
  if (!registeredIn && next?.id === seen.id) return null;
  const what = registeredIn
    ? `The student registered for ${seen.nameEn}, ${registeredIn} meanwhile.`
    : next
      ? `Their next course is ${next.nameEn} now.`
      : "There is no next course for them any more.";
  return `This changed since you opened it. ${what}`;
}

/** For the Admin who covers a course just after somebody else did. */
export const alreadyCoveredText = (given: Given): string =>
  `A scholarship covers this course by now: ${givenBy(given)}, ${formatAddis(given.at)}. Nothing was changed.`;
