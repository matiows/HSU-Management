import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient, type CourseResult, type PaymentStatus, type RegistrationChoice, type StudentSource } from "@prisma/client";
import { createClient } from "@supabase/supabase-js";
import { createTestCourse, createTestTerm, removeTestData, testTermLabel } from "./helpers";

/** Helpers for the Payment review browser tests (Slice 7). */

const db = new PrismaClient();
const bucket = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from(process.env.SUPABASE_STORAGE_BUCKET ?? "hsu-files");

const FILES = {
  picture: { path: "../tests/fixtures/sample.jpg", ext: "jpg", mimeType: "image/jpeg" },
  pdf: { path: "../scripts/fixtures/local-sample-receipt.pdf", ext: "pdf", mimeType: "application/pdf" },
};

const folder = (tag: string) => `HSU/e2e/${tag}`;

/** A course and a term that hold one test's registrations. */
export async function createTermAndCourse(tag: string) {
  const course = await createTestCourse(tag);
  const term = await createTestTerm(testTermLabel(tag), [course.id]);
  const termCourse = await db.termCourse.findUniqueOrThrow({
    where: { termId_courseId: { termId: term.id, courseId: course.id } },
  });
  return { course, term, termCourse };
}

export type TestTerm = Awaited<ReturnType<typeof createTermAndCourse>>;

export async function createRegistration(
  tag: string,
  { term, termCourse }: TestTerm,
  options: {
    name?: string;
    choice?: RegistrationChoice;
    paymentStatus?: PaymentStatus;
    wantsScholarship?: boolean;
    claimsSponsorship?: boolean;
    paymentToken?: string;
    result?: CourseResult;
    createdAt?: Date;
    source?: StudentSource;
  } = {},
) {
  const { name = "Payer", source = "NEW_FORM", ...registration } = options;
  const student = await db.student.create({
    data: {
      firstName: name,
      lastName: tag,
      phone: "0911 000 111",
      email: `${name}.${tag}@example.com`.toLowerCase(),
      source,
      status: "PROSPECTIVE",
    },
  });
  const created = await db.registration.create({
    data: {
      studentId: student.id,
      termId: term.id,
      termCourseId: termCourse.id,
      choice: "NEW_STUDENT",
      feeAmount: 1600,
      amountDue: 1600,
      paymentStatus: "PENDING_REVIEW",
      editToken: randomUUID(),
      editTokenExpiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
      ...registration,
    },
  });
  if (created.claimsSponsorship) {
    await db.staffFlag.create({ data: { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId: created.id } });
  }
  return { student, registration: created, studentName: `${name} ${tag}` };
}

/** What a student writes about themselves: only Admins and Super Admins may ever see it. */
export const PRIVATE_ANSWER = "My family lost its income this year.";

/** "Consider me for a scholarship": the application that waits, on a registration made with `wantsScholarship`. */
export async function addApplication(
  registration: { id: string; studentId: string },
  courseId: string,
  { needReason = PRIVATE_ANSWER, createdAt }: { needReason?: string; createdAt?: Date } = {},
) {
  return db.scholarshipApplication.create({
    data: {
      studentId: registration.studentId,
      registrationId: registration.id,
      createdAt,
      answers: {
        situation: "not_employed",
        canPay: "part",
        needReason,
        courseHelp: "To teach the children of our church.",
        other: "Nothing else.",
      },
      courses: { create: { courseId } },
    },
  });
}

/** A picture of a receipt that no other test sends: what follows a picture's end isn't shown. */
export const ownPicture = () => Buffer.concat([readFileSync(join(__dirname, FILES.picture.path)), randomBytes(16)]);

/**
 * A waiting receipt on a registration, its file really in local Storage, stored as the site does it.
 * Each one is a file of its own; give two the same `body` for a receipt that was used twice.
 */
export async function addReceipt(
  tag: string,
  registration: { id: string; studentId: string },
  options: { createdAt?: Date; file?: keyof typeof FILES; body?: Buffer } = {},
) {
  const { path: source, ext, mimeType } = FILES[options.file ?? "picture"];
  const body = options.body ?? Buffer.concat([readFileSync(join(__dirname, source)), randomBytes(16)]);
  const fileName = `${randomUUID()}.${ext}`;
  const path = `${folder(tag)}/${fileName}`;
  const { error } = await bucket().upload(path, body, { contentType: mimeType });
  if (error) throw error;
  return db.paymentSubmission.create({
    data: {
      registration: { connect: { id: registration.id } },
      amountExpected: 1600,
      createdAt: options.createdAt,
      receiptFile: {
        create: {
          kind: "PAYMENT_RECEIPT",
          bucket: process.env.SUPABASE_STORAGE_BUCKET ?? "hsu-files",
          path,
          fileName,
          originalName: `slip.${ext}`,
          mimeType,
          sizeBytes: body.length,
          sha256: createHash("sha256").update(body).digest("hex"),
          student: { connect: { id: registration.studentId } },
        },
      },
    },
  });
}

/** A new student's registration with a waiting receipt, in a term of its own. */
export async function createWaitingReceipt(
  tag: string,
  options: Parameters<typeof createRegistration>[2] & Parameters<typeof addReceipt>[2] = {},
) {
  const { createdAt, file, body, ...registrationOptions } = options;
  const place = await createTermAndCourse(tag);
  const made = await createRegistration(tag, place, registrationOptions);
  const payment = await addReceipt(tag, made.registration, { createdAt, file, body });
  return { ...place, ...made, payment };
}

/** The secret address of a student's payment page, as the site makes it. */
export const newPaymentToken = () => randomBytes(32).toString("base64url");

/** A receipt that staff declined; the student has their payment link since then. */
export async function addDeclinedReceipt(
  tag: string,
  registration: { id: string; studentId: string },
  staffId: string,
  { at = new Date(), reason = "unreadable", ownWords }: { at?: Date; reason?: string; ownWords?: string } = {},
) {
  const receipt = await addReceipt(tag, registration, { createdAt: new Date(at.getTime() - 60_000) });
  await db.paymentSubmission.update({
    where: { id: receipt.id },
    data: {
      status: "DECLINED",
      reviewedById: staffId,
      reviewedAt: at,
      reviewReason: ownWords ? null : reason,
      reviewMessage: ownWords ?? null,
    },
  });
  const { paymentToken } = await db.registration.findUniqueOrThrow({ where: { id: registration.id } });
  await db.registration.update({
    where: { id: registration.id },
    data: { paymentStatus: "DECLINED", paymentToken: paymentToken ?? newPaymentToken() },
  });
  return receipt;
}

/** The student claimed a scholarship they don't have, and an Admin answered with the payment link. */
export async function addSentPaymentLink(registration: { id: string }, staffId: string, at = new Date()) {
  await db.registration.update({
    where: { id: registration.id },
    data: { paymentStatus: "NOT_SUBMITTED", paymentToken: newPaymentToken() },
  });
  await db.auditEntry.create({
    data: {
      staffUserId: staffId,
      action: "registration.sendPaymentLink",
      entityType: "Registration",
      entityId: registration.id,
      before: { paymentStatus: "AWAITING_SCHOLARSHIP" },
      after: { paymentStatus: "NOT_SUBMITTED" },
      createdAt: at,
    },
  });
}

/** Removes everything one test made, its files in Storage included. */
export async function removePaymentData(tag: string) {
  // Receipts sent through the real page lie in the term's folder.
  const sent = await db.storedFile.findMany({ where: { student: { lastName: tag } }, select: { path: true } });
  if (sent.length) await bucket().remove(sent.map((file) => file.path));
  await removeTestData(tag);
  // A cancelled registration leaves its student behind.
  await db.student.deleteMany({ where: { lastName: tag, registrations: { none: {} } } });
  const { data } = await bucket().list(folder(tag));
  if (data?.length) await bucket().remove(data.map((file) => `${folder(tag)}/${file.name}`));
}

export { db as paymentDb };
