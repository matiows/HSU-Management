import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assertLocalSupabase } from "@/lib/local-only";

/**
 * Slice 8 ticket 01, the owner's rules: no student page changes in a way that shows a scholarship
 * exists, and only Admins read a student's answers. The site's client is replaced by one that keeps its
 * queries, so this file imports it afterwards.
 */

assertLocalSupabase(process.env);

const client = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
const queries: string[] = [];
client.$on("query", (event) => queries.push(event.query));
(globalThis as unknown as { prisma?: PrismaClient }).prisma = client as unknown as PrismaClient;

const { resetDatabase, createStaff } = await import("./helpers");
const { createCatalog, createTermWith, receipt } = await import("./existing-helpers");
const { FORMS, UNREADABLE, decline, load, nextNow, storedReceipts } = await import("./registered-helpers");
const { approve: approveReceipt } = await import("./course-change-helpers");
const { applied, covered, declineIt, pageSeen, staffCancel } = await import("./scholarship-helpers");
const { ensurePrivateBucket } = await import("@/lib/storage");
const { cancelNewFormByToken, editNewFormByToken, getThankYouByToken } = await import("@/lib/new-student");
const { cancelExistingFormByToken, editExistingFormByToken, getExistingThankYouByToken } = await import("@/lib/existing-student-edit");
const { loadExistingContext, pickStateFromContext } = await import("@/lib/existing-student");
const { getPaymentPage, submitPaymentReceipt } = await import("@/lib/payment-page");
const { listReceiptsToReview, listReviewedReceipts, getReceipt } = await import("@/lib/payments");
const { getStudentPage, listStudentChangeHistory } = await import("@/lib/students");
const { listWaiting } = await import("@/lib/enrollment");
const { listNotPaid, notPaidMessage } = await import("@/lib/not-paid");
const { applicationMessage, approveApplication, countToReview, getApplication, listReviewed, listToReview, putApplicationBack } = await import("@/lib/scholarships");

type Place = Parameters<typeof applied>[0];
type Made = Awaited<ReturnType<typeof applied>>;
type Form = (typeof FORMS)[number];
let place: Place;

beforeAll(async () => {
  await ensurePrivateBucket();
});
beforeEach(async () => {
  await resetDatabase();
  const courses = await createCatalog();
  const every = [courses.bible.id, courses.science.id, courses.apologetics.id];
  const term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-hidden)", startsOn: "2027-01-04" });
  await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-hidden)", startsOn: "2027-03-01" });
  place = { term, courses };
});
// An open term left behind would change what the browser tests see.
afterAll(async () => {
  await resetDatabase();
  await client.$disconnect();
});

const thankYou = {
  new: (token: string) => getThankYouByToken(token, nextNow()),
  existing: (token: string) => getExistingThankYouByToken(token, nextNow()),
};

/** An edit and a cancel, as each form's page sends them. */
const tries = {
  new: async ({ editToken, basic }: Made) => [
    await editNewFormByToken(editToken, { ...basic, termId: place.term.id }, nextNow()),
    await cancelNewFormByToken(editToken, nextNow()),
  ],
  existing: async ({ editToken }: Made) => [
    await editExistingFormByToken(editToken, { termId: place.term.id, courseId: place.courses.science.id, hasScholarship: true }, nextNow()),
    await cancelExistingFormByToken(editToken, nextNow()),
  ],
};

/** What the Existing form says to whoever picks this student's name. */
const picked = async (studentId: string) => pickStateFromContext((await loadExistingContext(studentId))!, nextNow());

/** How a registration stood before the scholarship. */
const STANDING: Record<string, { withReceipt: boolean; then: (made: Made) => Promise<unknown> }> = {
  "no receipt": { withReceipt: false, then: async () => {} },
  "a receipt in review": { withReceipt: true, then: async () => {} },
  "an approved receipt": { withReceipt: true, then: approveReceipt },
  "a declined receipt": { withReceipt: true, then: ({ registrationId }) => decline(registrationId, UNREADABLE) },
};
const CASES = FORMS.flatMap((form) => Object.keys(STANDING).map((standing) => [form, standing] as const));

async function madeAs(form: Form, standing: string) {
  const { withReceipt, then } = STANDING[standing];
  const made = await applied(place, form, { withReceipt });
  await then(made);
  return { ...made, paymentToken: (await load(made.registrationId))!.paymentToken };
}

describe("the student's pages", () => {
  it.each(CASES)("%s form, %s: the same before and after, only the edit link has ended", async (form, standing) => {
    const made = await madeAs(form, standing);
    const before = await thankYou[form](made.editToken);
    const paymentBefore = made.paymentToken && (await getPaymentPage(made.paymentToken, nextNow()));
    const pickedBefore = await picked(made.studentId);
    await covered(made);

    const after = await thankYou[form](made.editToken);
    const ended = form === "new" ? { status: "readonly" } : { status: "readonly", edit: null };
    expect(after).toEqual({ ...before, ...ended });
    if (made.paymentToken) expect(await getPaymentPage(made.paymentToken, nextNow())).toEqual(paymentBefore);
    expect(await picked(made.studentId)).toEqual(pickedBefore);
    expect(JSON.stringify(after)).not.toMatch(/COVERED|grant/i);
  });

  it.each(FORMS)("%s form: a page that was still open is refused as after an approved receipt, word for word", async (form) => {
    const paid = await madeAs(form, "an approved receipt");
    const given = await covered(await madeAs(form, "no receipt"));
    expect(await tries[form](given)).toEqual(await tries[form](paid));
    expect((await load(given.registrationId))!.paymentStatus).toBe("COVERED_BY_SCHOLARSHIP");
  });

  it("the payment page takes no receipt any more, keeps no file, and doesn't say why", async () => {
    const made = await madeAs("existing", "a declined receipt");
    await covered(made);
    const files = await storedReceipts(made.basic.firstName);
    expect(await submitPaymentReceipt(made.paymentToken!, await receipt(), nextNow())).toEqual({ ok: false, code: "CLOSED" });
    expect(await storedReceipts(made.basic.firstName)).toEqual(files);
    expect((await load(made.registrationId))!.payments).toHaveLength(1);
  });
});

describe("the answers", () => {
  const SECRET = "Zebra-Quilt: my father lost his work";
  const asksForAnswers = () => queries.filter((query) => /"answers"|"note"/.test(query) && /Scholarship/.test(query));

  it("only the page of one application asks the database for them", async () => {
    const made: Made[] = [];
    for (const form of FORMS) made.push(await madeAs(form, "a declined receipt"));
    await client.scholarshipApplication.updateMany({ data: { answers: { needReason: SECRET } } });
    await covered(made[1]);
    const token = async ({ registrationId }: Made) => (await load(registrationId))!.paymentToken!;
    const tokens = [await token(made[0]), await token(made[1])];

    queries.length = 0;
    const seen: unknown[] = [];
    for (const [i, { editToken, studentId, registrationId }] of made.entries()) {
      seen.push(await thankYou[FORMS[i]](editToken), await getPaymentPage(tokens[i], nextNow()), await picked(studentId));
      seen.push(await getStudentPage(studentId, { withDelete: true }), await listStudentChangeHistory(studentId));
      const { id } = await client.paymentSubmission.findFirstOrThrow({ where: { registrationId }, select: { id: true } });
      seen.push(await getReceipt(id));
    }
    seen.push(await listReceiptsToReview(), await listReviewedReceipts(1), await listWaiting(place.term.id));
    seen.push(await countToReview(), await listToReview(1), await listReviewed(1));
    seen.push(await tries.new(made[0]), await tries.existing(made[1]));
    expect(queries.length).toBeGreaterThan(40); // the client that is being watched is the one in use
    expect(asksForAnswers()).toEqual([]);
    expect(JSON.stringify(seen)).not.toContain("Zebra-Quilt");

    // The same watch does notice the page that shows them, and only for whoever may.
    expect(await getApplication((await createStaff("ASSISTANT")).id, made[1].applicationId)).toBeNull();
    expect(asksForAnswers()).toEqual([]);
    const page = await getApplication((await createStaff("ADMIN")).id, made[1].applicationId);
    expect(JSON.stringify(page)).toContain(SECRET);
    expect(asksForAnswers()).not.toEqual([]);
  });

  it("nor do an approval, a decline, “Back to review”, the message and “Not paid”; and History never has them", async () => {
    const made = await madeAs("existing", "no receipt");
    await client.scholarshipApplication.updateMany({ data: { answers: { needReason: SECRET } } });
    const admin = await createStaff("ADMIN");
    const other = await madeAs("existing", "no receipt");
    const [seen, otherSeen] = [await pageSeen(admin.id, made.applicationId), await pageSeen(admin.id, other.applicationId)];
    queries.length = 0;
    expect((await approveApplication(admin.id, other.applicationId, otherSeen, nextNow())).ok).toBe(true);
    const results: unknown[] = [await declineIt(admin.id, made.applicationId, seen)];
    const { reviewedAt } = await client.scholarshipApplication.findUniqueOrThrow({ where: { id: made.applicationId }, select: { reviewedAt: true } });
    results.push(await listNotPaid(), await notPaidMessage(admin.id, made.registrationId, "https://college.example"));
    results.push(await applicationMessage(admin.id, made.applicationId, "https://college.example"), await listReviewed(1));
    const now = { ...seen, paymentStatus: "NOT_SUBMITTED" } as const;
    results.push(await putApplicationBack(admin.id, made.applicationId, now, reviewedAt!.toISOString()), await listStudentChangeHistory(made.studentId));
    expect(results).toMatchObject([{ ok: true }, { total: 1 }, { told: null }, { told: null }, { total: 2 }, { ok: true }, {}]);
    expect(asksForAnswers()).toEqual([]);
    expect(JSON.stringify([results, await client.auditEntry.findMany()])).not.toContain("Zebra-Quilt");
  });

  it("they go with a cancelled registration, and History never had them", async () => {
    const made = await applied(place);
    await client.scholarshipApplication.updateMany({ data: { answers: { needReason: SECRET } } });
    await covered(made);
    await staffCancel((await createStaff("ADMIN")).id, made.registrationId);
    expect(JSON.stringify([await client.auditEntry.findMany(), await client.scholarshipGrant.findMany()])).not.toContain("Zebra-Quilt");
    expect(await client.scholarshipApplication.count()).toBe(0);
  });
});
