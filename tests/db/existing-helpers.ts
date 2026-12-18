import type { CourseResult, Prisma } from "@prisma/client";
import { db } from "./helpers";

/** Fixtures for the Existing-form database tests (Slice 6). */

export const NOW = new Date("2026-11-15T12:00:00.000Z");
const OPENED = new Date("2026-11-01T00:00:00.000Z");

export type Courses = { bible: { id: string }; science: { id: string }; apologetics: { id: string } };

export async function createCatalog(): Promise<Courses> {
  const make = (code: string, nameEn: string, nameAm: string, sequence: number) =>
    db.course.create({ data: { code, nameEn, nameAm, sequence } });
  return {
    bible: await make("HMA-ETHM-501", "Bible Study", "መጽሐፍ ቅዱስ ጥናት", 1),
    science: await make("HMA-ETHM-502", "Science and Religion", "ሳይንስ እና ሃይማኖት", 2),
    apologetics: await make("HMA-ETHM-503", "Apologetics", "ዕቅበተ እምነት", 3),
  };
}

let termCount = 0;

/** A term with the given courses. `open` puts it in an open registration window at NOW. */
export async function createTermWith(
  courseIds: string[],
  options: { open?: boolean; startsOn?: string; fee?: number; label?: string } = {},
) {
  termCount += 1;
  const startsOn = options.startsOn ?? `2026-12-${String(termCount % 28 + 1).padStart(2, "0")}`;
  return db.term.create({
    data: {
      label: options.label ?? `2026-2027: Fall ${termCount} (test-${termCount})`,
      academicYear: startsOn.slice(0, 4) + "-" + (Number(startsOn.slice(0, 4)) + 1),
      season: "Fall",
      seasonNumber: termCount,
      startsOn: new Date(startsOn),
      fee: options.fee ?? 1600,
      opensAt: options.open ? OPENED : null,
      termCourses: { create: courseIds.map((courseId) => ({ courseId })) },
    },
    include: { termCourses: true },
  });
}

export async function createStudent(data: Partial<Prisma.StudentCreateInput> = {}) {
  return db.student.create({
    data: { firstName: "Abebe", lastName: "Kebede", source: "CSV_IMPORT", status: "ACTIVE", ...data },
  });
}

/** A past (closed) registration with a result. */
export async function addHistory(
  studentId: string,
  courseId: string,
  result: CourseResult,
  startsOn: string,
) {
  const term = await createTermWith([courseId], { startsOn });
  return db.registration.create({
    data: {
      studentId,
      termId: term.id,
      termCourseId: term.termCourses[0].id,
      choice: "IMPORTED_HISTORY",
      result,
      feeAmount: 1600,
      amountDue: 1600,
    },
  });
}

/** Registers a student in an existing term for a course. */
export async function registerIn(studentId: string, term: { id: string; termCourses: { id: string; courseId: string }[] }, courseId: string) {
  const termCourse = term.termCourses.find((tc) => tc.courseId === courseId)!;
  return db.registration.create({
    data: {
      studentId,
      termId: term.id,
      termCourseId: termCourse.id,
      choice: "NEXT_COURSE",
      feeAmount: 1600,
      amountDue: 1600,
    },
  });
}
