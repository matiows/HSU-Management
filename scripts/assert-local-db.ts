import { existsSync } from "node:fs";
import { assertLocalDatabase } from "../src/lib/local-only";

// Values already in the shell win over .env, so a leftover production
// DATABASE_URL in the shell is caught here.
if (existsSync(".env")) process.loadEnvFile(".env");

try {
  assertLocalDatabase(process.env);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
