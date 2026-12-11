import { randomUUID } from "node:crypto";
import { afterAll } from "vitest";
import { db } from "@/lib/db";
import { assertLocalDatabase } from "@/lib/local-only";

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

export { db };
