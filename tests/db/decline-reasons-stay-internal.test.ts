import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, expect, it } from "vitest";
import { assertLocalSupabase } from "@/lib/local-only";

/**
 * Slice 7 ticket 03, the owner's rule: a student never reads a reason on the site. This checks one
 * step earlier than the pages: what runs for a student doesn't even ask the database for it. The
 * site's client is replaced by one that keeps its queries, so this file imports it afterwards.
 */

assertLocalSupabase(process.env);

const client = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
const queries: string[] = [];
client.$on("query", (event) => queries.push(event.query));
(globalThis as unknown as { prisma?: PrismaClient }).prisma = client as unknown as PrismaClient;

const { db, resetDatabase, createStaff } = await import("./helpers");
const { NOW, createCatalog, createTermWith, addHistory, createStudent, receipt } = await import("./existing-helpers");
const { submitNewStudentForm, getThankYouByToken, editNewFormByToken } = await import("@/lib/new-student");
const { submitExistingStudentForm, loadExistingContext } = await import("@/lib/existing-student");
const { getExistingThankYouByToken, editExistingFormByToken } = await import("@/lib/existing-student-edit");
const { getPaymentPage, submitPaymentReceipt } = await import("@/lib/payment-page");
const { declineReceipt, getReceipt } = await import("@/lib/payments");

const WORDS = "Zebra-Quilt: we think this one is edited";
const READY = ["The receipt can't be read clearly.", "ደረሰኙ በግልጽ አይነበብም።", "unreadable"];

let at = NOW;
const nextNow = () => (at = new Date(at.getTime() + 1000));

beforeEach(resetDatabase);
// An open term left behind would change what the browser tests see.
afterAll(async () => {
  await resetDatabase();
  await client.$disconnect();
});

const asksForReasons = () => queries.filter((query) => /reviewMessage|reviewReason/.test(query));

it("nothing a student opens or sends loads the reason, and no answer holds it", async () => {
  const courses = await createCatalog();
  const term = await createTermWith([courses.bible.id, courses.science.id], { open: true, startsOn: "2027-01-04" });
  const staff = await createStaff("ASSISTANT");

  const basic = { firstName: `Mulu${randomUUID().slice(0, 8)}`, middleName: "Bekele", lastName: "Ayele", phone: "0911234567", email: "mulu@example.com" };
  const made = await submitNewStudentForm({ ...basic, termId: term.id, ...(await receipt()) }, nextNow());
  const student = await createStudent({ firstName: `Sara${randomUUID().slice(0, 8)}` });
  await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
  const existing = await submitExistingStudentForm(
    { studentId: student.id, termId: term.id, courseId: courses.science.id, considerMe: false, hasScholarship: false, bankAccountId: null, scholarshipAnswers: null, feedback: null, ...(await receipt()) },
    nextNow(),
  );
  if (!made.ok || !existing.ok) throw new Error("not registered");

  for (const reason of [{ reason: "own", ownWords: WORDS }, { reason: "unreadable", ownWords: "" }]) {
    const tokens = [];
    for (const { registrationId } of [made.value, existing.value]) {
      const waiting = await db.paymentSubmission.findFirstOrThrow({ where: { registrationId, status: "PENDING" } });
      expect((await declineReceipt(staff.id, waiting.id, 1600, reason)).ok).toBe(true);
      tokens.push((await db.registration.findUniqueOrThrow({ where: { id: registrationId } })).paymentToken!);
    }

    queries.length = 0;
    const answers: unknown[] = [
      await getThankYouByToken(made.value.editToken, nextNow()),
      await getExistingThankYouByToken(existing.value.editToken, nextNow()),
      await editNewFormByToken(made.value.editToken, { ...basic, termId: term.id }, nextNow()),
      await editExistingFormByToken(existing.value.editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: false }, nextNow()),
      await loadExistingContext(student.id),
    ];
    for (const token of tokens) {
      answers.push(await getPaymentPage(token, nextNow()));
      answers.push(await submitPaymentReceipt(token, await receipt(), nextNow()));
      answers.push(await getPaymentPage(token, nextNow()));
    }
    expect(queries.length).toBeGreaterThan(20); // the client that is being watched is the one in use
    expect(asksForReasons()).toEqual([]);
    const everything = JSON.stringify(answers);
    for (const text of [WORDS, "Zebra-Quilt", ...READY]) expect(everything).not.toContain(text);
  }

  // The same watch does notice a page for staff.
  queries.length = 0;
  await getReceipt((await db.paymentSubmission.findFirstOrThrow({ select: { id: true } })).id);
  expect(asksForReasons()).not.toEqual([]);
});
