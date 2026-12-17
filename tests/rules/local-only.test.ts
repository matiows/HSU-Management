import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  assertLocalDatabase,
  assertLocalSupabase,
  isLocalDatabaseUrl,
  isLocalSupabaseUrl,
} from "@/lib/local-only";

const LOCAL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const PRODUCTION_LIKE =
  "postgresql://postgres.abc:secret@aws-1-eu-central-1.pooler.supabase.com:6543/postgres";

describe("local database guard", () => {
  it.each([
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    "postgresql://postgres:postgres@localhost:54322/postgres",
    "postgresql://postgres:postgres@[::1]:54322/postgres",
  ])("accepts %s", (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(true);
  });

  it.each([
    PRODUCTION_LIKE,
    "postgresql://postgres:pw@db.dkrxkmfbzuynofcsbpre.supabase.co:5432/postgres",
    "postgresql://postgres:pw@127.0.0.1.evil.example:5432/postgres",
    "not a url",
    "",
    undefined,
  ])("rejects %s", (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(false);
  });

  it("refuses when DATABASE_URL is remote", () => {
    expect(() => assertLocalDatabase({ DATABASE_URL: PRODUCTION_LIKE })).toThrow(/Refusing to run/);
  });

  it("refuses when DIRECT_URL is remote even if DATABASE_URL is local", () => {
    expect(() =>
      assertLocalDatabase({ DATABASE_URL: LOCAL, DIRECT_URL: PRODUCTION_LIKE }),
    ).toThrow(/DIRECT_URL/);
  });

  it("refuses when DATABASE_URL is missing", () => {
    expect(() => assertLocalDatabase({})).toThrow(/Refusing to run/);
  });

  it("allows a fully local setup", () => {
    expect(() => assertLocalDatabase({ DATABASE_URL: LOCAL, DIRECT_URL: LOCAL })).not.toThrow();
  });

  it("accepts local Supabase API URLs and refuses remote ones", () => {
    expect(isLocalSupabaseUrl("http://127.0.0.1:54321")).toBe(true);
    expect(isLocalSupabaseUrl("https://dkrxkmfbzuynofcsbpre.supabase.co")).toBe(false);
    expect(() =>
      assertLocalSupabase({ NEXT_PUBLIC_SUPABASE_URL: "https://dkrxkmfbzuynofcsbpre.supabase.co" }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it.each([
    ["seed script", ["tsx", "prisma/seed.ts"]],
    ["migrate script", ["tsx", "scripts/assert-local-db.ts"]],
  ])("the %s exits before connecting when pointed at a remote database", (_name, cmd) => {
    const run = spawnSync("npx", cmd, {
      env: { ...process.env, DATABASE_URL: PRODUCTION_LIKE, DIRECT_URL: PRODUCTION_LIKE },
      encoding: "utf8",
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toMatch(/Refusing to run/);
  });
});
