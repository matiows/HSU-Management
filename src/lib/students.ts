import type { CourseResult, RegistrationChoice, StudentSource, StudentStatus } from "@prisma/client";
import { resultsStatusActor } from "@/lib/admin-actor";
import { auditedChange } from "@/lib/audit";
import { db } from "@/lib/db";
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
const BAD_STATUS = "Choose a valid student status.";
const BAD_RESULT = "Choose Not set, Passed or Failed.";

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

export type StudentHistoryRow = {
  id: string;
  termLabel: string;
  courseNameEn: string;
  courseCode: string;
  result: CourseResult;
  resultLabel: string;
  choice: RegistrationChoice;
  choiceLabel: string;
};

export type StudentPage = {
  id: string;
  name: string;
  profile: StudentPageProfile;
  history: StudentHistoryRow[];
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

/** Teacher+ set pass/fail on one registration. Conflict flags land in ticket 04. */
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
      return {
        before: { result: registration.result },
        after: { result: updated.result },
        result: { registrationId, studentId: registration.studentId },
      };
    },
  );
  return ok({ registrationId, studentId: registration.studentId });
}

/** Read-only student page: profile (no Telegram) and course history newest first. */
export async function getStudentPage(id: string): Promise<StudentPage | null> {
  const student = await db.student.findUnique({
    where: { id },
    include: {
      registrations: {
        include: {
          term: { select: { label: true } },
          termCourse: { include: { course: { select: { nameEn: true, code: true } } } },
        },
      },
    },
  });
  if (!student) return null;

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
  };
}
