import type { Prisma, StudentStatus } from "@prisma/client";
import { paymentsActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import { db } from "@/lib/db";
import { alreadyReviewedText, type Review } from "@/lib/payment-rules";
import { lockRegistration } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { createDownloadLink } from "@/lib/storage";
import { formatStudentName } from "@/lib/student-directory-rules";

// Payment review (Slice 7): the receipts students uploaded, and approving them.

export const REVIEWED_PAGE_SIZE = 50;

export const REGISTRATION_CANCELLED = "This registration was cancelled.";
const FILE_NOT_FOUND = "This receipt's file could not be found.";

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
  const receipts = await db.paymentSubmission.findMany({
    where: { status: "PENDING" },
    orderBy: OLDEST_FIRST,
    select: rowSelect,
  });
  return receipts.map(toRow);
}

export async function countReceiptsToReview(): Promise<number> {
  return db.paymentSubmission.count({ where: { status: "PENDING" } });
}

/** Reviewed receipts, newest review first, 50 per page. */
export async function listReviewedReceipts(page: number) {
  const where = { status: { not: "PENDING" } } satisfies Prisma.PaymentSubmissionWhereInput;
  const total = await db.paymentSubmission.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / REVIEWED_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const receipts = await db.paymentSubmission.findMany({
    where,
    orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
    skip: (safePage - 1) * REVIEWED_PAGE_SIZE,
    take: REVIEWED_PAGE_SIZE,
    select: { ...rowSelect, ...reviewSelect },
  });
  const rows: (ReceiptRow & Review)[] = receipts.map((receipt) => ({
    ...toRow(receipt),
    status: receipt.status,
    reviewedBy: receipt.reviewedBy,
    reviewedAt: receipt.reviewedAt,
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
  const receipt = await db.paymentSubmission.findUnique({
    where: { id: receiptId },
    select: {
      ...rowSelect,
      ...reviewSelect,
      bankAccount: { select: { bankName: true, accountNumber: true } },
      receiptFile: { select: { mimeType: true } },
      registration: {
        select: {
          ...rowSelect.registration.select,
          amountDue: true,
          student: { select: { ...studentNameParts, id: true, phone: true, email: true } },
          payments: { select: { id: true, createdAt: true, ...reviewSelect }, orderBy: { createdAt: "desc" } },
        },
      },
    },
  });
  if (!receipt) return null;
  const { registration } = receipt;
  const { id, phone, email } = registration.student;
  const { studentName, ...row } = toRow(receipt);
  return {
    ...row,
    status: receipt.status,
    reviewedBy: receipt.reviewedBy,
    reviewedAt: receipt.reviewedAt,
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
  const receipt = await db.paymentSubmission.findUnique({
    where: { id: receiptId },
    select: { receiptFile: { select: { bucket: true, path: true } } },
  });
  const link = receipt && (await createDownloadLink(receipt.receiptFile));
  return link?.ok ? link : fail(FILE_NOT_FOUND);
}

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

  const receipt = await db.paymentSubmission.findUnique({
    where: { id: receiptId },
    select: { registrationId: true, registration: { select: { studentId: true } } },
  });
  if (!receipt) return fail(REGISTRATION_CANCELLED);
  const { registrationId } = receipt;
  const { studentId } = receipt.registration;

  return db.$transaction(async (tx) => {
    const registration = await lockRegistration(tx, registrationId);
    if (!registration) return fail(REGISTRATION_CANCELLED);
    const [student] = await tx.$queryRaw<{ status: StudentStatus }[]>`
      SELECT "status"::text FROM "Student" WHERE "id" = ${studentId} FOR NO KEY UPDATE`;

    const { count } = await tx.paymentSubmission.updateMany({
      where: { id: receiptId, status: "PENDING", registration: { amountDue: amountSeen } },
      data: { status: "APPROVED", reviewedById: actor.value.id, reviewedAt: now, statusBeforeApproval: student.status },
    });
    if (count === 0) {
      const review = await tx.paymentSubmission.findUnique({ where: { id: receiptId }, select: reviewSelect });
      if (!review) return fail(REGISTRATION_CANCELLED);
      return fail(review.status === "PENDING" ? amountChanged(registration.amountDue) : alreadyReviewedText(review));
    }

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

const amountChanged = (amountDue: number) =>
  `The student changed this registration: the amount due is now ${amountDue.toLocaleString("en-US")} birr. Check the receipt again.`;
