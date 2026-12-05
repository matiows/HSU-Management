import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { assertLocalDatabase } from "../src/lib/local-only";
import { seed } from "./seed-data";

if (existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  assertLocalDatabase(process.env);
  const db = new PrismaClient();
  try {
    await seed(db);
    console.log("Seeded local database.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
