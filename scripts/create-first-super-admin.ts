// One-time setup: creates the first Super Admin and prints a temporary password.
//
//   npm run staff:first-super-admin -- --name "Full Name" --email you@example.com
//
// Production (only with the owner's yes):
//   npx dotenv -e .env.production.local -o -- npm run staff:first-super-admin -- --name … --email … --production
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { isLocalDatabaseUrl } from "../src/lib/local-only";

if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  const { values } = parseArgs({
    options: {
      name: { type: "string" },
      email: { type: "string" },
      production: { type: "boolean", default: false },
    },
  });
  if (!values.name || !values.email) {
    throw new Error('Usage: npm run staff:first-super-admin -- --name "Full Name" --email you@example.com');
  }

  const local = isLocalDatabaseUrl(process.env.DATABASE_URL);
  if (!local && !values.production) {
    throw new Error("Refusing to run: the database isn't local. Add --production only with the owner's yes.");
  }
  if (local && values.production) {
    throw new Error("--production was given but the database is local. Check which settings file you loaded.");
  }

  const { createFirstSuperAdmin } = await import("../src/lib/staff-accounts");
  const { db } = await import("../src/lib/db");
  try {
    const result = await createFirstSuperAdmin({ name: values.name, email: values.email });
    if (!result.ok) throw new Error(result.error);
    console.log(`Super Admin created on the ${local ? "LOCAL" : "PRODUCTION"} database.`);
    console.log(`Email:              ${values.email.trim().toLowerCase()}`);
    console.log(`Temporary password: ${result.value.temporaryPassword}`);
    console.log("Sign in with it; you'll be asked to choose your own password.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
