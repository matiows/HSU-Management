import type { CourseResult, Prisma, RegistrationChoice, StudentSource, StudentStatus } from "@prisma/client";
import {
  isMissingParent,
  isMissingRecord,
  isUniqueViolation,
  profileEditActor,
  resultsStatusActor,
  scholarshipClaimActor,
} from "@/lib/admin-actor";
import { auditedChange, auditedChangeIn } from "@/lib/audit";
import { isOpen } from "@/lib/catalog-rules";
import { db, readAtOnce } from "@/lib/db";
import { courseEnrollment, courseEnrollmentSelect, type CourseEnrollment } from "@/lib/enrollment";
import {
  conflictNoteDisplay,
  conflictNoteFor,
  findResultConflicts,
  laterRegistrationIdFromNote,
} from "@/lib/result-conflict-rules";
import { COVERED_BY_NOW, historyPaymentState, paymentState, type PaymentState } from "@/lib/payment-rules";
import { cancelOffer, cancelSelect, deletableWith, type CancelOffer } from "@/lib/registration-cancel";
import { lockRegistration, lockStudentRegistrations } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { receiptNeedsAdmin } from "@/lib/scholarship-cover-rules";
import { claimKnown, linkPopupText, scholarshipStanding } from "@/lib/scholarship-give-rules";
import { grantSelect } from "@/lib/scholarships";
import {
  formatStudentAuditAction,
  studentAuditDetail,
  formatStudentAuditWhen,
  STUDENT_HISTORY_PAGE_SIZE,
} from "@/lib/student-audit-rules";
import {
  COURSE_RESULT_OPTIONS,
  DIRECTORY_PAGE_SIZE,
  formatCourseResult,
  formatDateOfBirth,
  formatLatestCourseCell,
  latestCourseLines,
  type LatestCourseLines,
  formatRegistrationChoice,
  formatStudentName,
  formatStudentSource,
  formatStudentStatus,
  isResultMissing,
  matchesDirectoryFilters,
  matchesDirectorySearch,
  STUDENT_STATUS_OPTIONS,
  studentActivityAt,
  type DirectoryParams,
} from "@/lib/student-directory-rules";
import {
  claimNeedsPaymentLink,
  feedbackByAboutRegistration,
  noteAfterResolve,
  type HistoryFeedback,
} from "@/lib/student-page-rules";
import {
  changedProfileFields,
  findDuplicateContacts,
  parseProfileInput,
  type DuplicateContact,
  type ProfileInput,
} from "@/lib/student-profile-rules";
import {
  compareTerms,
  hasStarted,
  latestRegistration,
  newestTermFirst,
  pastHistoryTerms,
  termFilterOrder,
  withWindows,
  type TermStart,
} from "@/lib/term-rules";
import { withWindow } from "@/lib/term-window";

const STUDENT_NOT_FOUND = "That student is not in the directory.";
const REGISTRATION_NOT_FOUND = "That course history row was not found.";
const FLAG_NOT_FOUND = "That conflict flag was not found.";
const CLAIM_NOT_FOUND = "That scholarship claim flag was not found.";
const CLAIM_NEEDS_LINK = "This claim has no receipt. Send the payment link instead.";
const BAD_STATUS = "Choose a valid student status.";
const BAD_RESULT = "Choose Not set, Passed or Failed.";
const NO_RESULT_CHANGES = "Change at least one result first.";
const RESULT_ROW_GONE = "One of these course history rows no longer exists. Nothing was saved. Reload the page and try again.";
const movedNow = ({ term, termCourse }: { term: { label: string }; termCourse: { course: { nameEn: string } } }) =>
  `This registration changed: it is for ${termCourse.course.nameEn}, ${term.label} now. Nothing was saved. Reload the page and try again.`;
const TERM_NOT_FOUND = "That term was not found.";
const COURSE_NOT_FOUND = "That course was not found.";
const BATCH_NEEDS_FILTERS = "Choose both a course and a term before batch-setting results.";
const BATCH_NEEDS_STUDENTS = "Select at least one student on this page.";

export type StudentDirectoryRow = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  status: StudentStatus;
  statusLabel: string;
  latestCourseLabel: string;
  latestCourse: LatestCourseLines | null;
  /** Result in the filtered course and term; null unless both filters are set. */
  filteredResult: CourseResult | null;
};

export type DirectoryList = {
  rows: StudentDirectoryRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};

type ListInput = Partial<DirectoryParams>;

/** Staff student directory: search, filters, activity sort, 50 per page. */
export async function listDirectory(input: ListInput = {}): Promise<DirectoryList> {
  const q = input.q?.trim() ?? "";
  const page = input.page && input.page >= 1 ? input.page : 1;
  const filters = {
    status: input.status,
    courseId: input.courseId,
    termId: input.termId,
    result: input.result,
  };

  const students = await readAtOnce((tx) =>
    tx.student.findMany({
      include: {
        registrations: {
          include: {
            term: { select: { id: true, label: true, startsOn: true } },
            termCourse: { include: { course: { select: { id: true, nameEn: true } } } },
          },
        },
      },
    }),
  );

  const matched = students
    .filter((student) =>
      matchesDirectorySearch(
        {
          firstName: student.firstName,
          middleName: student.middleName,
          lastName: student.lastName,
          email: student.email,
          secondaryEmail: student.secondaryEmail,
          phone: student.phone,
          secondaryPhone: student.secondaryPhone,
        },
        q,
      ),
    )
    .filter((student) =>
      matchesDirectoryFilters(
        {
          status: student.status,
          registrations: student.registrations.map((reg) => ({
            courseId: reg.termCourse.course.id,
            termId: reg.termId,
            result: reg.result,
            choice: reg.choice,
            paymentStatus: reg.paymentStatus,
            enrolledOnHsuAt: reg.enrolledOnHsuAt,
          })),
        },
        filters,
      ),
    )
    .map((student) => {
      const newest = latestRegistration(student.registrations);
      const latest = newest && {
        courseNameEn: newest.termCourse.course.nameEn,
        termLabel: newest.term.label,
        result: newest.result,
      };
      const filtered =
        filters.courseId && filters.termId
          ? student.registrations.find(
              (reg) => reg.termId === filters.termId && reg.termCourse.course.id === filters.courseId,
            )
          : undefined;
      return {
        id: student.id,
        name: formatStudentName(student),
        phone: student.phone,
        email: student.email,
        status: student.status,
        statusLabel: formatStudentStatus(student.status),
        latestCourseLabel: formatLatestCourseCell(latest),
        latestCourse: latestCourseLines(latest),
        filteredResult: filtered?.result ?? null,
        activityAt: studentActivityAt(student.updatedAt, student.registrations),
      };
    })
    .sort((a, b) => b.activityAt.getTime() - a.activityAt.getTime());

  const total = matched.length;
  const pageCount = Math.max(1, Math.ceil(total / DIRECTORY_PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const start = (safePage - 1) * DIRECTORY_PAGE_SIZE;
  const rows = matched.slice(start, start + DIRECTORY_PAGE_SIZE).map((row) => ({
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    status: row.status,
    statusLabel: row.statusLabel,
    latestCourseLabel: row.latestCourseLabel,
    latestCourse: row.latestCourse,
    filteredResult: row.filteredResult,
  }));

  return { rows, total, page: safePage, pageSize: DIRECTORY_PAGE_SIZE, pageCount };
}

/** How many students `listDirectory` finds with only this term picked: a student has one registration per term. */
export async function countRegisteredIn(tx: Prisma.TransactionClient, termId: string): Promise<number> {
  return tx.registration.count({ where: { termId } });
}

/**
 * How many students `listDirectory` finds with one of these terms and "Not set (took the course)" picked, by
 * term. A term where no result is missing isn't in it.
 */
export async function resultsMissingIn(tx: Prisma.TransactionClient, termIds: string[]): Promise<Map<string, number>> {
  const notSet = await tx.registration.findMany({
    where: { termId: { in: termIds }, result: "UNSET" },
    select: { termId: true, result: true, choice: true, paymentStatus: true, enrolledOnHsuAt: true },
  });
  const missing = new Map<string, number>();
  for (const { termId } of notSet.filter(isResultMissing)) missing.set(termId, (missing.get(termId) ?? 0) + 1);
  return missing;
}

/** Every course in catalog order, and every term (the lists below put the terms in order). */
async function coursesAndTerms() {
  const [courses, terms] = await Promise.all([
    db.course.findMany({ orderBy: { sequence: "asc" }, select: { id: true, nameEn: true, code: true, active: true } }),
    db.term.findMany({ include: { termCourses: { select: { id: true } } } }),
  ]);
  return [courses, withWindows(terms)] as const;
}

const termOptions = (terms: { id: string; label: string }[]) => terms.map(({ id, label }) => ({ id, label }));

/** Options for the directory filter dropdowns. */
export async function directoryFilterOptions(now = new Date()) {
  const [courses, terms] = await coursesAndTerms();
  return { courses, terms: termOptions(termFilterOrder(terms, now)) };
}

/** Options for Add past course history: only terms that have started. */
export async function pastHistoryOptions(now = new Date()) {
  const [courses, terms] = await coursesAndTerms();
  return { courses, terms: termOptions(pastHistoryTerms(terms, now)) };
}

export type StudentPageProfile = {
  title: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
  phone: string | null;
  secondaryPhone: string | null;
  email: string | null;
  secondaryEmail: string | null;
  gender: string | null;
  dateOfBirth: Date | null;
  dateOfBirthLabel: string | null;
  address: string | null;
  education: string | null;
  churchServiceRole: string | null;
  churchParish: string | null;
  program: string | null;
  applicationTerm: string | null;
  applicationId: string | null;
  status: StudentStatus;
  statusLabel: string;
  source: StudentSource;
  sourceLabel: string;
};

export type StudentConflictFlag = {
  id: string;
  registrationId: string;
  note: string;
  displayNote: string;
};

export type StudentHistoryRow = {
  id: string;
  /** Goes back with a result: it is for the course in this term, and staff may change that meanwhile. */
  termCourseId: string;
  termLabel: string;
  courseNameEn: string;
  courseCode: string;
  result: CourseResult;
  resultLabel: string;
  choice: RegistrationChoice;
  choiceLabel: string;
  unresolvedConflictCount: number;
  /** Unresolved "I already have a scholarship" on this registration: what the site knows about it. */
  scholarshipClaim: string | null;
  /** Existing-form feedback about this course, from later registrations. */
  feedback: HistoryFeedback[];
  /** null for past courses added by staff or imported. */
  paymentState: PaymentState | null;
  /** The newest receipt, for the link to it; only roles that review payments can open it. */
  receiptId: string | null;
  /** That receipt waits, and the student has a scholarship: an Admin decides first (`RECEIPT_WITH_SCHOLARSHIP`). */
  receiptNeedsAdmin: boolean;
  /** "Enrolled on HSU"; null where there is none to show (`courseEnrollment`). */
  enrollment: CourseEnrollment | null;
  /** "Cancel registration"; null where there is none (`cancelOffer`). */
  cancel: CancelOffer | null;
};

/** An unresolved SPONSORSHIP_CLAIM_MISMATCH flag ("I already have a scholarship"). */
export type StudentScholarshipClaim = {
  id: string;
  registrationId: string;
  /** What the site knows about it, e.g. that none is on file (`claimKnown`), and since when. */
  label: string;
  detail: string | null;
  /** What the popup of "Send payment link" says about that. */
  linkPopup: string[];
  termLabel: string;
  courseNameEn: string;
  /** Without a good receipt the registration is on hold (`claimPaymentLines`). */
  paymentState: PaymentState;
};

export type StudentPage = {
  id: string;
  name: string;
  profile: StudentPageProfile;
  history: StudentHistoryRow[];
  conflicts: StudentConflictFlag[];
  scholarshipClaims: StudentScholarshipClaim[];
};

function isStudentStatus(value: string): value is StudentStatus {
  return STUDENT_STATUS_OPTIONS.some((option) => option.value === value);
}

function isCourseResult(value: string): value is CourseResult {
  return COURSE_RESULT_OPTIONS.some((option) => option.value === value);
}

/** A change to something that may be deleted at the same moment: then it fails with `gone`. */
async function unlessDeleted<T>(gone: string, change: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await change();
  } catch (error) {
    if (isMissingRecord(error)) return fail(gone);
    throw error;
  }
}

/** Teacher+ set the student's status (one at a time). */
export async function setStudentStatus(
  actorId: string,
  studentId: string,
  status: StudentStatus | string,
): Promise<Result<{ studentId: string }>> {
  const actor = await resultsStatusActor(actorId);
  if (!actor.ok) return actor;
  if (!isStudentStatus(status)) return fail(BAD_STATUS);

  const student = await db.student.findUnique({ where: { id: studentId } });
  if (!student) return fail(STUDENT_NOT_FOUND);
  if (student.status === status) return ok({ studentId });

  return unlessDeleted(STUDENT_NOT_FOUND, async () => {
    await auditedChange(
      { staffUserId: actor.value.id, action: "student.setStatus", entityType: "Student", entityId: studentId },
      async (tx) => {
        const updated = await tx.student.update({ where: { id: studentId }, data: { status } });
        return {
          before: { status: student.status },
          after: { status: updated.status },
          result: { studentId },
        };
      },
    );
    return ok({ studentId });
  });
}

type RegistrationInTerm = { id: string; studentId: string; term: TermStart };

/**
 * Sync RESULT_CONFLICT flags for a registration after its result is set. A later
 * registration is one in a later term, not one added later.
 */
async function syncResultConflictFlags(
  tx: Prisma.TransactionClient,
  registration: RegistrationInTerm,
  result: CourseResult,
  actorId: string,
) {
  const siblings = await tx.registration.findMany({
    where: { studentId: registration.studentId, id: { not: registration.id } },
    include: {
      term: { select: { label: true, startsOn: true } },
      termCourse: { include: { course: { select: { nameEn: true } } } },
    },
  });
  const later = siblings
    .filter((reg) => compareTerms(reg.term, registration.term) > 0)
    .map((reg) => ({
      id: reg.id,
      choice: reg.choice,
      courseNameEn: reg.termCourse.course.nameEn,
      termLabel: reg.term.label,
    }));
  const needed = findResultConflicts(result, later);
  const neededByLater = new Map(needed.map((conflict) => [conflict.laterRegistrationId, conflict]));

  const openFlags = await tx.staffFlag.findMany({
    where: { registrationId: registration.id, type: "RESULT_CONFLICT", resolved: false },
  });

  for (const flag of openFlags) {
    const laterId = laterRegistrationIdFromNote(flag.note);
    if (laterId && neededByLater.has(laterId)) {
      neededByLater.delete(laterId);
      continue;
    }
    await tx.staffFlag.update({
      where: { id: flag.id },
      data: { resolved: true, resolvedById: actorId, resolvedAt: new Date() },
    });
  }

  for (const conflict of neededByLater.values()) {
    await tx.staffFlag.create({
      data: {
        type: "RESULT_CONFLICT",
        registrationId: registration.id,
        note: conflictNoteFor(conflict),
      },
    });
  }
}

/**
 * Sets one result inside an open transaction: its own audit row and its conflict check. The same result
 * again does nothing, so a warning that staff checked stays away (owner, 2 Jan 2027). Every way of setting
 * a result goes through here, after `lockStudentRegistrations`: the check looks at the student's other
 * courses, which may be cancelled at the same moment.
 */
async function setResultIn(
  tx: Prisma.TransactionClient,
  actorId: string,
  registration: RegistrationInTerm & { result: CourseResult },
  result: CourseResult,
) {
  if (registration.result === result) return;
  await auditedChangeIn(
    tx,
    {
      staffUserId: actorId,
      action: "registration.setResult",
      entityType: "Registration",
      entityId: registration.id,
    },
    async () => {
      const updated = await tx.registration.update({ where: { id: registration.id }, data: { result } });
      await syncResultConflictFlags(tx, registration, result, actorId);
      return { before: { result: registration.result }, after: { result: updated.result }, result: undefined };
    },
  );
}

/**
 * Teacher+ set pass/fail on one registration; raises or clears conflict flags. `termCourseSeen`: the
 * course in a term the result is about; staff may change the registration at the same moment.
 */
export async function setRegistrationResult(
  actorId: string,
  registrationId: string,
  result: CourseResult | string,
  termCourseSeen?: string,
): Promise<Result<{ registrationId: string; studentId: string }>> {
  const actor = await resultsStatusActor(actorId);
  if (!actor.ok) return actor;
  if (!isCourseResult(result)) return fail(BAD_RESULT);

  const found = await db.registration.findUnique({ where: { id: registrationId }, select: { studentId: true } });
  if (!found) return fail(REGISTRATION_NOT_FOUND);

  return db.$transaction(async (tx) => {
    await lockStudentRegistrations(tx, found.studentId);
    const registration = await tx.registration.findUnique({ where: { id: registrationId }, include: { term: true } });
    if (!registration || (termCourseSeen ?? registration.termCourseId) !== registration.termCourseId) return fail(REGISTRATION_NOT_FOUND);
    await setResultIn(tx, actor.value.id, registration, result);
    return ok({ registrationId, studentId: registration.studentId });
  });
}

/**
 * Teacher+ save several results of one student together: all of them, or none. `termCourseId`: the
 * course in a term that staff had in front of them.
 */
export async function saveStudentResults(
  actorId: string,
  studentId: string,
  changes: { registrationId: string; result: CourseResult | string; termCourseId?: string }[],
): Promise<Result<{ saved: number }>> {
  const actor = await resultsStatusActor(actorId);
  if (!actor.ok) return actor;

  const wanted = new Map<string, CourseResult>();
  for (const { registrationId, result } of changes) {
    if (!isCourseResult(result)) return fail(BAD_RESULT);
    wanted.set(registrationId, result);
  }
  if (wanted.size === 0) return fail(NO_RESULT_CHANGES);

  return db.$transaction(async (tx) => {
    await lockStudentRegistrations(tx, studentId);
    const registrations = await tx.registration.findMany({
      where: { id: { in: [...wanted.keys()] }, studentId },
      include: { term: true, termCourse: { include: { course: true } } },
    });
    if (registrations.length !== wanted.size) return fail(RESULT_ROW_GONE);
    const seen = new Map(changes.map(({ registrationId, termCourseId }) => [registrationId, termCourseId]));
    const moved = registrations.find(({ id, termCourseId }) => (seen.get(id) ?? termCourseId) !== termCourseId);
    if (moved) return fail(movedNow(moved));
    for (const registration of registrations) {
      await setResultIn(tx, actor.value.id, registration, wanted.get(registration.id)!);
    }
    return ok({ saved: registrations.length });
  });
}

/** Teacher+ batch-set pass/fail for selected students' matching course+term row. */
export async function batchSetRegistrationResults(
  actorId: string,
  input: { courseId: string; termId: string; studentIds: string[]; result: CourseResult | string },
): Promise<Result<{ updated: number; skipped: number }>> {
  const actor = await resultsStatusActor(actorId);
  if (!actor.ok) return actor;
  if (!isCourseResult(input.result)) return fail(BAD_RESULT);
  if (!input.courseId.trim() || !input.termId.trim()) return fail(BATCH_NEEDS_FILTERS);

  const studentIds = [...new Set(input.studentIds.map((id) => id.trim()).filter(Boolean))];
  if (studentIds.length === 0) return fail(BATCH_NEEDS_STUDENTS);

  let updated = 0;
  let skipped = 0;
  for (const studentId of studentIds) {
    const registration = await db.registration.findFirst({
      where: {
        studentId,
        termId: input.termId,
        termCourse: { courseId: input.courseId },
      },
      select: { id: true, termCourseId: true },
    });
    if (!registration) {
      skipped += 1;
      continue;
    }
    const result = await setRegistrationResult(actor.value.id, registration.id, input.result, registration.termCourseId);
    if (result.ok) updated += 1;
    // Cancelled or changed since it was read: like somebody who isn't in the course.
    else if (result.error === REGISTRATION_NOT_FOUND) skipped += 1;
    else return result;
  }
  return ok({ updated, skipped });
}

type ResolvedFlag = { flagId: string; studentId: string };

/** Resolves one unresolved flag of the given type (audited); an already resolved flag is a no-op. */
async function resolveFlag(
  actorId: string,
  flagId: string,
  type: "RESULT_CONFLICT" | "SPONSORSHIP_CLAIM_MISMATCH",
  action: string,
  notFound: string,
  resolveNote?: string,
): Promise<Result<ResolvedFlag>> {
  const found = await db.staffFlag.findUnique({ where: { id: flagId }, select: { type: true, registrationId: true } });
  if (found?.type !== type) return fail(notFound);

  return db.$transaction(async (tx) => {
    const registration = await lockRegistration(tx, found.registrationId);
    const flag = await tx.staffFlag.findUnique({
      where: { id: flagId },
      include: { registration: { select: { studentId: true } } },
    });
    if (!registration || !flag) return fail(notFound);
    const resolved = { flagId, studentId: flag.registration.studentId };
    if (flag.resolved && type === "SPONSORSHIP_CLAIM_MISMATCH" && registration.paymentStatus === "COVERED_BY_SCHOLARSHIP") {
      return fail(COVERED_BY_NOW); // the scholarship answered it, not this click
    }
    if (flag.resolved) return ok(resolved);
    if (type === "SPONSORSHIP_CLAIM_MISMATCH" && claimNeedsPaymentLink(paymentState(registration.paymentStatus))) {
      return fail(CLAIM_NEEDS_LINK);
    }

    const note = noteAfterResolve(flag.note, resolveNote);
    await auditedChangeIn(
      tx,
      { staffUserId: actorId, action, entityType: "StaffFlag", entityId: flagId },
      async () => {
        await tx.staffFlag.update({
          where: { id: flagId },
          data: { resolved: true, resolvedById: actorId, resolvedAt: new Date(), note },
        });
        // With the student, so the line stays in their history when the registration is cancelled.
        const { studentId } = resolved;
        return {
          before: { studentId, resolved: false, note: flag.note },
          after: { studentId, resolved: true, note, resolvedById: actorId },
          result: undefined,
        };
      },
    );
    return ok(resolved);
  });
}

/** Teacher+ resolve an unresolved RESULT_CONFLICT flag. */
export async function resolveResultConflict(
  actorId: string,
  flagId: string,
  resolveNote?: string,
): Promise<Result<ResolvedFlag>> {
  const actor = await resultsStatusActor(actorId);
  if (!actor.ok) return actor;
  // Cancelling the later course that a conflict names deletes it, without a lock on this one.
  return unlessDeleted(FLAG_NOT_FOUND, () =>
    resolveFlag(actor.value.id, flagId, "RESULT_CONFLICT", "staffFlag.resolve", FLAG_NOT_FOUND, resolveNote),
  );
}

/**
 * Admin+ resolve an "I already have a scholarship" (SPONSORSHIP_CLAIM_MISMATCH) flag that came with a
 * receipt. Without one the registration would stay on hold for ever: that takes `sendPaymentLink`.
 */
export async function resolveScholarshipClaim(
  actorId: string,
  flagId: string,
  resolveNote?: string,
): Promise<Result<ResolvedFlag>> {
  const actor = await scholarshipClaimActor(actorId);
  if (!actor.ok) return actor;
  return resolveFlag(
    actor.value.id,
    flagId,
    "SPONSORSHIP_CLAIM_MISMATCH",
    "staffFlag.resolveScholarshipClaim",
    CLAIM_NOT_FOUND,
    resolveNote,
  );
}

const studentPageInclude = {
  grants: { select: grantSelect },
  registrations: {
    include: {
      term: { select: { id: true, label: true, startsOn: true } },
      termCourse: { include: { course: { select: { id: true, nameEn: true, nameAm: true, code: true } } } },
      scholarshipApplications: cancelSelect.scholarshipApplications,
      grant: cancelSelect.grant,
      _count: cancelSelect._count,
      flags: {
        where: { type: { in: ["RESULT_CONFLICT", "SPONSORSHIP_CLAIM_MISMATCH"] }, resolved: false },
        select: { id: true, type: true, note: true, registrationId: true },
        orderBy: { createdAt: "asc" },
      },
      payments: { select: { id: true, status: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
      enrolledOnHsuBy: courseEnrollmentSelect.enrolledOnHsuBy,
      messages: courseEnrollmentSelect.messages,
    },
  },
} satisfies Prisma.StudentInclude;

/**
 * Student page: profile (no Telegram), course history with feedback, unresolved flags. `withDelete`:
 * also says whether the student could be deleted with a registration, for Admins.
 */
export async function getStudentPage(id: string, { withDelete = false } = {}): Promise<StudentPage | null> {
  const { student, deletable } = await readAtOnce(async (tx) => {
    const student = await tx.student.findUnique({ where: { id }, include: studentPageInclude });
    const registrations = withDelete && student ? student.registrations : [];
    return { student, deletable: await deletableWith(tx, registrations) };
  });
  if (!student) return null;

  const registrations = newestTermFirst(student.registrations);
  const conflicts: StudentConflictFlag[] = registrations.flatMap((reg) =>
    reg.flags
      .filter((flag) => flag.type === "RESULT_CONFLICT")
      .map((flag) => ({
        id: flag.id,
        registrationId: flag.registrationId,
        note: flag.note ?? "",
        displayNote: conflictNoteDisplay(flag.note),
      })),
  );
  const feedback = feedbackByAboutRegistration(
    registrations.map((reg) => ({
      id: reg.id,
      termLabel: reg.term.label,
      courseNameEn: reg.termCourse.course.nameEn,
      feedbackAnswers: reg.feedbackAnswers,
    })),
  );

  const standing = scholarshipStanding(student.grants);
  const history = registrations.map((reg) => ({
    id: reg.id,
    termCourseId: reg.termCourseId,
    termLabel: reg.term.label,
    courseNameEn: reg.termCourse.course.nameEn,
    courseCode: reg.termCourse.course.code,
    result: reg.result,
    resultLabel: formatCourseResult(reg.result),
    choice: reg.choice,
    choiceLabel: formatRegistrationChoice(reg.choice),
    unresolvedConflictCount: reg.flags.filter((flag) => flag.type === "RESULT_CONFLICT").length,
    scholarshipClaim: reg.flags.some((flag) => flag.type === "SPONSORSHIP_CLAIM_MISMATCH") ? claimKnown(standing, reg).label : null,
    feedback: feedback.get(reg.id) ?? [],
    paymentState: historyPaymentState(reg),
    receiptId: reg.payments[0]?.id ?? null,
    receiptNeedsAdmin: receiptNeedsAdmin(reg.paymentStatus, standing.running !== null),
    enrollment: courseEnrollment(reg),
    cancel: cancelOffer(reg, deletable),
  }));
  const scholarshipClaims: StudentScholarshipClaim[] = registrations.flatMap((reg) =>
    reg.flags
      .filter((flag) => flag.type === "SPONSORSHIP_CLAIM_MISMATCH")
      .map((flag) => ({
        id: flag.id,
        registrationId: reg.id,
        ...claimKnown(standing, reg),
        linkPopup: linkPopupText(standing, `${reg.termCourse.course.nameEn} · ${reg.term.label}`),
        termLabel: reg.term.label,
        courseNameEn: reg.termCourse.course.nameEn,
        paymentState: paymentState(reg.paymentStatus),
      })),
  );

  return {
    id: student.id,
    name: formatStudentName(student),
    profile: {
      title: student.title,
      firstName: student.firstName,
      middleName: student.middleName,
      lastName: student.lastName,
      phone: student.phone,
      secondaryPhone: student.secondaryPhone,
      email: student.email,
      secondaryEmail: student.secondaryEmail,
      gender: student.gender,
      dateOfBirth: student.dateOfBirth,
      dateOfBirthLabel: formatDateOfBirth(student.dateOfBirth),
      address: student.address,
      education: student.education,
      churchServiceRole: student.churchServiceRole,
      churchParish: student.churchParish,
      program: student.program,
      applicationTerm: student.applicationTerm,
      applicationId: student.applicationId,
      status: student.status,
      statusLabel: formatStudentStatus(student.status),
      source: student.source,
      sourceLabel: formatStudentSource(student.source),
    },
    history,
    conflicts,
    scholarshipClaims,
  };
}

export type ProfileOutcome =
  | { saved: true; studentId: string }
  | { saved: false; duplicates: DuplicateContact[] };

/**
 * Super Admin edits the profile fields (not status, source, application id or Telegram).
 * When a changed phone or email already belongs to another student, nothing is saved until
 * the caller confirms; the warning names the other student.
 */
export async function updateStudentProfile(
  actorId: string,
  studentId: string,
  input: ProfileInput,
  confirmDuplicate = false,
): Promise<Result<ProfileOutcome>> {
  const actor = await profileEditActor(actorId);
  if (!actor.ok) return actor;

  const parsed = parseProfileInput(input);
  if (!parsed.ok) return parsed;
  const values = parsed.value;

  const student = await db.student.findUnique({ where: { id: studentId } });
  if (!student) return fail(STUDENT_NOT_FOUND);

  const changed = changedProfileFields(student, values);
  if (changed.length === 0) return ok({ saved: true, studentId });

  if (!confirmDuplicate) {
    const candidate = {
      phone: changed.includes("phone") ? values.phone : null,
      secondaryPhone: changed.includes("secondaryPhone") ? values.secondaryPhone : null,
      email: changed.includes("email") ? values.email : null,
      secondaryEmail: changed.includes("secondaryEmail") ? values.secondaryEmail : null,
    };
    if (candidate.phone || candidate.secondaryPhone || candidate.email || candidate.secondaryEmail) {
      const others = await db.student.findMany({
        where: { id: { not: studentId } },
        select: {
          id: true,
          title: true,
          firstName: true,
          middleName: true,
          lastName: true,
          phone: true,
          secondaryPhone: true,
          email: true,
          secondaryEmail: true,
        },
      });
      const duplicates = findDuplicateContacts(
        candidate,
        others.map((other) => ({
          id: other.id,
          name: formatStudentName(other),
          phone: other.phone,
          secondaryPhone: other.secondaryPhone,
          email: other.email,
          secondaryEmail: other.secondaryEmail,
        })),
      );
      if (duplicates.length > 0) return ok({ saved: false, duplicates });
    }
  }

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const field of changed) {
    before[field] = student[field];
    after[field] = values[field];
  }

  return unlessDeleted(STUDENT_NOT_FOUND, async () => {
    await auditedChange(
      { staffUserId: actor.value.id, action: "student.updateProfile", entityType: "Student", entityId: studentId },
      async (tx) => {
        await tx.student.update({ where: { id: studentId }, data: values });
        return { before, after, result: undefined };
      },
    );
    return ok({ saved: true, studentId });
  });
}

export type PastHistoryInput = { termId: string; courseId: string; result: CourseResult | string };

const ONE_PER_TERM = "That student already has a course in that term. Delete the staff-added row first to change it.";
const TERM_NOT_STARTED = "That term hasn't started yet. Choose a term that has started.";
const OPEN_TERM_MISSING_COURSE =
  "That term is open for registration and doesn't have this course yet. Ask an Admin to add the course to the term, or pick another term.";
const STAFF_ROWS_ONLY = "Only staff-added history rows can be deleted.";
const ROW_HAS_RECORDS = "That row has payments, scholarship or late-submission records and can't be deleted here.";

/**
 * Teacher+ add a past course row: a term that has started + catalog course + result. If the course
 * isn't on a term that is not open, it's added to the term first (audited); on an open term it's
 * blocked. The result gets the same conflict check as any other saved result.
 */
export async function addPastHistory(
  actorId: string,
  studentId: string,
  input: PastHistoryInput,
  now = new Date(),
): Promise<Result<{ registrationId: string; termCourseAdded: boolean }>> {
  const actor = await resultsStatusActor(actorId);
  if (!actor.ok) return actor;
  if (!isCourseResult(input.result)) return fail(BAD_RESULT);
  const result: CourseResult = input.result;

  const [student, term, course] = await Promise.all([
    db.student.findUnique({ where: { id: studentId }, select: { id: true } }),
    db.term.findUnique({ where: { id: input.termId }, include: { termCourses: { select: { id: true } } } }),
    db.course.findUnique({ where: { id: input.courseId } }),
  ]);
  if (!student) return fail(STUDENT_NOT_FOUND);
  if (!term) return fail(TERM_NOT_FOUND);
  if (!course) return fail(COURSE_NOT_FOUND);
  if (!hasStarted(term, now)) return fail(TERM_NOT_STARTED);

  const existing = await db.registration.findUnique({
    where: { studentId_termId: { studentId, termId: term.id } },
    select: { id: true },
  });
  if (existing) return fail(ONE_PER_TERM);

  const termCourse = await db.termCourse.findUnique({
    where: { termId_courseId: { termId: term.id, courseId: course.id } },
  });
  // With its first course a term may open by itself, so it is checked as if it had this one.
  if (!termCourse && isOpen({ ...(await withWindow(term)), hasCourses: true }, now)) return fail(OPEN_TERM_MISSING_COURSE);

  try {
    const created = await auditedChange(
      { staffUserId: actor.value.id, action: "registration.addHistory", entityType: "Registration" },
      async (tx) => {
        await lockStudentRegistrations(tx, studentId); // for the conflict check, see `setResultIn`
        let termCourseId = termCourse?.id;
        if (!termCourseId) {
          termCourseId = await auditedChangeIn(
            tx,
            { staffUserId: actor.value.id, action: "termCourse.addForHistory", entityType: "TermCourse" },
            async (inner) => {
              const added = await inner.termCourse.create({ data: { termId: term.id, courseId: course.id } });
              return {
                before: null,
                after: { termId: term.id, courseId: course.id },
                entityId: added.id,
                result: added.id,
              };
            },
          );
        }
        const registration = await tx.registration.create({
          data: {
            studentId,
            termId: term.id,
            termCourseId,
            choice: "STAFF_SELECTED",
            result,
            feeAmount: term.fee,
            amountDue: term.fee,
            paymentStatus: "NOT_SUBMITTED",
          },
        });
        await syncResultConflictFlags(tx, { id: registration.id, studentId, term }, result, actor.value.id);
        return {
          before: null,
          after: {
            studentId,
            termId: term.id,
            courseId: course.id,
            choice: registration.choice,
            result: registration.result,
            feeAmount: registration.feeAmount,
          },
          entityId: registration.id,
          result: { registrationId: registration.id, termCourseAdded: !termCourse },
        };
      },
    );
    return ok(created);
  } catch (error) {
    if (isUniqueViolation(error)) return fail(ONE_PER_TERM);
    if (isMissingParent(error)) return fail(STUDENT_NOT_FOUND);
    throw error;
  }
}

/** Teacher+ delete a staff-added history row (never one made by a student form or import). */
export async function deleteStaffHistory(
  actorId: string,
  registrationId: string,
): Promise<Result<{ registrationId: string; studentId: string }>> {
  const actor = await resultsStatusActor(actorId);
  if (!actor.ok) return actor;

  const registration = await db.registration.findUnique({
    where: { id: registrationId },
    include: {
      term: { select: { label: true } },
      termCourse: { include: { course: { select: { code: true } } } },
      _count: { select: { payments: true, scholarshipApplications: true, lateSubmissions: true } },
    },
  });
  if (!registration) return fail(REGISTRATION_NOT_FOUND);
  if (registration.choice !== "STAFF_SELECTED") return fail(STAFF_ROWS_ONLY);
  const counts = registration._count;
  if (counts.payments + counts.scholarshipApplications + counts.lateSubmissions > 0) return fail(ROW_HAS_RECORDS);

  await auditedChange(
    { staffUserId: actor.value.id, action: "registration.deleteHistory", entityType: "Registration", entityId: registrationId },
    async (tx) => {
      await tx.staffFlag.deleteMany({ where: { registrationId } });
      await tx.studentMessage.deleteMany({ where: { registrationId } });
      await tx.registration.delete({ where: { id: registrationId } });
      return {
        before: {
          studentId: registration.studentId,
          term: registration.term.label,
          courseCode: registration.termCourse.course.code,
          choice: registration.choice,
          result: registration.result,
        },
        after: null,
        result: undefined,
      };
    },
  );
  return ok({ registrationId, studentId: registration.studentId });
}

export type StudentChangeEntry = {
  id: string;
  action: string;
  summary: string;
  /** A second line, e.g. why a receipt was declined. */
  detail: string | null;
  staffName: string;
  whenLabel: string;
  createdAt: Date;
};

export type StudentChangeHistoryPage = {
  entries: StudentChangeEntry[];
  page: number;
  pageSize: number;
  hasMore: boolean;
};

/**
 * Compact staff change history for one student (profile, status, regs, flags). What was done to a
 * registration stays in it after a cancel: its entries are found through the ones that name the student.
 */
export async function listStudentChangeHistory(
  studentId: string,
  page = 1,
): Promise<StudentChangeHistoryPage> {
  const safePage = page >= 1 ? page : 1;
  const pageSize = STUDENT_HISTORY_PAGE_SIZE;
  const namesStudent = { before: { path: ["studentId"], equals: studentId } } satisfies Prisma.AuditEntryWhereInput;

  const rows = await readAtOnce(async (tx) => {
    const registrations = await tx.registration.findMany({
      where: { studentId },
      select: { id: true, flags: { select: { id: true } } },
    });
    const gone = await tx.auditEntry.findMany({
      where: { entityType: "Registration", ...namesStudent },
      distinct: ["entityId"],
      select: { entityId: true },
    });
    const registrationIds = [...registrations.map(({ id }) => id), ...gone.map(({ entityId }) => entityId)];
    const flagIds = registrations.flatMap(({ flags }) => flags.map(({ id }) => id));
    return tx.auditEntry.findMany({
      where: {
        OR: [
          { entityType: "Student", entityId: studentId },
          { entityType: "Registration", entityId: { in: registrationIds } },
          { entityType: "StaffFlag", OR: [{ entityId: { in: flagIds } }, namesStudent] },
        ],
      },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * pageSize,
      take: pageSize + 1,
      include: { staffUser: { select: { name: true } } },
    });
  });

  const hasMore = rows.length > pageSize;
  const pageRows = hasMore ? rows.slice(0, pageSize) : rows;

  return {
    page: safePage,
    pageSize,
    hasMore,
    entries: pageRows.map((row) => ({
      id: row.id,
      action: row.action,
      summary: formatStudentAuditAction(row.action),
      detail: studentAuditDetail(row.action, row.after, row.before),
      staffName: row.staffUser?.name ?? row.actorLabel ?? "Unknown",
      whenLabel: formatStudentAuditWhen(row.createdAt),
      createdAt: row.createdAt,
    })),
  };
}
