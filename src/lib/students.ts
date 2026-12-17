import type { CourseResult, Prisma, RegistrationChoice, StudentSource, StudentStatus } from "@prisma/client";
import { resultsStatusActor } from "@/lib/admin-actor";
import { auditedChange } from "@/lib/audit";
import { db } from "@/lib/db";
import {
  conflictNoteDisplay,
  conflictNoteFor,
  findResultConflicts,
  laterRegistrationIdFromNote,
} from "@/lib/result-conflict-rules";
import { fail, ok, type Result } from "@/lib/result";
import {
  COURSE_RESULT_OPTIONS,
  DIRECTORY_PAGE_SIZE,
  formatCourseResult,
  formatDateOfBirth,
  formatLatestCourseCell,
  formatRegistrationChoice,
  formatStudentName,
  formatStudentSource,
  formatStudentStatus,
  latestRegistration,
  matchesDirectoryFilters,
  matchesDirectorySearch,
  registrationActivityAt,
  STUDENT_STATUS_OPTIONS,
  studentActivityAt,
  type DirectoryParams,
} from "@/lib/student-directory-rules";

const STUDENT_NOT_FOUND = "That student is not in the directory.";
const REGISTRATION_NOT_FOUND = "That course history row was not found.";
const FLAG_NOT_FOUND = "That conflict flag was not found.";
const BAD_STATUS = "Choose a valid student status.";
const BAD_RESULT = "Choose Not set, Passed or Failed.";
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

  const students = await db.student.findMany({
    include: {
      registrations: {
        include: {
          term: { select: { id: true, label: true } },
          termCourse: { include: { course: { select: { id: true, nameEn: true } } } },
        },
      },
    },
  });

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
          })),
        },
        filters,
      ),
    )
    .map((student) => {
      const latest = latestRegistration(
        student.registrations.map((reg) => ({
          createdAt: reg.createdAt,
          updatedAt: reg.updatedAt,
          courseNameEn: reg.termCourse.course.nameEn,
          termLabel: reg.term.label,
          result: reg.result,
        })),
      );
      return {
        id: student.id,
        name: formatStudentName(student),
        phone: student.phone,
        email: student.email,
        status: student.status,
        statusLabel: formatStudentStatus(student.status),
        latestCourseLabel: formatLatestCourseCell(latest),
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
  }));

  return { rows, total, page: safePage, pageSize: DIRECTORY_PAGE_SIZE, pageCount };
}

/** Options for the directory filter dropdowns. */
export async function directoryFilterOptions() {
  const [courses, terms] = await Promise.all([
    db.course.findMany({ orderBy: { sequence: "asc" }, select: { id: true, nameEn: true, code: true, active: true } }),
    db.term.findMany({
      orderBy: [{ startsOn: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
      select: { id: true, label: true },
    }),
  ]);
  return { courses, terms };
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
  dateOfBirthLabel: string;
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
  termLabel: string;
  courseNameEn: string;
  courseCode: string;
  result: CourseResult;
  resultLabel: string;
  choice: RegistrationChoice;
  choiceLabel: string;
  unresolvedConflictCount: number;
};

export type StudentPage = {
  id: string;
  name: string;
  profile: StudentPageProfile;
  history: StudentHistoryRow[];
  conflicts: StudentConflictFlag[];
};

function isStudentStatus(value: string): value is StudentStatus {
  return STUDENT_STATUS_OPTIONS.some((option) => option.value === value);
}

function isCourseResult(value: string): value is CourseResult {
  return COURSE_RESULT_OPTIONS.some((option) => option.value === value);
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
}

/** Sync RESULT_CONFLICT flags for a registration after its result is set. */
async function syncResultConflictFlags(
  tx: Prisma.TransactionClient,
  registration: { id: string; studentId: string; createdAt: Date },
  result: CourseResult,
  actorId: string,
) {
  const siblings = await tx.registration.findMany({
    where: { studentId: registration.studentId, id: { not: registration.id } },
    include: {
      term: { select: { label: true } },
      termCourse: { include: { course: { select: { nameEn: true } } } },
    },
  });
  const later = siblings
    .filter((reg) => reg.createdAt > registration.createdAt)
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

/** Teacher+ set pass/fail on one registration; raises or clears conflict flags. */
export async function setRegistrationResult(
  actorId: string,
  registrationId: string,
  result: CourseResult | string,
): Promise<Result<{ registrationId: string; studentId: string }>> {
  const actor = await resultsStatusActor(actorId);
  if (!actor.ok) return actor;
  if (!isCourseResult(result)) return fail(BAD_RESULT);

  const registration = await db.registration.findUnique({ where: { id: registrationId } });
  if (!registration) return fail(REGISTRATION_NOT_FOUND);

  if (registration.result === result) {
    await db.$transaction(async (tx) => {
      await syncResultConflictFlags(tx, registration, result, actor.value.id);
    });
    return ok({ registrationId, studentId: registration.studentId });
  }

  await auditedChange(
    {
      staffUserId: actor.value.id,
      action: "registration.setResult",
      entityType: "Registration",
      entityId: registrationId,
    },
    async (tx) => {
      const updated = await tx.registration.update({ where: { id: registrationId }, data: { result } });
      await syncResultConflictFlags(tx, registration, result, actor.value.id);
      return {
        before: { result: registration.result },
        after: { result: updated.result },
        result: { registrationId, studentId: registration.studentId },
      };
    },
  );
  return ok({ registrationId, studentId: registration.studentId });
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
      select: { id: true },
    });
    if (!registration) {
      skipped += 1;
      continue;
    }
    const result = await setRegistrationResult(actor.value.id, registration.id, input.result);
    if (!result.ok) return result;
    updated += 1;
  }
  return ok({ updated, skipped });
}

/** Teacher+ resolve an unresolved RESULT_CONFLICT flag. */
export async function resolveResultConflict(
  actorId: string,
  flagId: string,
  resolveNote?: string,
): Promise<Result<{ flagId: string; studentId: string }>> {
  const actor = await resultsStatusActor(actorId);
  if (!actor.ok) return actor;

  const flag = await db.staffFlag.findUnique({
    where: { id: flagId },
    include: { registration: { select: { studentId: true } } },
  });
  if (!flag || flag.type !== "RESULT_CONFLICT") return fail(FLAG_NOT_FOUND);
  if (flag.resolved) {
    return ok({ flagId, studentId: flag.registration.studentId });
  }

  const trimmed = resolveNote?.trim() || "";
  const nextNote = trimmed
    ? `${flag.note ?? ""}\nResolved: ${trimmed}`.trim()
    : flag.note;

  await auditedChange(
    {
      staffUserId: actor.value.id,
      action: "staffFlag.resolve",
      entityType: "StaffFlag",
      entityId: flagId,
    },
    async (tx) => {
      const updated = await tx.staffFlag.update({
        where: { id: flagId },
        data: {
          resolved: true,
          resolvedById: actor.value.id,
          resolvedAt: new Date(),
          note: nextNote,
        },
      });
      return {
        before: { resolved: false, note: flag.note },
        after: { resolved: true, note: updated.note, resolvedById: updated.resolvedById },
        result: { flagId, studentId: flag.registration.studentId },
      };
    },
  );
  return ok({ flagId, studentId: flag.registration.studentId });
}

/** Student page: profile (no Telegram), course history, unresolved conflict flags. */
export async function getStudentPage(id: string): Promise<StudentPage | null> {
  const student = await db.student.findUnique({
    where: { id },
    include: {
      registrations: {
        include: {
          term: { select: { label: true } },
          termCourse: { include: { course: { select: { nameEn: true, code: true } } } },
          flags: {
            where: { type: "RESULT_CONFLICT", resolved: false },
            select: { id: true, note: true, registrationId: true },
          },
        },
      },
    },
  });
  if (!student) return null;

  const conflicts: StudentConflictFlag[] = student.registrations.flatMap((reg) =>
    reg.flags.map((flag) => ({
      id: flag.id,
      registrationId: flag.registrationId,
      note: flag.note ?? "",
      displayNote: conflictNoteDisplay(flag.note),
    })),
  );

  const history = [...student.registrations]
    .sort((a, b) => registrationActivityAt(b).getTime() - registrationActivityAt(a).getTime())
    .map((reg) => ({
      id: reg.id,
      termLabel: reg.term.label,
      courseNameEn: reg.termCourse.course.nameEn,
      courseCode: reg.termCourse.course.code,
      result: reg.result,
      resultLabel: formatCourseResult(reg.result),
      choice: reg.choice,
      choiceLabel: formatRegistrationChoice(reg.choice),
      unresolvedConflictCount: reg.flags.length,
    }));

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
  };
}
