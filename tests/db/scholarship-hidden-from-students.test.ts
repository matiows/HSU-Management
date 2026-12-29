import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assertLocalSupabase } from "@/lib/local-only";

/**
 * Slice 8 tickets 01 and 03, the owner's rules: no student page changes in a way that shows a scholarship
 * exists, and only Admins read a student's answers and the note a scholarship was given with. The site's client is replaced by one that keeps its
 * queries, so this file imports it afterwards.
 */

assertLocalSupabase(process.env);

const client = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
const queries: string[] = [];
client.$on("query", (event) => queries.push(event.query));
(globalThis as unknown as { prisma?: PrismaClient }).prisma = client as unknown as PrismaClient;

const { resetDatabase, createStaff } = await import("./helpers");
const { createCatalog, createTermWith, receipt } = await import("./existing-helpers");
const { FORMS, UNREADABLE, decline, forms, load, nextNow, storedReceipts } = await import("./registered-helpers");
const { approve: approveReceipt, somebody } = await import("./course-change-helpers");
const { applied, covered, declineIt, give, given, grantsOf, NOTE, pageSeen, staffCancel } = await import("./scholarship-helpers");
const { ensurePrivateBucket } = await import("@/lib/storage");
const { cancelNewFormByToken, editNewFormByToken, getThankYouByToken } = await import("@/lib/new-student");
const { cancelExistingFormByToken, editExistingFormByToken, getExistingThankYouByToken } = await import("@/lib/existing-student-edit");
const { loadExistingContext, pickStateFromContext } = await import("@/lib/existing-student");
const { cancelThanksAction } = await import("@/app/(student)/register/new/thanks/actions");
const { getPaymentPage, submitPaymentReceipt } = await import("@/lib/payment-page");
const { listReceiptsToReview, listReviewedReceipts, getReceipt } = await import("@/lib/payments");
const { getStudentPage, listStudentChangeHistory, resolveScholarshipClaim } = await import("@/lib/students");
const { listWaiting } = await import("@/lib/enrollment");
const { coveredMessage, studentScholarship } = await import("@/lib/scholarship-giving");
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

/** A student who didn't apply: with a claim where the form has one. */
async function madePlain(form: Form, standing: string) {
  const { withReceipt, then } = STANDING[standing];
  const made = { ...(await forms[form](place, { withReceipt, claims: form === "existing", applied: form === "new" && !withReceipt })), applicationId: "" };
  await then(made);
  return { ...made, paymentToken: (await load(made.registrationId))!.paymentToken };
}
/** Everything a student can open: the thank-you page, the payment page, and what the Existing form says to whoever picks their name. */
async function everyPage(form: Form, { editToken, paymentToken, studentId }: Awaited<ReturnType<typeof madePlain>>) {
  return {
    thankYou: await thankYou[form](editToken),
    payment: paymentToken && (await getPaymentPage(paymentToken, nextNow())),
    picked: await picked(studentId),
  };
}
/** Without a receipt the New form always has an application, which is decided on its own page. */
const DIRECT = CASES.filter(([form, standing]) => form === "existing" || standing !== "no receipt");
/** The next course after the one they register for here: Science on the Existing form, Bible Study on the New form. */
const nextOf = (form: Form) => (form === "new" ? place.courses.science.id : place.courses.apologetics.id);

describe("a scholarship given directly (ticket 03)", () => {
  it.each(DIRECT.filter(([, standing]) => standing !== "an approved receipt"))(
    "%s form, %s: covered, the pages read the same, only the edit link has ended",
    async (form, standing) => {
      const made = await madePlain(form, standing);
      const before = await everyPage(form, made);
      await given(made);
      const after = await everyPage(form, made);
      const ended = form === "new" ? { status: "readonly" } : { status: "readonly", edit: null };
      expect(after).toEqual({ ...before, thankYou: { ...before.thankYou, ...ended } });
      expect(JSON.stringify(after)).not.toMatch(/COVERED|grant/i);
      if (made.paymentToken) expect(await submitPaymentReceipt(made.paymentToken, await receipt(), nextNow())).toEqual({ ok: false, code: "CLOSED" });
    },
  );

  it("a claim that was marked as checked before stays answered on the page", async () => {
    const made = await madePlain("existing", "a declined receipt");
    const { id } = await client.staffFlag.findFirstOrThrow({ where: { registrationId: made.registrationId, resolved: false } });
    const waits = await everyPage("existing", made);
    expect((await resolveScholarshipClaim((await createStaff("ADMIN")).id, id)).ok).toBe(true);
    const before = await everyPage("existing", made);
    expect(before.thankYou).not.toEqual(waits.thankYou);
    await given(made);
    const after = await everyPage("existing", made);
    expect(after).toEqual({ ...before, thankYou: { ...before.thankYou, status: "readonly", edit: null } });
  });

  it.each(DIRECT)("%s form, %s: one that waits for the next course changes nothing at all", async (form, standing) => {
    const made = await madePlain(form, standing);
    const before = [await everyPage(form, made), await load(made.registrationId)];
    await given(made, { courseId: nextOf(form) });
    expect([await everyPage(form, made), await load(made.registrationId)]).toEqual(before);
  });

  it.each(FORMS)("%s form: with one that waits they still edit and cancel, and read the same", async (form) => {
    const standing = form === "new" ? "a receipt in review" : "no receipt";
    const [without, made] = [await madePlain(form, standing), await madePlain(form, standing)];
    await given(made, { courseId: nextOf(form) });
    const same = (answers: unknown[]) => JSON.stringify(answers.map((answer) => ({ ...(answer as object), deletedStudent: undefined })));
    expect(same(await tries[form](made))).toBe(same(await tries[form](without)));
    expect(await load(made.registrationId)).toBeNull();
    expect(await grantsOf(made.studentId)).toMatchObject([{ status: "ACTIVE", registrationId: null }]);
  });

  it("what the browser gets after a cancel doesn't say whether the student stayed on file", async () => {
    const [without, made] = [await madePlain("new", "a receipt in review"), await madePlain("new", "a receipt in review")];
    await given(made, { courseId: nextOf("new") });
    // The page cancels by the clock of today; the form was sent in "November".
    await client.registration.updateMany({ data: { editTokenExpiresAt: new Date(Date.now() + 60_000) } });
    const answers = [await cancelThanksAction(without.editToken, without.termCourseId), await cancelThanksAction(made.editToken, made.termCourseId)];
    expect(answers).toEqual([{ ok: true }, { ok: true }]);
    expect(await Promise.all([without, made].map(({ studentId }) => client.student.count({ where: { id: studentId } })))).toEqual([0, 1]);
  });

  it("a page that was still open is refused as after an approved receipt, word for word", async () => {
    for (const form of FORMS) {
      const paid = await madePlain(form, "an approved receipt");
      const direct = await given(await madePlain(form, "a receipt in review"));
      expect(await tries[form](direct)).toEqual(await tries[form](paid));
    }
  });

  it("somebody with a scholarship picks their name and registers: the same words as without one", async () => {
    const pages = [];
    for (const withOne of [false, true]) {
      const { id: studentId } = await somebody();
      if (withOne) expect((await give((await createStaff("ADMIN")).id, studentId, { courseId: place.courses.bible.id })).ok).toBe(true);
      const before = await picked(studentId);
      const made = { ...(await forms.existing(place, { claims: true, withReceipt: false }, studentId, place.courses.bible.id)), applicationId: "", paymentToken: null };
      pages.push({ before, after: await everyPage("existing", made) });
    }
    // The same student twice, apart from their name, their ids and their link.
    const plain = (page: unknown) => JSON.stringify(page).replaceAll(/Abebe[0-9a-f]{8}/g, "NAME").replaceAll(/\bcm[a-z0-9]{20,}/g, "ID").replaceAll(/[\w-]{43}/g, "TOKEN").replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME");
    expect(plain(pages[1])).toBe(plain(pages[0]));
    expect(plain(pages[1])).toContain("NAME");
  });

  it("the note is only read for Admins, on the student's page, and is nowhere else", async () => {
    const made = await given(await madePlain("existing", "a receipt in review"));
    const waiting = await given(await madePlain("new", "a receipt in review"), { courseId: nextOf("new") });
    const staff = [await createStaff("TEACHER"), await createStaff("ASSISTANT")];
    const admin = await createStaff("ADMIN");
    const asksForNote = () => queries.filter((query) => /"note"/.test(query) && /ScholarshipGrant/.test(query));
    queries.length = 0;
    const seen: unknown[] = [];
    for (const { studentId, registrationId } of [made, waiting]) {
      for (const { id } of staff) seen.push(await studentScholarship(id, studentId), await coveredMessage(id, registrationId));
      seen.push(await coveredMessage(admin.id, registrationId), await getStudentPage(studentId, { withDelete: true }), await listStudentChangeHistory(studentId));
    }
    seen.push(await everyPage("existing", made), await everyPage("new", waiting), await countToReview(), await listToReview(1));
    expect(queries.length).toBeGreaterThan(20);
    expect(asksForNote()).toEqual([]);
    expect(JSON.stringify([seen, await client.auditEntry.findMany()])).not.toContain(NOTE);
    // The same watch does notice it for an Admin.
    expect(JSON.stringify(await studentScholarship(admin.id, made.studentId))).toContain(NOTE);
    expect(asksForNote()).not.toEqual([]);
  });

  it("giving one never reads a note back", async () => {
    const made = await madePlain("existing", "no receipt");
    const other = await madePlain("existing", "a receipt in review");
    queries.length = 0;
    await given(made);
    await given(other, { courseId: place.courses.apologetics.id });
    // Writing it names the column once; nothing selects it or gets it returned, except the section itself.
    const back = queries.filter((query) => /ScholarshipGrant/.test(query) && /(SELECT|RETURNING)[^;]*"note"/.test(query) && /INSERT|UPDATE/.test(query));
    expect(back).toEqual([]);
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
