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

export async function createStaff(role: "TEACHER" | "ASSISTANT" | "ADMIN" | "SUPER_ADMIN" = "ADMIN") {
  return db.staffUser.create({
    data: { email: `${role.toLowerCase()}-${Date.now()}@test.local`, name: `Test ${role}`, role },
  });
}

export { db };
