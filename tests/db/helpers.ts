import { randomUUID } from "node:crypto";
import { afterAll } from "vitest";
import { db } from "@/lib/db";
import { dayInput } from "@/lib/catalog-rules";
import { assertLocalDatabase } from "@/lib/local-only";
import { pickedTerm, type TermRowInput } from "@/lib/term-rules";
import { createTerms } from "@/lib/terms";

assertLocalDatabase(process.env);

afterAll(async () => {
  await db.$disconnect();
});

/** Empties every app table (keeps the migration history). */
export async function resetDatabase() {
  const rows = await db.$queryRaw<{ tablename: string }[]>`
    select tablename from pg_tables
    where schemaname = 'public' and tablename <> '_prisma_migrations'`;
  const tables = rows.map((r) => `"public"."${r.tablename}"`).join(", ");
  await db.$executeRawUnsafe(`truncate table ${tables} restart identity cascade`);
}

/** Removes every sign-in account from the local Supabase Auth. */
export async function resetAuthUsers() {
  await db.$executeRawUnsafe(`delete from auth.users`);
}

export async function createStaff(role: "TEACHER" | "ASSISTANT" | "ADMIN" | "SUPER_ADMIN" = "ADMIN") {
  return db.staffUser.create({
    data: { email: `${role.toLowerCase()}-${randomUUID()}@test.local`, name: `Test ${role}`, role },
  });
}

/** A student registered for a course in a term, with the term's current fee. */
export async function registerStudent(termId: string, courseId: string) {
  const termCourse = await db.termCourse.findUniqueOrThrow({
    where: { termId_courseId: { termId, courseId } },
    include: { term: true },
  });
  const student = await db.student.create({ data: { firstName: "Test", lastName: "Student", source: "NEW_FORM" } });
  return db.registration.create({
    data: {
      studentId: student.id,
      termId,
      termCourseId: termCourse.id,
      choice: "NEW_STUDENT",
      feeAmount: termCourse.term.fee,
      amountDue: termCourse.term.fee,
    },
  });
}

function readLabel(label: string) {
  const [, academicYear, term] = /^(\d{4}-\d{4}): (\w+ \d+)/.exec(label)!;
  return { term, ...pickedTerm({ academicYear, term })! };
}

/**
 * For a test term written straight to the database: the months its label stands for. It doesn't
 * open by itself, so only a test about that needs to think of the terms around it.
 */
export function termDates(label: string) {
  const { firstDay, lastDay } = readLabel(label);
  return { startsOn: firstDay, endsOn: lastDay, opensAutomatically: false };
}

/** What New term sends for one term, from its Populi label; dates are the label's months. */
export function termRow(label: string, overrides: Partial<TermRowInput> = {}): TermRowInput {
  const { academicYear, term, firstDay, lastDay } = readLabel(label);
  return { academicYear, term, startsOn: dayInput(firstDay), endsOn: dayInput(lastDay), fee: "1600", courseIds: [], ...overrides };
}

/** One term made through `createTerms`; returns its id. It opens by itself only with `automatic`. */
export async function makeTerm(
  adminId: string,
  label: string,
  { automatic = false, ...overrides }: Partial<TermRowInput> & { automatic?: boolean } = {},
) {
  const result = await createTerms(adminId, [termRow(label, overrides)], true);
  if (!result.ok) throw new Error(result.problems?.[0] ?? result.error);
  if (!result.value.saved) throw new Error("Not saved");
  const [id] = result.value.termIds;
  if (!automatic) await db.term.update({ where: { id }, data: { opensAutomatically: false } });
  return id;
}

export { db };
