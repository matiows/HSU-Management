import type { CourseResult, RegistrationChoice, StudentSource, StudentStatus } from "@prisma/client";
import { db } from "@/lib/db";
import {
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
  studentActivityAt,
  type DirectoryParams,
} from "@/lib/student-directory-rules";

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
