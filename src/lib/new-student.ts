import { Prisma } from "@prisma/client";
import { isUniqueViolation } from "@/lib/admin-actor";
import { auditedLabeledChangeIn } from "@/lib/audit";
import { correctFlagsAbout } from "@/lib/course-change";
import { feesAfterChange } from "@/lib/course-change-rules";
import { db, readAtOnce } from "@/lib/db";
import {
  editTokenExpiry,
  emailForStore,
  feeSnapshot,
  findStarterCourse,
  isDuplicatePrimaryContact,
  isEditTokenActive,
  isValidNewStudentPhone,
  listEligibleTerms,
  nextNewFormOpening,
  NEW_FORM_ACTOR_LABEL,
  parseNewStudentBasicInfo,
  type NewStudentBasicInput,
} from "@/lib/new-student-rules";
import { statusForStudent, thanksLines, type ThanksLine } from "@/lib/payment-rules";
import {
  activeBankExists,
  createReceiptRows,
  createScholarshipRows,
  deleteRegistrationRows,
  deleteUndoneScholarships,
  lockForStudent,
  lockStudentRegistrations,
  lockStudentStatus,
  lockStudentWhole,
  newEditToken,
  openPaymentPath,
  receiptRows,
  receiptUploadError,
  removeStoredObjects,
  supportContacts,
  type SupportContacts,
} from "@/lib/registration-submit";
import { parseScholarshipAnswers, type ScholarshipAnswers } from "@/lib/scholarship-rules";
import { statusWithoutCover } from "@/lib/scholarships";
import { promoteTempReceipt, type StoredFileMetadata } from "@/lib/storage";
import { phoneKey } from "@/lib/student-directory-rules";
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
  if (!starter) return { starter: null, eligibleTerms: [] as EligibleTerm[], nextOpening: null };
  return { starter, ...(await termsWithCourse(starter.id, now)) };
}

/** The terms open for new students that include this course, soonest start first, and the next one to open. */
async function termsWithCourse(courseId: string, now: Date) {
  // Every term: one that opens by itself has no saved opening time, and needs the dates of the term before it.
  const terms = await db.term.findMany({ include: { termCourses: { select: { courseId: true, id: true } } } });
  const withCourses = soonestFirst(withWindows(terms)).map((term) => ({
    ...term,
    courseIds: term.termCourses.map((tc) => tc.courseId),
  }));
  return {
    eligibleTerms: eligibleTermRows(listEligibleTerms(withCourses, courseId, now), courseId, now),
    nextOpening: nextNewFormOpening(withCourses, courseId, now),
  };
}

type EligibleTerm = ReturnType<typeof eligibleTermRows>[number];

function eligibleTermRows(
  terms: Array<{
    id: string;
    label: string;
    fee: number;
    startsOn: Date;
    termCourses: Array<{ id: string; courseId: string }>;
  }>,
  courseId: string,
  now: Date,
) {
  return terms.map((term) => {
    const termCourse = term.termCourses.find((tc) => tc.courseId === courseId);
    if (!termCourse) throw new Error("eligible term without the course");
    return {
      id: term.id,
      label: term.label,
      fee: term.fee,
      termCourseId: termCourse.id,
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
  if (!isValidNewStudentPhone(phone)) return false;
  const others = await db.student.findMany({ select: { phone: true } });
  return others.some((other) => phoneKey(other.phone) === phoneKey(phone));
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

  const samePhone = phoneKey(parsed.value.phone);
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
      // Serialize concurrent submits that share the same phone, however it is written, or email.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`new-form-phone:${samePhone}`}))`;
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
          termCourseId: chosen.termCourseId,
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
      /** Goes back with an edit or a cancel (`seenTermCourseId`): staff may change the registration meanwhile. */
      termCourseId: string;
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
        student: { include: { registrations: { select: { id: true, termId: true } } } },
        term: true,
        termCourse: { include: { course: true } },
        // Never the answers: they are private, and only staff who decide read them.
        scholarshipApplications: { select: { id: true, status: true } },
        grant: { select: { paymentStatusBefore: true, grantedById: true } },
      },
    }),
  );
}

type TokenRegistration = NonNullable<Awaited<ReturnType<typeof loadRegistrationByToken>>>;

/**
 * The terms this student can change to: open for new students, and without another course of theirs.
 * They keep their course, which staff may have changed; only a retired one makes way for the first course.
 */
async function termsToChangeTo({ id, student, termCourse: { course } }: TokenRegistration, now: Date): Promise<EligibleTerm[]> {
  const { eligibleTerms } = course.active ? await termsWithCourse(course.id, now) : await getNewFormEligibility(now);
  const taken = student.registrations.filter((other) => other.id !== id).map((other) => other.termId);
  return eligibleTerms.filter((term) => !taken.includes(term.id));
}

export async function getThankYouByToken(token: string, now = new Date()): Promise<ThankYouView> {
  const contacts = await supportContacts();
  const registration = await loadRegistrationByToken(token);
  if (!registration) return { status: "missing", contacts };

  const terms = await termsToChangeTo(registration, now);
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
  const seen = { ...registration, paymentStatus: statusForStudent(registration) };
  return {
    status: editable ? "editable" : "readonly",
    registrationId: registration.id,
    studentId: registration.studentId,
    summary,
    termStart: registeredTermStart(registration.term, now),
    // The New form has no "I already have a scholarship".
    statusLines: thanksLines({ ...seen, claimOpen: false }),
    paymentPath: openPaymentPath(seen),
    eligibleTerms: terms.map(({ id, label, fee, startsOn, started }) => ({ id, label, fee, startsOn, started })),
    currentTermId: registration.termId,
    termCourseId: registration.termCourseId,
    contacts,
    editToken: token,
  };
}

export type EditNewFormInput = NewStudentBasicInput & {
  termId: string;
  /** The course in a term that the page showed as theirs. */
  seenTermCourseId?: string;
};

const MOVED = "The course or term of this registration was changed.";

export type EditNewFormResult =
  | { ok: true }
  /** `MOVED`: staff changed the course or term since the page was opened. */
  | { ok: false; code: NewFormErrorCode | "EXPIRED" | "MOVED"; error: string; contacts: SupportContacts };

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
  const moved = { ok: false, code: "MOVED", error: MOVED, contacts } satisfies EditNewFormResult;
  const { seenTermCourseId = registration.termCourseId } = input;
  if (seenTermCourseId !== registration.termCourseId) return moved;

  const parsed = parseNewStudentBasicInfo(input);
  if (!parsed.ok) return { ok: false, code: "VALIDATION", error: parsed.error, contacts };

  // The current term may have closed, or never been open to them; their details can be edited all the same.
  const termChanging = input.termId !== registration.termId;
  const ineligible = { ok: false, code: "INELIGIBLE_TERM", error: INELIGIBLE_MESSAGE, contacts } satisfies EditNewFormResult;
  const chosen = termChanging ? (await termsToChangeTo(registration, now)).find((term) => term.id === input.termId) : null;
  if (termChanging && !chosen) return ineligible;

  const samePhone = phoneKey(parsed.value.phone);
  const emailKey = parsed.value.email;

  try {
    const state = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`new-form-phone:${samePhone}`}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`new-form-email:${emailKey}`}))`;
      // All of them, before the one: a result of another course may be saved at the same moment.
      if (chosen) await lockStudentRegistrations(tx, registration.studentId);
      const locked = await lockForStudent(tx, registration, now);
      if (locked !== "editable") return locked;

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

      if (chosen) {
        const current = await tx.registration.findUniqueOrThrow({
          where: { id: registration.id },
          select: { paymentStatus: true, feeAmount: true, amountDue: true },
        });
        const fees = feesAfterChange({ termId: registration.termId, ...current }, chosen);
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
              data: { termId: chosen.id, termCourseId: chosen.termCourseId, ...fees },
            });
            // Pending receipts keep the same Storage path/name; only amountExpected updates.
            await inner.paymentSubmission.updateMany({
              where: { registrationId: registration.id, status: "PENDING" },
              data: { amountExpected: fees.amountDue },
            });
            await correctFlagsAbout(inner, registration);
            return {
              before: {
                termId: registration.termId,
                feeAmount: current.feeAmount,
                amountDue: current.amountDue,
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
      return locked;
    });
    if (state !== "editable") return state === "moved" ? moved : expired;
  } catch (error) {
    if (error instanceof DuplicateContactError) {
      return { ok: false, code: "DUPLICATE", error: DUPLICATE_MESSAGE, contacts };
    }
    // Registered for that term another way, or moved there by staff, at the same moment.
    if (isUniqueViolation(error)) return ineligible;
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
  | { ok: false; code: "EXPIRED" | "MISSING" | "MOVED"; error: string; contacts: SupportContacts };

/** `seenTermCourseId`: the course in a term that the page showed; another one by now isn't cancelled before they have seen it. */
export async function cancelNewFormByToken(
  token: string,
  now = new Date(),
  seenTermCourseId?: string,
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
  const scholarshipIds = registration.scholarshipApplications.map((app) => app.id);

  let storagePaths: string[] = [];
  let deleteStudent = false;
  const state = await db.$transaction(async (tx) => {
    const locked = await lockForStudent(tx, registration, now, seenTermCourseId);
    if (locked !== "editable") return locked;
    // The link of a course that the site covered on the Existing form opens here too.
    const covered = await tx.registration.count({ where: { id: registration.id, paymentStatus: "COVERED_BY_SCHOLARSHIP" } });
    const statusBefore = covered ? await lockStudentStatus(tx, studentId) : undefined;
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
        const studentStatus = statusBefore && (await statusWithoutCover(inner, { registrationId: registration.id, studentId, now: statusBefore }));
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
            studentStatus: statusBefore,
          },
          after: { cancelled: true, studentStatus },
          result: undefined,
        };
      },
    );

    // A student who is only here because of this form goes too, but never together with a scholarship an
    // Admin gave them: then the student stays. Under their lock, as it may be given at this moment.
    // One that an Admin took back was never given: it goes with them.
    if (registration.student.source === "NEW_FORM" && (await lockStudentWhole(tx, studentId))) {
      deleteStudent =
        (await tx.registration.count({ where: { studentId } })) === 0 &&
        (await tx.scholarshipGrant.count({ where: { studentId, undoneAt: null } })) === 0;
    }
    if (deleteStudent) {
      await deleteUndoneScholarships(tx, studentId);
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
  if (state === "moved") return { ok: false, code: "MOVED", error: MOVED, contacts };
  if (state !== "editable") return state === "gone" ? missing : expired;

  await removeStoredObjects(storagePaths);

  return { ok: true, deletedStudent: deleteStudent };
}

