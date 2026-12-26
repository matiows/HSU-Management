import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assertLocalSupabase } from "@/lib/local-only";
import { getReceipt } from "@/lib/payments";
import { ensurePrivateBucket } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase";
import { fillFingerprints } from "../../scripts/receipt-fingerprints";
import { createCatalog, createTermWith, otherFile, storedBytes } from "./existing-helpers";
import { db, resetDatabase } from "./helpers";
import { declined, load, newForm, sendReceipt, storedReceipts, type Place } from "./registered-helpers";

/** Slice 7 ticket 07: the script that fills in the fingerprints of receipts that came in before it. */

assertLocalSupabase(process.env);

let place: Place;

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  const courses = await createCatalog();
  place = { courses, term: await createTermWith([courses.bible.id, courses.science.id], { open: true, startsOn: "2027-01-04" }) };
});

const files = () => db.storedFile.findMany({ orderBy: { id: "asc" } });
const everythingElse = async () => {
  const [payments, registrations, students, audit] = await Promise.all([
    db.paymentSubmission.findMany({ orderBy: { id: "asc" } }),
    db.registration.findMany({ orderBy: { id: "asc" } }),
    db.student.findMany({ orderBy: { id: "asc" } }),
    db.auditEntry.count(),
  ]);
  return { payments, registrations, students, audit };
};
/** As the code that is live now writes them. */
const forget = () => db.storedFile.updateMany({ data: { sha256: null } });

/** Three students with a receipt from before: the last two sent the same file. */
async function fromBefore() {
  const bytes = otherFile();
  const students = [await newForm(place), await newForm(place, { upload: { heic: true } }), await newForm(place, { upload: { bytes } })];
  const again = await declined(place, "new");
  await sendReceipt(again.paymentToken, { bytes });
  students.push(again);
  const known = await files();
  await forget();
  const receiptIds = [];
  for (const { registrationId } of students) receiptIds.push((await load(registrationId))!.payments.at(-1)!.id);
  return { students, known, receiptIds };
}

/** Runs it the way it runs on the command line, in this process. */
async function fill(write: boolean, during: (line: string) => Promise<unknown> | void = () => {}) {
  const said: string[] = [];
  const result = await fillFingerprints({
    write,
    say: async (line) => {
      said.push(line);
      await during(line);
    },
  });
  return { ...result, said, text: said.join("\n") };
}

const command = (args: string[], env: Record<string, string | undefined> = {}) =>
  spawnSync("npx", ["tsx", "scripts/fill-receipt-fingerprints.ts", ...args], { env: { ...process.env, ...env }, encoding: "utf8" });

describe("filling in fingerprints", () => {
  it("shows first what it would do, and changes nothing", async () => {
    const { receiptIds } = await fromBefore();
    const before = [await files(), await everythingElse()];
    const { said, failed } = await fill(false);
    expect(failed).toBe(0);
    expect(said[0]).toBe("5 receipts on file, 5 without a fingerprint.");
    for (const id of receiptIds) expect(said).toContain(`/payments/receipts/${id}: can be filled in`);
    expect(said.at(-1)).toBe("Nothing was written. Run it again with --write to fill in 5 fingerprints.");
    expect([await files(), await everythingElse()]).toEqual(before);
  });

  it("with --write it fills in that one column, with the value the forms store, and a second run changes nothing", async () => {
    const { students, known, receiptIds } = await fromBefore();
    const rest = await everythingElse();
    const stored = await Promise.all(known.map((file) => storedBytes(file.path)));

    const first = await fill(true);
    expect(first.failed).toBe(0);
    expect(first.said).toContain(`/payments/receipts/${receiptIds[0]}: filled in`);
    expect(first.said.at(-1)).toBe("Filled in 5 fingerprints.");
    expect(await files()).toEqual(known);
    expect(await everythingElse()).toEqual(rest);
    for (const [n, file] of known.entries()) {
      const now = await storedBytes(file.path);
      expect(now.equals(stored[n])).toBe(true);
      expect(file.sha256).toBe(createHash("sha256").update(now).digest("hex"));
    }
    for (const { basic, registrationId } of students) {
      expect(await storedReceipts(basic.firstName)).toEqual((await load(registrationId))!.payments.map((p) => p.receiptFile.path).sort());
    }
    // Now they are recognised.
    expect((await getReceipt(receiptIds[3]))!.usedBefore.map(({ id }) => id)).toEqual([receiptIds[2]]);

    const second = await fill(true);
    expect(second.said).toEqual(["5 receipts on file, 0 without a fingerprint.", "Nothing to do."]);
    expect(await files()).toEqual(known);
    expect(await everythingElse()).toEqual(rest);
  });

  it("a file that can't be read, or isn't the size it was, is named and skipped; the others are filled in", async () => {
    const { known, receiptIds } = await fromBefore();
    const paths = [];
    for (const id of receiptIds) paths.push((await db.paymentSubmission.findUniqueOrThrow({ where: { id }, include: { receiptFile: true } })).receiptFile);
    await db.storedFile.update({ where: { id: paths[0].id }, data: { path: "HSU/gone/nowhere.jpg" } });
    await db.storedFile.update({ where: { id: paths[1].id }, data: { sizeBytes: 1 } });

    for (const write of [false, true]) {
      const { said, failed } = await fill(write);
      expect(failed).toBe(2);
      expect(said).toContain(`/payments/receipts/${receiptIds[0]}: SKIPPED, its file can't be read`);
      expect(said).toContain(`/payments/receipts/${receiptIds[1]}: SKIPPED, its file isn't the size it was when it came in`);
      expect(said.at(-1)).toBe("2 receipts were SKIPPED, see above. They stay without a fingerprint, so nobody is warned about them.");
      expect(said.at(-2)).toBe(
        write ? "Filled in 3 fingerprints." : "Nothing was written. Run it again with --write to fill in 3 fingerprints.",
      );
    }
    const now = new Map((await files()).map((file) => [file.id, file.sha256]));
    for (const { id, sha256 } of known) expect(now.get(id)).toBe([paths[0].id, paths[1].id].includes(id) ? null : sha256);
  });

  it("a student who cancels while it runs isn't an error, and a fingerprint that came meanwhile stays", async () => {
    const { students, receiptIds } = await fromBefore();
    const cancelled = (await load(students[0].registrationId))!;
    let ran = false;
    const { said, failed } = await fill(true, async () => {
      if (ran) return;
      ran = true; // after the list was read, before any file
      await db.paymentSubmission.delete({ where: { id: receiptIds[0] } });
      await db.storedFile.delete({ where: { id: cancelled.payments[0].receiptFileId } });
      await createAdminClient().storage.from(cancelled.payments[0].receiptFile.bucket).remove([cancelled.payments[0].receiptFile.path]);
      await db.storedFile.updateMany({ where: { payment: { id: receiptIds[1] } }, data: { sha256: "by another run" } });
    });
    expect(failed).toBe(0);
    expect(said).toContain(`/payments/receipts/${receiptIds[0]}: gone meanwhile, the registration was cancelled`);
    expect(said).toContain(`/payments/receipts/${receiptIds[1]}: filled in meanwhile`);
    expect(said.at(-1)).toBe("Filled in 3 fingerprints.");
    const file = await db.storedFile.findFirstOrThrow({ where: { payment: { id: receiptIds[1] } } });
    expect(file.sha256).toBe("by another run");
  });

  it("late work without a fingerprint isn't touched", async () => {
    const { studentId } = await newForm(place);
    const { id: _id, ...copy } = (await files())[0];
    await db.storedFile.create({ data: { ...copy, kind: "LATE_WORK", path: "HSU/test/late.jpg", sha256: null, studentId } });
    expect((await fill(true)).said).toEqual(["1 receipt on file, 0 without a fingerprint.", "Nothing to do."]);
    expect(await db.storedFile.count({ where: { sha256: null } })).toBe(1);
  });
});

describe("the command", () => {
  it("says which database, never a name, a path or a secret, and ends with an error code when a file was skipped", async () => {
    const { students } = await fromBefore();
    const shown = command([]);
    expect(shown.status).toBe(0);
    expect(shown.stdout).toContain("LOCAL database at 127.0.0.1, files at 127.0.0.1.");
    expect(shown.stdout).toContain("Nothing was written.");
    expect(await db.storedFile.count({ where: { sha256: null } })).toBe(5);

    const [first] = await files();
    await db.storedFile.update({ where: { id: first.id }, data: { path: `${first.path}.gone` } });
    const written = command(["--write"]);
    expect(written.status).toBe(1);
    expect(written.stdout).toContain("Filled in 4 fingerprints.");
    expect(written.stdout).toContain("1 receipt was SKIPPED, see above. It stays without a fingerprint, so nobody is warned about it.");
    await db.storedFile.update({ where: { id: first.id }, data: { path: first.path } });
    const last = command(["--write"]);
    expect(last.status).toBe(0);
    expect(last.stdout).toContain("Filled in 1 fingerprint.");

    const printed = [shown, written, last].map(({ stdout, stderr }) => stdout + stderr).join("\n");
    const { password } = new URL(process.env.DATABASE_URL!);
    for (const secret of [process.env.SUPABASE_SECRET_KEY!, `:${password}@`, "HSU/", ".jpg", "@example.com"]) {
      expect(printed).not.toContain(secret);
    }
    for (const { basic } of students) {
      for (const part of [basic.firstName, basic.middleName, basic.lastName, basic.phone]) expect(printed).not.toContain(part);
    }
  }, 60_000);

  const REMOTE_DB = "postgresql://postgres.abc:hunter2@aws-1-eu-central-1.pooler.supabase.com:6543/postgres";
  const REMOTE_FILES = "https://abc.supabase.co";
  it.each<[string, string[], Record<string, string>, RegExp]>([
    ["the live site without --production", ["--write"], { DATABASE_URL: REMOTE_DB, NEXT_PUBLIC_SUPABASE_URL: REMOTE_FILES }, /isn't local\. Add --production/],
    ["--production with the local settings", ["--production"], {}, /--production was given but the database is local/],
    ["the live database with the local files", ["--production"], { DATABASE_URL: REMOTE_DB }, /don't belong together/],
    ["the local database with the live files", [], { NEXT_PUBLIC_SUPABASE_URL: REMOTE_FILES }, /don't belong together/],
    ["no address for the files", ["--production"], { DATABASE_URL: REMOTE_DB, NEXT_PUBLIC_SUPABASE_URL: "" }, /NEXT_PUBLIC_SUPABASE_URL/],
    ["no key for the files", ["--production"], { DATABASE_URL: REMOTE_DB, NEXT_PUBLIC_SUPABASE_URL: REMOTE_FILES, SUPABASE_SECRET_KEY: "" }, /SUPABASE_SECRET_KEY/],
    ["a word it doesn't know", ["--wirte"], {}, /--wirte/],
  ])("refuses %s, before it connects to anything", async (_what, args, env, message) => {
    const run = command(args, env);
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(message);
    expect(run.stdout).toBe("");
    expect(run.stderr).not.toContain("hunter2");
  });
});
