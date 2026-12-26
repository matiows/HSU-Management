import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDatabase } from "./helpers";

const MIGRATIONS = "prisma/migrations";
const migrationSql = () => {
  const folder = readdirSync(MIGRATIONS).find((name) => name.endsWith("_required_term_dates"))!;
  return readFileSync(join(MIGRATIONS, folder, "migration.sql"), "utf8");
};

const insertTerm = (startsOn: string | null, endsOn: string | null, client: Prisma.TransactionClient = db) =>
  client.$executeRaw`
    insert into "Term" ("id", "label", "academicYear", "season", "seasonNumber", "fee", "startsOn", "endsOn")
    values (${`t-${startsOn}-${endsOn}`}, ${`label ${startsOn} ${endsOn}`}, '2026-2027', 'Fall', 3, 1600, ${startsOn}::date, ${endsOn}::date)`;

beforeEach(async () => {
  await resetDatabase();
});

describe("the database requires term dates", () => {
  it("refuses a term without a start or an end date", async () => {
    await expect(insertTerm(null, "2026-12-30")).rejects.toThrow(/23502/ /* not null */);
    await expect(insertTerm("2026-11-04", null)).rejects.toThrow(/23502/);
    expect(await db.term.count()).toBe(0);
  });

  it("refuses an end before the start; one day is enough", async () => {
    await expect(insertTerm("2026-11-04", "2026-11-03")).rejects.toThrow(/Term_endsOn_not_before_startsOn/);
    await insertTerm("2026-11-04", "2026-11-04");
    expect(await db.term.count()).toBe(1);
  });
});

/**
 * Runs the migration file itself on a copy of the table as it was before, inside a transaction
 * that is always undone. A temporary "Term" is found before the real one.
 */
async function migrateOldTable(rows: [string | null, string | null][]) {
  const undo = new Error("undo");
  let outcome: { error: string | null; nullable: string[]; dates: unknown[] } | undefined;
  await db
    .$transaction(async (tx) => {
      await tx.$executeRaw`create temporary table "Term" (like public."Term" including defaults)`;
      await tx.$executeRaw`alter table "Term" alter column "startsOn" drop not null, alter column "endsOn" drop not null`;
      for (const [startsOn, endsOn] of rows) await insertTerm(startsOn, endsOn, tx);
      await tx.$executeRaw`savepoint before_migration`;
      const error = await tx.$executeRawUnsafe(migrationSql()).then(
        () => null,
        (reason: Error) => reason.message,
      );
      if (error) await tx.$executeRaw`rollback to savepoint before_migration`;
      const columns = await tx.$queryRaw<{ attname: string }[]>`
        select attname from pg_attribute
        where attrelid = 'pg_temp."Term"'::regclass and attname in ('startsOn', 'endsOn') and not attnotnull
        order by attname`;
      const dates = await tx.$queryRaw<unknown[]>`
        select "startsOn"::text, "endsOn"::text from "Term" order by "id"`;
      outcome = { error, nullable: columns.map((column) => column.attname), dates };
      throw undo;
    })
    .catch((error) => {
      if (error !== undo) throw error;
    });
  return outcome!;
}

describe("the required_term_dates migration", () => {
  it("is one statement, so a failure can't leave half of it behind", () => {
    const statements = migrationSql().replace(/--.*$/gm, "").split(";").filter((part) => part.trim());
    expect(statements).toHaveLength(1);
  });

  it("fails and changes nothing when a term has no date; it never fills one in", async () => {
    for (const missing of [[null, null], ["2026-11-04", null], [null, "2026-12-30"]] as [string | null, string | null][]) {
      const outcome = await migrateOldTable([["2027-01-06", "2027-02-24"], missing]);
      expect(outcome.error).toMatch(/Null constraint failed: \((startsOn|endsOn)\)/);
      expect(outcome.nullable).toEqual(["endsOn", "startsOn"]);
      expect(outcome.dates).toContainEqual({ startsOn: missing[0], endsOn: missing[1] });
      expect(outcome.dates).toContainEqual({ startsOn: "2027-01-06", endsOn: "2027-02-24" });
    }
  });

  it("fails and changes nothing when a term ends before it starts", async () => {
    const outcome = await migrateOldTable([["2027-01-06", "2027-01-05"]]);
    expect(outcome.error).toMatch(/Term_endsOn_not_before_startsOn/);
    expect(outcome.nullable).toEqual(["endsOn", "startsOn"]);
  });

  it("goes through when every term has its dates, and keeps them", async () => {
    const outcome = await migrateOldTable([["2027-01-06", "2027-02-24"]]);
    expect(outcome).toEqual({ error: null, nullable: [], dates: [{ startsOn: "2027-01-06", endsOn: "2027-02-24" }] });
  });
});
