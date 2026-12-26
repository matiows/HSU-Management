import { randomUUID } from "node:crypto";
import type { CourseResult, Prisma } from "@prisma/client";
import { storageBucket } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase";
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

/** A term with the given courses. `open` puts it in an open registration window at NOW; it opens by itself only with `automatic`. */
export async function createTermWith(
  courseIds: string[],
  options: { open?: boolean; startsOn?: string; fee?: number; label?: string; automatic?: boolean } = {},
) {
  termCount += 1;
  const startsOn = options.startsOn ?? `2026-12-${String(termCount % 28 + 1).padStart(2, "0")}`;
  const endsOn = new Date(startsOn);
  endsOn.setUTCDate(endsOn.getUTCDate() + 55);
  return db.term.create({
    data: {
      label: options.label ?? `2026-2027: Fall ${termCount} (test-${termCount})`,
      academicYear: startsOn.slice(0, 4) + "-" + (Number(startsOn.slice(0, 4)) + 1),
      season: "Fall",
      seasonNumber: termCount,
      startsOn: new Date(startsOn),
      endsOn,
      fee: options.fee ?? 1600,
      opensAt: options.open ? OPENED : null,
      opensAutomatically: options.automatic ?? false,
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

// ---------- Receipts in local Storage ----------

export const JPEG_BYTES = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGfAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEABj8Cf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAT8hf//Z",
  "base64",
);

export async function putTemp() {
  const path = `tmp/${randomUUID()}.jpg`;
  const { error } = await createAdminClient().storage.from(storageBucket()).upload(path, JPEG_BYTES, {
    contentType: "image/jpeg",
    upsert: true,
  });
  if (error) throw new Error(error.message);
  return path;
}

export async function receipt() {
  return { tempReceiptPath: await putTemp(), originalReceiptName: "slip.jpg", receiptMimeType: "image/jpeg" };
}

export async function objectExists(path: string) {
  const folder = path.slice(0, path.lastIndexOf("/"));
  const name = path.slice(path.lastIndexOf("/") + 1);
  const { data } = await createAdminClient().storage.from(storageBucket()).list(folder, { search: name });
  return (data ?? []).some((o) => o.name === name);
}

