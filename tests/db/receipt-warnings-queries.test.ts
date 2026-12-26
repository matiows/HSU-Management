import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, expect, it } from "vitest";
import { assertLocalSupabase } from "@/lib/local-only";

/**
 * Slice 7 ticket 07, one step earlier than the pages: what runs for a student never reads a fingerprint
 * and answers the same for a receipt that was already used; and the review list asks the database once,
 * however long it is. The site's client is replaced by one that keeps its queries, so this file
 * imports it afterwards.
 */

assertLocalSupabase(process.env);

const client = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
const queries: string[] = [];
client.$on("query", (event) => queries.push(event.query));
(globalThis as unknown as { prisma?: PrismaClient }).prisma = client as unknown as PrismaClient;

const { db, resetDatabase } = await import("./helpers");
const { createCatalog, createStudent, createTermWith, otherFile, receipt } = await import("./existing-helpers");
const { declined, existingForm, newForm, nextNow, sendReceipt } = await import("./registered-helpers");
const { submitNewStudentForm, getThankYouByToken } = await import("@/lib/new-student");
const { submitExistingStudentForm } = await import("@/lib/existing-student");
const { getExistingThankYouByToken, editExistingFormByToken } = await import("@/lib/existing-student-edit");
const { getPaymentPage } = await import("@/lib/payment-page");
const { getReceipt, listReceiptsToReview } = await import("@/lib/payments");

beforeEach(resetDatabase);
// An open term left behind would change what the browser tests see.
afterAll(async () => {
  await resetDatabase();
  await client.$disconnect();
});

async function openPlace() {
  const courses = await createCatalog();
  return { courses, term: await createTermWith([courses.bible.id, courses.science.id], { open: true, startsOn: "2027-01-04" }) };
}

/** Whether a query hands a fingerprint back: storing one is fine. */
const readsFingerprints = () => queries.filter((query) => /^\s*SELECT[^]*sha256|RETURNING[^]*sha256/i.test(query));

it("a student who sends a receipt that was already used gets the same answers on every form, and nothing reads the fingerprint", async () => {
  const { courses, term } = await openPlace();

  /** Everything the forms and pages answer for a student who sends this file, without what is different for each person. */
  async function everythingAnswered(bytes: Buffer) {
    const answers: Record<string, unknown> = {};
    const upload = { bytes };

    const claims = await existingForm({ term, courses }, { claims: true, withReceipt: false });
    const waiting = await declined({ term, courses });
    const picked = await createStudent({ firstName: `Lidya${randomUUID().slice(0, 8)}` });

    queries.length = 0;
    const phone = `09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
    // Files from an earlier run stay in Storage, named after the student.
    const person = { firstName: `Hana${randomUUID().slice(0, 8)}`, middleName: "Bekele", lastName: "Ayele", phone };
    const email = `hana${phone}@example.com`;
    const made = await submitNewStudentForm({ ...person, email, termId: term.id, ...(await receipt(upload)) }, nextNow());
    if (!made.ok) throw new Error(made.error);
    const { editTokenExpiresAt: _expires, ...value } = made.value;
    answers.newForm = value;
    answers.newThanks = await getThankYouByToken(made.value.editToken, nextNow());

    const existing = await submitExistingStudentForm(
      { studentId: picked.id, termId: term.id, courseId: courses.science.id, ...(await receipt(upload)) },
      nextNow(),
    );
    if (!existing.ok) throw new Error(existing.error);
    answers.existingForm = existing;
    answers.existingThanks = await getExistingThankYouByToken(existing.value.editToken, nextNow());

    const edit = { termId: term.id, courseId: courses.science.id, hasScholarship: false };
    answers.edit = await editExistingFormByToken(claims.editToken, { ...edit, ...(await receipt(upload)) }, nextNow());
    answers.editThanks = await getExistingThankYouByToken(claims.editToken, nextNow());

    answers.payment = await sendReceipt(waiting.paymentToken, upload);
    answers.paymentPage = await getPaymentPage(waiting.paymentToken, nextNow());
    expect(queries.length).toBeGreaterThan(20); // the client that is being watched is the one in use
    expect(readsFingerprints()).toEqual([]);

    const own = [
      ...[phone, email, person.firstName, made.value.editToken, made.value.registrationId, made.value.studentId],
      ...[existing.value.editToken, existing.value.registrationId, picked.firstName],
      ...[claims.editToken, claims.basic.firstName, waiting.paymentToken, waiting.basic.firstName],
    ];
    return own.reduce((text, part, n) => text.replaceAll(encodeURIComponent(part), part).replaceAll(part, `<${n}>`), JSON.stringify(answers, null, 1));
  }

  const bytes = otherFile();
  const first = await everythingAnswered(bytes);
  const again = await everythingAnswered(bytes);
  expect(again).toBe(first);
  expect(again).not.toMatch(/already|used|sha256|fingerprint/i);

  // The same watch does notice a page for staff, and there all but the first of the eight are marked.
  queries.length = 0;
  const rows = await listReceiptsToReview();
  expect(readsFingerprints()).not.toEqual([]);
  expect(rows).toHaveLength(8);
  expect(rows.filter((row) => row.usedBefore)).toHaveLength(7);
});

it("“To review” asks once for all its rows, and a receipt once for all its earlier ones", async () => {
  const place = await openPlace();
  const upload = { bytes: otherFile() };
  const counted = async (read: () => Promise<unknown>) => {
    queries.length = 0;
    await read();
    return { all: queries.length, fingerprints: readsFingerprints().length };
  };
  const newest = async () => (await db.paymentSubmission.findFirstOrThrow({ orderBy: [{ createdAt: "desc" }, { id: "desc" }] })).id;

  for (let n = 0; n < 2; n++) await newForm(place, { upload });
  const [shortList, twice] = [await counted(listReceiptsToReview), await newest()];
  const onePage = await counted(() => getReceipt(twice));
  for (let n = 0; n < 10; n++) await newForm(place, { upload });
  const last = await newest();

  expect(await counted(listReceiptsToReview)).toEqual(shortList);
  expect(shortList.fingerprints).toBe(1);
  expect((await getReceipt(last))!.usedBefore).toHaveLength(11);
  expect(await counted(() => getReceipt(last))).toEqual(onePage);
  expect(onePage.fingerprints).toBe(1);
});
