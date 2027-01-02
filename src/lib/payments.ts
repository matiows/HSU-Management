import type { Prisma } from "@prisma/client";
import { paymentsActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import { db, readAtOnce } from "@/lib/db";
import { parseDeclineReason, type DeclineInput, type StoredReason } from "@/lib/decline-rules";
import type { Waiting } from "@/lib/home-rules";
import { ensurePaymentToken } from "@/lib/payment-link";
import {
  alreadyReviewedText,
  birr,
  canGoBackToReview,
  COVERED_BY_NOW,
  receiptStatusLabel,
  statusOncePaid,
  type Review,
} from "@/lib/payment-rules";
import { choseWithNothingOnFile, sameFileBefore } from "@/lib/receipt-warnings";
import { lockRegistration, lockStudentStatus } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { receiptNeedsAdmin } from "@/lib/scholarship-cover-rules";
import { createDownloadLink } from "@/lib/storage";
import { formatStudentName } from "@/lib/student-directory-rules";
import { receiptToldText, toldOfDecline } from "@/lib/student-message-rules";
import { toldMessageSelect } from "@/lib/student-messages";

// Payment review (Slice 7): the receipts students uploaded, and approving or declining them. For
// staff only: it loads the reasons for a decline, which a student page must never do.

export const REVIEWED_PAGE_SIZE = 50;

export const REGISTRATION_CANCELLED = "This registration was cancelled.";
const FILE_NOT_FOUND = "This receipt's file could not be found.";
const NO_WAY_BACK = "This receipt can't go back to review any more. Nothing was changed.";
export const NEW_RECEIPT_CAME = "The student already sent a new receipt. Nothing was changed.";

/** Waits for review. A receipt of a covered registration doesn't: the money goes back outside the site. */
const TO_REVIEW = {
  status: "PENDING",
  registration: { paymentStatus: { not: "COVERED_BY_SCHOLARSHIP" } },
} satisfies Prisma.PaymentSubmissionWhereInput;

/** The order of the review list. The id settles receipts that came in at the same moment. */
const OLDEST_FIRST = [{ createdAt: "asc" }, { id: "asc" }] satisfies Prisma.PaymentSubmissionOrderByWithRelationInput[];

const studentNameParts = { title: true, firstName: true, middleName: true, lastName: true } as const;

const rowSelect = {
  id: true,
  createdAt: true,
  registration: {
    select: {
      student: { select: studentNameParts },
      term: { select: { label: true } },
      termCourse: { select: { course: { select: { nameEn: true } } } },
    },
  },
} satisfies Prisma.PaymentSubmissionSelect;

const reviewSelect = {
  status: true,
  reviewedAt: true,
  reviewedBy: { select: { name: true } },
} satisfies Prisma.PaymentSubmissionSelect;

const reasonSelect = { reviewReason: true, reviewMessage: true } satisfies Prisma.PaymentSubmissionSelect;

/** Who took a message about this receipt to send it. */
const toldSelect = { messages: { select: toldMessageSelect } } satisfies Prisma.PaymentSubmissionSelect;

/** Newest first; the id settles receipts that came in at the same moment. */
export const NEWEST_FIRST = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.PaymentSubmissionOrderByWithRelationInput[];

/** How a receipt's registration stands now: its payment, and its last receipt. */
const standingSelect = {
  paymentStatus: true,
  payments: { select: { id: true }, orderBy: NEWEST_FIRST, take: 1 },
} satisfies Prisma.RegistrationSelect;

export type ReceiptRow = {
  id: string;
  studentName: string;
  termLabel: string;
  courseNameEn: string;
  receivedAt: Date;
};

function toRow({ id, createdAt, registration }: Prisma.PaymentSubmissionGetPayload<{ select: typeof rowSelect }>): ReceiptRow {
  return {
    id,
    studentName: formatStudentName(registration.student),
    termLabel: registration.term.label,
    courseNameEn: registration.termCourse.course.nameEn,
    receivedAt: createdAt,
  };
}

/** `usedBefore`: an earlier receipt is exactly the same file. */
export type WaitingRow = ReceiptRow & { usedBefore: boolean };

/** Receipts waiting for review, oldest first. */
export async function listReceiptsToReview(): Promise<WaitingRow[]> {
  return readAtOnce(async (tx) => {
    const receipts = await tx.paymentSubmission.findMany({ where: TO_REVIEW, orderBy: OLDEST_FIRST, select: rowSelect });
    const before = await sameFileBefore(tx, receipts.map(({ id }) => id));
    return receipts.map((receipt) => ({ ...toRow(receipt), usedBefore: before.has(receipt.id) }));
  });
}

/** How many `listReceiptsToReview` lists, and since when the oldest was sent. */
export async function receiptsToReview(tx: Prisma.TransactionClient): Promise<Waiting> {
  const { _count, _min } = await tx.paymentSubmission.aggregate({ where: TO_REVIEW, _count: true, _min: { createdAt: true } });
  return { count: _count, oldest: _min.createdAt };
}

export async function countReceiptsToReview(): Promise<number> {
  return (await receiptsToReview(db)).count;
}

export type ReviewedRow = ReceiptRow &
  Review &
  StoredReason & {
    /** "Not told yet" or "Message: 3 Jan by …"; null when there is nothing (left) to tell. */
    told: string | null;
  };

/** Reviewed receipts, newest review first, 50 per page. */
export async function listReviewedReceipts(page: number) {
  const where = { status: { not: "PENDING" } } satisfies Prisma.PaymentSubmissionWhereInput;
  const { total, pageCount, safePage, receipts } = await readAtOnce(async (tx) => {
    const total = await tx.paymentSubmission.count({ where });
    const pageCount = Math.max(1, Math.ceil(total / REVIEWED_PAGE_SIZE));
    const safePage = Math.min(Math.max(1, page), pageCount);
    const receipts = await tx.paymentSubmission.findMany({
      where,
      orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
      skip: (safePage - 1) * REVIEWED_PAGE_SIZE,
      take: REVIEWED_PAGE_SIZE,
      select: {
        ...rowSelect,
        ...reviewSelect,
        ...reasonSelect,
        ...toldSelect,
        registration: { select: { ...rowSelect.registration.select, ...standingSelect } },
      },
    });
    return { total, pageCount, safePage, receipts };
  });
  const rows: ReviewedRow[] = receipts.map(({ registration, messages, ...receipt }) => ({
    ...toRow({ ...receipt, registration }),
    status: receipt.status,
    reviewedBy: receipt.reviewedBy,
    reviewedAt: receipt.reviewedAt,
    reviewReason: receipt.reviewReason,
    reviewMessage: receipt.reviewMessage,
    told: receiptToldText(
      {
        status: receipt.status,
        reviewedAt: receipt.reviewedAt,
        newest: registration.payments[0]?.id === receipt.id,
        paymentStatus: registration.paymentStatus,
      },
      messages,
    ),
  }));
  return { rows, total, page: safePage, pageSize: REVIEWED_PAGE_SIZE, pageCount };
}

/**
 * The receipt to open after this one: the next oldest that still waits, and after the newest the
 * oldest that was skipped. null when none is waiting.
 */
export async function nextReceiptToReview(receiptId: string): Promise<string | null> {
  const current = await db.paymentSubmission.findUnique({ where: { id: receiptId }, select: { createdAt: true } });
  const oldest = (where: Prisma.PaymentSubmissionWhereInput) =>
    db.paymentSubmission.findFirst({ where: { ...where, ...TO_REVIEW }, orderBy: OLDEST_FIRST, select: { id: true } });
  const after =
    current &&
    (await oldest({
      OR: [{ createdAt: { gt: current.createdAt } }, { createdAt: current.createdAt, id: { gt: receiptId } }],
    }));
  return (after ?? (await oldest({})))?.id ?? null;
}

/** One receipt with everything the reviewer compares; null when it is gone (the student cancelled). */
export async function getReceipt(receiptId: string) {
  const found = await readAtOnce(async (tx) => {
    const receipt = await tx.paymentSubmission.findUnique({
      where: { id: receiptId },
      select: {
        ...rowSelect,
        ...reviewSelect,
        ...reasonSelect,
        ...toldSelect,
        bankAccount: { select: { bankName: true, accountNumber: true } },
        receiptFile: { select: { mimeType: true } },
        registration: {
          select: {
            ...rowSelect.registration.select,
            id: true,
            choice: true,
            createdAt: true,
            amountDue: true,
            termCourseId: true,
            paymentStatus: true,
            student: {
              select: {
                ...studentNameParts,
                id: true,
                phone: true,
                email: true,
                source: true,
                grants: { where: { status: "ACTIVE" }, select: { id: true }, take: 1 },
                _count: { select: { registrations: true } },
              },
            },
            payments: { select: { id: true, createdAt: true, ...reviewSelect, ...reasonSelect }, orderBy: NEWEST_FIRST },
            scholarshipApplications: { where: { status: "PENDING" }, select: { id: true }, take: 1 },
            flags: { where: { type: "SPONSORSHIP_CLAIM_MISMATCH", resolved: false }, select: { id: true }, take: 1 },
          },
        },
      },
    });
    if (!receipt) return null;
    const usedBefore = await tx.paymentSubmission.findMany({
      where: { id: { in: (await sameFileBefore(tx, [receiptId])).get(receiptId) ?? [] } },
      orderBy: NEWEST_FIRST,
      select: { ...rowSelect, status: true, registration: { select: { ...rowSelect.registration.select, paymentStatus: true } } },
    });
    return { receipt, usedBefore, checkCourse: await choseWithNothingOnFile(tx, receipt.registration) };
  });
  if (!found) return null;
  const { receipt, usedBefore, checkCourse } = found;
  const { registration } = receipt;
  const { id, phone, email } = registration.student;
  const { paymentStatus } = registration;
  const { studentName, ...row } = toRow(receipt);
  return {
    ...row,
    status: receipt.status,
    statusLabel: receiptStatusLabel({ status: receipt.status, paymentStatus }),
    /** A scholarship covers the registration: nobody reviews this receipt any more. */
    covered: paymentStatus === "COVERED_BY_SCHOLARSHIP",
    reviewedBy: receipt.reviewedBy,
    reviewedAt: receipt.reviewedAt,
    reviewReason: receipt.reviewReason,
    reviewMessage: receipt.reviewMessage,
    /** "Back to review" is still possible. */
    canGoBack: canGoBackToReview({
      status: receipt.status,
      newest: registration.payments[0]?.id === receipt.id,
      paymentStatus,
    }),
    /** When the student was told that this receipt wasn't accepted, also once it is back in review. */
    toldDeclined: toldOfDecline(receipt.messages),
    /** A scholarship that could still cover the course; the reviewer may want to hold a message back. */
    openScholarship: {
      applied: registration.scholarshipApplications.length > 0,
      claims: registration.flags.length > 0,
    },
    /** The student has a scholarship that doesn't cover this course: the reviewer asks an Admin first (`RECEIPT_WITH_SCHOLARSHIP`). */
    needsAdmin: receipt.status === "PENDING" && receiptNeedsAdmin(paymentStatus, registration.student.grants.length > 0),
    /** Earlier receipts that are exactly the same file, newest first, as they stand now: of any student, and of this one. */
    usedBefore: usedBefore.map((earlier) => {
      const { id, studentName, termLabel } = toRow(earlier);
      const statusLabel = receiptStatusLabel({ status: earlier.status, paymentStatus: earlier.registration.paymentStatus });
      return { id, studentName, termLabel, statusLabel };
    }),
    /** The student chose from every course, because nothing was on file. */
    checkCourse,
    isPdf: receipt.receiptFile.mimeType === "application/pdf",
    student: { id, name: studentName, phone, email },
    amountDue: registration.amountDue,
    /** Goes back with a review (`termCourseSeen`). */
    termCourseId: registration.termCourseId,
    bank: receipt.bankAccount,
    earlier: registration.payments
      .filter((payment) => payment.createdAt < receipt.createdAt)
      .map(({ createdAt, ...payment }) => ({
        ...payment,
        statusLabel: receiptStatusLabel({ status: payment.status, paymentStatus }),
        receivedAt: createdAt,
      })),
  };
}

export type ReceiptDetails = NonNullable<Awaited<ReturnType<typeof getReceipt>>>;

/** A short-lived address of a receipt's file, for staff who review payments. */
export async function receiptFileLink(actorId: string, receiptId: string): Promise<Result<string>> {
  const actor = await paymentsActor(actorId);
  if (!actor.ok) return actor;
  const receipt = await readAtOnce((tx) =>
    tx.paymentSubmission.findUnique({
      where: { id: receiptId },
      select: { receiptFile: { select: { bucket: true, path: true } } },
    }),
  );
  const link = receipt && (await createDownloadLink(receipt.receiptFile));
  return link?.ok ? link : fail(FILE_NOT_FOUND);
}

/** The registration a receipt belongs to; null when it is gone (cancelled). */
export async function receiptOwner(receiptId: string) {
  const receipt = await readAtOnce((tx) =>
    tx.paymentSubmission.findUnique({
      where: { id: receiptId },
      select: { registrationId: true, registration: { select: { studentId: true } } },
    }),
  );
  return receipt && { registrationId: receipt.registrationId, studentId: receipt.registration.studentId };
}

/** A waiting receipt, as long as the amount due and the course are the ones the reviewer compared it with. */
const stillWaiting = (receiptId: string, amountSeen: number, termCourseSeen: string | undefined) =>
  ({
    ...TO_REVIEW,
    id: receiptId,
    registration: { ...TO_REVIEW.registration, amountDue: amountSeen, termCourseId: termCourseSeen },
  }) satisfies Prisma.PaymentSubmissionWhereInput;

/**
 * Why a review changed nothing: somebody was first, a scholarship covers the course, the student or
 * staff changed the registration, or the receipt is gone.
 */
async function whyNotReviewed(tx: Prisma.TransactionClient, receiptId: string, amountSeen: number): Promise<string> {
  const review = await tx.paymentSubmission.findUnique({
    where: { id: receiptId },
    select: { ...reviewSelect, registration: { select: { amountDue: true, paymentStatus: true, ...rowSelect.registration.select } } },
  });
  if (!review) return REGISTRATION_CANCELLED;
  if (review.status !== "PENDING") return alreadyReviewedText(review);
  const { amountDue, paymentStatus, term, termCourse } = review.registration;
  if (paymentStatus === "COVERED_BY_SCHOLARSHIP") return COVERED_BY_NOW;
  const what =
    amountDue !== amountSeen ? `the amount due is now ${birr(amountDue)}` : `it is for ${termCourse.course.nameEn}, ${term.label} now`;
  return `This registration changed: ${what}. Check the receipt again.`;
}

/**
 * Assistant, Admin or Super Admin approves a waiting receipt: the registration is paid (which ends
 * the student's edit link) and the student becomes Active, unless Graduated. All of it or nothing,
 * with one history entry, and only once however many people approve at the same moment.
 * `amountSeen` is the amount due the reviewer compared the receipt with, and `termCourseSeen` the course
 * in a term they had in front of them.
 */
export async function approveReceipt(
  actorId: string,
  receiptId: string,
  amountSeen: number,
  now = new Date(),
  termCourseSeen?: string,
): Promise<Result<{ studentId: string }>> {
  const actor = await paymentsActor(actorId);
  if (!actor.ok) return actor;
  const owner = await receiptOwner(receiptId);
  if (!owner) return fail(REGISTRATION_CANCELLED);
  const { registrationId, studentId } = owner;

  return db.$transaction(async (tx) => {
    const registration = await lockRegistration(tx, registrationId);
    if (!registration) return fail(REGISTRATION_CANCELLED);
    const statusBefore = await lockStudentStatus(tx, studentId);

    const { count } = await tx.paymentSubmission.updateMany({
      where: stillWaiting(receiptId, amountSeen, termCourseSeen),
      data: { status: "APPROVED", reviewedById: actor.value.id, reviewedAt: now, statusBeforeApproval: statusBefore },
    });
    if (count === 0) return fail(await whyNotReviewed(tx, receiptId, amountSeen));

    const studentStatus = statusOncePaid(statusBefore);
    await auditedChangeIn(
      tx,
      {
        staffUserId: actor.value.id,
        action: "registration.approveReceipt",
        entityType: "Registration",
        entityId: registrationId,
      },
      async () => {
        await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: "APPROVED" } });
        if (studentStatus !== statusBefore) {
          await tx.student.update({ where: { id: studentId }, data: { status: studentStatus } });
        }
        const ids = { studentId, paymentId: receiptId };
        return {
          before: {
            ...ids,
            receiptStatus: "PENDING",
            paymentStatus: registration.paymentStatus,
            studentStatus: statusBefore,
          },
          after: { ...ids, receiptStatus: "APPROVED", paymentStatus: "APPROVED", studentStatus },
          result: undefined,
        };
      },
    );
    return ok({ studentId });
  });
}

/**
 * Assistant, Admin or Super Admin declines a waiting receipt, with a reason: the registration waits
 * for payment again and its payment link exists. The student's status stays. Like an approval: all or
 * nothing, one history entry, and only one review counts. The reason stays with staff; a ready one
 * goes into the message they send (`receiptMessage`).
 */
export async function declineReceipt(
  actorId: string,
  receiptId: string,
  amountSeen: number,
  input: DeclineInput,
  now = new Date(),
  termCourseSeen?: string,
): Promise<Result<{ studentId: string }>> {
  const actor = await paymentsActor(actorId);
  if (!actor.ok) return actor;
  const reason = parseDeclineReason(input);
  if (!reason.ok) return reason;
  const owner = await receiptOwner(receiptId);
  if (!owner) return fail(REGISTRATION_CANCELLED);
  const { registrationId, studentId } = owner;

  return db.$transaction(async (tx) => {
    const registration = await lockRegistration(tx, registrationId);
    if (!registration) return fail(REGISTRATION_CANCELLED);
    const { count } = await tx.paymentSubmission.updateMany({
      where: stillWaiting(receiptId, amountSeen, termCourseSeen),
      data: { status: "DECLINED", reviewedById: actor.value.id, reviewedAt: now, ...reason.value },
    });
    if (count === 0) return fail(await whyNotReviewed(tx, receiptId, amountSeen));

    await auditedChangeIn(
      tx,
      {
        staffUserId: actor.value.id,
        action: "registration.declineReceipt",
        entityType: "Registration",
        entityId: registrationId,
      },
      async () => {
        await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: "DECLINED" } });
        await ensurePaymentToken(tx, registrationId);
        const ids = { studentId, paymentId: receiptId };
        return {
          before: { ...ids, receiptStatus: "PENDING", paymentStatus: registration.paymentStatus },
          after: { ...ids, receiptStatus: "DECLINED", paymentStatus: "DECLINED", ...reason.value },
          result: undefined,
        };
      },
    );
    return ok({ studentId });
  });
}

/**
 * Takes back a decline made by mistake, for everyone who reviews payments: the receipt waits again in
 * its old place in the list. Only until the student sends a new receipt; under the registration's
 * lock, so of the two only one counts. Who declined it and why leave the receipt but stay in the
 * history.
 */
export async function backToReview(actorId: string, receiptId: string): Promise<Result<{ studentId: string }>> {
  const actor = await paymentsActor(actorId);
  if (!actor.ok) return actor;
  const owner = await receiptOwner(receiptId);
  if (!owner) return fail(REGISTRATION_CANCELLED);
  const { registrationId, studentId } = owner;

  return db.$transaction(async (tx) => {
    const registration = await lockRegistration(tx, registrationId);
    if (!registration) return fail(REGISTRATION_CANCELLED);
    const receipts = await tx.paymentSubmission.findMany({
      where: { registrationId },
      orderBy: NEWEST_FIRST,
      select: { id: true, status: true, reviewedById: true, reviewedAt: true, ...reasonSelect },
    });
    const receipt = receipts.find(({ id }) => id === receiptId);
    if (!receipt) return fail(REGISTRATION_CANCELLED);
    const { status, ...review } = receipt;
    const newest = receipts[0].id === receiptId;
    if (!canGoBackToReview({ status, newest, paymentStatus: registration.paymentStatus })) {
      if (registration.paymentStatus === "COVERED_BY_SCHOLARSHIP") return fail(COVERED_BY_NOW);
      return fail(status === "DECLINED" && !newest ? NEW_RECEIPT_CAME : NO_WAY_BACK);
    }

    await auditedChangeIn(
      tx,
      {
        staffUserId: actor.value.id,
        action: "registration.backToReview",
        entityType: "Registration",
        entityId: registrationId,
      },
      async () => {
        await tx.paymentSubmission.update({
          where: { id: receiptId },
          data: {
            status: "PENDING",
            reviewedById: null,
            reviewedAt: null,
            reviewReason: null,
            reviewMessage: null,
            // The student may have moved to a term with another fee since.
            amountExpected: registration.amountDue,
          },
        });
        await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: "PENDING_REVIEW" } });
        const { id: paymentId, ...declined } = review;
        const ids = { studentId, paymentId };
        return {
          before: { ...ids, receiptStatus: status, paymentStatus: registration.paymentStatus, ...declined },
          after: { ...ids, receiptStatus: "PENDING", paymentStatus: "PENDING_REVIEW" },
          result: undefined,
        };
      },
    );
    return ok({ studentId });
  });
}
