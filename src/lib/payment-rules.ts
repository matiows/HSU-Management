import type { FlagType, PaymentReviewStatus, PaymentStatus, RegistrationChoice, ScholarshipStatus, StudentStatus } from "@prisma/client";
import { formatAddis } from "@/lib/catalog-rules";

/**
 * Where a payment stands, and the words for it (Slice 7). Pure: safe in client components.
 * `Registration.paymentStatus` decides, never whether a receipt was uploaded.
 */

export type PaymentState = "PAID" | "COVERED" | "TO_REVIEW" | "DECLINED" | "NOT_PAID" | "WAITING_FOR_SCHOLARSHIP";

const STATE_OF: Record<PaymentStatus, PaymentState> = {
  APPROVED: "PAID",
  COVERED_BY_SCHOLARSHIP: "COVERED",
  PENDING_REVIEW: "TO_REVIEW",
  DECLINED: "DECLINED",
  NOT_SUBMITTED: "NOT_PAID",
  AWAITING_SCHOLARSHIP: "WAITING_FOR_SCHOLARSHIP",
};

export const PAYMENT_STATE_LABELS: Record<PaymentState, string> = {
  PAID: "Paid",
  COVERED: "Covered by scholarship",
  TO_REVIEW: "Receipt to review",
  DECLINED: "Receipt declined",
  NOT_PAID: "Not paid",
  WAITING_FOR_SCHOLARSHIP: "Waiting for scholarship",
};

/** An amount in a sentence for staff, e.g. "1,600 birr". */
export const birr = (amount: number): string => `${amount.toLocaleString("en-US")} birr`;

/** For whoever reviews a receipt, takes a review back, or answers a claim, once a scholarship covers its registration. */
export const COVERED_BY_NOW = "A scholarship covers this course now. Nothing was changed.";

export function paymentState(status: PaymentStatus): PaymentState {
  return STATE_OF[status];
}

/** Past courses added by staff or imported; every other registration was made through a student form. */
export const PAST_COURSE: readonly RegistrationChoice[] = ["STAFF_SELECTED", "IMPORTED_HISTORY"];

/** Past courses were never paid through this site, whatever their status says. */
export function isPastCourse(choice: RegistrationChoice): boolean {
  return PAST_COURSE.includes(choice);
}

/** What `tookCourse` goes by. */
export type CourseStanding = { choice: RegistrationChoice; paymentStatus: PaymentStatus; enrolledOnHsuAt: Date | null };

/**
 * Whether the student took the course, so HSU has a result for them (owner, 2 Jan 2027): paid, covered by a
 * scholarship, ticked as enrolled on HSU (also when not paid), or added to the term by staff. A receipt or a
 * scholarship application that only waits, or was declined, doesn't make it so.
 */
export function tookCourse({ choice, paymentStatus, enrolledOnHsuAt }: CourseStanding): boolean {
  return isPastCourse(choice) || enrolledOnHsuAt !== null || paymentStatus === "APPROVED" || paymentStatus === "COVERED_BY_SCHOLARSHIP";
}

/** The payment state shown on a course of the student page; null for past courses. */
export function historyPaymentState(registration: {
  choice: RegistrationChoice;
  paymentStatus: PaymentStatus;
}): PaymentState | null {
  return isPastCourse(registration.choice) ? null : paymentState(registration.paymentStatus);
}

// ---------- What a student page goes by ----------

/**
 * A student page never gives away that a scholarship exists (owner), so a covered registration reads as
 * it did just before. For what a student *sees* only: what they can still *do* (edit, send a receipt)
 * goes by the registration's own `paymentStatus`.
 */
export function statusForStudent(registration: {
  paymentStatus: PaymentStatus;
  grant: { paymentStatusBefore: PaymentStatus | null } | null;
}): PaymentStatus {
  const { paymentStatus, grant } = registration;
  return paymentStatus === "COVERED_BY_SCHOLARSHIP" ? (grant?.paymentStatusBefore ?? paymentStatus) : paymentStatus;
}

/**
 * The same for "I already have a scholarship": the scholarship that covers the course also answered that
 * claim (`coverRegistration` gives both the same time), and the student must not notice. One that somebody
 * answered before stays answered.
 */
export function claimOpenForStudent({
  paymentStatus,
  grant,
  flags,
}: {
  paymentStatus: PaymentStatus;
  grant: { createdAt: Date } | null;
  flags: readonly { type: FlagType; resolved: boolean; resolvedAt: Date | null }[];
}): boolean {
  const coveredAt = paymentStatus === "COVERED_BY_SCHOLARSHIP" ? grant?.createdAt : undefined;
  return flags.some(
    ({ type, resolved, resolvedAt }) =>
      type === "SPONSORSHIP_CLAIM_MISMATCH" && (!resolved || (coveredAt !== undefined && resolvedAt !== null && resolvedAt >= coveredAt)),
  );
}

// ---------- The student's payment page ----------

/**
 * `upload` and `declined` (the last receipt wasn't accepted) wait for payment: the two that take a
 * receipt. `received`: says nothing about payment.
 */
export type PaymentPageState = "upload" | "declined" | "review" | "paid" | "received";

const PAGE_STATE: Record<PaymentStatus, PaymentPageState> = {
  NOT_SUBMITTED: "upload",
  DECLINED: "declined",
  PENDING_REVIEW: "review",
  APPROVED: "paid",
  // Only when nobody knows how it stood before (`statusForStudent`).
  COVERED_BY_SCHOLARSHIP: "received",
  AWAITING_SCHOLARSHIP: "received",
};

export function paymentPageState(status: PaymentStatus): PaymentPageState {
  return PAGE_STATE[status];
}

/** Whether the payment page takes a receipt now. */
export function takesReceipt(status: PaymentStatus): boolean {
  const state = paymentPageState(status);
  return state === "upload" || state === "declined";
}

/** A receipt that waits or was approved. A declined one is no receipt any more: the student still has to pay. */
export function countsAsReceipt(status: PaymentReviewStatus): boolean {
  return status !== "DECLINED";
}

// ---------- Thank-you pages ----------

/**
 * `both`: a receipt in review and a scholarship application, in one sentence. `unpaid` and `declined`:
 * with a link to the payment page.
 */
export type ThanksLine = "confirmed" | "receipt" | "scholarship" | "both" | "claim" | "unpaid" | "declined";

/**
 * What the thank-you page of either form says about the payment and the scholarship. Once an application
 * was declined it speaks about the payment only: staff tell the student, the page never does.
 */
export function thanksLines(registration: {
  paymentStatus: PaymentStatus;
  wantsScholarship: boolean;
  /** The one that came with "consider me", as it stands now. */
  scholarshipApplications: readonly { status: ScholarshipStatus }[];
  claimsSponsorship: boolean;
  /** Set once staff sent the student a payment link, or declined a receipt. */
  paymentToken: string | null;
  /** The "Scholarship claims" box still waits for an Admin. */
  claimOpen: boolean;
}): ThanksLine[] {
  const state = paymentState(registration.paymentStatus);
  const linkSent = registration.paymentToken !== null;
  const applied = registration.wantsScholarship && !registration.scholarshipApplications.some(({ status }) => status === "DECLINED");
  if (state === "TO_REVIEW" && applied) return ["both"];
  const lines: ThanksLine[] = [];
  if (state === "PAID") lines.push("confirmed");
  if (state === "TO_REVIEW") lines.push("receipt");
  if (state === "NOT_PAID" && linkSent) lines.push("unpaid");
  if (state === "DECLINED") lines.push("declined");
  if (applied) lines.push("scholarship");
  // Answered with a payment link: "We'll check your scholarship" isn't true any more.
  if (registration.claimsSponsorship && (registration.claimOpen || !linkSent)) lines.push("claim");
  return lines;
}

// ---------- Staff words on a receipt ----------

export const RECEIPT_STATUS_LABELS: Record<PaymentReviewStatus, string> = {
  PENDING: "To review",
  APPROVED: "Approved",
  DECLINED: "Declined",
};

/** In place of "To review" on a waiting receipt of a covered registration: nobody has to look at it any more. */
export function receiptStatusLabel({ status, paymentStatus }: Pick<ReviewedReceipt, "status" | "paymentStatus">): string {
  const covered = status === "PENDING" && paymentStatus === "COVERED_BY_SCHOLARSHIP";
  return covered ? PAYMENT_STATE_LABELS.COVERED : RECEIPT_STATUS_LABELS[status];
}

/** On a receipt of a covered registration. A declined one: nobody knows whether money came in. */
export function coveredReceiptText(status: PaymentReviewStatus): string {
  return status === "DECLINED"
    ? "Covered by a scholarship. If money came in, give it back outside the site."
    : "Covered by a scholarship. Give the money back outside the site.";
}

export type Review = {
  status: PaymentReviewStatus;
  reviewedBy: { name: string } | null;
  reviewedAt: Date | null;
};

/** "Approved by Sara, 3 Jan 2027, 4:05 PM"; null while the receipt waits. */
export function reviewedText({ status, reviewedBy, reviewedAt }: Review): string | null {
  if (status === "PENDING") return null;
  const who = `${RECEIPT_STATUS_LABELS[status]} by ${reviewedBy?.name ?? "a staff member"}`;
  return reviewedAt ? `${who}, ${formatAddis(reviewedAt)}` : who;
}

/** For whoever reviews a receipt just after someone else did. */
export function alreadyReviewedText(review: Review): string {
  return `Already reviewed. ${reviewedText(review)}. Nothing was changed.`;
}

/** A reviewed receipt and how its registration stands now. */
export type ReviewedReceipt = {
  status: PaymentReviewStatus;
  /** The student's last receipt for this registration. */
  newest: boolean;
  /** Of the registration. */
  paymentStatus: PaymentStatus;
};

/**
 * Whether a decline can still be taken back ("Back to review"): until the student sends a new
 * receipt, and not once the registration was settled another way.
 */
export function canGoBackToReview({ status, newest, paymentStatus }: ReviewedReceipt): boolean {
  if (status !== "DECLINED" || !newest) return false;
  const state = paymentState(paymentStatus);
  return state !== "TO_REVIEW" && state !== "PAID" && state !== "COVERED";
}

/**
 * Whether an approval can still be undone ("Undo approval"): while the registration is paid with this
 * receipt, so not once a scholarship covers it. Not when a newer one came in, which would make two that
 * wait for review.
 */
export function canBeUndone({ status, newest, paymentStatus }: ReviewedReceipt): boolean {
  return status === "APPROVED" && newest && paymentStatus === "APPROVED";
}

/** What an approval, or a scholarship, does to the student's status. */
export function statusOncePaid(status: StudentStatus): StudentStatus {
  return status === "GRADUATED" ? "GRADUATED" : "ACTIVE";
}

// ---------- Seeing the receipt before reviewing it ----------

const SECOND = 1000;
/** A picture that still hasn't loaded after this long doesn't hold the reviewer up any more. */
const PICTURE_MAX_WAIT = 10 * SECOND;
/** The review buttons count down this long after a PDF was opened in its own tab. */
const PDF_COUNTDOWN = 5 * SECOND;
/** A picture that loads faster than this shows no "waiting" text, which would only flash by. */
const QUIET_WAIT = SECOND;

export type ReviewWait = {
  /** The review buttons work. */
  ready: boolean;
  /** Seconds left, shown on the buttons. */
  countdown: number | null;
  /** Why the buttons don't work yet. */
  hint: string | null;
};

/**
 * Whether the reviewer has had the receipt in front of them (owner, 26 Dec 2026). A picture: once it
 * has loaded, was opened in a new tab, or the maximum wait is over, whichever comes first. A PDF:
 * only after it was opened in a new tab, and then a short countdown, because the page can't see
 * whether another tab has finished loading. Times are in ms; null when it hasn't happened.
 */
export function reviewWait(receipt: {
  isPdf: boolean;
  shownAt: number | null;
  loaded: boolean;
  failed: boolean;
  openedAt: number | null;
  now: number;
}): ReviewWait {
  const { isPdf, shownAt, loaded, failed, openedAt, now } = receipt;
  const ready: ReviewWait = { ready: true, countdown: null, hint: null };
  if (isPdf) {
    if (openedAt === null) return { ready: false, countdown: null, hint: "Open the PDF first." };
    const left = PDF_COUNTDOWN - (now - openedAt);
    return left <= 0 ? ready : { ready: false, countdown: Math.ceil(left / SECOND), hint: null };
  }
  const waited = shownAt === null ? 0 : now - shownAt;
  if (loaded || openedAt !== null || waited >= PICTURE_MAX_WAIT) return ready;
  return { ready: false, countdown: null, hint: failed || waited < QUIET_WAIT ? null : "Waiting for the receipt to load…" };
}

// ---------- How long a receipt has waited ----------

const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long a receipt has waited, in its largest whole unit, e.g. after "Waiting": "2 days". */
export function waitedText(since: Date, now: Date): string {
  const waited = now.getTime() - since.getTime();
  if (waited < MINUTE) return "less than 1 minute";
  const [size, unit] = waited < HOUR ? [MINUTE, "minute"] : waited < DAY ? [HOUR, "hour"] : [DAY, "day"];
  const count = Math.floor(waited / Number(size));
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export function bankText(bank: { bankName: string; accountNumber: string } | null): string {
  return bank ? `${bank.bankName} · ${bank.accountNumber}` : "Not picked";
}
