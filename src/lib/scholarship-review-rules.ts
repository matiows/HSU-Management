import type { PaymentReviewStatus, PaymentStatus, ScholarshipStatus } from "@prisma/client";
import { formatAddis } from "@/lib/catalog-rules";
import { birr, coveredReceiptText, PAYMENT_STATE_LABELS, paymentState, type PaymentState } from "@/lib/payment-rules";
import { lastTold, NOT_TOLD, SCHOLARSHIP_DECLINED, toldText, type StudentMessageKind, type Told } from "@/lib/student-message-rules";

/**
 * Scholarship review (Slice 8): what the pages say about an application, and when what an Admin read
 * isn't true any more. The answers themselves are in `application-answers.ts`, the database part in
 * `scholarships.ts`.
 */

/** In the audit history. `undo-approval.ts` reads it again: never rename. */
export const COVER = "registration.coverByScholarship";
/** In the audit history too: never rename. `not-paid.ts` reads the first one again. */
export const DECLINE_APPLICATION = "registration.declineApplication";
export const APPLICATION_BACK = "registration.applicationBackToReview";

/** Why a course is covered. Stored in the history: never rename one. `ticked`: by the site itself. */
export type CoverWhy = "application" | "direct" | "claim" | "ticked";

/** The first line of the entry in the change history. */
export const COVER_WHY_LABELS: Record<CoverWhy, string> = {
  application: "Scholarship application approved",
  direct: "Given by an Admin, without an application",
  claim: "Given for “I already have a scholarship”",
  ticked: "The student ticked “I already have a scholarship”, and has one",
};

export const APPLICATION_STATUS_LABELS: Record<ScholarshipStatus, string> = {
  PENDING: "To review",
  APPROVED: "Approved",
  DECLINED: "Declined",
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

/**
 * About the money, on an application that came with a receipt; null when it was declined, where
 * `afterDeclineText` says it. `paymentStatus`: of the registration.
 */
export function receiptNote(receipt: PaymentReviewStatus, paymentStatus: PaymentStatus, application: ScholarshipStatus): string | null {
  if (paymentStatus === "COVERED_BY_SCHOLARSHIP") return coveredReceiptText(receipt);
  if (application === "DECLINED") return null;
  return moneyBackText(receipt, "you approve this application");
}

/** What covering a course means for the money of a receipt. `doing`: e.g. "you approve this application". */
export function moneyBackText(receipt: PaymentReviewStatus, doing: string): string {
  return receipt === "DECLINED"
    ? `If ${doing} and money came in, give it back outside the site.`
    : `If ${doing}, give the money back outside the site.`;
}

// ---------- Declining ----------

/**
 * What follows when an application is declined: the student is asked to `pay`; the receipt they sent goes
 * to `review` as the payment; or it is `paid` already and nobody is asked for anything.
 */
export type AfterDecline = "pay" | "review" | "paid";

const AFTER_DECLINE: Record<PaymentState, AfterDecline | null> = {
  WAITING_FOR_SCHOLARSHIP: "pay",
  NOT_PAID: "pay",
  DECLINED: "pay",
  TO_REVIEW: "review",
  PAID: "paid",
  COVERED: null,
};

/** By how the payment stands. null: a scholarship covers the course, so there is nothing to decline. The server, the popup, the page and the messages all go by this. */
export function afterDecline(paymentStatus: PaymentStatus): AfterDecline | null {
  return AFTER_DECLINE[paymentState(paymentStatus)];
}

type Payment = { paymentStatus: PaymentStatus; amountDue: number };

const ALREADY_PAID = "Already paid: nothing to ask for.";

/** What the popup says will happen; null when it can't be declined. */
export function declinePopupText({ paymentStatus, amountDue }: Payment): string | null {
  switch (afterDecline(paymentStatus)) {
    case "pay":
      return paymentStatus === "DECLINED"
        ? `Their receipt was declined, so the student is asked to pay ${birr(amountDue)}. They stay in “Not paid” in Payment review.`
        : `The student is asked to pay ${birr(amountDue)}. Until they send a receipt, they are in “Not paid” in Payment review.`;
    case "review":
      return "The receipt they sent is reviewed as the payment. The student isn't asked to pay again.";
    case "paid":
      return ALREADY_PAID;
    default:
      return null;
  }
}

/** On the page of an application that was declined: how it stands with the payment by now. null for any other. */
export function afterDeclineText({ status, paymentStatus, amountDue }: Payment & { status: ScholarshipStatus }): string | null {
  switch (status === "DECLINED" ? afterDecline(paymentStatus) : null) {
    case "pay":
      return `The student still has to pay ${birr(amountDue)}. They are in “Not paid” in Payment review.`;
    case "review":
      return "Their receipt is reviewed as the payment.";
    case "paid":
      return ALREADY_PAID;
    default:
      return null;
  }
}

/** "Back to review" for a decline made by mistake: at any time, but not once a scholarship covers the course. */
export function applicationCanGoBack({ status, paymentStatus }: Decided): boolean {
  return status === "DECLINED" && paymentState(paymentStatus) !== "COVERED";
}

/** For the Admin who puts it back just after someone else did. `null`: nobody knows who, it simply waits. */
export function alreadyPutBackText(last: { by: string; at: Date } | null): string {
  return last
    ? `This application was already put back to review by ${last.by}, ${formatAddis(last.at)}. Nothing was changed.`
    : "This application waits for review. Nothing was changed.";
}

/** The page showed an earlier decline, which was taken back since. */
export function decidedAgainText(decision: Decision): string {
  return `This application was decided again since you opened it. ${decidedText(decision)}. Nothing was changed.`;
}

// ---------- What the Admin read ----------

/** What the application page showed. The server compares it with how things stand by then. */
export type ApplicationSeen = {
  termCourseId: string;
  /** Of the registration. */
  paymentStatus: PaymentStatus;
  amountDue: number;
  /** The student's last receipt for this registration. */
  receiptId: string | null;
  /** The student has an active scholarship. */
  hasScholarship: boolean;
};

/** What the page said, as the browser sends it back: it is only compared. */
export const seenFromBrowser = (seen: ApplicationSeen): ApplicationSeen => ({
  termCourseId: String(seen.termCourseId),
  paymentStatus: String(seen.paymentStatus) as PaymentStatus,
  amountDue: Number(seen.amountDue),
  receiptId: seen.receiptId === null ? null : String(seen.receiptId),
  hasScholarship: seen.hasScholarship === true,
});

/** Why the page isn't true any more, or null: then nothing is decided and the Admin looks again. */
export function applicationChangedSince(
  seen: ApplicationSeen,
  now: ApplicationSeen & { courseNameEn: string; termLabel: string },
): string | null {
  const changes = [
    ...(now.termCourseId !== seen.termCourseId ? [`It is for ${now.courseNameEn}, ${now.termLabel} now.`] : []),
    ...amountChanges(seen, now),
    ...paymentChanges(seen, now),
    ...(now.hasScholarship && !seen.hasScholarship ? ["The student has a scholarship by now."] : []),
    ...(!now.hasScholarship && seen.hasScholarship ? ["The student has no scholarship any more."] : []),
  ];
  return changes.length > 0 ? `This changed since you opened it. ${changes.join(" ")}` : null;
}

/** Another term has its own fee, and a scholarship leaves nothing due: then those already say it. */
function amountChanges(seen: ApplicationSeen, now: ApplicationSeen): string[] {
  if (now.amountDue === seen.amountDue || now.termCourseId !== seen.termCourseId || paymentState(now.paymentStatus) === "COVERED") return [];
  return [`The amount due is ${birr(now.amountDue)} now.`];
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

/** The message for an application that was decided, by how things stand now, not by how they stood at the decision. */
export function applicationMessageKind({ status, paymentStatus }: Decided): StudentMessageKind | null {
  if (status === "APPROVED") return paymentStatus === "COVERED_BY_SCHOLARSHIP" ? "scholarshipApproved" : null;
  const after = status === "DECLINED" && afterDecline(paymentStatus);
  if (!after) return null;
  return after === "pay" ? "scholarshipDeclined" : "scholarshipDeclinedWithReceipt";
}

type DecidedAt = Decided & { reviewedAt: Date | null };
type Messages = Parameters<typeof lastTold>[0];

/** Whether they know of this decision; not of an earlier one that was taken back. */
const toldOfDecision = ({ status, reviewedAt }: DecidedAt, messages: Messages): Told | null =>
  lastTold(messages, status === "DECLINED" ? SCHOLARSHIP_DECLINED : "scholarshipApproved", reviewedAt);

/**
 * The message that is ready, and when it was last sent. null when there is nothing (left) to tell: also
 * once they know that it was declined and the payment went on since, which has messages of its own.
 */
export function toTell(application: DecidedAt, messages: Messages): { kind: StudentMessageKind; told: Told | null } | null {
  const kind = applicationMessageKind(application);
  if (!kind) return null;
  const told = lastTold(messages, kind, application.reviewedAt);
  return told || !toldOfDecision(application, messages) ? { kind, told } : null;
}

/** Whether the student was told of this decision; null when nobody did and there is nothing to tell (any more). */
export function applicationToldText(application: DecidedAt, messages: Messages): string | null {
  if (application.status === "PENDING") return null;
  const told = toldOfDecision(application, messages);
  if (told) return toldText(told);
  return applicationMessageKind(application) && NOT_TOLD;
}
