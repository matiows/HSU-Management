// Fills in the fingerprints of receipts that came in before the site stored them, so staff are warned
// when the same file is used again (Slice 7). Shows first what it would do; safe to run again.
//
//   npx tsx scripts/fill-receipt-fingerprints.ts            (local, only shows)
//   npx tsx scripts/fill-receipt-fingerprints.ts --write    (local)
//
// The live site: docs/setup.md, "Fingerprints of receipts from before".
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { isLocalDatabaseUrl, isLocalSupabaseUrl } from "../src/lib/local-only";

if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");

/** Checks everything before connecting: which database, and that the files belong to it. */
function whichSite(production: boolean): string {
  // Prisma fills in what is missing from .env, which would mix the live database with the local files.
  for (const name of ["DATABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"]) {
    if (!process.env[name]) throw new Error(`Refusing to run: ${name} is missing from the settings.`);
  }
  const { DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL } = process.env;
  const local = isLocalDatabaseUrl(DATABASE_URL);
  if (local !== isLocalSupabaseUrl(NEXT_PUBLIC_SUPABASE_URL)) {
    throw new Error("Refusing to run: the database and the files don't belong together, one is local and the other isn't.");
  }
  if (!local && !production) throw new Error("Refusing to run: the database isn't local. Add --production for the live site.");
  if (local && production) throw new Error("--production was given but the database is local. Check which settings file you loaded.");
  const host = (url: string) => new URL(url).hostname;
  return `${local ? "LOCAL" : "PRODUCTION (live site)"} database at ${host(DATABASE_URL!)}, files at ${host(NEXT_PUBLIC_SUPABASE_URL!)}.`;
}

async function main() {
  const { values } = parseArgs({
    options: { production: { type: "boolean", default: false }, write: { type: "boolean", default: false } },
  });
  console.log(whichSite(values.production));
  console.log(values.write ? "Writing." : "Only showing what it would do.");

  const { fillFingerprints } = await import("./receipt-fingerprints");
  const { db } = await import("../src/lib/db");
  try {
    const { failed } = await fillFingerprints({ write: values.write, say: (line) => console.log(line) });
    if (failed > 0) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
