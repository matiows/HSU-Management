import type { PaymentReviewStatus, PaymentStatus, ScholarshipStatus } from "@prisma/client";
import { formatAddis } from "@/lib/catalog-rules";
import { coveredReceiptText, PAYMENT_STATE_LABELS, paymentState } from "@/lib/payment-rules";
import { lastTold, toldText, type StudentMessageKind } from "@/lib/student-message-rules";

/**
 * Scholarship review (Slice 8): what the pages say about an application, and when what an Admin read
 * isn't true any more. The answers themselves are in `application-answers.ts`, the database part in
 * `scholarships.ts`.
 */

/** In the audit history. `undo-approval.ts` reads it again: never rename. */
export const COVER = "registration.coverByScholarship";

/** Why a course is covered. Stored in the history: never rename one. */
export type CoverWhy = "application";

/** The first line of the entry in the change history. */
export const COVER_WHY_LABELS: Record<CoverWhy, string> = { application: "Scholarship application approved" };

export const APPLICATION_STATUS_LABELS: Record<ScholarshipStatus, string> = {
  PENDING: "To review",
  APPROVED: "Approved",
  DECLINED: "Rejected",
  ARCHIVED: "Archived",
};

/** What a row in "To review" is. */
export const REVIEW_KIND_LABELS = { application: "Application", claim: "Says they have one" } as const;
export type ReviewKind = keyof typeof REVIEW_KIND_LABELS;

export type Decision = {
  status: ScholarshipStatus;
  reviewedBy: { name: string } | null;
  reviewedAt: Date | null;
};

/** "Approved by Sara, 3 Jan 2027, 4:05 PM"; null while the application waits. */
export function decidedText({ status, reviewedBy, reviewedAt }: Decision): string | null {
  if (status === "PENDING") return null;
  const who = `${APPLICATION_STATUS_LABELS[status]} by ${reviewedBy?.name ?? "a staff member"}`;
  return reviewedAt ? `${who}, ${formatAddis(reviewedAt)}` : who;
}

/** For the Admin who decides just after someone else did. */
export function alreadyDecidedText(decision: Decision): string {
  return `Already decided. ${decidedText(decision)}. Nothing was changed.`;
}

/** About the money, on an application that came with a receipt. `paymentStatus`: of the registration. */
export function receiptNote(receipt: PaymentReviewStatus, paymentStatus: PaymentStatus): string {
  if (paymentStatus === "COVERED_BY_SCHOLARSHIP") return coveredReceiptText(receipt);
  return receipt === "DECLINED"
    ? "If you approve this application and money came in, give it back outside the site."
    : "If you approve this application, give the money back outside the site.";
}

// ---------- What the Admin read ----------

/** What the application page showed. The server compares it with how things stand by then. */
export type ApplicationSeen = {
  termCourseId: string;
  /** Of the registration. */
  paymentStatus: PaymentStatus;
  /** The student's last receipt for this registration. */
  receiptId: string | null;
  /** The student has an active scholarship. */
  hasScholarship: boolean;
};

/** Why the page isn't true any more, or null: then nothing is approved and the Admin looks again. */
export function applicationChangedSince(
  seen: ApplicationSeen,
  now: ApplicationSeen & { courseNameEn: string; termLabel: string },
): string | null {
  const changes = [
    ...(now.termCourseId !== seen.termCourseId ? [`It is for ${now.courseNameEn}, ${now.termLabel} now.`] : []),
    ...paymentChanges(seen, now),
    ...(now.hasScholarship && !seen.hasScholarship ? ["The student has a scholarship by now."] : []),
    ...(!now.hasScholarship && seen.hasScholarship ? ["The student has no scholarship any more."] : []),
  ];
  return changes.length > 0 ? `This changed since you opened it. ${changes.join(" ")}` : null;
}

function paymentChanges(seen: ApplicationSeen, now: ApplicationSeen): string[] {
  const sent = now.receiptId !== null && now.receiptId !== seen.receiptId;
  if (!sent && now.paymentStatus === seen.paymentStatus) return [];
  const changes = sent ? [seen.receiptId ? "The student sent another receipt meanwhile." : "The student sent a receipt meanwhile."] : [];
  if (now.paymentStatus === "APPROVED") return [...changes, "Their receipt was approved meanwhile."];
  if (now.paymentStatus === "DECLINED") return [...changes, "Their receipt was declined meanwhile."];
  if (sent) return changes;
  if (now.paymentStatus === "PENDING_REVIEW") return ["Their receipt waits for review again."];
  return [`The payment now says: ${PAYMENT_STATE_LABELS[paymentState(now.paymentStatus)]}.`];
}

// ---------- Telling the student ----------

type Decided = { status: ScholarshipStatus; paymentStatus: PaymentStatus };

/** The message for an application that was decided, as long as that is still how things stand. */
export function applicationMessageKind({ status, paymentStatus }: Decided): StudentMessageKind | null {
  return status === "APPROVED" && paymentStatus === "COVERED_BY_SCHOLARSHIP" ? "scholarshipApproved" : null;
}

/** Whether the student was told of this decision; null when there is nothing to tell. */
export function applicationToldText(
  application: Decided & { reviewedAt: Date | null },
  messages: Parameters<typeof lastTold>[0],
): string | null {
  const kind = applicationMessageKind(application);
  return kind && toldText(lastTold(messages, kind, application.reviewedAt));
}
