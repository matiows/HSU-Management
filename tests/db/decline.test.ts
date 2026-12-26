import { randomUUID } from "node:crypto";
import type { Prisma, StudentStatus } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { submitExistingStudentForm } from "@/lib/existing-student";
import {
  cancelExistingFormByToken,
  editExistingFormByToken,
  getExistingThankYouByToken,
} from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken, getThankYouByToken, submitNewStudentForm } from "@/lib/new-student";
import { paymentLinkMessage, sendPaymentLink } from "@/lib/payment-link";
import { getPaymentPage, submitPaymentReceipt } from "@/lib/payment-page";
import {
  approveReceipt,
  backToReview,
  declineReceipt,
  getReceipt,
  listReceiptsToReview,
  listReviewedReceipts,
  nextReceiptToReview,
} from "@/lib/payments";
import { lockRegistration } from "@/lib/registration-submit";
import { ensurePrivateBucket, storageBucket } from "@/lib/storage";
import { receiptMessage, recordStudentMessage } from "@/lib/student-messages";
import { listStudentChangeHistory, resolveScholarshipClaim } from "@/lib/students";
import { createAdminClient } from "@/lib/supabase";
import { createStaff, db, resetDatabase } from "./helpers";
import { NOW, addHistory, createCatalog, createStudent, createTermWith, objectExists, receipt, type Courses } from "./existing-helpers";

/** Slice 7 ticket 03: declining a receipt, taking that back, and telling the student. */

assertLocalSupabase(process.env);

const HOUR = 60 * 60 * 1000;
const SITE = "https://college.example";
const CANCELLED = "This registration was cancelled.";
const PAYMENTS_ONLY = "Only Assistants, Admins and Super Admins can review payments.";
const NEW_RECEIPT_CAME = "The student already sent a new receipt. Nothing was changed.";
const ROUNDS = 4;

const UNREADABLE = { reason: "unreadable", ownWords: "" };
/** Something a student must never read. */
const SECRET_WORDS = "Zebra-Quilt: we think this one is edited";
const OWN = { reason: "own", ownWords: SECRET_WORDS };

let courses: Courses;
let term: Awaited<ReturnType<typeof createTermWith>>;
let at = NOW;
/** One second per submit so receipt names (Addis timestamp) stay unique. */
const nextNow = () => (at = new Date(at.getTime() + 1000));
const soon = () => new Date(at.getTime() + 60_000);

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  term = await createTermWith([courses.bible.id, courses.science.id], {
    open: true,
    fee: 1700,
    label: "2026-2027: Winter 1 (test-decline)",
    startsOn: "2027-01-04",
  });
});

const answers = {
  situation: "employed" as const,
  canPay: "no" as const,
  needReason: "Need help with the fee.",
  courseHelp: "Want to study carefully.",
  other: "Nothing else.",
};

const load = (id: string) =>
  db.registration.findUnique({
    where: { id },
    include: {
      payments: { include: { receiptFile: true }, orderBy: { createdAt: "asc" } },
      flags: { orderBy: { createdAt: "asc" } },
      messages: { orderBy: { createdAt: "asc" } },
    },
  });

type Ticks = { applied?: boolean; claims?: boolean };

/** Registers through the real New form, with a real file in local Storage. */
async function newForm({ applied = false }: Ticks = {}) {
  const firstName = `Mulu${randomUUID().slice(0, 8)}`;
  const basic = {
    firstName,
    middleName: "Bekele",
    lastName: "Ayele",
    phone: `09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
    email: `${firstName}@example.com`,
  };
  const result = await submitNewStudentForm(
    { ...basic, termId: term.id, wantsScholarship: applied, scholarshipAnswers: applied ? answers : null, ...(await receipt()) },
    nextNow(),
  );
  if (!result.ok) throw new Error(result.error);
  return withReceipt(result.value, basic);
}

/** Registers through the real Existing form, with a real file in local Storage. */
async function existingForm({ applied = false, claims = false }: Ticks = {}) {
  const firstName = `Sara${randomUUID().slice(0, 8)}`;
  const student = await createStudent({ firstName, middleName: "Tadesse", lastName: "Wolde", email: "sara@example.com", phone: "0911223344" });
  await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
  const result = await submitExistingStudentForm(
    {
      studentId: student.id,
      termId: term.id,
      courseId: courses.science.id,
      considerMe: applied,
      hasScholarship: claims,
      bankAccountId: null,
      scholarshipAnswers: applied ? answers : null,
      feedback: null,
      ...(await receipt()),
    },
    nextNow(),
  );
  if (!result.ok) throw new Error(`${result.code} ${result.error}`);
  return withReceipt(result.value, { firstName, middleName: "Tadesse", lastName: "Wolde", phone: "0911223344", email: "sara@example.com" });
}

type Basic = { firstName: string; middleName: string; lastName: string; phone: string; email: string };

async function withReceipt({ registrationId, editToken }: { registrationId: string; editToken: string }, basic: Basic) {
  const { studentId, payments } = (await load(registrationId))!;
  return { registrationId, editToken, studentId, basic, firstName: basic.firstName, receiptId: payments[0].id };
}

const forms = { new: newForm, existing: existingForm };
const cancels = {
  new: (token: string) => cancelNewFormByToken(token, soon()),
  existing: (token: string) => cancelExistingFormByToken(token, soon()),
};
const FORMS = ["new", "existing"] as const;

/** A receipt that staff declined just now. */
async function declined(options: Ticks & { form?: (typeof FORMS)[number]; reason?: typeof OWN } = {}) {
  const { form = "existing", reason = UNREADABLE, ...ticks } = options;
  const staff = await createStaff("ASSISTANT");
  const made = await forms[form](ticks);
  const result = await declineReceipt(staff.id, made.receiptId, 1700, reason, nextNow());
  if (!result.ok) throw new Error(result.error);
  return { ...made, staff, paymentToken: (await load(made.registrationId))!.paymentToken! };
}

/** The next receipt, sent through the payment page. */
async function sendNew(paymentToken: string, now = nextNow()) {
  return submitPaymentReceipt(paymentToken, await receipt(), now);
}

/** Another open term with another fee, to move to on the edit link. */
const otherTerm = () =>
  createTermWith([courses.bible.id, courses.science.id], {
    open: true,
    fee: 2000,
    label: "2026-2027: Winter 2 (test-decline)",
    startsOn: "2027-03-01",
  });

/** Every receipt of this student that is really in Storage. */
async function storedReceipts(firstName: string) {
  const bucket = createAdminClient().storage.from(storageBucket());
  const found: string[] = [];
  for (const { label } of await db.term.findMany({ select: { label: true } })) {
    for (const code of ["HMA-ETHM-501", "HMA-ETHM-502"]) {
      const folder = `HSU/${/^(\S+): (\w+) (\d+)/.exec(label)!.slice(1).join("_")}/${code}/receipt`;
      const { data } = await bucket.list(folder, { search: firstName });
      found.push(...(data ?? []).map((file) => `${folder}/${file.name}`));
    }
  }
  return found.sort();
}

/** What has to be true at any time: at most one receipt waits, exactly then the registration does too, and every file has its receipt. */
async function expectConsistent(registrationId: string, firstName: string) {
  const registration = (await load(registrationId))!;
  const waiting = registration.payments.filter((payment) => payment.status === "PENDING");
  expect(waiting.length).toBeLessThanOrEqual(1);
  expect(registration.paymentStatus === "PENDING_REVIEW").toBe(waiting.length === 1);
  expect(await storedReceipts(firstName)).toEqual(registration.payments.map((payment) => payment.receiptFile.path).sort());
  expect(await db.storedFile.count({ where: { studentId: registration.studentId } })).toBe(registration.payments.length);
  return registration;
}

/** Holds the registration while `action` has already read it, runs `first`, then lets go. */
async function meanwhile<T>(
  registrationId: string,
  action: () => Promise<T>,
  first: (tx: Prisma.TransactionClient) => Promise<unknown>,
): Promise<T> {
  let started: Promise<T> | undefined;
  await db.$transaction(async (tx) => {
    await lockRegistration(tx, registrationId);
    started = action();
    started.catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 800));
    await first(tx);
  });
  return started!;
}

const declineIn = (made: { registrationId: string; receiptId: string }) => async (tx: Prisma.TransactionClient) => {
  await tx.paymentSubmission.update({ where: { id: made.receiptId }, data: { status: "DECLINED" } });
  await tx.registration.update({ where: { id: made.registrationId }, data: { paymentStatus: "DECLINED" } });
};
const undoIn = (made: { registrationId: string; receiptId: string }) => async (tx: Prisma.TransactionClient) => {
  await tx.paymentSubmission.update({ where: { id: made.receiptId }, data: { status: "PENDING" } });
  await tx.registration.update({ where: { id: made.registrationId }, data: { paymentStatus: "PENDING_REVIEW" } });
};

const history = async (action: string) => db.auditEntry.findMany({ where: { action }, orderBy: { createdAt: "asc" } });

describe("declineReceipt", () => {
  it("the registration waits for payment, with its link; the student's status stays; one history entry", async () => {
    const assistant = await createStaff("ASSISTANT");
    const made = await existingForm();
    await db.student.update({ where: { id: made.studentId }, data: { status: "DEFERRED" } });
    const now = new Date("2027-01-03T13:05:00.000Z");
    expect(await declineReceipt(assistant.id, made.receiptId, 1700, UNREADABLE, now)).toEqual({ ok: true, value: { studentId: made.studentId } });

    const registration = (await load(made.registrationId))!;
    expect(registration).toMatchObject({
      paymentStatus: "DECLINED",
      amountDue: 1700,
      payments: [{ status: "DECLINED", reviewedById: assistant.id, reviewedAt: now, reviewReason: "unreadable", reviewMessage: null, statusBeforeApproval: null }],
    });
    expect(registration.paymentToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await db.student.findUniqueOrThrow({ where: { id: made.studentId } })).status).toBe("DEFERRED");

    const entries = await db.auditEntry.findMany();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      staffUserId: assistant.id,
      action: "registration.declineReceipt",
      entityType: "Registration",
      entityId: made.registrationId,
      before: { studentId: made.studentId, paymentId: made.receiptId, receiptStatus: "PENDING", paymentStatus: "PENDING_REVIEW" },
      after: {
        studentId: made.studentId,
        paymentId: made.receiptId,
        receiptStatus: "DECLINED",
        paymentStatus: "DECLINED",
        reviewReason: "unreadable",
        reviewMessage: null,
      },
    });
    expect(JSON.stringify(entries)).not.toContain(registration.paymentToken);
    expect((await listStudentChangeHistory(made.studentId)).entries).toMatchObject([
      { summary: "Declined a receipt", detail: "Reason: The receipt can't be read clearly.", staffName: assistant.name },
    ]);
  });

  it("own words are kept for staff: on the receipt, in Reviewed and in the history", async () => {
    const { receiptId, studentId } = await declined({ reason: OWN });
    expect(await getReceipt(receiptId)).toMatchObject({ reviewReason: null, reviewMessage: SECRET_WORDS });
    expect((await listReviewedReceipts(1)).rows).toMatchObject([{ id: receiptId, reviewReason: null, reviewMessage: SECRET_WORDS }]);
    expect((await listStudentChangeHistory(studentId)).entries[0].detail).toBe(`Reason: ${SECRET_WORDS}`);
  });

  it("without a reason nothing is saved", async () => {
    const admin = await createStaff("ADMIN");
    const made = await existingForm();
    for (const [reason, ownWords, error] of [
      ["", "", "Pick a reason."],
      ["nonsense", "", "Pick a reason."],
      ["own", "   ", "Write the reason."],
    ]) {
      expect(await declineReceipt(admin.id, made.receiptId, 1700, { reason, ownWords })).toEqual({ ok: false, error });
    }
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", paymentToken: null, payments: [{ status: "PENDING" }] });
    expect(await db.auditEntry.count()).toBe(0);
  });

  it("is refused for a Teacher, a deactivated account and an unknown one", async () => {
    const teacher = await createStaff("TEACHER");
    const gone = await createStaff("ASSISTANT");
    await db.staffUser.update({ where: { id: gone.id }, data: { active: false } });
    const made = await existingForm();
    for (const actorId of [teacher.id, gone.id, "nobody"]) {
      expect(await declineReceipt(actorId, made.receiptId, 1700, UNREADABLE)).toEqual({ ok: false, error: PAYMENTS_ONLY });
    }
    expect(await load(made.registrationId)).toMatchObject({ payments: [{ status: "PENDING" }] });
  });

  it("says who reviewed it meanwhile and when, and changes nothing", async () => {
    const [first, second] = [await createStaff("ADMIN"), await createStaff("ASSISTANT")];
    const reviewedAt = new Date("2027-01-03T13:05:00.000Z");
    const paid = await existingForm();
    await approveReceipt(first.id, paid.receiptId, 1700, reviewedAt);
    expect(await declineReceipt(second.id, paid.receiptId, 1700, UNREADABLE)).toEqual({
      ok: false,
      error: "Already reviewed. Approved by Test ADMIN, 3 Jan 2027, 4:05 PM. Nothing was changed.",
    });
    expect(await load(paid.registrationId)).toMatchObject({ paymentStatus: "APPROVED", paymentToken: null, payments: [{ status: "APPROVED", reviewReason: null }] });

    const bad = await existingForm();
    await declineReceipt(first.id, bad.receiptId, 1700, UNREADABLE, reviewedAt);
    for (const late of [declineReceipt(second.id, bad.receiptId, 1700, OWN), approveReceipt(second.id, bad.receiptId, 1700)]) {
      expect(await late).toEqual({ ok: false, error: "Already reviewed. Declined by Test ADMIN, 3 Jan 2027, 4:05 PM. Nothing was changed." });
    }
    expect(await load(bad.registrationId)).toMatchObject({ payments: [{ reviewReason: "unreadable", reviewMessage: null }] });
    expect(await db.auditEntry.count()).toBe(2);
  });

  it("is refused when the amount due changed after the reviewer opened the receipt", async () => {
    const admin = await createStaff("ADMIN");
    const made = await existingForm();
    await db.registration.update({ where: { id: made.registrationId }, data: { feeAmount: 1000, amountDue: 1000 } });
    expect(await declineReceipt(admin.id, made.receiptId, 1700, { reason: "lessThanFee", ownWords: "" })).toEqual({
      ok: false,
      error: "The student changed this registration: the amount due is now 1,000 birr. Check the receipt again.",
    });
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", payments: [{ status: "PENDING" }] });
  });

  it("“& next” goes on with the next one in line, as after an approval", async () => {
    const admin = await createStaff("ADMIN");
    const [a, b, c] = [await existingForm(), await existingForm(), await existingForm()];
    expect(await nextReceiptToReview(b.receiptId)).toBe(c.receiptId);
    await declineReceipt(admin.id, b.receiptId, 1700, UNREADABLE);
    expect(await nextReceiptToReview(b.receiptId)).toBe(c.receiptId);
    await declineReceipt(admin.id, c.receiptId, 1700, UNREADABLE);
    expect(await nextReceiptToReview(c.receiptId)).toBe(a.receiptId);
    await approveReceipt(admin.id, a.receiptId, 1700);
    expect(await nextReceiptToReview(a.receiptId)).toBeNull();
  });
});

describe("the student after a decline", () => {
  it("the payment page says so and takes a receipt again, also after registration closed and the 48 hours", async () => {
    const { registrationId, firstName, paymentToken, staff, receiptId } = await declined({ reason: OWN });
    await db.term.update({ where: { id: term.id }, data: { closesAt: new Date(at.getTime() - HOUR) } });
    const later = new Date(at.getTime() + 72 * HOUR);
    expect(await getPaymentPage(paymentToken, later)).toMatchObject({ status: "declined", amountDue: 1700 });

    expect(await sendNew(paymentToken, later)).toEqual({ ok: true });
    expect((await getPaymentPage(paymentToken, later)).status).toBe("review");
    const { payments, paymentToken: same } = await expectConsistent(registrationId, firstName);
    expect(payments.map((payment) => payment.status)).toEqual(["DECLINED", "PENDING"]);
    expect(same).toBe(paymentToken);

    // Beside the new one: the earlier one, who declined it, when and why.
    const second = await getReceipt(payments[1].id);
    expect(second).toMatchObject({
      status: "PENDING",
      earlier: [{ id: receiptId, status: "DECLINED", reviewedBy: { name: staff.name }, reviewReason: null, reviewMessage: SECRET_WORDS }],
    });
    expect((await listReceiptsToReview()).map((row) => row.id)).toEqual([payments[1].id]);

    // Reviewed like the first: declined again with the same link, then a third one is approved.
    expect((await declineReceipt(staff.id, payments[1].id, 1700, UNREADABLE)).ok).toBe(true);
    expect((await getPaymentPage(paymentToken, later)).status).toBe("declined");
    expect(await sendNew(paymentToken, new Date(later.getTime() + HOUR))).toEqual({ ok: true });
    const third = (await load(registrationId))!.payments[2];
    expect((await getReceipt(third.id))!.earlier.map((earlier) => earlier.id)).toEqual([payments[1].id, receiptId]);
    expect((await approveReceipt(staff.id, third.id, 1700)).ok).toBe(true);
    expect((await getPaymentPage(paymentToken, later)).status).toBe("paid");
  });

  it.each(FORMS)("%s form: the thank-you page says so, with the way to the payment page, also once the edit link ended", async (form) => {
    const view = form === "new" ? getThankYouByToken : getExistingThankYouByToken;
    const { editToken, paymentToken } = await declined({ form });
    const paymentPath = `/register/payment/${paymentToken}`;
    expect(await view(editToken, soon())).toMatchObject({ status: "editable", statusLines: ["declined"], paymentPath });
    expect(await view(editToken, new Date(at.getTime() + 72 * HOUR))).toMatchObject({ status: "readonly", statusLines: ["declined"], paymentPath });

    const applied = await declined({ form, applied: true });
    expect(await view(applied.editToken, soon())).toMatchObject({ statusLines: ["declined", "scholarship"] });
    await sendNew(applied.paymentToken);
    expect(await view(applied.editToken, soon())).toMatchObject({ statusLines: ["both"], paymentPath: null });
  });

  it("existing form: an open claim keeps its line; once an Admin checked it, only the receipt counts", async () => {
    const { registrationId, editToken } = await declined({ claims: true });
    expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ statusLines: ["declined", "claim"] });
    const { flags } = (await load(registrationId))!;
    expect((await resolveScholarshipClaim((await createStaff("ADMIN")).id, flags[0].id)).ok).toBe(true);
    expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ statusLines: ["declined"] });
  });
});

describe("the edit link after a decline", () => {
  it.each(FORMS)("%s form: another term changes the amount, and the declined receipt doesn't wait again", async (form) => {
    const other = await otherTerm();
    const { registrationId, editToken, paymentToken, firstName, basic } = await declined({ form });
    const edited =
      form === "new"
        ? await editNewFormByToken(editToken, { ...basic, termId: other.id }, soon())
        : await editExistingFormByToken(editToken, { termId: other.id, courseId: courses.science.id, hasScholarship: false }, soon());
    expect(edited).toEqual({ ok: true });

    const registration = await expectConsistent(registrationId, firstName);
    expect(registration).toMatchObject({
      termId: other.id,
      paymentStatus: "DECLINED",
      amountDue: 2000,
      payments: [{ status: "DECLINED", amountExpected: 1700, reviewReason: "unreadable" }],
    });
    expect(await listReceiptsToReview()).toEqual([]);
    expect(await getPaymentPage(paymentToken, soon())).toMatchObject({ status: "declined", amountDue: 2000, summary: { termLabel: other.label } });
    await sendNew(paymentToken);
    expect((await load(registrationId))!.payments[1]).toMatchObject({ status: "PENDING", amountExpected: 2000 });
  });

  it("another course does the same, and the page knows that no receipt counts", async () => {
    const staff = await createStaff("ADMIN");
    const student = await createStudent({ firstName: `Hana${randomUUID().slice(0, 8)}` });
    await addHistory(student.id, courses.bible.id, "FAILED", "2026-01-01");
    // After a failed course the form offers two: the same one again, or the next.
    const made = await submitExistingStudentForm(
      {
        studentId: student.id,
        termId: term.id,
        courseId: courses.science.id,
        considerMe: false,
        hasScholarship: false,
        bankAccountId: null,
        scholarshipAnswers: null,
        feedback: null,
        ...(await receipt()),
      },
      nextNow(),
    );
    if (!made.ok) throw new Error(made.error);
    const { registrationId, editToken } = made.value;
    await declineReceipt(staff.id, (await load(registrationId))!.payments[0].id, 1700, UNREADABLE);
    expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ edit: { hasReceipt: false, hasScholarship: false } });
    expect(await editExistingFormByToken(editToken, { termId: term.id, courseId: courses.bible.id, hasScholarship: false }, soon())).toEqual({ ok: true });
    expect(await expectConsistent(registrationId, student.firstName)).toMatchObject({ paymentStatus: "DECLINED" });
  });

  it("ticking “I already have a scholarship” is a normal claim; unticking needs a new receipt", async () => {
    const { registrationId, editToken, paymentToken, firstName, receiptId, staff } = await declined();
    const edit = async (hasScholarship: boolean, upload = {}) =>
      editExistingFormByToken(editToken, { termId: term.id, courseId: courses.science.id, hasScholarship, ...upload }, nextNow());

    expect(await edit(true)).toEqual({ ok: true });
    expect(await expectConsistent(registrationId, firstName)).toMatchObject({
      paymentStatus: "AWAITING_SCHOLARSHIP",
      claimsSponsorship: true,
      flags: [{ type: "SPONSORSHIP_CLAIM_MISMATCH", resolved: false }],
    });
    expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ statusLines: ["claim"], paymentPath: null });
    expect((await getPaymentPage(paymentToken, soon())).status).toBe("received");
    // Asking for a new receipt would be wrong now.
    expect(await receiptMessage(staff.id, receiptId, SITE)).toBeNull();

    expect(await edit(false)).toMatchObject({ ok: false, code: "VALIDATION", error: "RECEIPT_REQUIRED" });
    expect(await edit(false, await receipt())).toEqual({ ok: true });
    const registration = await expectConsistent(registrationId, firstName);
    expect(registration).toMatchObject({ paymentStatus: "PENDING_REVIEW", claimsSponsorship: false, flags: [{ resolved: true }] });
    expect(registration.payments.map((payment) => payment.status)).toEqual(["DECLINED", "PENDING"]);
  });

  it("a claim that came with a receipt: once that is declined, unticking needs a new one too", async () => {
    const { registrationId, editToken, firstName } = await declined({ claims: true });
    const edit = { termId: term.id, courseId: courses.science.id, hasScholarship: false };
    expect(await editExistingFormByToken(editToken, edit, soon())).toMatchObject({ ok: false, error: "RECEIPT_REQUIRED" });
    expect(await editExistingFormByToken(editToken, { ...edit, ...(await receipt()) }, nextNow())).toEqual({ ok: true });
    expect(await expectConsistent(registrationId, firstName)).toMatchObject({ paymentStatus: "PENDING_REVIEW" });
  });

  it.each(FORMS)("%s form: a cancel removes the registration with every receipt, file and message", async (form) => {
    const { registrationId, receiptId, editToken, paymentToken, firstName, staff, studentId } = await declined({ form });
    expect((await recordStudentMessage(staff.id, { registrationId, receiptId, kind: "paymentDeclined" })).ok).toBe(true);
    await sendNew(paymentToken);
    expect((await cancels[form](editToken)).ok).toBe(true);
    expect(await load(registrationId)).toBeNull();
    expect(await db.studentMessage.count()).toBe(0);
    expect(await db.paymentSubmission.count()).toBe(0);
    expect(await db.storedFile.count({ where: { studentId } })).toBe(0);
    expect(await storedReceipts(firstName)).toEqual([]);
  });
});

describe("backToReview", () => {
  it.each(["ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const)("%s: it waits again as before, and History keeps both", async (role) => {
    const older = await existingForm();
    const { registrationId, receiptId, editToken, paymentToken, studentId, staff, firstName } = await declined({ reason: OWN });
    const newer = await existingForm();
    const actor = await createStaff(role);
    expect((await getReceipt(receiptId))!.canGoBack).toBe(true);
    expect(await backToReview(actor.id, receiptId)).toEqual({ ok: true, value: { studentId } });

    expect(await expectConsistent(registrationId, firstName)).toMatchObject({
      paymentStatus: "PENDING_REVIEW",
      paymentToken,
      payments: [{ status: "PENDING", reviewedById: null, reviewedAt: null, reviewReason: null, reviewMessage: null }],
    });
    // In its old place in the list.
    expect((await listReceiptsToReview()).map((row) => row.id)).toEqual([older.receiptId, receiptId, newer.receiptId]);
    expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ statusLines: ["receipt"], paymentPath: null });
    expect((await getPaymentPage(paymentToken, soon())).status).toBe("review");

    const [entry] = await history("registration.backToReview");
    expect(entry).toMatchObject({
      staffUserId: actor.id,
      entityId: registrationId,
      before: { studentId, paymentId: receiptId, receiptStatus: "DECLINED", paymentStatus: "DECLINED", reviewedById: staff.id, reviewReason: null, reviewMessage: SECRET_WORDS },
      after: { studentId, paymentId: receiptId, receiptStatus: "PENDING", paymentStatus: "PENDING_REVIEW" },
    });
    expect((await listStudentChangeHistory(studentId)).entries).toMatchObject([
      { summary: "Put a receipt back to review", staffName: actor.name },
      { summary: "Declined a receipt", detail: `Reason: ${SECRET_WORDS}`, staffName: staff.name },
    ]);
    // It can be reviewed again.
    expect((await approveReceipt(actor.id, receiptId, 1700)).ok).toBe(true);
  });

  it("is refused for others, for a receipt that isn't declined, and for a cancelled registration", async () => {
    const { receiptId, registrationId, editToken, staff } = await declined();
    expect(await backToReview((await createStaff("TEACHER")).id, receiptId)).toEqual({ ok: false, error: PAYMENTS_ONLY });
    expect(await load(registrationId)).toMatchObject({ paymentStatus: "DECLINED" });

    const waiting = await existingForm();
    expect(await backToReview(staff.id, waiting.receiptId)).toEqual({ ok: false, error: "This receipt can't go back to review any more. Nothing was changed." });
    await approveReceipt(staff.id, waiting.receiptId, 1700);
    expect((await backToReview(staff.id, waiting.receiptId)).ok).toBe(false);
    expect(await load(waiting.registrationId)).toMatchObject({ paymentStatus: "APPROVED" });

    expect((await cancels.existing(editToken)).ok).toBe(true);
    expect(await backToReview(staff.id, receiptId)).toEqual({ ok: false, error: CANCELLED });
  });

  it("is over once the student sent a new receipt, also when that was declined or approved", async () => {
    const { receiptId, registrationId, paymentToken, staff } = await declined();
    await sendNew(paymentToken);
    const second = (await load(registrationId))!.payments[1];
    const refused = async (paymentStatus: string) => {
      expect((await getReceipt(receiptId))!.canGoBack).toBe(false);
      expect(await backToReview(staff.id, receiptId)).toEqual({ ok: false, error: NEW_RECEIPT_CAME });
      expect(await load(registrationId)).toMatchObject({ paymentStatus, payments: [{ status: "DECLINED" }, {}] });
    };
    await refused("PENDING_REVIEW");
    await declineReceipt(staff.id, second.id, 1700, UNREADABLE);
    await refused("DECLINED");
    expect((await getReceipt(second.id))!.canGoBack).toBe(true);
    expect((await backToReview(staff.id, second.id)).ok).toBe(true);
    await approveReceipt(staff.id, second.id, 1700);
    await refused("APPROVED");
  });

  it("two people at the same moment: it goes back once", async () => {
    const people = await Promise.all([...Array(5)].map(() => createStaff("ASSISTANT")));
    for (let round = 0; round < ROUNDS; round++) {
      const { receiptId, registrationId, firstName } = await declined();
      const results = await Promise.all(people.map((person) => backToReview(person.id, receiptId)));
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(await db.auditEntry.count({ where: { action: "registration.backToReview", entityId: registrationId } })).toBe(1);
      expect(await expectConsistent(registrationId, firstName)).toMatchObject({ paymentStatus: "PENDING_REVIEW" });
    }
  });

  it("follows what the student changed since: the amount due, and a claim that stays open", async () => {
    const other = await otherTerm();
    const { receiptId, registrationId, editToken, firstName, staff } = await declined();
    await editExistingFormByToken(editToken, { termId: other.id, courseId: courses.science.id, hasScholarship: true }, soon());
    expect(await load(registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP" });
    expect((await backToReview(staff.id, receiptId)).ok).toBe(true);
    expect(await expectConsistent(registrationId, firstName)).toMatchObject({
      paymentStatus: "PENDING_REVIEW",
      amountDue: 2000,
      payments: [{ amountExpected: 2000 }],
      flags: [{ resolved: false }],
    });
    expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ statusLines: ["receipt", "claim"] });
  });

  it("not once a scholarship covers the course (Slice 8)", async () => {
    const { receiptId, registrationId, staff } = await declined();
    await db.registration.update({ where: { id: registrationId }, data: { paymentStatus: "COVERED_BY_SCHOLARSHIP" } });
    expect((await getReceipt(receiptId))!.canGoBack).toBe(false);
    expect((await backToReview(staff.id, receiptId)).ok).toBe(false);
    expect(await load(registrationId)).toMatchObject({ paymentStatus: "COVERED_BY_SCHOLARSHIP", payments: [{ status: "DECLINED" }] });
  });
});

describe("at the same moment", () => {
  it("six people decline one receipt: one counts, the others read who did", async () => {
    const people = await Promise.all(
      [...Array(6).keys()].map((n) => db.staffUser.create({ data: { email: `reviewer-${n}@test.local`, name: `Reviewer ${n}`, role: "ASSISTANT" } })),
    );
    for (let round = 0; round < ROUNDS; round++) {
      const made = await existingForm();
      const results = await Promise.all(people.map((person) => declineReceipt(person.id, made.receiptId, 1700, UNREADABLE)));
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const winner = people[results.findIndex((r) => r.ok)];
      for (const result of results) {
        if (!result.ok) expect(result.error).toMatch(new RegExp(`^Already reviewed\\. Declined by ${winner.name}, .+ Nothing was changed\\.$`));
      }
      expect((await load(made.registrationId))!.payments[0].reviewedById).toBe(winner.id);
      expect(await db.auditEntry.count({ where: { entityId: made.registrationId } })).toBe(1);
    }
  });

  it("one approves while another declines: one of the two, and the registration agrees with it", async () => {
    const [one, two] = [await createStaff("ADMIN"), await createStaff("ASSISTANT")];
    for (let round = 0; round < ROUNDS * 2; round++) {
      const made = await existingForm();
      const student: { status: StudentStatus } = await db.student.update({ where: { id: made.studentId }, data: { status: "PROSPECTIVE" } });
      const both = [
        () => approveReceipt(one.id, made.receiptId, 1700),
        () => declineReceipt(two.id, made.receiptId, 1700, UNREADABLE),
      ];
      const results = await Promise.all((round % 2 ? both : both.reverse()).map((review) => review()));
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const registration = (await load(made.registrationId))!;
      expect(registration.payments[0].status).toBe(registration.paymentStatus);
      const after = await db.student.findUniqueOrThrow({ where: { id: made.studentId } });
      expect(after.status).toBe(registration.paymentStatus === "APPROVED" ? "ACTIVE" : student.status);
      expect(await db.auditEntry.count({ where: { entityId: made.registrationId } })).toBe(1);
    }
  });

  it.each(FORMS)("%s form: a decline against the student's cancel leaves nothing behind", async (form) => {
    const admin = await createStaff("ADMIN");
    for (let round = 0; round < ROUNDS; round++) {
      const made = await forms[form]();
      const [cancelled, result] = await Promise.all([cancels[form](made.editToken), declineReceipt(admin.id, made.receiptId, 1700, UNREADABLE)]);
      expect(cancelled.ok).toBe(true);
      if (!result.ok) expect(result.error).toBe(CANCELLED);
      expect(await load(made.registrationId)).toBeNull();
      expect(await db.paymentSubmission.count()).toBe(0);
      expect(await storedReceipts(made.firstName)).toEqual([]);
    }
  });

  it("“Back to review” against a new receipt from the payment page: one of the two waits, and no file is left behind", async () => {
    for (let round = 0; round < ROUNDS * 2; round++) {
      const { registrationId, receiptId, paymentToken, firstName, staff } = await declined();
      const upload = await receipt();
      const now = nextNow();
      const both = { back: () => backToReview(staff.id, receiptId), sent: () => submitPaymentReceipt(paymentToken, upload, now) };
      // The upload also moves a file first, so it gets a head start in half of the rounds: each side wins some.
      const sending = both.sent();
      if (round % 2) await new Promise((resolve) => setTimeout(resolve, 40 + round * 10));
      const [back, sent] = await Promise.all([both.back(), sending]);

      expect([back.ok, sent.ok].filter(Boolean)).toHaveLength(1);
      if (!back.ok) expect(back.error).toBe(NEW_RECEIPT_CAME);
      const { payments } = await expectConsistent(registrationId, firstName);
      expect(payments.map((payment) => payment.status)).toEqual(back.ok ? ["PENDING"] : ["DECLINED", "PENDING"]);
      expect(await objectExists(upload.tempReceiptPath)).toBe(false);
    }
  });

  it("the same, with “Back to review” first while the new receipt is already on its way: the new one is refused and its file removed", async () => {
    const made = await declined();
    const sent = await meanwhile(made.registrationId, () => sendNew(made.paymentToken), undoIn(made));
    expect(sent).toEqual({ ok: false, code: "CLOSED" });
    const { payments } = await expectConsistent(made.registrationId, made.firstName);
    expect(payments).toHaveLength(1);
  });

  it("the same, with the new receipt first: “Back to review” is refused", async () => {
    const made = await declined();
    const file = await db.storedFile.create({
      data: { kind: "PAYMENT_RECEIPT", bucket: storageBucket(), path: "HSU/test/new.jpg", fileName: "n.jpg", originalName: "n.jpg", mimeType: "image/jpeg", sizeBytes: 1, studentId: made.studentId },
    });
    const back = await meanwhile(made.registrationId, () => backToReview(made.staff.id, made.receiptId), async (tx) => {
      await tx.paymentSubmission.create({ data: { registrationId: made.registrationId, receiptFileId: file.id, amountExpected: 1700 } });
      await tx.registration.update({ where: { id: made.registrationId }, data: { paymentStatus: "PENDING_REVIEW" } });
    });
    expect(back).toEqual({ ok: false, error: NEW_RECEIPT_CAME });
    expect((await load(made.registrationId))!.payments.map((payment) => payment.status)).toEqual(["DECLINED", "PENDING"]);
  });

  it("“Back to review” against the student's cancel leaves nothing behind", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { registrationId, receiptId, editToken, firstName, staff } = await declined();
      const [cancelled, back] = await Promise.all([cancels.existing(editToken), backToReview(staff.id, receiptId)]);
      expect(cancelled.ok).toBe(true);
      if (!back.ok) expect(back.error).toBe(CANCELLED);
      expect(await load(registrationId)).toBeNull();
      expect(await storedReceipts(firstName)).toEqual([]);
    }
  });

  describe("the student's edit link", () => {
    const edit = (made: { editToken: string }, hasScholarship: boolean, upload = {}) =>
      editExistingFormByToken(made.editToken, { termId: term.id, courseId: courses.science.id, hasScholarship, ...upload }, nextNow());

    it("ticks “I already have a scholarship” while the receipt is declined: it waits for an Admin, not for a review", async () => {
      const made = await existingForm();
      expect(await meanwhile(made.registrationId, () => edit(made, true), declineIn(made))).toEqual({ ok: true });
      expect(await expectConsistent(made.registrationId, made.firstName)).toMatchObject({
        paymentStatus: "AWAITING_SCHOLARSHIP",
        flags: [{ resolved: false }],
      });
    });

    it("unticks it while the receipt is declined: refused, because now it needs a new receipt", async () => {
      const made = await existingForm({ claims: true });
      expect(await meanwhile(made.registrationId, () => edit(made, false), declineIn(made))).toMatchObject({
        ok: false,
        code: "RECEIPT_DECLINED",
      });
      expect(await expectConsistent(made.registrationId, made.firstName)).toMatchObject({
        paymentStatus: "DECLINED",
        claimsSponsorship: true,
        flags: [{ resolved: false }],
      });
    });

    it("unticks it with a new receipt while the old one goes back to review: refused, and the new file removed", async () => {
      const made = await declined({ claims: true });
      const upload = await receipt();
      expect(await meanwhile(made.registrationId, () => edit(made, false, upload), undoIn(made))).toMatchObject({
        ok: false,
        code: "RECEIPT_SENT",
      });
      const { payments } = await expectConsistent(made.registrationId, made.firstName);
      expect(payments).toHaveLength(1);
    });

    it("ticks it while the old receipt goes back to review: the receipt keeps waiting beside the claim", async () => {
      const made = await declined();
      expect(await meanwhile(made.registrationId, () => edit(made, true), undoIn(made))).toEqual({ ok: true });
      expect(await expectConsistent(made.registrationId, made.firstName)).toMatchObject({
        paymentStatus: "PENDING_REVIEW",
        claimsSponsorship: true,
      });
    });

    it("and a decline, in whatever order: the registration waits for review only while a receipt does", async () => {
      const admin = await createStaff("ADMIN");
      for (let round = 0; round < ROUNDS; round++) {
        const made = await existingForm({ claims: round % 2 === 0 });
        const [edited, result] = await Promise.all([
          edit(made, round % 2 !== 0),
          declineReceipt(admin.id, made.receiptId, 1700, UNREADABLE),
        ]);
        expect(result.ok).toBe(true);
        if (!edited.ok) expect(edited.code).toBe("RECEIPT_DECLINED");
        await expectConsistent(made.registrationId, made.firstName);
      }
    });
  });
});

describe("the message to the student", () => {
  it("message 1 after an approval, for everyone who reviews payments", async () => {
    const admin = await createStaff("ADMIN");
    const made = await existingForm();
    expect(await receiptMessage(admin.id, made.receiptId, SITE)).toBeNull();
    await approveReceipt(admin.id, made.receiptId, 1700);
    const message = (await receiptMessage(admin.id, made.receiptId, SITE))!;
    expect(message).toMatchObject({
      about: { registrationId: made.registrationId, receiptId: made.receiptId, kind: "paymentApproved" },
      email: "sara@example.com",
      phone: "0911223344",
      told: null,
    });
    expect(message.texts.en.body).toBe(
      `Hello ${made.firstName} Tadesse Wolde, your payment for Science and Religion (${term.label}) is confirmed. Thank you.`,
    );
    for (const role of ["ASSISTANT", "SUPER_ADMIN"] as const) {
      expect(await receiptMessage((await createStaff(role)).id, made.receiptId, SITE)).toEqual(message);
    }
    expect(await receiptMessage((await createStaff("TEACHER")).id, made.receiptId, SITE)).toBeNull();
    expect(await receiptMessage(admin.id, "nothing", SITE)).toBeNull();
  });

  it("message 2 after a decline: the link, and a ready reason in the message's language", async () => {
    const { staff, receiptId, paymentToken, firstName } = await declined();
    const { texts, about } = (await receiptMessage(staff.id, receiptId, SITE))!;
    expect(about.kind).toBe("paymentDeclined");
    const link = `${SITE}/register/payment/${paymentToken}`;
    expect(texts.am.body).toBe(
      `ሰላም ${firstName} Tadesse Wolde፣ ለሳይንስ እና ሃይማኖት (${term.label}) የላኩት የክፍያ ደረሰኝ ተቀባይነት አላገኘም። ምክንያት፦ ደረሰኙ በግልጽ አይነበብም። አዲስ የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ ${link}`,
    );
    expect(texts.en.body).toBe(
      `Hello ${firstName} Tadesse Wolde, the receipt you sent for Science and Religion (${term.label}) wasn't accepted. Reason: The receipt can't be read clearly. Upload a new receipt screenshot with this link: ${link}`,
    );
  });

  it("staff's own words are nowhere in it, nor the sentence about a reason", async () => {
    const { staff, receiptId } = await declined({ reason: OWN });
    const message = await receiptMessage(staff.id, receiptId, SITE);
    const everything = JSON.stringify(message);
    expect(message!.texts.en.body).toContain("wasn't accepted. Upload a new receipt screenshot");
    for (const text of [SECRET_WORDS, "Zebra-Quilt", "Reason:", "ምክንያት"]) expect(everything).not.toContain(text);
  });

  it("the message about a missing scholarship isn't offered for a declined receipt", async () => {
    const admin = await createStaff("ADMIN");
    const { registrationId, receiptId } = await declined({ claims: true });
    expect(await paymentLinkMessage(admin.id, registrationId, SITE)).toBeNull();
    expect((await receiptMessage(admin.id, receiptId, SITE))!.about.kind).toBe("paymentDeclined");
  });

  it("is offered until the situation changes", async () => {
    const { staff, registrationId, receiptId, paymentToken } = await declined();
    const offered = async (id: string) => (await receiptMessage(staff.id, id, SITE))?.about.kind ?? null;
    expect(await offered(receiptId)).toBe("paymentDeclined");
    await backToReview(staff.id, receiptId);
    expect(await offered(receiptId)).toBeNull();
    await declineReceipt(staff.id, receiptId, 1700, UNREADABLE);
    expect(await offered(receiptId)).toBe("paymentDeclined");
    await sendNew(paymentToken);
    expect(await offered(receiptId)).toBeNull();
    const second = (await load(registrationId))!.payments[1].id;
    await approveReceipt(staff.id, second, 1700);
    expect([await offered(receiptId), await offered(second)]).toEqual([null, "paymentApproved"]);
  });
});

describe("told or not told yet", () => {
  const about = (made: { registrationId: string; receiptId: string }, kind = "paymentDeclined") => ({
    registrationId: made.registrationId,
    receiptId: made.receiptId,
    kind,
  });
  const rows = async () => (await listReviewedReceipts(1)).rows.map((row) => row.told);

  it("nothing is written by offering a message; copying it is remembered with who and when", async () => {
    const made = await declined();
    await receiptMessage(made.staff.id, made.receiptId, SITE);
    await getReceipt(made.receiptId);
    expect(await db.studentMessage.count()).toBe(0);
    expect(await rows()).toEqual(["Not told yet"]);

    const colleague = await createStaff("ADMIN");
    const now = new Date("2026-12-31T22:00:00.000Z"); // 1 Jan in Addis Ababa
    expect(await recordStudentMessage(colleague.id, about(made), now)).toEqual({ ok: true, value: { studentId: made.studentId } });
    expect(await db.studentMessage.findMany()).toMatchObject([
      { registrationId: made.registrationId, receiptId: made.receiptId, kind: "paymentDeclined", staffUserId: colleague.id, createdAt: now },
    ]);
    expect(await rows()).toEqual([`Message: 1 Jan by ${colleague.name}`]);
    expect((await receiptMessage(made.staff.id, made.receiptId, SITE))!.told).toEqual({ at: now, by: colleague.name });
    expect((await getReceipt(made.receiptId))!.toldDeclined).toEqual({ at: now, by: colleague.name });
    expect((await listStudentChangeHistory(made.studentId)).entries[0]).toMatchObject({
      summary: "Copied or opened a message to the student",
      staffName: colleague.name,
    });
  });

  it("back in review it still says that the student was told; a second decline has to be told again", async () => {
    const made = await declined();
    await recordStudentMessage(made.staff.id, about(made), nextNow());
    const told = { at, by: made.staff.name };
    await backToReview(made.staff.id, made.receiptId);
    expect(await getReceipt(made.receiptId)).toMatchObject({ status: "PENDING", toldDeclined: told });
    await declineReceipt(made.staff.id, made.receiptId, 1700, UNREADABLE, nextNow());
    expect(await rows()).toEqual(["Not told yet"]);
    await backToReview(made.staff.id, made.receiptId);
    // The message about the decline isn't one about the approval.
    await approveReceipt(made.staff.id, made.receiptId, 1700, nextNow());
    expect(await rows()).toEqual(["Not told yet"]);
    await recordStudentMessage(made.staff.id, about(made, "paymentApproved"), nextNow());
    expect((await rows())[0]).toMatch(/^Message: /);
  });

  it("a declined receipt nobody told the student about has nothing left to tell once a new one came", async () => {
    const made = await declined();
    await sendNew(made.paymentToken);
    expect(await rows()).toEqual([null]);
  });

  it("is refused for staff who can't send that message, and for messages and receipts that don't fit", async () => {
    const [teacher, assistant] = [await createStaff("TEACHER"), await createStaff("ASSISTANT")];
    const [made, other] = [await declined(), await existingForm()];
    expect(await recordStudentMessage(teacher.id, about(made))).toEqual({ ok: false, error: PAYMENTS_ONLY });
    // The answer to a scholarship claim is an Admin's.
    expect((await recordStudentMessage(assistant.id, { registrationId: made.registrationId, receiptId: null, kind: "noScholarship" })).ok).toBe(false);
    for (const wrong of [
      about(made, "nonsense"),
      about(made, "toString"),
      { ...about(made), receiptId: null },
      { ...about(made), receiptId: other.receiptId },
      { ...about(made), receiptId: "nothing" },
    ]) {
      expect((await recordStudentMessage(assistant.id, wrong)).ok, JSON.stringify(wrong)).toBe(false);
    }
    expect(await recordStudentMessage(assistant.id, { ...about(made), registrationId: "nothing" })).toEqual({ ok: false, error: CANCELLED });
    expect(await db.studentMessage.count()).toBe(0);
  });

  it("the answer to a scholarship claim is remembered too, without a receipt", async () => {
    const admin = await createStaff("ADMIN");
    const made = await existingForm({ claims: true });
    await declineReceipt(admin.id, made.receiptId, 1700, UNREADABLE);
    const { flags } = (await load(made.registrationId))!;
    expect((await sendPaymentLink(admin.id, flags[0].id)).ok).toBe(false); // a claim with a receipt is marked as checked
    expect(await recordStudentMessage(admin.id, { registrationId: made.registrationId, receiptId: null, kind: "noScholarship" })).toMatchObject({ ok: true });
    expect(await db.studentMessage.findMany()).toMatchObject([{ kind: "noScholarship", receiptId: null, staffUserId: admin.id }]);
  });

  it("copying while the student cancels: the message goes with the registration, or is refused", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const made = await declined();
      const [cancelled, recorded] = await Promise.all([cancels.existing(made.editToken), recordStudentMessage(made.staff.id, about(made))]);
      expect(cancelled.ok).toBe(true);
      if (!recorded.ok) expect(recorded.error).toBe(CANCELLED);
      expect(await db.studentMessage.count()).toBe(0);
    }
  });

  it("copying while the registration is just being deleted: refused, not an error", async () => {
    const made = await declined();
    const recorded = await meanwhile(made.registrationId, () => recordStudentMessage(made.staff.id, about(made)), async (tx) => {
      await tx.paymentSubmission.deleteMany({ where: { registrationId: made.registrationId } });
      await tx.registration.delete({ where: { id: made.registrationId } });
    });
    expect(recorded).toEqual({ ok: false, error: CANCELLED });
  });
});

describe("a scholarship that is still open, for the reviewer", () => {
  const open = async (receiptId: string) => (await getReceipt(receiptId))!.openScholarship;

  it.each(FORMS)("%s form: applied, until it is decided", async (form) => {
    const made = await forms[form]({ applied: true });
    expect(await open(made.receiptId)).toEqual({ applied: true, claims: false });
    await db.scholarshipApplication.updateMany({ data: { status: "DECLINED" } });
    expect(await open(made.receiptId)).toEqual({ applied: false, claims: false });
  });

  it("says they have one, until an Admin checked it; also on the declined receipt", async () => {
    const made = await declined({ claims: true });
    expect(await open(made.receiptId)).toEqual({ applied: false, claims: true });
    const { flags } = (await load(made.registrationId))!;
    await resolveScholarshipClaim((await createStaff("ADMIN")).id, flags[0].id);
    expect(await open(made.receiptId)).toEqual({ applied: false, claims: false });
  });

  it("nothing for other students, nor for another flag", async () => {
    const made = await existingForm();
    await db.staffFlag.create({ data: { type: "RESULT_CONFLICT", registrationId: made.registrationId } });
    expect(await open(made.receiptId)).toEqual({ applied: false, claims: false });
  });
});
