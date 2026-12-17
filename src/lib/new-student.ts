import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  editTokenExpiry,
  emailForStore,
  feeSnapshot,
  findStarterCourse,
  isDuplicatePrimaryContact,
  listEligibleTerms,
  normalizePhoneDigits,
  parseNewStudentBasicInfo,
  type NewStudentBasicInput,
} from "@/lib/new-student-rules";
import { getSettings } from "@/lib/settings";

export type SupportContacts = {
  supportEmail: string | null;
  supportPhone: string | null;
  supportTelegram: string | null;
};

export type NewFormSubmitInput = NewStudentBasicInput & {
  termId: string;
};

export type NewFormSubmitSuccess = {
  studentId: string;
  registrationId: string;
  editToken: string;
  editTokenExpiresAt: Date;
  thankYouPath: string;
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
  | { ok: false; code: NewFormErrorCode; error: string; contacts: SupportContacts };

const DUPLICATE_MESSAGE =
  "We already have a student with this phone or email. Use the Existing student form, or contact support.";
const UNAVAILABLE_MESSAGE =
  "Registration is not open for new students right now. Please contact support if you need help.";
const INELIGIBLE_MESSAGE = "That term is not open for new student registration.";

function newEditToken(): string {
  return randomBytes(32).toString("base64url");
}

export function thankYouPathForToken(token: string): string {
  return `/register/new/thanks/${encodeURIComponent(token)}`;
}

async function supportContacts(): Promise<SupportContacts> {
  const settings = await getSettings();
  return {
    supportEmail: settings.supportEmail,
    supportPhone: settings.supportPhone,
    supportTelegram: settings.supportTelegram,
  };
}

function failSubmit(
  code: NewFormErrorCode,
  error: string,
  contacts: SupportContacts,
): NewFormSubmitResult {
  return { ok: false, code, error, contacts };
}

/** Catalog starter course plus open terms that include it (for the form and submit). */
export async function getNewFormEligibility(now = new Date()) {
  const courses = await db.course.findMany({
    select: { id: true, sequence: true, active: true, code: true, nameAm: true, nameEn: true },
    orderBy: { sequence: "asc" },
  });
  const starter = findStarterCourse(courses);
  if (!starter) {
    return { starter: null, eligibleTerms: [] as Awaited<ReturnType<typeof eligibleTermRows>> };
  }

  const terms = await db.term.findMany({
    where: { opensAt: { not: null } },
    include: { termCourses: { select: { courseId: true, id: true } } },
    orderBy: [{ startsOn: "desc" }, { createdAt: "desc" }],
  });
  const withCourses = terms.map((term) => ({
    ...term,
    courseIds: term.termCourses.map((tc) => tc.courseId),
  }));
  const eligible = listEligibleTerms(withCourses, starter.id, now);
  return { starter, eligibleTerms: eligibleTermRows(eligible, starter.id) };
}

function eligibleTermRows(
  terms: Array<{
    id: string;
    label: string;
    fee: number;
    termCourses: Array<{ id: string; courseId: string }>;
  }>,
  starterCourseId: string,
) {
  return terms.map((term) => {
    const termCourse = term.termCourses.find((tc) => tc.courseId === starterCourseId);
    if (!termCourse) throw new Error("eligible term missing starter term course");
    return {
      id: term.id,
      label: term.label,
      fee: term.fee,
      starterTermCourseId: termCourse.id,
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

/**
 * Creates a prospective NEW_FORM student and NEW_STUDENT registration in one
 * transaction. Initial create is not audited (student submission).
 */
export async function submitNewStudentForm(
  input: NewFormSubmitInput,
  now = new Date(),
): Promise<NewFormSubmitResult> {
  const contacts = await supportContacts();

  const parsed = parseNewStudentBasicInfo(input);
  if (!parsed.ok) return failSubmit("VALIDATION", parsed.error, contacts);

  const { starter, eligibleTerms } = await getNewFormEligibility(now);
  if (!starter || eligibleTerms.length === 0) {
    return failSubmit("UNAVAILABLE", UNAVAILABLE_MESSAGE, contacts);
  }

  const chosen = eligibleTerms.find((term) => term.id === input.termId);
  if (!chosen) return failSubmit("INELIGIBLE_TERM", INELIGIBLE_MESSAGE, contacts);

  const phoneDigits = normalizePhoneDigits(parsed.value.phone);
  const emailKey = parsed.value.email;
  const editToken = newEditToken();
  const editTokenExpiresAt = editTokenExpiry(now);
  const fees = feeSnapshot(chosen.fee);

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
          paymentStatus: "NOT_SUBMITTED",
          wantsScholarship: false,
          claimsSponsorship: false,
          editToken,
          editTokenExpiresAt,
        },
      });

      return { duplicate: false as const, student, registration };
    });

    if (created.duplicate) {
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
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return failSubmit("DUPLICATE", DUPLICATE_MESSAGE, contacts);
    }
    throw error;
  }
}
