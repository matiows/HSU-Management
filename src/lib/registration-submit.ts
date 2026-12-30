import { randomBytes } from "node:crypto";
import type { PaymentStatus, Prisma, StudentStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { isReceiptTempPath } from "@/lib/file-rules";
import { isEditTokenActive, type EditTokenRegistration } from "@/lib/new-student-rules";
import { paymentPagePath } from "@/lib/paths";
import { takesReceipt } from "@/lib/payment-rules";
import { conflictNoteStart } from "@/lib/result-conflict-rules";
import { getSettings } from "@/lib/settings";
import { storageBucket, type StoredFileMetadata } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase";
import type { ScholarshipAnswers } from "@/lib/scholarship-rules";

/** Shared by the New and Existing student forms: receipt, scholarship and token pieces. */

export type SupportContacts = {
  supportEmail: string | null;
  supportPhone: string | null;
  supportTelegram: string | null;
};

export async function supportContacts(): Promise<SupportContacts> {
  const settings = await getSettings();
  return {
    supportEmail: settings.supportEmail,
    supportPhone: settings.supportPhone,
    supportTelegram: settings.supportTelegram,
  };
}

export function newEditToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What decides about a registration, read under its lock. */
export type LockedRegistration = { paymentStatus: PaymentStatus; amountDue: number; enrolledOnHsuAt: Date | null; termCourseId: string };

/**
 * Locks a registration until the transaction ends and reads its payment, HSU mark and course as they are
 * now; null when the registration is gone. Approving, marking, editing and cancelling all take this lock
 * before they write, so one that started from an older copy can't undo the other.
 */
export async function lockRegistration(tx: Prisma.TransactionClient, registrationId: string): Promise<LockedRegistration | null> {
  const [locked] = await tx.$queryRaw<LockedRegistration[]>`
    SELECT "paymentStatus"::text, "amountDue", "enrolledOnHsuAt", "termCourseId" FROM "Registration" WHERE "id" = ${registrationId} FOR UPDATE`;
  return locked ?? null;
}

/**
 * Locks a student until the transaction ends and reads their status as it is now. After
 * `lockRegistration`, always in that order, or two changes could wait for each other for ever.
 */
export async function lockStudentStatus(tx: Prisma.TransactionClient, studentId: string): Promise<StudentStatus> {
  const [{ status }] = await tx.$queryRaw<{ status: StudentStatus }[]>`
    SELECT "status"::text FROM "Student" WHERE "id" = ${studentId} FOR NO KEY UPDATE`;
  return status;
}

/**
 * The same, and nothing new can be put on file about the student meanwhile: a form that is being submitted
 * for them either came first, or waits. For whoever deletes the student, or gives a scholarship for a
 * course they aren't registered for. false when they are gone.
 */
export async function lockStudentWhole(tx: Prisma.TransactionClient, studentId: string): Promise<boolean> {
  const locked = await tx.$queryRaw<unknown[]>`SELECT "id" FROM "Student" WHERE "id" = ${studentId} FOR UPDATE`;
  return locked.length > 0;
}

/**
 * The same lock for several registrations, always taken in the order of their ids: two people whose
 * lists overlap then wait for each other instead of blocking each other. Read them afterwards.
 */
export async function lockRegistrations(tx: Prisma.TransactionClient, registrationIds: string[]): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Registration" WHERE "id" = ANY(${registrationIds}) ORDER BY "id" FOR UPDATE`;
}

/**
 * First step of a student's edit or cancel, inside its transaction: locks the registration and says
 * whether the edit link still works. `ended`: since the page was read, staff approved the receipt, decided
 * the scholarship application, covered the course (never when the site did that by itself), or marked the
 * student as enrolled on HSU. `moved`: staff changed its course or term, so it isn't what the student was looking at (`seenTermCourseId`, or else the copy
 * that was read). `gone`: it was cancelled since.
 */
export async function lockForStudent(
  tx: Prisma.TransactionClient,
  registration: EditTokenRegistration & { id: string; termCourseId: string },
  now: Date,
  seenTermCourseId = registration.termCourseId,
): Promise<"editable" | "ended" | "moved" | "gone"> {
  const locked = await lockRegistration(tx, registration.id);
  if (!locked) return "gone";
  const scholarship = await tx.registration.findUniqueOrThrow({
    where: { id: registration.id },
    select: { scholarshipApplications: { select: { status: true } }, grant: { select: { grantedById: true } } },
  });
  if (!isEditTokenActive({ ...registration, ...locked, ...scholarship }, now)) return "ended";
  return [registration.termCourseId, seenTermCourseId].every((seen) => seen === locked.termCourseId) ? "editable" : "moved";
}

/**
 * Locks every course of a student, for a change that looks at more than one of them (a result, which
 * raises flags about later courses). Read them again afterwards: a cancel may have come first.
 */
export async function lockStudentRegistrations(tx: Prisma.TransactionClient, studentId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Registration" WHERE "studentId" = ${studentId} ORDER BY "id" FOR UPDATE`;
}

/**
 * For a thank-you page: the student's payment page, once staff sent the link or declined a receipt, and
 * while it takes one; else null. With the status the student sees (`statusForStudent`).
 */
export function openPaymentPath(registration: { paymentToken: string | null; paymentStatus: PaymentStatus }): string | null {
  const { paymentToken, paymentStatus } = registration;
  return paymentToken && takesReceipt(paymentStatus) ? paymentPagePath(paymentToken) : null;
}

export type ReceiptUploadInput = {
  tempReceiptPath?: string | null;
  originalReceiptName?: string | null;
  receiptMimeType?: string | null;
};

export const RECEIPT_MISSING_MESSAGE = "The receipt upload is missing. Please upload again.";

/** A temp receipt is present and complete; returns an error message when it is malformed. */
export function receiptUploadError(input: ReceiptUploadInput): string | null {
  const tempReceiptPath = input.tempReceiptPath?.trim();
  if (!tempReceiptPath) return null;
  if (!isReceiptTempPath(tempReceiptPath)) return RECEIPT_MISSING_MESSAGE;
  if (!input.originalReceiptName?.trim() || !input.receiptMimeType?.trim()) return RECEIPT_MISSING_MESSAGE;
  return null;
}

export async function activeBankExists(bankAccountId: string): Promise<boolean> {
  const bank = await db.bankAccount.findFirst({ where: { id: bankAccountId, active: true }, select: { id: true } });
  return Boolean(bank);
}

/** Best-effort delete of promoted / final Storage objects (after a failed write or a cancel). */
export async function removeStoredObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await createAdminClient().storage.from(storageBucket()).remove(paths);
}

/** StoredFile + pending PaymentSubmission for a promoted receipt. */
export async function createReceiptRows(
  tx: Prisma.TransactionClient,
  input: {
    file: StoredFileMetadata;
    studentId: string;
    registrationId: string;
    bankAccountId: string | null;
    amountExpected: number;
  },
) {
  const file = await tx.storedFile.create({
    data: {
      kind: input.file.kind,
      provider: input.file.provider,
      bucket: input.file.bucket,
      path: input.file.path,
      fileName: input.file.fileName,
      originalName: input.file.originalName,
      mimeType: input.file.mimeType,
      sizeBytes: input.file.sizeBytes,
      sha256: input.file.sha256,
      studentId: input.studentId,
    },
    select: { id: true }, // never the fingerprint: this runs for students
  });
  return tx.paymentSubmission.create({
    data: {
      registrationId: input.registrationId,
      bankAccountId: input.bankAccountId,
      receiptFileId: file.id,
      amountExpected: input.amountExpected,
      status: "PENDING",
    },
    select: { id: true }, // never the reason columns: this runs for students
  });
}

/** Pending ScholarshipApplication for the registration's course. */
export async function createScholarshipRows(
  tx: Prisma.TransactionClient,
  input: { studentId: string; registrationId: string; courseId: string; answers: ScholarshipAnswers },
) {
  const application = await tx.scholarshipApplication.create({
    data: {
      studentId: input.studentId,
      registrationId: input.registrationId,
      answers: input.answers,
      status: "PENDING",
    },
    select: { id: true }, // never the answers back: this runs for students
  });
  await tx.scholarshipApplicationCourse.create({
    data: { applicationId: application.id, courseId: input.courseId },
  });
}

/**
 * What follows a registration to another course or term, whoever changes it: a receipt that waits is
 * compared with the new amount (its file keeps its path and name), an application that waits is for the
 * new course, and so is the scholarship that covers it.
 */
export async function moveRegistrationRows(
  tx: Prisma.TransactionClient,
  input: { registrationId: string; fromCourseId: string; toCourseId: string; amountDue: number },
) {
  const { registrationId, fromCourseId, toCourseId, amountDue } = input;
  await tx.paymentSubmission.updateMany({ where: { registrationId, status: "PENDING" }, data: { amountExpected: amountDue } });
  if (toCourseId === fromCourseId) return;
  await tx.scholarshipApplicationCourse.updateMany({
    where: { application: { registrationId, status: "PENDING" }, courseId: fromCourseId },
    data: { courseId: toCourseId },
  });
  await tx.scholarshipGrant.updateMany({ where: { registrationId }, data: { courseId: toCourseId } });
}

/**
 * Every receipt of a registration, for deleting it. Read it after `lockRegistration`, so a receipt
 * that came in just before isn't missed.
 */
export async function receiptRows(tx: Prisma.TransactionClient, registrationId: string) {
  const payments = await tx.paymentSubmission.findMany({
    where: { registrationId },
    select: { id: true, receiptFile: { select: { id: true, path: true } } },
  });
  return {
    paymentIds: payments.map((payment) => payment.id),
    fileIds: payments.map((payment) => payment.receiptFile.id),
    storagePaths: payments.map((payment) => payment.receiptFile.path),
  };
}

/**
 * Deletes everything that belongs to a registration before the registration itself (cancel): its
 * payment, file and application rows, the messages remembered for it, and its flags, also those on
 * another course that say this one no longer fits the result there. A scholarship that covers it stays
 * with the student; it just no longer covers this course.
 */
export async function deleteRegistrationRows(
  tx: Prisma.TransactionClient,
  input: { registrationId: string; paymentIds: string[]; fileIds: string[]; scholarshipIds: string[] },
) {
  const { registrationId } = input;
  await tx.staffFlag.deleteMany({
    where: { OR: [{ registrationId }, { type: "RESULT_CONFLICT", note: { startsWith: conflictNoteStart(registrationId) } }] },
  });
  await tx.studentMessage.deleteMany({ where: { registrationId } });
  await tx.scholarshipGrant.updateMany({ where: { registrationId }, data: { registrationId: null } });
  if (input.paymentIds.length) {
    await tx.paymentSubmission.deleteMany({ where: { id: { in: input.paymentIds } } });
  }
  if (input.fileIds.length) {
    await tx.storedFile.deleteMany({ where: { id: { in: input.fileIds } } });
  }
  if (input.scholarshipIds.length) {
    await tx.scholarshipApplicationCourse.deleteMany({ where: { applicationId: { in: input.scholarshipIds } } });
    await tx.scholarshipApplication.deleteMany({ where: { id: { in: input.scholarshipIds } } });
  }
}

/** For whoever deletes a student: a scholarship that an Admin took back was never given, and doesn't keep them on file. */
export async function deleteUndoneScholarships(tx: Prisma.TransactionClient, studentId: string) {
  await tx.scholarshipGrant.deleteMany({ where: { studentId, undoneAt: { not: null } } });
}
