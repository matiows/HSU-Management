import { loadEnv } from "vite";
import { assertLocalDatabase } from "../../src/lib/local-only";

export default function globalSetup() {
  assertLocalDatabase(loadEnv("test", process.cwd(), ""));
}
