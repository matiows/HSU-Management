import type { GrantStatus, PaymentStatus, StudentStatus } from "@prisma/client";
import { formatAddis } from "@/lib/catalog-rules";
import { birr, paymentState } from "@/lib/payment-rules";
import { newestFirst, type Given } from "@/lib/scholarship-give-rules";
import { statusAfterUndoText, type StatusAfterUndo } from "@/lib/undo-rules";

/**
 * Ending a scholarship, and undoing one that was given by mistake (Slice 8 ticket 05): what an undo takes
 * back, what the popups say, and when that isn't true any more. Pure: safe in client components. The
 * database part is in `scholarship-undo.ts`.
 */

/** In the audit history: never rename. */
export const UNDO_SCHOLARSHIP = "registration.undoScholarship";
export const END_SCHOLARSHIP = "student.endScholarship";

// ---------- What an undo takes back ----------

/** One row per course the scholarship covered or waits for. */
export type ChainGrant = {
  id: string;
  status: GrantStatus;
  createdAt: Date;
  /** What it covers; null while it waits for its course. */
  registrationId: string | null;
  carriedFromId: string | null;
  undoneAt: Date | null;
};

/**
 * What becomes of the scholarship itself. `goes`: it began with this course, so it never was. `stays`,
 * `ended`: it was carried on to this course, and only the course is taken back.
 */
export type ScholarshipFate = "goes" | "stays" | "ended";

/** `rows`: what is undone, the course itself first. `later`: courses it went on to, which have to be undone first, the last one first. */
export type TakesBack<T> = { rows: T[]; scholarship: ScholarshipFate } | { later: T[] };

/** `id`: the row that covers the course. `grants`: all of the student's, ended and undone ones too. */
export function whatUndoTakesBack<T extends ChainGrant>(grants: readonly T[], id: string): TakesBack<T> {
  const row = grants.find((grant) => grant.id === id)!;
  const after = carriedOnFrom(grants, row).filter(({ undoneAt }) => !undoneAt);
  const later = after.filter(({ registrationId }) => registrationId !== null);
  if (later.length > 0) return { later: [...later].sort(newestFirst) };
  if (row.carriedFromId !== null) return { rows: [row], scholarship: row.status === "ACTIVE" ? "stays" : "ended" };
  // Everything that came from it and only waits for a course goes along, or they would keep a scholarship that came from a mistake.
  return { rows: [row, ...after], scholarship: "goes" };
}

/** Every row that was carried on from this one, however far. */
function carriedOnFrom<T extends ChainGrant>(grants: readonly T[], row: T): T[] {
  const found = new Set([row]);
  for (const from of found) for (const grant of grants) if (grant.carriedFromId === from.id) found.add(grant);
  found.delete(row);
  return [...found];
}

type Place = { courseNameEn: string; termLabel: string };
const placeText = ({ courseNameEn, termLabel }: Place) => `${courseNameEn} · ${termLabel}`;

/** In the popup, in place of everything else. `later`: as `whatUndoTakesBack` orders them. */
export function undoRefusedText(later: readonly Place[]): string {
  if (later.length === 1) return `The scholarship went on to ${placeText(later[0])}. Undo that course first.`;
  return `The scholarship went on to later courses. Undo those first: ${later.map(placeText).join(", then ")}.`;
}

// ---------- What the popup of "Undo" says ----------

/** How everything stands after the undo. */
export type UndoFacts = {
  scholarship: ScholarshipFate;
  /** An approved application goes back to review. */
  application: boolean;
  /** "I already have a scholarship" waits for an answer again. */
  claim: boolean;
  /** Of the registration. */
  paymentStatus: PaymentStatus;
  /** They have a payment link: only then are they in "Not paid" without a receipt. */
  askedToPay: boolean;
  /** Not a repeat, and not finished: while the scholarship runs, the site covers it when the student ticks again. */
  canCoverAgain: boolean;
  amountDue: number;
  status: StatusAfterUndo;
};

const FATE_TEXT: Record<ScholarshipFate, string> = {
  goes: "The scholarship goes too, as if it was never given.",
  stays: "Only this course is taken back. The scholarship itself stays until an Admin ends it.",
  ended: "Only this course is taken back. The scholarship itself has ended already.",
};

const CAN_COVER_AGAIN =
  "The site can cover this course again when the student registers again or changes their registration. To prevent that, end the scholarship too.";

/** While it was covered, staff were told to give the money of a receipt back (`moneyBackText`): then it doesn't count any more. */
function paymentAfterUndo({ paymentStatus, askedToPay }: UndoFacts): string | null {
  switch (paymentState(paymentStatus)) {
    case "TO_REVIEW":
      return "The receipt waits for review again, in Payment review. If the money was given back already, decline it there.";
    case "PAID":
      return "The course is paid again: the receipt was approved. If the money was given back already, undo that approval too.";
    case "DECLINED":
      return "The student is in “Not paid” in Payment review again.";
    case "NOT_PAID":
      return askedToPay ? "The student is in “Not paid” in Payment review again." : "The course isn't paid.";
    default:
      return null; // it waits for the application or the claim, which say so themselves
  }
}

export function whatUndoDoes(facts: UndoFacts): string[] {
  return [
    FATE_TEXT[facts.scholarship],
    facts.scholarship === "stays" && facts.canCoverAgain && CAN_COVER_AGAIN,
    facts.application && "The application is in “To review” again.",
    facts.claim && "“I already have a scholarship” waits for an answer again.",
    paymentAfterUndo(facts),
    paymentState(facts.paymentStatus) !== "PAID" && `The amount due is ${birr(facts.amountDue)} again.`,
    statusAfterUndoText(facts.status, "cover"),
  ].filter((sentence): sentence is string => Boolean(sentence));
}

/** Once it is done, on the page. */
export const undoneText = (courseNameEn: string): string => `Undone. The scholarship doesn't cover ${courseNameEn} any more.`;

// ---------- What the popup of "Undo" said is what happens ----------

/** Goes back to the server with the undo: only what the Admin read is done. */
export type CoverUndoSeen = {
  /**
   * Which scholarship it was about: the course may have been taken back and covered again since. What the
   * payment, the application and the claim go back to never changes for the same one.
   */
  grantId: string;
  termCourseId: string;
  scholarship: ScholarshipFate;
  amountDue: number;
  /** The student's status. */
  from: StudentStatus;
  to: StudentStatus;
  /** When the student was last told that a scholarship covers the course. */
  toldAt: string | null;
};

/** What the popup said, as the browser sends it back: it is only compared. */
export const undoSeenFromBrowser = (seen: CoverUndoSeen): CoverUndoSeen => ({
  grantId: String(seen.grantId),
  termCourseId: String(seen.termCourseId),
  scholarship: String(seen.scholarship) as ScholarshipFate,
  amountDue: Number(seen.amountDue),
  from: String(seen.from) as StudentStatus,
  to: String(seen.to) as StudentStatus,
  toldAt: seen.toldAt === null ? null : String(seen.toldAt),
});

const NOTHING_UNDONE = "Nothing was undone. Check it again.";

/** Why the popup isn't true any more, or null. For the same scholarship on the same registration. */
export function undoChangedSince(
  seen: CoverUndoSeen,
  now: Omit<CoverUndoSeen, "grantId" | "from" | "to"> & Place & { status: StatusAfterUndo; toldBy: string | null },
): string | null {
  const changes = [
    now.termCourseId !== seen.termCourseId && `It is for ${now.courseNameEn}, ${now.termLabel} now.`,
    now.amountDue !== seen.amountDue && `The amount due would be ${birr(now.amountDue)} now.`,
    now.scholarship !== seen.scholarship && FATE_CHANGED[now.scholarship],
    (now.status.from !== seen.from || now.status.to !== seen.to) && statusAfterUndoText(now.status, "cover"),
    now.toldAt !== null && now.toldAt !== seen.toldAt && `The student was told meanwhile, by ${now.toldBy}, that a scholarship covers this course.`,
  ].filter(Boolean);
  return changes.length > 0 ? `This changed since you opened it. ${changes.join(" ")} ${NOTHING_UNDONE}` : null;
}

const FATE_CHANGED: Record<ScholarshipFate, string> = {
  goes: FATE_TEXT.goes,
  stays: "The scholarship itself runs again.",
  ended: "The scholarship itself ended meanwhile.",
};

/** The later courses came since the popup was opened. */
export const wentOnSinceText = (later: readonly Place[]): string => `This changed since you opened it. ${undoRefusedText(later)} Nothing was undone.`;

/** Somebody undid it, and it was covered again: that is another scholarship than the popup was about. */
export const coveredAgainText = ({ at, by }: Given): string =>
  `The course was covered again since you opened this: given by ${by ?? "the site"}, ${formatAddis(at)}. ${NOTHING_UNDONE}`;

/** For the Admin who undoes it just after someone else did. null: nobody undid it, e.g. the student sent a receipt. */
export const alreadyUndoneText = (undone: { by: string; at: Date } | null): string =>
  undone
    ? `This was already undone by ${undone.by}, ${formatAddis(undone.at)}. Nothing was changed.`
    : "No scholarship covers this course any more. Nothing was changed.";

// ---------- Ending ----------

/** The popup of "End scholarship"; the first sentence is the owner's. `waitsFor`: the course it waits for. */
export const endPopupText = (waitsFor: string | null): string[] => [
  "Courses already covered stay covered. Later courses are not.",
  ...(waitsFor ? [`It waits for ${waitsFor} now. That course won't be covered.`] : []),
];

export const ENDED_TEXT = "Scholarship ended. Courses already covered stay covered.";

/** The popup was about an earlier one, which ended or was undone since. */
export const ANOTHER_SCHOLARSHIP =
  "This changed since you opened it. The student has another scholarship by now. Nothing was ended. Check it again.";

/** For the Admin who ends it just after someone else ended or undid it. */
export function alreadyEndedText(last: { by: string; at: Date; undone: boolean } | null): string {
  if (!last) return "The student has no scholarship any more. Nothing was changed.";
  return `This scholarship was ${last.undone ? "undone" : "already ended"} by ${last.by}, ${formatAddis(last.at)}. Nothing was changed.`;
}

// ---------- The change history ----------

/** What became of the scholarship itself, in the entry of an undo. */
export const FATE_IN_HISTORY: Record<ScholarshipFate, string> = {
  goes: "The scholarship itself was taken back too",
  stays: "Only this course; the scholarship itself stayed",
  ended: "Only this course; the scholarship itself had ended",
};
