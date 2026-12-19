/** Replaces all local students with half the confirmed source and made-up scenarios. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { assertLocalDatabase, assertLocalSupabase } from "../src/lib/local-only";
import { seedLocalStudents, type StudentRecord } from "./local-student-seed";

if (existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  assertLocalDatabase(process.env);
  assertLocalSupabase(process.env);
  const file = ".research/students_confirmed.json";
  if (!existsSync(file)) throw new Error(`Missing ${file}`);
  const records = JSON.parse(readFileSync(file, "utf8")) as StudentRecord[];
  const selected = records.slice(0, Math.ceil(records.length / 2));
  const db = new PrismaClient();
  try {
    console.log(`Replacing local students with ${selected.length} of ${records.length} profiles and sample history…`);
    const result = await seedLocalStudents(db, selected);
    writeFileSync(".research/local-seed-scenarios.json", `${JSON.stringify(result, null, 2)}\n`);
    for (const [scenario, count] of Object.entries(result.counts)) console.log(`  ${scenario}: ${count}`);
    console.log(`Total students: ${await db.student.count()}`);
    console.log(`Total registrations: ${await db.registration.count()}`);
    console.log(`Open registration term: ${result.openTerm}`);
    console.log("Scenario names and student-page paths: .research/local-seed-scenarios.json (gitignored)");
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Local student seed failed.");
  process.exitCode = 1;
});
