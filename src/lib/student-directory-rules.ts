import type { CourseResult, RegistrationChoice, StudentSource, StudentStatus } from "@prisma/client";
import { formatDay } from "@/lib/catalog-rules";
import { tookCourse, type CourseStanding } from "@/lib/payment-rules";

export const DIRECTORY_PAGE_SIZE = 50;

const STUDENT_STATUSES: readonly StudentStatus[] = [
  "ACTIVE",
  "GRADUATED",
  "NOT_ACTIVE",
  "WITHDRAWAL_SUBMITTED",
  "PROSPECTIVE",
  "DEFERRED",
];

const COURSE_RESULTS: readonly CourseResult[] = ["UNSET", "PASSED", "FAILED"];

const STATUS_LABELS: Record<StudentStatus, string> = {
  ACTIVE: "Active",
  GRADUATED: "Graduated",
  NOT_ACTIVE: "Not active",
  WITHDRAWAL_SUBMITTED: "Withdrawal submitted",
  PROSPECTIVE: "Prospective",
  DEFERRED: "Deferred",
};

const RESULT_LABELS: Record<CourseResult, string> = {
  UNSET: "Not set",
  PASSED: "Passed",
  FAILED: "Failed",
};

const CHOICE_LABELS: Record<RegistrationChoice, string> = {
  NEW_STUDENT: "New student",
  NEXT_COURSE: "Next course",
  RETAKE: "Retake",
  CONTINUE_AFTER_FAIL: "Continue after fail",
  STAFF_SELECTED: "Staff-added history",
  IMPORTED_HISTORY: "Imported history",
};

const SOURCE_LABELS: Record<StudentSource, string> = {
  NEW_FORM: "New form",
  CSV_IMPORT: "CSV import",
  STAFF: "Staff",
};

export type DirectorySearchFields = {
  firstName: string;
  middleName: string | null;
  lastName: string;
  email: string | null;
  secondaryEmail: string | null;
  phone: string | null;
  secondaryPhone: string | null;
};

/** "Not set (took the course)" in the Result filter. Only a filter: nobody can save it as a result. */
export const MISSING_RESULT = "MISSING";
export type ResultFilter = CourseResult | typeof MISSING_RESULT;

export type DirectoryRegistrationFilter = CourseStanding & {
  courseId: string;
  termId: string;
  result: CourseResult;
};

export type DirectoryFilters = {
  status?: StudentStatus;
  courseId?: string;
  termId?: string;
  result?: ResultFilter;
};

export type DirectoryParams = DirectoryFilters & {
  q: string;
  page: number;
};

export type LatestCourseInput = {
  courseNameEn: string;
  termLabel: string;
  result: CourseResult;
};

export type LatestCourseLines = { course: string; termResult: string };

export type RegistrationActivity = {
  createdAt: Date;
  updatedAt: Date;
};

/** Digits only — ignores spaces, dashes, and a leading +. */
export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/** Phones are the same when their last 9 digits are (`09…` and `+2519…`). */
export const PHONE_MATCH_DIGITS = 9;

/**
 * What decides whether two phones are the same, however they are written. A shorter number is compared
 * whole. Empty when there is no number: check that before comparing.
 */
export function phoneKey(value: string | null | undefined): string {
  return digitsOnly(value ?? "").slice(-PHONE_MATCH_DIGITS);
}

function includesInsensitive(haystack: string | null | undefined, needle: string): boolean {
  if (!haystack) return false;
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

export function matchesDirectorySearch(student: DirectorySearchFields, rawQuery: string): boolean {
  const query = rawQuery.trim();
  if (!query) return true;

  if (
    includesInsensitive(student.firstName, query) ||
    includesInsensitive(student.middleName, query) ||
    includesInsensitive(student.lastName, query) ||
    includesInsensitive(student.email, query) ||
    includesInsensitive(student.secondaryEmail, query)
  ) {
    return true;
  }

  // Phone match only when the query looks like a phone (digits and phone punctuation).
  // Avoids treating digits inside a name tag as a phone search.
  if (!/^[\d\s\-()+]+$/.test(query)) return false;
  const queryDigits = digitsOnly(query);
  if (!queryDigits) return false;
  return (
    digitsOnly(student.phone ?? "").includes(queryDigits) ||
    digitsOnly(student.secondaryPhone ?? "").includes(queryDigits)
  );
}

/** A result that staff still have to set. Home counts them, and the directory lists them. */
export function isResultMissing(registration: CourseStanding & { result: CourseResult }): boolean {
  return registration.result === "UNSET" && tookCourse(registration);
}

const matchesResult = (registration: DirectoryRegistrationFilter, result: ResultFilter) =>
  result === MISSING_RESULT ? isResultMissing(registration) : registration.result === result;

export function matchesDirectoryFilters(
  student: { status: StudentStatus; registrations: DirectoryRegistrationFilter[] },
  filters: DirectoryFilters,
): boolean {
  if (filters.status && student.status !== filters.status) return false;

  const needsRegistration = Boolean(filters.courseId || filters.termId || filters.result);
  if (!needsRegistration) return true;

  return student.registrations.some((reg) => {
    if (filters.courseId && reg.courseId !== filters.courseId) return false;
    if (filters.termId && reg.termId !== filters.termId) return false;
    if (filters.result && !matchesResult(reg, filters.result)) return false;
    return true;
  });
}

export function formatStudentName(student: {
  title: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
}): string {
  const parts = [
    student.title?.trim() || null,
    student.firstName.trim(),
    student.middleName?.trim() || null,
    student.lastName.trim(),
  ].filter((part): part is string => Boolean(part));
  return parts.join(" ");
}

export function formatStudentStatus(status: StudentStatus): string {
  return STATUS_LABELS[status];
}

export function formatCourseResult(result: CourseResult): string {
  return RESULT_LABELS[result];
}

export function formatRegistrationChoice(choice: RegistrationChoice): string {
  return CHOICE_LABELS[choice];
}

export function formatStudentSource(source: StudentSource): string {
  return SOURCE_LABELS[source];
}

/** Calendar date of birth, e.g. "3 Jan 1998"; `null` when unknown (empty profile fields are hidden). */
export function formatDateOfBirth(date: Date | null | undefined): string | null {
  return date ? formatDay(date) : null;
}

/** Phone and email always show on staff pages, so staff notice a missing one. */
export function contactOrNotOnFile(value: string | null | undefined): string {
  return value?.trim() || "Not on file";
}

/** The latest-course cell on two lines: the course, then "term · result". */
export function latestCourseLines(latest: LatestCourseInput | null): LatestCourseLines | null {
  if (!latest) return null;
  return { course: latest.courseNameEn, termResult: `${latest.termLabel} · ${formatCourseResult(latest.result)}` };
}

export function formatLatestCourseCell(latest: LatestCourseInput | null): string {
  const lines = latestCourseLines(latest);
  return lines ? `${lines.course} · ${lines.termResult}` : "No course yet";
}

/** Last activity, which orders the students in the directory: the newest change to the student or a registration. */
export function studentActivityAt(studentUpdatedAt: Date, registrations: RegistrationActivity[]): Date {
  const moments = registrations.flatMap((reg) => [reg.createdAt, reg.updatedAt]);
  return moments.reduce((latest, moment) => (moment > latest ? moment : latest), studentUpdatedAt);
}

function asStatus(value: string | undefined): StudentStatus | undefined {
  return value && (STUDENT_STATUSES as readonly string[]).includes(value) ? (value as StudentStatus) : undefined;
}

function asResultFilter(value: string | undefined): ResultFilter | undefined {
  return RESULT_FILTER_OPTIONS.find((option) => option.value === value)?.value;
}

/** A page number from an address; anything else is the first page. */
export function asPage(value: string | undefined): number {
  const page = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(page) && page >= 1 ? page : 1;
}

/** Read list filters from a URL search-params object (values may be string | string[]). */
export function parseDirectoryParams(params: Record<string, string | string[] | undefined>): DirectoryParams {
  const one = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const courseId = one("courseId")?.trim() || undefined;
  const termId = one("termId")?.trim() || undefined;
  return {
    q: (one("q") ?? "").trim(),
    status: asStatus(one("status")),
    courseId,
    termId,
    result: asResultFilter(one("result")),
    page: asPage(one("page")),
  };
}

/** The list's address for these filters: the reverse of parseDirectoryParams. */
export function directoryHref(params: DirectoryParams): string {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.status) query.set("status", params.status);
  if (params.courseId) query.set("courseId", params.courseId);
  if (params.termId) query.set("termId", params.termId);
  if (params.result) query.set("result", params.result);
  if (params.page > 1) query.set("page", String(params.page));
  const text = query.toString();
  return text ? `/students?${text}` : "/students";
}

export const STUDENT_STATUS_OPTIONS = STUDENT_STATUSES.map((value) => ({
  value,
  label: STATUS_LABELS[value],
}));

/** What a result can be set to. */
export const COURSE_RESULT_OPTIONS = COURSE_RESULTS.map((value) => ({
  value,
  label: RESULT_LABELS[value],
}));

/** What the directory can be filtered by: the same, and who is missing a result. */
export const RESULT_FILTER_OPTIONS: readonly { value: ResultFilter; label: string }[] = COURSE_RESULT_OPTIONS.flatMap((option) =>
  option.value === "UNSET" ? [option, { value: MISSING_RESULT, label: "Not set (took the course)" }] : [option],
);
