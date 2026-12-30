import type { ScholarshipStatus } from "@prisma/client";
import { windowState, type TermWindow } from "@/lib/catalog-rules";
import { fail, ok, type Result } from "@/lib/result";
import { digitsOnly, PHONE_MATCH_DIGITS, phoneKey } from "@/lib/student-directory-rules";
import { nextOpening, type NextOpening } from "@/lib/term-rules";

/** Same basic shape as staff profile email checks. */
const EMAIL_SHAPE = /^\S+@\S+\.\S+$/;

/** How long the thank-you edit token stays valid after submit. */
export const EDIT_TOKEN_HOURS = 48;

export type CatalogCourseRef = {
  id: string;
  sequence: number;
  active: boolean;
};

export type TermEligibilityRef = TermWindow & {
  id: string;
  /** Course ids attached to this term. */
  courseIds: string[];
};

export type PrimaryContactCandidate = {
  phone: string;
  email: string;
};

export type OtherPrimaryContacts = {
  id: string;
  phone: string | null;
  email: string | null;
  secondaryPhone?: string | null;
  secondaryEmail?: string | null;
};

export type FeeSnapshot = {
  feeAmount: number;
  amountDue: number;
};

/** First active catalog course by Admin position (`sequence`); retired courses skipped. */
export function findStarterCourse<T extends CatalogCourseRef>(courses: T[]): T | null {
  const active = courses.filter((c) => c.active).sort((a, b) => a.sequence - b.sequence);
  return active[0] ?? null;
}

/**
 * Terms open for new students that include the starter course.
 * An empty list means New-form registration is unavailable.
 */
export function listEligibleTerms<T extends TermEligibilityRef>(
  terms: T[],
  starterCourseId: string,
  now: Date,
): T[] {
  return terms.filter((term) => {
    if (windowState(term, "new", now).state !== "open") return false;
    return term.courseIds.includes(starterCourseId);
  });
}

/** The next term to open for new students that includes the starter course, for the closed message. */
export function nextNewFormOpening(
  terms: (TermEligibilityRef & { label: string })[],
  starterCourseId: string,
  now: Date,
): NextOpening | null {
  return nextOpening(
    terms.filter((term) => term.courseIds.includes(starterCourseId)),
    "new",
    now,
  );
}

/** Digits only — spaces, dashes, leading `+`, and other punctuation removed. */
export function normalizePhoneDigits(value: string): string {
  return digitsOnly(value);
}

/** At least 9 digits after stripping spaces, dashes, and a leading `+`. */
export function isValidNewStudentPhone(value: string): boolean {
  return normalizePhoneDigits(value).length >= PHONE_MATCH_DIGITS;
}

export function isValidEmailShape(value: string): boolean {
  const trimmed = value.trim();
  return Boolean(trimmed) && EMAIL_SHAPE.test(trimmed);
}

/** Primary email as stored: trimmed and lowercased. */
export function emailForStore(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * True when another student has the candidate's primary phone (`phoneKey`, so also when one is written
 * with 0 and the other with the country code) or primary email (lowercased). Secondary contacts are
 * ignored.
 */
export function isDuplicatePrimaryContact(
  candidate: PrimaryContactCandidate,
  others: OtherPrimaryContacts[],
): boolean {
  const phone = phoneKey(candidate.phone);
  const emailKey = emailForStore(candidate.email);
  return others.some((other) => {
    if (phone && phoneKey(other.phone) === phone) return true;
    if (emailKey && other.email && emailForStore(other.email) === emailKey) return true;
    return false;
  });
}

/** Track A fee snapshot: no scholarship %, so amount due equals the term fee. */
export function feeSnapshot(termFee: number): FeeSnapshot {
  return { feeAmount: termFee, amountDue: termFee };
}

export type NewStudentBasicInput = {
  firstName: string;
  middleName: string;
  lastName: string;
  phone: string;
  email: string;
};

export type NewStudentBasicInfo = {
  firstName: string;
  middleName: string | null;
  /** Empty string when the student only gave a middle name (DB column is required). */
  lastName: string;
  phone: string;
  email: string;
};

/**
 * Required: first name, phone, email, and at least one of middle or last.
 * Email is lowercased for storage; phone is trimmed as entered.
 */
export function parseNewStudentBasicInfo(input: NewStudentBasicInput): Result<NewStudentBasicInfo> {
  const firstName = input.firstName.trim();
  const middleName = input.middleName.trim();
  const lastName = input.lastName.trim();
  const phone = input.phone.trim();
  const emailRaw = input.email.trim();

  if (!firstName) return fail("Enter your first name.");
  if (!middleName && !lastName) return fail("Enter your middle name or last name.");
  if (!phone) return fail("Enter your phone number.");
  if (!isValidNewStudentPhone(phone)) return fail("Enter a phone number with at least 9 digits.");
  if (!emailRaw) return fail("Enter your email address.");
  if (!isValidEmailShape(emailRaw)) return fail("Enter a valid email address.");

  return ok({
    firstName,
    middleName: middleName || null,
    lastName,
    phone,
    email: emailForStore(emailRaw),
  });
}

export type BasicInfoField = "firstName" | "middleOrLast" | "phone" | "email";

/** Every basic-info field with a problem, in form order (same rules as `parseNewStudentBasicInfo`). */
export function basicInfoErrors(input: NewStudentBasicInput): BasicInfoField[] {
  const errors: BasicInfoField[] = [];
  if (!input.firstName.trim()) errors.push("firstName");
  if (!input.middleName.trim() && !input.lastName.trim()) errors.push("middleOrLast");
  if (!isValidNewStudentPhone(input.phone)) errors.push("phone");
  if (!isValidEmailShape(input.email)) errors.push("email");
  return errors;
}

export function editTokenExpiry(from: Date): Date {
  return new Date(from.getTime() + EDIT_TOKEN_HOURS * 60 * 60 * 1000);
}

/** Actor label stored on audit rows for New-form token edits and cancel. */
export const NEW_FORM_ACTOR_LABEL = "New student form";

export type EditTokenRegistration = {
  editToken: string | null;
  editTokenExpiresAt: Date | null;
  paymentStatus: string;
  enrolledOnHsuAt: Date | null;
  scholarshipApplications: readonly { status: ScholarshipStatus }[];
  /** The scholarship that covers it. `grantedById`: null when the site covered it by itself. */
  grant: { grantedById: string | null } | null;
};

/**
 * An Admin covered the course, or approved or declined the application (`docs/slices/slice-8/spec.md`, 8).
 * Not when the site covered it by itself: a link that ends would show that it found a scholarship.
 */
function scholarshipDecided({ paymentStatus, scholarshipApplications, grant }: EditTokenRegistration): boolean {
  const byAdmin = paymentStatus === "COVERED_BY_SCHOLARSHIP" && grant?.grantedById !== null;
  return byAdmin || scholarshipApplications.some(({ status }) => status !== "PENDING");
}

/**
 * Edit is allowed until 48h after submit, until receipt Approved (Track B),
 * until the scholarship was decided (the student isn't told which of these ended it),
 * and until staff enrolled the student on HSU, whichever comes first.
 */
export function isEditTokenActive(registration: EditTokenRegistration, now: Date): boolean {
  if (!registration.editToken || !registration.editTokenExpiresAt) return false;
  if (registration.editTokenExpiresAt.getTime() <= now.getTime()) return false;
  if (registration.paymentStatus === "APPROVED" || scholarshipDecided(registration)) return false;
  // HSU has this course by now: a change here would leave the two sites different without anyone noticing.
  if (registration.enrolledOnHsuAt) return false;
  return true;
}
