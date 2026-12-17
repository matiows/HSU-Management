import { fail, ok, type Result } from "@/lib/result";
import { digitsOnly } from "@/lib/student-directory-rules";

/** Profile fields a Super Admin can edit (source, application id, status and Telegram are not here). */
export const PROFILE_FIELDS = [
  "title",
  "firstName",
  "middleName",
  "lastName",
  "phone",
  "secondaryPhone",
  "email",
  "secondaryEmail",
  "gender",
  "dateOfBirth",
  "address",
  "education",
  "churchServiceRole",
  "churchParish",
  "program",
  "applicationTerm",
] as const;

export type ProfileField = (typeof PROFILE_FIELDS)[number];

/** Raw form values: every field is text (the date is `YYYY-MM-DD`). */
export type ProfileInput = Record<ProfileField, string>;

/** Cleaned values ready to save. */
export type ParsedProfile = Omit<Record<ProfileField, string | null>, "dateOfBirth" | "firstName" | "lastName"> & {
  firstName: string;
  lastName: string;
  dateOfBirth: Date | null;
};

export const PROFILE_FIELD_LABELS: Record<ProfileField, string> = {
  title: "Title",
  firstName: "First name",
  middleName: "Middle name",
  lastName: "Last name",
  phone: "Phone",
  secondaryPhone: "Secondary phone",
  email: "Email",
  secondaryEmail: "Secondary email",
  gender: "Gender",
  dateOfBirth: "Date of birth",
  address: "Address",
  education: "Education",
  churchServiceRole: "Church role",
  churchParish: "Church parish",
  program: "Program",
  applicationTerm: "Application term",
};

const EMAIL_SHAPE = /^\S+@\S+\.\S+$/;
const DATE_INPUT = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A date input value to a calendar date (UTC midnight), or null when it isn't a real date. */
function parseDateInput(value: string): Date | null {
  const match = DATE_INPUT.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? date : null;
}

/** A stored date as the `YYYY-MM-DD` a date input expects. */
export function dateToInputValue(date: Date | null | undefined): string {
  return date ? date.toISOString().slice(0, 10) : "";
}

function textOrNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/** Trims, requires first and last name, reads the date of birth and checks the email shape. */
export function parseProfileInput(input: ProfileInput): Result<ParsedProfile> {
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  if (!firstName) return fail("First name is required.");
  if (!lastName) return fail("Last name is required.");

  let dateOfBirth: Date | null = null;
  const dobText = input.dateOfBirth.trim();
  if (dobText) {
    dateOfBirth = parseDateInput(dobText);
    if (!dateOfBirth) return fail("Enter a real date of birth.");
  }

  const email = textOrNull(input.email);
  if (email && !EMAIL_SHAPE.test(email)) return fail("Enter a valid email address.");
  const secondaryEmail = textOrNull(input.secondaryEmail);
  if (secondaryEmail && !EMAIL_SHAPE.test(secondaryEmail)) return fail("Enter a valid secondary email address.");

  return ok({
    title: textOrNull(input.title),
    firstName,
    middleName: textOrNull(input.middleName),
    lastName,
    phone: textOrNull(input.phone),
    secondaryPhone: textOrNull(input.secondaryPhone),
    email,
    secondaryEmail,
    gender: textOrNull(input.gender),
    dateOfBirth,
    address: textOrNull(input.address),
    education: textOrNull(input.education),
    churchServiceRole: textOrNull(input.churchServiceRole),
    churchParish: textOrNull(input.churchParish),
    program: textOrNull(input.program),
    applicationTerm: textOrNull(input.applicationTerm),
  });
}

type ProfileValue = string | Date | null | undefined;

function comparable(value: ProfileValue): string | null {
  if (value instanceof Date) return value.toISOString();
  return value ?? null;
}

/** The fields whose saved value differs from the new one. */
export function changedProfileFields(
  before: Record<ProfileField, ProfileValue>,
  after: Record<ProfileField, ProfileValue>,
): ProfileField[] {
  return PROFILE_FIELDS.filter((field) => comparable(before[field]) !== comparable(after[field]));
}

export type ContactCandidate = {
  phone?: string | null;
  secondaryPhone?: string | null;
  email?: string | null;
  secondaryEmail?: string | null;
};

export type OtherStudentContacts = {
  id: string;
  name: string;
  phone: string | null;
  secondaryPhone: string | null;
  email: string | null;
  secondaryEmail: string | null;
};

export type DuplicateContact = {
  field: "phone" | "secondaryPhone" | "email" | "secondaryEmail";
  value: string;
  studentId: string;
  studentName: string;
};

const CONTACT_FIELDS = ["phone", "secondaryPhone", "email", "secondaryEmail"] as const;

/**
 * Other students who already have one of these phones (digits only, on either phone field)
 * or emails (ignoring case, on either email field).
 */
export function findDuplicateContacts(candidate: ContactCandidate, others: OtherStudentContacts[]): DuplicateContact[] {
  const hits: DuplicateContact[] = [];
  for (const field of CONTACT_FIELDS) {
    const value = candidate[field]?.trim();
    if (!value) continue;
    const isPhone = field === "phone" || field === "secondaryPhone";
    const key = isPhone ? digitsOnly(value) : value.toLowerCase();
    if (!key) continue;
    for (const other of others) {
      const theirs = isPhone ? [other.phone, other.secondaryPhone] : [other.email, other.secondaryEmail];
      const matches = theirs.some((v) => {
        if (!v) return false;
        return (isPhone ? digitsOnly(v) : v.trim().toLowerCase()) === key;
      });
      if (matches) hits.push({ field, value, studentId: other.id, studentName: other.name });
    }
  }
  return hits;
}
