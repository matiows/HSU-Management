import type { StudentStatus } from "@prisma/client";
import { statusOncePaid } from "@/lib/payment-rules";
import { formatStudentStatus } from "@/lib/student-directory-rules";

/**
 * Undoing an approval (Slice 7) or a course that a scholarship covered (Slice 8): what happens to the
 * student's status, and how the popup says it. Pure: safe in client components. The database parts are in
 * `undo-approval.ts` and `scholarship-undo.ts`.
 */

/** What is undone, and made the student Active: the approval of a receipt, or a scholarship that covered a course. */
export type Undone = "approval" | "cover";

export type StatusFacts = {
  /** The student's status as it is now. */
  now: StudentStatus;
  /** What it was just before the approval; null when nobody can say. */
  before: StudentStatus | null;
  /** Staff set the status after the approval, also when they have set it back since. */
  setSince: boolean;
  /** Another payment of this student was approved after this one, and still is. */
  paidSince: boolean;
  /** A scholarship covered another course of this student after the approval, and still does. */
  coveredSince: boolean;
};

/** `why` it stays; null when it goes back. */
export type StatusAfterUndo = {
  from: StudentStatus;
  to: StudentStatus;
  why: "SET_SINCE" | "PAID_SINCE" | "COVERED_SINCE" | "SAME" | "UNKNOWN" | null;
};

/** The status goes back to what it was before the approval, but never over something that came later. */
export function statusAfterUndo({ now, before, setSince, paidSince, coveredSince }: StatusFacts): StatusAfterUndo {
  const stays = (why: StatusAfterUndo["why"]): StatusAfterUndo => ({ from: now, to: now, why });
  if (before === null) return stays("UNKNOWN");
  // The status alone doesn't tell: Active, Not active and Active again looks as if nothing happened.
  if (setSince || now !== statusOncePaid(before)) return stays("SET_SINCE");
  if (before === now) return stays("SAME");
  if (paidSince) return stays("PAID_SINCE");
  if (coveredSince) return stays("COVERED_SINCE");
  return { from: now, to: before, why: null };
}

const WHY_IT_STAYS: Record<Undone, Record<NonNullable<StatusAfterUndo["why"]>, string>> = {
  approval: {
    SET_SINCE: "because someone changed it after the approval",
    PAID_SINCE: "because another payment of theirs was approved after this one",
    COVERED_SINCE: "because a scholarship covered another course of theirs after the approval",
    SAME: "as it was before the approval",
    UNKNOWN: "because the site doesn't know what it was before the approval",
  },
  cover: {
    SET_SINCE: "because someone changed it after this course was covered",
    PAID_SINCE: "because a payment of theirs was approved after this course was covered",
    COVERED_SINCE: "because a scholarship covered another course of theirs after this one",
    SAME: "as it was before this course was covered",
    UNKNOWN: "because the site doesn't know what it was before this course was covered",
  },
};

export function statusAfterUndoText({ from, to, why }: StatusAfterUndo, undone: Undone = "approval"): string {
  if (why) return `The student's status stays ${formatStudentStatus(from)}, ${WHY_IT_STAYS[undone][why]}.`;
  return `The student's status goes back from ${formatStudentStatus(from)} to ${formatStudentStatus(to)}.`;
}

/** What the popup said when the person pressed the button. */
export type UndoSeen = Pick<StatusAfterUndo, "from" | "to"> & {
  /** Which approval it was about: the same receipt may have been undone and approved again since. */
  approvedAt: string | null;
};

/** Why what was confirmed isn't what would happen now, or null. Then nothing is undone and staff look again. */
export function notAsConfirmed(seen: Pick<UndoSeen, "from" | "to">, now: StatusAfterUndo): string | null {
  if (seen.from === now.from && seen.to === now.to) return null;
  return `This changed since you opened it. ${statusAfterUndoText(now)} Nothing was undone. Check it again.`;
}
