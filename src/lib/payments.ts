import type { Prisma, StudentStatus } from "@prisma/client";
import { paymentsActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import { db, readAtOnce } from "@/lib/db";
import { parseDeclineReason, type DeclineInput, type StoredReason } from "@/lib/decline-rules";
import { ensurePaymentToken } from "@/lib/payment-link";
import { alreadyReviewedText, canGoBackToReview, type Review } from "@/lib/payment-rules";
import { lockRegistration } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { createDownloadLink } from "@/lib/storage";
import { formatStudentName } from "@/lib/student-directory-rules";
import { lastTold, receiptToldText } from "@/lib/student-message-rules";
import { toldMessageSelect } from "@/lib/student-messages";

// Payment review (Slice 7): the receipts students uploaded, and approving or declining them. For
// staff only: it loads the reasons for a decline, which a student page must never do.

export const REVIEWED_PAGE_SIZE = 50;

export const REGISTRATION_CANCELLED = "This registration was cancelled.";
const FILE_NOT_FOUND = "This receipt's file could not be found.";
const NO_WAY_BACK = "This receipt can't go back to review any more. Nothing was changed.";
const NEW_RECEIPT_CAME = "The student already sent a new receipt. Nothing was changed.";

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

/** Who took a message about this receipt to send it (`lastTold`). */
const toldSelect = { messages: { select: toldMessageSelect } } satisfies Prisma.PaymentSubmissionSelect;

/** Newest first; the id settles receipts that came in at the same moment. */
const NEWEST_FIRST = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.PaymentSubmissionOrderByWithRelationInput[];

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

/** Receipts waiting for review, oldest first. */
export async function listReceiptsToReview(): Promise<ReceiptRow[]> {
  const receipts = await readAtOnce((tx) =>
    tx.paymentSubmission.findMany({ where: { status: "PENDING" }, orderBy: OLDEST_FIRST, select: rowSelect }),
  );
  return receipts.map(toRow);
}

export async function countReceiptsToReview(): Promise<number> {
  return db.paymentSubmission.count({ where: { status: "PENDING" } });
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
    db.paymentSubmission.findFirst({ where: { ...where, status: "PENDING" }, orderBy: OLDEST_FIRST, select: { id: true } });
  const after =
    current &&
    (await oldest({
      OR: [{ createdAt: { gt: current.createdAt } }, { createdAt: current.createdAt, id: { gt: receiptId } }],
    }));
  return (after ?? (await oldest({})))?.id ?? null;
}

/** One receipt with everything the reviewer compares; null when it is gone (the student cancelled). */
export async function getReceipt(receiptId: string) {
  const receipt = await readAtOnce((tx) =>
    tx.paymentSubmission.findUnique({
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
            amountDue: true,
            paymentStatus: true,
            student: { select: { ...studentNameParts, id: true, phone: true, email: true } },
            payments: { select: { id: true, createdAt: true, ...reviewSelect, ...reasonSelect }, orderBy: NEWEST_FIRST },
            scholarshipApplications: { where: { status: "PENDING" }, select: { id: true }, take: 1 },
            flags: { where: { type: "SPONSORSHIP_CLAIM_MISMATCH", resolved: false }, select: { id: true }, take: 1 },
          },
        },
      },
    }),
  );
  if (!receipt) return null;
  const { registration } = receipt;
  const { id, phone, email } = registration.student;
  const { studentName, ...row } = toRow(receipt);
  return {
    ...row,
    status: receipt.status,
    reviewedBy: receipt.reviewedBy,
    reviewedAt: receipt.reviewedAt,
    reviewReason: receipt.reviewReason,
    reviewMessage: receipt.reviewMessage,
    /** "Back to review" is still possible. */
    canGoBack: canGoBackToReview({
      status: receipt.status,
      newest: registration.payments[0]?.id === receipt.id,
      paymentStatus: registration.paymentStatus,
    }),
    /** When the student was told that this receipt wasn't accepted, also once it is back in review. */
    toldDeclined: lastTold(receipt.messages, "paymentDeclined"),
    /** A scholarship that could still cover the course; the reviewer may want to hold a message back. */
    openScholarship: {
      applied: registration.scholarshipApplications.length > 0,
      claims: registration.flags.length > 0,
    },
    isPdf: receipt.receiptFile.mimeType === "application/pdf",
    student: { id, name: studentName, phone, email },
    amountDue: registration.amountDue,
    bank: receipt.bankAccount,
    earlier: registration.payments
      .filter((payment) => payment.createdAt < receipt.createdAt)
      .map(({ createdAt, ...payment }) => ({ ...payment, receivedAt: createdAt })),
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
async function ownerOf(receiptId: string) {
  const receipt = await readAtOnce((tx) =>
    tx.paymentSubmission.findUnique({
      where: { id: receiptId },
      select: { registrationId: true, registration: { select: { studentId: true } } },
    }),
  );
  return receipt && { registrationId: receipt.registrationId, studentId: receipt.registration.studentId };
}

/** A waiting receipt, as long as the amount due is the one the reviewer compared it with. */
const stillWaiting = (receiptId: string, amountSeen: number) =>
  ({ id: receiptId, status: "PENDING", registration: { amountDue: amountSeen } }) satisfies Prisma.PaymentSubmissionWhereInput;

/** Why a review changed nothing: somebody was first, the amount changed, or the receipt is gone. */
async function whyNotReviewed(tx: Prisma.TransactionClient, receiptId: string, amountDue: number): Promise<string> {
  const review = await tx.paymentSubmission.findUnique({ where: { id: receiptId }, select: reviewSelect });
  if (!review) return REGISTRATION_CANCELLED;
  return review.status === "PENDING" ? amountChanged(amountDue) : alreadyReviewedText(review);
}

const amountChanged = (amountDue: number) =>
  `The student changed this registration: the amount due is now ${amountDue.toLocaleString("en-US")} birr. Check the receipt again.`;

/**
 * Assistant, Admin or Super Admin approves a waiting receipt: the registration is paid (which ends
 * the student's edit link) and the student becomes Active, unless Graduated. All of it or nothing,
 * with one history entry, and only once however many people approve at the same moment.
 * `amountSeen` is the amount due the reviewer compared the receipt with.
 */
export async function approveReceipt(
  actorId: string,
  receiptId: string,
  amountSeen: number,
  now = new Date(),
): Promise<Result<{ studentId: string }>> {
  const actor = await paymentsActor(actorId);
  if (!actor.ok) return actor;
  const owner = await ownerOf(receiptId);
  if (!owner) return fail(REGISTRATION_CANCELLED);
  const { registrationId, studentId } = owner;

  return db.$transaction(async (tx) => {
    const registration = await lockRegistration(tx, registrationId);
    if (!registration) return fail(REGISTRATION_CANCELLED);
    const [student] = await tx.$queryRaw<{ status: StudentStatus }[]>`
      SELECT "status"::text FROM "Student" WHERE "id" = ${studentId} FOR NO KEY UPDATE`;

    const { count } = await tx.paymentSubmission.updateMany({
      where: stillWaiting(receiptId, amountSeen),
      data: { status: "APPROVED", reviewedById: actor.value.id, reviewedAt: now, statusBeforeApproval: student.status },
    });
    if (count === 0) return fail(await whyNotReviewed(tx, receiptId, registration.amountDue));

    const studentStatus: StudentStatus = student.status === "GRADUATED" ? "GRADUATED" : "ACTIVE";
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
        if (studentStatus !== student.status) {
          await tx.student.update({ where: { id: studentId }, data: { status: studentStatus } });
        }
        const ids = { studentId, paymentId: receiptId };
        return {
          before: {
            ...ids,
            receiptStatus: "PENDING",
            paymentStatus: registration.paymentStatus,
            studentStatus: student.status,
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
): Promise<Result<{ studentId: string }>> {
  const actor = await paymentsActor(actorId);
  if (!actor.ok) return actor;
  const reason = parseDeclineReason(input);
  if (!reason.ok) return reason;
  const owner = await ownerOf(receiptId);
  if (!owner) return fail(REGISTRATION_CANCELLED);
  const { registrationId, studentId } = owner;

  return db.$transaction(async (tx) => {
    const registration = await lockRegistration(tx, registrationId);
    if (!registration) return fail(REGISTRATION_CANCELLED);
    const { count } = await tx.paymentSubmission.updateMany({
      where: stillWaiting(receiptId, amountSeen),
      data: { status: "DECLINED", reviewedById: actor.value.id, reviewedAt: now, ...reason.value },
    });
    if (count === 0) return fail(await whyNotReviewed(tx, receiptId, registration.amountDue));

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
  const owner = await ownerOf(receiptId);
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
