import { Prisma } from "@prisma/client";
import { auditedLabeledChangeIn } from "@/lib/audit";
import { db, readAtOnce } from "@/lib/db";
import {
  editTokenExpiry,
  emailForStore,
  feeSnapshot,
  findStarterCourse,
  isDuplicatePrimaryContact,
  isEditTokenActive,
  listEligibleTerms,
  nextNewFormOpening,
  NEW_FORM_ACTOR_LABEL,
  normalizePhoneDigits,
  parseNewStudentBasicInfo,
  type NewStudentBasicInput,
} from "@/lib/new-student-rules";
import { thanksLines, type ThanksLine } from "@/lib/payment-rules";
import {
  activeBankExists,
  createReceiptRows,
  createScholarshipRows,
  deleteRegistrationRows,
  lockForStudent,
  newEditToken,
  openPaymentPath,
  receiptRows,
  receiptUploadError,
  removeStoredObjects,
  supportContacts,
  type SupportContacts,
} from "@/lib/registration-submit";
import { parseScholarshipAnswers, type ScholarshipAnswers } from "@/lib/scholarship-rules";
import { promoteTempReceipt, type StoredFileMetadata } from "@/lib/storage";
import {
  registeredTermStart,
  soonestFirst,
  termStartInfo,
  withWindows,
  type NextOpening,
  type TermStartInfo,
} from "@/lib/term-rules";

export type { SupportContacts };

export type ThankYouPathKind = "receipt" | "scholarship" | "both";

export type NewFormSubmitInput = NewStudentBasicInput & {
  termId: string;
  wantsScholarship?: boolean;
  bankAccountId?: string | null;
  tempReceiptPath?: string | null;
  originalReceiptName?: string | null;
  receiptMimeType?: string | null;
  scholarshipAnswers?: ScholarshipAnswers | null;
};

export type NewFormSubmitSuccess = {
  studentId: string;
  registrationId: string;
  editToken: string;
  editTokenExpiresAt: Date;
  thankYouPath: string;
  thankYouPathKind: ThankYouPathKind;
  summary: {
    firstName: string;
    middleName: string | null;
    lastName: string;
    phone: string;
    email: string;
    termLabel: string;
    courseNameAm: string;
    courseNameEn: string;
  };
};

export type NewFormErrorCode = "UNAVAILABLE" | "DUPLICATE" | "VALIDATION" | "INELIGIBLE_TERM";

export type NewFormSubmitResult =
  | { ok: true; value: NewFormSubmitSuccess }
  | {
      ok: false;
      code: NewFormErrorCode;
      error: string;
      contacts: SupportContacts;
      /** UNAVAILABLE only: what the closed message names, if an opening is planned. */
      nextOpening?: NextOpening | null;
    };

const DUPLICATE_MESSAGE =
  "We already have a student with this phone or email. Use the Existing student form, or contact support.";
const UNAVAILABLE_MESSAGE =
  "Registration is not open for new students right now. Please contact support if you need help.";
const INELIGIBLE_MESSAGE = "That term is not open for new student registration.";

export function thankYouPathForToken(token: string): string {
  return `/register/new/thanks/${encodeURIComponent(token)}`;
}

function failSubmit(
  code: NewFormErrorCode,
  error: string,
  contacts: SupportContacts,
): NewFormSubmitResult {
  return { ok: false, code, error, contacts };
}

/**
 * Catalog starter course plus the terms open for new students that include it, soonest start
 * first (for the form and submit), and the next one to open (for the closed message).
 */
export async function getNewFormEligibility(now = new Date()) {
  const courses = await db.course.findMany({
    select: { id: true, sequence: true, active: true, code: true, nameAm: true, nameEn: true },
    orderBy: { sequence: "asc" },
  });
  const starter = findStarterCourse(courses);
  if (!starter) {
    return { starter: null, eligibleTerms: [] as Awaited<ReturnType<typeof eligibleTermRows>>, nextOpening: null };
  }

  // Every term: one that opens by itself has no saved opening time, and needs the dates of the term before it.
  const terms = await db.term.findMany({ include: { termCourses: { select: { courseId: true, id: true } } } });
  const withCourses = soonestFirst(withWindows(terms)).map((term) => ({
    ...term,
    courseIds: term.termCourses.map((tc) => tc.courseId),
  }));
  const eligible = listEligibleTerms(withCourses, starter.id, now);
  return {
    starter,
    eligibleTerms: eligibleTermRows(eligible, starter.id, now),
    nextOpening: nextNewFormOpening(withCourses, starter.id, now),
  };
}

function eligibleTermRows(
  terms: Array<{
    id: string;
    label: string;
    fee: number;
    startsOn: Date;
    termCourses: Array<{ id: string; courseId: string }>;
  }>,
  starterCourseId: string,
  now: Date,
) {
  return terms.map((term) => {
    const termCourse = term.termCourses.find((tc) => tc.courseId === starterCourseId);
    if (!termCourse) throw new Error("eligible term missing starter term course");
    return {
      id: term.id,
      label: term.label,
      fee: term.fee,
      starterTermCourseId: termCourse.id,
      ...termStartInfo(term, now),
    };
  });
}

/** True when primary phone or email already belongs to another student. */
export async function primaryContactTaken(phone: string, email: string): Promise<boolean> {
  const others = await db.student.findMany({
    select: { id: true, phone: true, email: true },
  });
  return isDuplicatePrimaryContact({ phone, email }, others);
}

/** Blur helpers: check one primary field at a time. */
export async function primaryPhoneTaken(phone: string): Promise<boolean> {
  const digits = normalizePhoneDigits(phone);
  if (digits.length < 9) return false;
  const others = await db.student.findMany({ select: { phone: true } });
  return others.some((other) => other.phone && normalizePhoneDigits(other.phone) === digits);
}

export async function primaryEmailTaken(email: string): Promise<boolean> {
  if (!email.trim()) return false;
  const key = emailForStore(email);
  const others = await db.student.findMany({ select: { email: true } });
  return others.some((other) => other.email && emailForStore(other.email) === key);
}

function thankYouPathKind(input: {
  wantsScholarship: boolean;
  hasReceipt: boolean;
}): ThankYouPathKind {
  if (input.wantsScholarship && input.hasReceipt) return "both";
  if (input.wantsScholarship) return "scholarship";
  return "receipt";
}

/**
 * Creates a prospective NEW_FORM student and NEW_STUDENT registration in one
 * transaction, plus payment / scholarship rows for Track B. Initial create is
 * not audited (student submission).
 */
export async function submitNewStudentForm(
  input: NewFormSubmitInput,
  now = new Date(),
): Promise<NewFormSubmitResult> {
  const contacts = await supportContacts();

  const parsed = parseNewStudentBasicInfo(input);
  if (!parsed.ok) return failSubmit("VALIDATION", parsed.error, contacts);

  const wantsScholarship = Boolean(input.wantsScholarship);
  const tempReceiptPath = input.tempReceiptPath?.trim() || null;
  const hasReceipt = Boolean(tempReceiptPath);

  if (!wantsScholarship && !hasReceipt) {
    return failSubmit("VALIDATION", "Upload a receipt, or apply for a scholarship.", contacts);
  }

  let scholarshipAnswers: ScholarshipAnswers | null = null;
  if (wantsScholarship) {
    if (!input.scholarshipAnswers) {
      return failSubmit("VALIDATION", "Please answer all scholarship questions.", contacts);
    }
    const answers = parseScholarshipAnswers(input.scholarshipAnswers);
    if (!answers.ok) {
      return failSubmit("VALIDATION", "Please answer all scholarship questions.", contacts);
    }
    scholarshipAnswers = answers.value;
  }

  const receiptError = receiptUploadError(input);
  if (receiptError) return failSubmit("VALIDATION", receiptError, contacts);

  const { starter, eligibleTerms, nextOpening } = await getNewFormEligibility(now);
  if (!starter || eligibleTerms.length === 0) {
    return { ok: false, code: "UNAVAILABLE", error: UNAVAILABLE_MESSAGE, contacts, nextOpening };
  }

  const chosen = eligibleTerms.find((term) => term.id === input.termId);
  if (!chosen) return failSubmit("INELIGIBLE_TERM", INELIGIBLE_MESSAGE, contacts);

  if (input.bankAccountId && !(await activeBankExists(input.bankAccountId))) {
    return failSubmit("VALIDATION", "That bank account is not available.", contacts);
  }

  const phoneDigits = normalizePhoneDigits(parsed.value.phone);
  const emailKey = parsed.value.email;
  const editToken = newEditToken();
  const editTokenExpiresAt = editTokenExpiry(now);
  const fees = feeSnapshot(chosen.fee);
  const paymentStatus = wantsScholarship && !hasReceipt ? "AWAITING_SCHOLARSHIP" : "PENDING_REVIEW";
  const pathKind = thankYouPathKind({ wantsScholarship, hasReceipt });

  // Promote before the DB write so we never store a PaymentSubmission without a file.
  // On DB failure / duplicate, delete the final object so Storage is not left orphaned.
  let promotedPath: string | null = null;
  let promotedFile: StoredFileMetadata | null = null;

  if (hasReceipt && tempReceiptPath) {
    const result = await promoteTempReceipt({
      tempPath: tempReceiptPath,
      originalName: input.originalReceiptName!.trim(),
      mimeType: input.receiptMimeType!.trim(),
      // Real student id is written on StoredFile after create; path/name do not use it.
      studentId: "pending",
      firstName: parsed.value.firstName,
      middleName: parsed.value.middleName,
      lastName: parsed.value.lastName,
      termLabel: chosen.label,
      courseCode: starter.code,
      at: now,
    });
    if (!result.ok) return failSubmit("VALIDATION", result.error, contacts);
    promotedFile = result.value;
    promotedPath = promotedFile.path;
  }

  try {
    const created = await db.$transaction(async (tx) => {
      // Serialize concurrent submits that share the same phone digits or email.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`new-form-phone:${phoneDigits}`}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`new-form-email:${emailKey}`}))`;

      const others = await tx.student.findMany({
        select: { id: true, phone: true, email: true },
      });
      if (isDuplicatePrimaryContact({ phone: parsed.value.phone, email: parsed.value.email }, others)) {
        return { duplicate: true as const };
      }

      const student = await tx.student.create({
        data: {
          firstName: parsed.value.firstName,
          middleName: parsed.value.middleName,
          lastName: parsed.value.lastName,
          phone: parsed.value.phone,
          email: parsed.value.email,
          status: "PROSPECTIVE",
          source: "NEW_FORM",
        },
      });

      const registration = await tx.registration.create({
        data: {
          studentId: student.id,
          termId: chosen.id,
          termCourseId: chosen.starterTermCourseId,
          choice: "NEW_STUDENT",
          feeAmount: fees.feeAmount,
          amountDue: fees.amountDue,
          scholarshipPercent: 0,
          paymentStatus,
          wantsScholarship,
          claimsSponsorship: false,
          editToken,
          editTokenExpiresAt,
        },
      });

      if (promotedFile) {
        await createReceiptRows(tx, {
          file: promotedFile,
          studentId: student.id,
          registrationId: registration.id,
          bankAccountId: input.bankAccountId || null,
          amountExpected: fees.amountDue,
        });
      }

      if (wantsScholarship && scholarshipAnswers) {
        await createScholarshipRows(tx, {
          studentId: student.id,
          registrationId: registration.id,
          courseId: starter.id,
          answers: scholarshipAnswers,
        });
      }

      return { duplicate: false as const, student, registration };
    });

    if (created.duplicate) {
      if (promotedPath) await removeStoredObjects([promotedPath]);
      return failSubmit("DUPLICATE", DUPLICATE_MESSAGE, contacts);
    }

    return {
      ok: true,
      value: {
        studentId: created.student.id,
        registrationId: created.registration.id,
        editToken,
        editTokenExpiresAt,
        thankYouPath: thankYouPathForToken(editToken),
        thankYouPathKind: pathKind,
        summary: {
          firstName: created.student.firstName,
          middleName: created.student.middleName,
          lastName: created.student.lastName,
          phone: created.student.phone ?? parsed.value.phone,
          email: created.student.email ?? parsed.value.email,
          termLabel: chosen.label,
          courseNameAm: starter.nameAm,
          courseNameEn: starter.nameEn,
        },
      },
    };
  } catch (error) {
    if (promotedPath) await removeStoredObjects([promotedPath]);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return failSubmit("DUPLICATE", DUPLICATE_MESSAGE, contacts);
    }
    throw error;
  }
}

export type ThankYouView =
  | {
      status: "editable" | "readonly";
      registrationId: string;
      studentId: string;
      summary: NewFormSubmitSuccess["summary"];
      /** When their term starts or started; null once it is over. */
      termStart: TermStartInfo | null;
      statusLines: ThanksLine[];
      /** Their payment page, once staff sent the link and while it still takes a receipt. */
      paymentPath: string | null;
      eligibleTerms: Array<{ id: string; label: string; fee: number } & TermStartInfo>;
      currentTermId: string;
      contacts: SupportContacts;
      editToken: string;
    }
  | {
      status: "cancelled" | "missing";
      contacts: SupportContacts;
    };

async function loadRegistrationByToken(token: string) {
  return readAtOnce((tx) =>
    tx.registration.findUnique({
      where: { editToken: token },
      // Students never learn who enrolled them.
      omit: { enrolledOnHsuById: true },
      include: {
        student: true,
        term: true,
        termCourse: { include: { course: true } },
        scholarshipApplications: true,
      },
    }),
  );
}

export async function getThankYouByToken(token: string, now = new Date()): Promise<ThankYouView> {
  const contacts = await supportContacts();
  const registration = await loadRegistrationByToken(token);
  if (!registration) return { status: "missing", contacts };

  const { starter, eligibleTerms } = await getNewFormEligibility(now);
  const summary = {
    firstName: registration.student.firstName,
    middleName: registration.student.middleName,
    lastName: registration.student.lastName,
    phone: registration.student.phone ?? "",
    email: registration.student.email ?? "",
    termLabel: registration.term.label,
    courseNameAm: registration.termCourse.course.nameAm,
    courseNameEn: registration.termCourse.course.nameEn,
  };

  const editable = isEditTokenActive(registration, now);
  return {
    status: editable ? "editable" : "readonly",
    registrationId: registration.id,
    studentId: registration.studentId,
    summary,
    termStart: registeredTermStart(registration.term, now),
    // The New form has no "I already have a scholarship".
    statusLines: thanksLines({ ...registration, claimOpen: false }),
    paymentPath: openPaymentPath(registration),
    eligibleTerms: starter
      ? eligibleTerms.map(({ id, label, fee, startsOn, started }) => ({ id, label, fee, startsOn, started }))
      : [],
    currentTermId: registration.termId,
    contacts,
    editToken: token,
  };
}

export type EditNewFormInput = NewStudentBasicInput & {
  termId: string;
};

export type EditNewFormResult =
  | { ok: true }
  | { ok: false; code: NewFormErrorCode | "EXPIRED"; error: string; contacts: SupportContacts };

export async function editNewFormByToken(
  token: string,
  input: EditNewFormInput,
  now = new Date(),
): Promise<EditNewFormResult> {
  const contacts = await supportContacts();
  const expired = {
    ok: false,
    code: "EXPIRED",
    error: "This response can no longer be edited.",
    contacts,
  } satisfies EditNewFormResult;
  const registration = await loadRegistrationByToken(token);
  if (!registration || !isEditTokenActive(registration, now)) return expired;

  const parsed = parseNewStudentBasicInfo(input);
  if (!parsed.ok) return { ok: false, code: "VALIDATION", error: parsed.error, contacts };

  const { starter, eligibleTerms } = await getNewFormEligibility(now);
  if (!starter) {
    return { ok: false, code: "UNAVAILABLE", error: UNAVAILABLE_MESSAGE, contacts };
  }

  const termChanging = input.termId !== registration.termId;
  let chosen = eligibleTerms.find((term) => term.id === input.termId);
  if (termChanging) {
    if (!chosen) return { ok: false, code: "INELIGIBLE_TERM", error: INELIGIBLE_MESSAGE, contacts };
  } else {
    // Current term may have closed; basic-info edit still allowed without moving term.
    chosen =
      chosen ??
      ({
        id: registration.termId,
        label: registration.term.label,
        fee: registration.feeAmount,
        starterTermCourseId: registration.termCourseId,
      } as (typeof eligibleTerms)[number]);
  }

  const phoneDigits = normalizePhoneDigits(parsed.value.phone);
  const emailKey = parsed.value.email;

  try {
    const editable = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`new-form-phone:${phoneDigits}`}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`new-form-email:${emailKey}`}))`;
      if ((await lockForStudent(tx, registration, now)) !== "editable") return false;

      const others = await tx.student.findMany({
        where: { id: { not: registration.studentId } },
        select: { id: true, phone: true, email: true },
      });
      if (isDuplicatePrimaryContact({ phone: parsed.value.phone, email: parsed.value.email }, others)) {
        throw new DuplicateContactError();
      }

      const studentBefore = {
        firstName: registration.student.firstName,
        middleName: registration.student.middleName,
        lastName: registration.student.lastName,
        phone: registration.student.phone,
        email: registration.student.email,
      };
      const studentAfter = {
        firstName: parsed.value.firstName,
        middleName: parsed.value.middleName,
        lastName: parsed.value.lastName,
        phone: parsed.value.phone,
        email: parsed.value.email,
      };

      await auditedLabeledChangeIn(
        tx,
        {
          actorLabel: NEW_FORM_ACTOR_LABEL,
          action: "student.newForm.edit",
          entityType: "Student",
          entityId: registration.studentId,
        },
        async (inner) => {
          await inner.student.update({
            where: { id: registration.studentId },
            data: studentAfter,
          });
          return { before: studentBefore, after: studentAfter, result: undefined };
        },
      );

      if (termChanging && chosen) {
        const fees = feeSnapshot(chosen.fee);
        await auditedLabeledChangeIn(
          tx,
          {
            actorLabel: NEW_FORM_ACTOR_LABEL,
            action: "registration.newForm.edit",
            entityType: "Registration",
            entityId: registration.id,
          },
          async (inner) => {
            const updated = await inner.registration.update({
              where: { id: registration.id },
              data: {
                termId: chosen.id,
                termCourseId: chosen.starterTermCourseId,
                feeAmount: fees.feeAmount,
                amountDue: fees.amountDue,
                scholarshipPercent: 0,
              },
            });
            // Pending receipts keep the same Storage path/name; only amountExpected updates.
            await inner.paymentSubmission.updateMany({
              where: { registrationId: registration.id, status: "PENDING" },
              data: { amountExpected: fees.amountDue },
            });
            return {
              before: {
                termId: registration.termId,
                feeAmount: registration.feeAmount,
                amountDue: registration.amountDue,
              },
              after: {
                termId: updated.termId,
                feeAmount: updated.feeAmount,
                amountDue: updated.amountDue,
              },
              result: undefined,
            };
          },
        );
      }
      return true;
    });
    if (!editable) return expired;
  } catch (error) {
    if (error instanceof DuplicateContactError) {
      return { ok: false, code: "DUPLICATE", error: DUPLICATE_MESSAGE, contacts };
    }
    throw error;
  }

  return { ok: true };
}

class DuplicateContactError extends Error {
  constructor() {
    super("duplicate");
    this.name = "DuplicateContactError";
  }
}

export type CancelNewFormResult =
  | { ok: true; deletedStudent: boolean }
  | { ok: false; code: "EXPIRED" | "MISSING"; error: string; contacts: SupportContacts };

export async function cancelNewFormByToken(
  token: string,
  now = new Date(),
): Promise<CancelNewFormResult> {
  const contacts = await supportContacts();
  const missing = {
    ok: false,
    code: "MISSING",
    error: "This registration was already cancelled.",
    contacts,
  } satisfies CancelNewFormResult;
  const expired = {
    ok: false,
    code: "EXPIRED",
    error: "This response can no longer be cancelled.",
    contacts,
  } satisfies CancelNewFormResult;
  const registration = await loadRegistrationByToken(token);
  if (!registration) return missing;
  if (!isEditTokenActive(registration, now)) return expired;

  const studentId = registration.studentId;
  const otherRegs = await db.registration.count({
    where: { studentId, id: { not: registration.id } },
  });
  const deleteStudent = otherRegs === 0 && registration.student.source === "NEW_FORM";
  const scholarshipIds = registration.scholarshipApplications.map((app) => app.id);

  let storagePaths: string[] = [];
  const state = await db.$transaction(async (tx) => {
    const locked = await lockForStudent(tx, registration, now);
    if (locked !== "editable") return locked;
    const receipts = await receiptRows(tx, registration.id);
    storagePaths = receipts.storagePaths;
    await auditedLabeledChangeIn(
      tx,
      {
        actorLabel: NEW_FORM_ACTOR_LABEL,
        action: "registration.newForm.cancel",
        entityType: "Registration",
        entityId: registration.id,
      },
      async (inner) => {
        await deleteRegistrationRows(inner, {
          registrationId: registration.id,
          paymentIds: receipts.paymentIds,
          fileIds: receipts.fileIds,
          scholarshipIds,
        });
        await inner.registration.delete({ where: { id: registration.id } });
        return {
          before: {
            studentId,
            termId: registration.termId,
            editToken: registration.editToken,
          },
          after: { cancelled: true },
          result: undefined,
        };
      },
    );

    if (deleteStudent) {
      await auditedLabeledChangeIn(
        tx,
        {
          actorLabel: NEW_FORM_ACTOR_LABEL,
          action: "student.newForm.cancel",
          entityType: "Student",
          entityId: studentId,
        },
        async (inner) => {
          const before = {
            firstName: registration.student.firstName,
            lastName: registration.student.lastName,
            email: registration.student.email,
            phone: registration.student.phone,
            source: registration.student.source,
          };
          await inner.student.delete({ where: { id: studentId } });
          return { before, after: { deleted: true }, result: undefined };
        },
      );
    }
    return locked;
  });
  if (state !== "editable") return state === "gone" ? missing : expired;

  await removeStoredObjects(storagePaths);

  return { ok: true, deletedStudent: deleteStudent };
}

