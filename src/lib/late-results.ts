import type { CourseResult, Prisma } from "@prisma/client";
import { readAtOnce } from "@/lib/db";
import type { Waiting } from "@/lib/home-rules";
import { conflictNoteDisplay } from "@/lib/result-conflict-rules";
import { formatStudentName } from "@/lib/student-directory-rules";

// Warnings about late results (dashboard): a saved result no longer fits what the student chose afterwards.
// They are made and closed in `students.ts` and `course-change.ts`, and checked on the student's page.

export const LATE_RESULTS_PAGE_SIZE = 50;

/** Never a scholarship claim: those are in Scholarship review. */
const OPEN_WARNING = { type: "RESULT_CONFLICT", resolved: false } satisfies Prisma.StaffFlagWhereInput;

/** How many `listLateResults` lists, and since when the oldest is there. */
export async function lateResultWarnings(tx: Prisma.TransactionClient): Promise<Waiting> {
  const { _count, _min } = await tx.staffFlag.aggregate({ where: OPEN_WARNING, _count: true, _min: { createdAt: true } });
  return { count: _count, oldest: _min.createdAt };
}

/** One warning. A student with two has two rows. */
export type LateResultRow = {
  id: string;
  studentId: string;
  studentName: string;
  /** Of the result. */
  courseNameEn: string;
  termLabel: string;
  result: CourseResult;
  /** The later course choice that it doesn't fit. */
  contradicts: string;
  since: Date;
};

/** Every open warning, the oldest first. */
export async function listLateResults(page = 1) {
  return readAtOnce(async (tx) => {
    const total = await tx.staffFlag.count({ where: OPEN_WARNING });
    const pageCount = Math.max(1, Math.ceil(total / LATE_RESULTS_PAGE_SIZE));
    const safePage = Math.min(Math.max(1, page), pageCount);
    const flags = await tx.staffFlag.findMany({
      where: OPEN_WARNING,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: (safePage - 1) * LATE_RESULTS_PAGE_SIZE,
      take: LATE_RESULTS_PAGE_SIZE,
      select: {
        id: true,
        note: true,
        createdAt: true,
        registration: {
          select: {
            studentId: true,
            result: true,
            student: { select: { title: true, firstName: true, middleName: true, lastName: true } },
            term: { select: { label: true } },
            termCourse: { select: { course: { select: { nameEn: true } } } },
          },
        },
      },
    });
    const rows = flags.map(
      ({ id, note, createdAt, registration: { studentId, result, student, term, termCourse } }): LateResultRow => ({
        id,
        studentId,
        studentName: formatStudentName(student),
        courseNameEn: termCourse.course.nameEn,
        termLabel: term.label,
        result,
        contradicts: conflictNoteDisplay(note),
        since: createdAt,
      }),
    );
    return { rows, total, page: safePage, pageSize: LATE_RESULTS_PAGE_SIZE, pageCount };
  });
}
