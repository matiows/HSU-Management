import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { submitExistingStudentForm } from "@/lib/existing-student";
import {
  cancelExistingFormByToken,
  editExistingFormByToken,
  getExistingThankYouByToken,
} from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken, getThankYouByToken, submitNewStudentForm } from "@/lib/new-student";
import { ensurePaymentToken, paymentLinkMessage, sendPaymentLink } from "@/lib/payment-link";
import { getPaymentPage, submitPaymentReceipt } from "@/lib/payment-page";
import { approveReceipt, listReceiptsToReview } from "@/lib/payments";
import { lockRegistration } from "@/lib/registration-submit";
import { ensurePrivateBucket, storageBucket } from "@/lib/storage";
import { getStudentPage, listStudentChangeHistory, resolveScholarshipClaim } from "@/lib/students";
import { createAdminClient } from "@/lib/supabase";
import { createStaff, db, resetDatabase } from "./helpers";
import {
  NOW,
  addHistory,
  createCatalog,
  createStudent,
  createTermWith,
  objectExists,
  receipt,
  type Courses,
} from "./existing-helpers";

/** Slice 7 ticket 02: the payment link from a scholarship claim, and the student's payment page. */

assertLocalSupabase(process.env);

const HOUR = 60 * 60 * 1000;
const SITE = "https://college.example";
const NOT_ALLOWED = "Only Admins and Super Admins can send a payment link.";
const NOT_WAITING = "This registration isn't waiting for a payment link any more. Nothing was changed.";

let courses: Courses;
let term: Awaited<ReturnType<typeof createTermWith>>;
let at = NOW;
const nextNow = () => (at = new Date(at.getTime() + 1000));
const soon = () => new Date(at.getTime() + 60_000);

beforeAll(async () => {
  await ensurePrivateBucket();
});

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  term = await createTermWith([courses.bible.id, courses.science.id], {
    open: true,
    fee: 1700,
    label: "2026-2027: Winter 1 (test-page)",
    startsOn: "2027-01-04",
  });
});

/** Registers through the real Existing form with "I already have a scholarship", with or without a receipt. */
async function claim(options: { withReceipt?: boolean } = {}) {
  // A unique first name: the receipts of one student are found by it in Storage.
  const student = await createStudent({
    firstName: `Selam${randomUUID().slice(0, 8)}`,
    middleName: "Tadesse",
    lastName: "Wolde",
    email: "selam@example.com",
    phone: "0911223344",
  });
  await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
  const result = await submitExistingStudentForm(
    {
      studentId: student.id,
      termId: term.id,
      courseId: courses.science.id,
      considerMe: false,
      hasScholarship: true,
      bankAccountId: null,
      scholarshipAnswers: null,
      feedback: null,
      ...(options.withReceipt ? await receipt() : {}),
    },
    nextNow(),
  );
  if (!result.ok) throw new Error(`${result.code} ${result.error}`);
  const { registrationId, editToken } = result.value;
  const flag = await db.staffFlag.findFirstOrThrow({ where: { registrationId } });
  return { student, registrationId, editToken, flagId: flag.id };
}

/** A claim an Admin answered with a payment link. */
async function linkSent() {
  const admin = await createStaff("ADMIN");
  const made = await claim();
  const sent = await sendPaymentLink(admin.id, made.flagId);
  if (!sent.ok) throw new Error(sent.error);
  return { ...made, admin, paymentToken: (await load(made.registrationId))!.paymentToken! };
}

/** Another open term with another fee, to move to on the edit link. */
const otherTerm = () =>
  createTermWith([courses.bible.id, courses.science.id], {
    open: true,
    fee: 2000,
    label: "2026-2027: Winter 2 (test-page)",
    startsOn: "2027-03-01",
  });

const load = (id: string) =>
  db.registration.findUnique({
    where: { id },
    include: { payments: { include: { receiptFile: true }, orderBy: { createdAt: "asc" } }, flags: { orderBy: { createdAt: "asc" } } },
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
  return found;
}

/** One waiting receipt, in the database and in Storage, and nothing else. */
async function expectOneReceipt(registrationId: string, firstName: string) {
  const registration = (await load(registrationId))!;
  expect(registration).toMatchObject({ paymentStatus: "PENDING_REVIEW", payments: [{ status: "PENDING" }] });
  expect(registration.payments).toHaveLength(1);
  expect(await storedReceipts(firstName)).toEqual([registration.payments[0].receiptFile.path]);
  expect(await db.storedFile.count({ where: { studentId: registration.studentId } })).toBe(1);
  return registration;
}

/** Holds the registration while `action` has already read it, changes it, then lets go. */
async function changedMeanwhile<T>(registrationId: string, change: Parameters<typeof db.registration.update>[0]["data"], action: () => Promise<T>) {
  let started: Promise<T> | undefined;
  await db.$transaction(async (tx) => {
    await lockRegistration(tx, registrationId);
    started = action();
    started.catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 800));
    await tx.registration.update({ where: { id: registrationId }, data: change });
  });
  return started!;
}

describe("an Admin sends the payment link for a claim without a receipt", () => {
  it.each(["ADMIN", "SUPER_ADMIN"] as const)("%s: it waits for payment, the box closes, History says who", async (role) => {
    const actor = await createStaff(role);
    const { student, registrationId, flagId } = await claim();
    expect(await sendPaymentLink(actor.id, flagId)).toEqual({ ok: true, value: { studentId: student.id, registrationId } });

    const registration = (await load(registrationId))!;
    expect(registration).toMatchObject({ paymentStatus: "NOT_SUBMITTED", claimsSponsorship: true, amountDue: 1700 });
    expect(registration.paymentToken).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 random bytes, like the edit token
    expect(registration.paymentToken).not.toBe(registration.editToken);
    expect(registration.flags).toMatchObject([{ resolved: true, resolvedById: actor.id }]);
    expect(registration.flags[0].resolvedAt).toBeInstanceOf(Date);

    const page = (await getStudentPage(student.id))!;
    expect(page.scholarshipClaims).toEqual([]);
    expect(page.history.find((row) => row.id === registrationId)).toMatchObject({ paymentState: "NOT_PAID", scholarshipClaimCount: 0 });
    const history = await listStudentChangeHistory(student.id);
    expect(history.entries).toMatchObject([{ summary: "Sent a payment link", staffName: actor.name }]);
  });

  it("is refused on the server for everyone else, and nothing changes", async () => {
    const gone = await createStaff("ADMIN");
    await db.staffUser.update({ where: { id: gone.id }, data: { active: false } });
    const { registrationId, flagId } = await claim();
    for (const actorId of [(await createStaff("TEACHER")).id, (await createStaff("ASSISTANT")).id, gone.id, "nobody"]) {
      expect(await sendPaymentLink(actorId, flagId)).toEqual({ ok: false, error: NOT_ALLOWED });
      expect(await paymentLinkMessage(actorId, registrationId, SITE)).toBeNull();
    }
    expect(await load(registrationId)).toMatchObject({
      paymentStatus: "AWAITING_SCHOLARSHIP",
      paymentToken: null,
      flags: [{ resolved: false }],
    });
    expect(await db.auditEntry.count()).toBe(0);
  });

  it("one link per registration: six Admins at once, and one again later, all get the same", async () => {
    const admins = await Promise.all([...Array(6)].map(() => createStaff("ADMIN")));
    const { registrationId, flagId } = await claim();
    const results = await Promise.all(admins.map((admin) => sendPaymentLink(admin.id, flagId)));
    expect(results.every((r) => r.ok)).toBe(true);
    const { paymentToken } = (await load(registrationId))!;

    expect((await sendPaymentLink(admins[0].id, flagId)).ok).toBe(true);
    expect((await load(registrationId))!.paymentToken).toBe(paymentToken);
    expect(await db.auditEntry.count()).toBe(1);
  });

  it("a claim with a receipt gets no link; it is marked as checked", async () => {
    const admin = await createStaff("ADMIN");
    const { registrationId, flagId } = await claim({ withReceipt: true });
    expect(await sendPaymentLink(admin.id, flagId)).toEqual({ ok: false, error: NOT_WAITING });
    expect(await load(registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", paymentToken: null, flags: [{ resolved: false }] });
    expect((await resolveScholarshipClaim(admin.id, flagId)).ok).toBe(true);
  });

  it("a claim without a receipt can't be marked as checked: the student would wait for ever", async () => {
    const admin = await createStaff("ADMIN");
    const { registrationId, flagId } = await claim();
    expect(await resolveScholarshipClaim(admin.id, flagId)).toEqual({
      ok: false,
      error: "This claim has no receipt. Send the payment link instead.",
    });
    expect(await load(registrationId)).toMatchObject({ flags: [{ resolved: false }] });
  });

  it("other flags, unknown ones and a cancelled registration", async () => {
    const admin = await createStaff("ADMIN");
    const { registrationId, flagId, editToken } = await claim();
    const conflict = await db.staffFlag.create({ data: { type: "RESULT_CONFLICT", registrationId } });
    expect((await sendPaymentLink(admin.id, conflict.id)).ok).toBe(false);
    expect((await sendPaymentLink(admin.id, "nothing")).ok).toBe(false);
    expect((await cancelExistingFormByToken(editToken, soon())).ok).toBe(true);
    expect((await sendPaymentLink(admin.id, flagId)).ok).toBe(false);
  });

  it.each(["STAFF_SELECTED", "IMPORTED_HISTORY"] as const)("a past course (%s) never gets a secret", async (choice) => {
    const admin = await createStaff("ADMIN");
    const { registrationId, flagId } = await claim();
    await db.registration.update({ where: { id: registrationId }, data: { choice, paymentStatus: "NOT_SUBMITTED" } });
    expect(await db.$transaction((tx) => ensurePaymentToken(tx, registrationId))).toBeNull();
    expect(await sendPaymentLink(admin.id, flagId)).toEqual({ ok: false, error: NOT_WAITING });
    expect(await load(registrationId)).toMatchObject({ paymentToken: null, flags: [{ resolved: false }] });
  });
});

describe("the message with the link", () => {
  it("has the student's details, the current amount and the full address, in both languages", async () => {
    const { admin, student, registrationId, paymentToken } = await linkSent();
    const message = (await paymentLinkMessage(admin.id, registrationId, SITE))!;
    expect(message).toMatchObject({ email: "selam@example.com", phone: "0911223344" });
    const link = `${SITE}/register/payment/${paymentToken}`;
    expect(message.texts.am.body).toContain(`ሰላም ${student.firstName} Tadesse Wolde፣ ለሳይንስ እና ሃይማኖት (${term.label})`);
    expect(message.texts.am.body).toContain(`1,700 ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ ${link} `);
    expect(message.texts.en.body).toContain(`for Science and Religion (${term.label})`);
    expect(message.texts.en.body).toContain(`pay 1,700 birr and upload a receipt screenshot with this link: ${link} `);
  });

  it("there is none before the link was sent, and none once the receipt is in", async () => {
    const admin = await createStaff("ADMIN");
    const { registrationId, flagId } = await claim();
    expect(await paymentLinkMessage(admin.id, registrationId, SITE)).toBeNull();
    await sendPaymentLink(admin.id, flagId);
    expect(await paymentLinkMessage(admin.id, registrationId, SITE)).not.toBeNull();
    await submitPaymentReceipt((await load(registrationId))!.paymentToken!, await receipt(), nextNow());
    expect(await paymentLinkMessage(admin.id, registrationId, SITE)).toBeNull();
    expect(await paymentLinkMessage(admin.id, "nothing", SITE)).toBeNull();
  });
});

describe("the payment page", () => {
  it("shows name, term, course and amount, and nothing else about the student", async () => {
    const { student, paymentToken } = await linkSent();
    const view = await getPaymentPage(paymentToken, soon());
    expect(view).toEqual({
      status: "upload",
      summary: {
        fullName: `${student.firstName} Tadesse Wolde`,
        termLabel: term.label,
        courseNameAm: "ሳይንስ እና ሃይማኖት",
        courseNameEn: "Science and Religion",
      },
      termStart: { startsOn: "2027-01-04", started: false },
      amountDue: 1700,
      contacts: { supportEmail: null, supportPhone: null, supportTelegram: null },
    });
  });

  it("works after registration has closed and after the edit link ended", async () => {
    const { registrationId, student, editToken, paymentToken } = await linkSent();
    await db.term.update({ where: { id: term.id }, data: { closesAt: new Date(at.getTime() - HOUR) } });
    const later = new Date(at.getTime() + 72 * HOUR);
    expect((await getExistingThankYouByToken(editToken, later)).status).toBe("readonly");
    expect((await getPaymentPage(paymentToken, later)).status).toBe("upload");
    expect(await submitPaymentReceipt(paymentToken, await receipt(), later)).toEqual({ ok: true });
    await expectOneReceipt(registrationId, student.firstName);
  });

  it("takes the receipt: it waits in To review, with one history entry from the payment page", async () => {
    const { student, registrationId, paymentToken } = await linkSent();
    const bank = await db.bankAccount.create({ data: { bankName: "Test Bank", accountName: "College", accountNumber: "1000 22" } });
    const upload = await receipt();
    expect(await submitPaymentReceipt(paymentToken, { ...upload, bankAccountId: bank.id }, nextNow())).toEqual({ ok: true });

    const { payments } = await expectOneReceipt(registrationId, student.firstName);
    expect(payments[0]).toMatchObject({
      bankAccountId: bank.id,
      amountExpected: 1700,
      receiptFile: { originalName: "slip.jpg", mimeType: "image/jpeg", studentId: student.id },
    });
    expect(await objectExists(upload.tempReceiptPath)).toBe(false);
    expect((await listReceiptsToReview()).map((row) => row.id)).toEqual([payments[0].id]);
    expect((await getPaymentPage(paymentToken, soon())).status).toBe("review");

    const entry = await db.auditEntry.findFirstOrThrow({ where: { action: "registration.paymentPage.receipt" } });
    expect(entry).toMatchObject({
      staffUserId: null,
      actorLabel: "Payment page",
      entityType: "Registration",
      entityId: registrationId,
      before: { studentId: student.id, paymentStatus: "NOT_SUBMITTED" },
      after: { studentId: student.id, paymentId: payments[0].id, paymentStatus: "PENDING_REVIEW" },
    });
    const history = await listStudentChangeHistory(student.id);
    expect(history.entries[0]).toMatchObject({ summary: "Uploaded a receipt", staffName: "Payment page" });
  });

  it("once approved it says so, and takes no other receipt", async () => {
    const { admin, student, registrationId, paymentToken } = await linkSent();
    await submitPaymentReceipt(paymentToken, await receipt(), nextNow());
    const { payments } = (await load(registrationId))!;
    expect((await approveReceipt(admin.id, payments[0].id, 1700)).ok).toBe(true);
    expect((await getPaymentPage(paymentToken, soon())).status).toBe("paid");

    const late = await receipt();
    expect(await submitPaymentReceipt(paymentToken, late, nextNow())).toEqual({ ok: false, code: "CLOSED" });
    expect(await objectExists(late.tempReceiptPath)).toBe(false);
    expect(await load(registrationId)).toMatchObject({ paymentStatus: "APPROVED", payments: [{ status: "APPROVED" }] });
    expect(await storedReceipts(student.firstName)).toEqual([payments[0].receiptFile.path]);
  });

  it.each([
    ["AWAITING_SCHOLARSHIP", "received"],
    ["COVERED_BY_SCHOLARSHIP", "received"],
    ["PENDING_REVIEW", "review"],
    ["APPROVED", "paid"],
  ] as const)("only a registration that waits for payment takes a receipt, whatever receipts it has (%s)", async (paymentStatus, status) => {
    const { registrationId, paymentToken, student } = await linkSent();
    await db.registration.update({ where: { id: registrationId }, data: { paymentStatus } });
    expect((await getPaymentPage(paymentToken, soon())).status).toBe(status);
    expect(await submitPaymentReceipt(paymentToken, await receipt(), nextNow())).toEqual({ ok: false, code: "CLOSED" });
    expect(await load(registrationId)).toMatchObject({ paymentStatus, payments: [] });
    expect(await storedReceipts(student.firstName)).toEqual([]);
  });

  it("a wrong address, the edit link's secret and a cancelled registration are all “no longer valid”", async () => {
    const { editToken, paymentToken } = await linkSent();
    for (const wrong of ["", "nothing", editToken, `${paymentToken}x`, paymentToken.toLowerCase()]) {
      expect((await getPaymentPage(wrong, soon())).status).toBe("missing");
    }
    expect((await cancelExistingFormByToken(editToken, soon())).ok).toBe(true);
    expect(await getPaymentPage(paymentToken, soon())).toEqual({
      status: "missing",
      contacts: { supportEmail: null, supportPhone: null, supportTelegram: null },
    });
    const late = await receipt();
    expect(await submitPaymentReceipt(paymentToken, late, nextNow())).toEqual({ ok: false, code: "CLOSED" });
    expect(await objectExists(late.tempReceiptPath)).toBe(false);
  });

  it("checks the upload on the server like the forms do", async () => {
    const { registrationId, student, paymentToken } = await linkSent();
    const bank = await db.bankAccount.create({
      data: { bankName: "Old Bank", accountName: "College", accountNumber: "1", active: false },
    });
    const good = await receipt();
    // Another student's receipt that is already in its final place.
    const other = await claim({ withReceipt: true });
    const someoneElses = (await load(other.registrationId))!.payments[0].receiptFile.path;
    for (const input of [
      { tempReceiptPath: null },
      { ...good, tempReceiptPath: "" },
      { ...good, tempReceiptPath: "HSU/2026-2027_Fall_1/HMA-ETHM-501/receipt/other.jpg" },
      { ...good, tempReceiptPath: `tmp/${randomUUID()}.jpg` },
      { ...good, tempReceiptPath: `tmp/../${someoneElses}` },
      { ...good, originalReceiptName: null },
      { ...good, receiptMimeType: null },
      { ...good, receiptMimeType: "text/html" },
      { ...good, bankAccountId: bank.id },
      { ...good, bankAccountId: "nothing" },
    ]) {
      expect(await submitPaymentReceipt(paymentToken, input, nextNow()), JSON.stringify(input)).toEqual({ ok: false, code: "VALIDATION" });
    }
    expect(await load(registrationId)).toMatchObject({ paymentStatus: "NOT_SUBMITTED", payments: [] });
    expect(await storedReceipts(student.firstName)).toEqual([]);
    // The upload itself is still there, so the student can try again.
    expect(await submitPaymentReceipt(paymentToken, good, nextNow())).toEqual({ ok: true });
  });
});

describe("the edit link while the payment link is out", () => {
  it("a changed term shows on the payment page with its amount; the link stays the same", async () => {
    const other = await otherTerm();
    const { registrationId, editToken, paymentToken } = await linkSent();
    expect(await editExistingFormByToken(editToken, { termId: other.id, courseId: courses.science.id, hasScholarship: true }, soon())).toEqual({ ok: true });

    expect(await load(registrationId)).toMatchObject({ paymentStatus: "NOT_SUBMITTED", paymentToken, amountDue: 2000 });
    expect(await getPaymentPage(paymentToken, soon())).toMatchObject({
      status: "upload",
      amountDue: 2000,
      summary: { termLabel: other.label },
    });
    await submitPaymentReceipt(paymentToken, await receipt(), nextNow());
    expect((await load(registrationId))!.payments).toMatchObject([{ amountExpected: 2000 }]);
  });

  it("unticking “I already have a scholarship” there with a receipt counts as the payment", async () => {
    const { student, registrationId, editToken, paymentToken } = await linkSent();
    const upload = await receipt();
    expect(await editExistingFormByToken(editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: false, ...upload }, nextNow())).toEqual({ ok: true });
    await expectOneReceipt(registrationId, student.firstName);
    expect((await getPaymentPage(paymentToken, soon())).status).toBe("review");
    expect(await submitPaymentReceipt(paymentToken, await receipt(), nextNow())).toEqual({ ok: false, code: "CLOSED" });
  });

  it("New form: a registration that waits for payment keeps its state and its link", async () => {
    const other = await otherTerm();
    const { registrationId, editToken, basic } = await newFormWaiting();
    const { paymentToken } = (await load(registrationId))!;
    expect(await editNewFormByToken(editToken, { ...basic, termId: other.id }, soon())).toEqual({ ok: true });
    expect(await load(registrationId)).toMatchObject({ paymentStatus: "NOT_SUBMITTED", paymentToken, amountDue: 2000 });
    expect(await getPaymentPage(paymentToken!, soon())).toMatchObject({ amountDue: 2000, summary: { termLabel: other.label } });
  });
});

/** A New-form registration that waits for payment with a link out (what tickets 03 and 05 produce). */
async function newFormWaiting() {
  const firstName = `Mulu${randomUUID().slice(0, 8)}`;
  const basic = {
    firstName,
    middleName: "Bekele",
    lastName: "Ayele",
    phone: `09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
    email: `${firstName}@example.com`,
  };
  const result = await submitNewStudentForm(
    { ...basic, termId: term.id, wantsScholarship: true, scholarshipAnswers: { situation: "employed", canPay: "no", needReason: "a", courseHelp: "b", other: "c" } },
    nextNow(),
  );
  if (!result.ok) throw new Error(result.error);
  const { registrationId, editToken } = result.value;
  await db.registration.update({ where: { id: registrationId }, data: { paymentStatus: "NOT_SUBMITTED", wantsScholarship: false } });
  await db.$transaction((tx) => ensurePaymentToken(tx, registrationId));
  return { registrationId, editToken, basic };
}

describe("the thank-you pages", () => {
  it("Existing form: the payment is missing, with the way to the payment page, then in review", async () => {
    const { editToken, paymentToken, registrationId, admin } = await linkSent();
    const path = `/register/payment/${paymentToken}`;
    expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ status: "editable", statusLines: ["unpaid"], paymentPath: path });
    // Also once the edit link ended.
    expect(await getExistingThankYouByToken(editToken, new Date(at.getTime() + 72 * HOUR))).toMatchObject({
      status: "readonly",
      statusLines: ["unpaid"],
      paymentPath: path,
    });
    await submitPaymentReceipt(paymentToken, await receipt(), nextNow());
    expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ statusLines: ["receipt"], paymentPath: null });
    await approveReceipt(admin.id, (await load(registrationId))!.payments[0].id, 1700);
    expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ statusLines: ["confirmed"], paymentPath: null });
  });

  it("New form: the same", async () => {
    const { registrationId, editToken } = await newFormWaiting();
    const { paymentToken } = (await load(registrationId))!;
    expect(await getThankYouByToken(editToken, soon())).toMatchObject({
      statusLines: ["unpaid"],
      paymentPath: `/register/payment/${paymentToken}`,
    });
  });

  it("says nothing new before a link was sent", async () => {
    const { editToken } = await claim();
    expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ statusLines: ["claim"], paymentPath: null });
  });
});

describe("at the same moment", () => {
  const ROUNDS = 4;

  it("two sends with different files, in the same second: one receipt is stored, the other file is removed", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { student, registrationId, paymentToken } = await linkSent();
      const uploads = [await receipt(), await receipt()];
      const now = nextNow();
      const results = await Promise.all(uploads.map((upload) => submitPaymentReceipt(paymentToken, upload, now)));
      expect(results).toEqual(expect.arrayContaining([{ ok: true }, { ok: false, code: "CLOSED" }]));
      await expectOneReceipt(registrationId, student.firstName);
      for (const upload of uploads) expect(await objectExists(upload.tempReceiptPath)).toBe(false);
      expect(await db.auditEntry.count({ where: { action: "registration.paymentPage.receipt", entityId: registrationId } })).toBe(1);
    }
  });

  it("two sends in different seconds: the later file was already in its final place and is removed", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { student, registrationId, paymentToken } = await linkSent();
      const [a, b] = [await receipt(), await receipt()];
      const results = await Promise.all([
        submitPaymentReceipt(paymentToken, a, nextNow()),
        submitPaymentReceipt(paymentToken, b, nextNow()),
      ]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      await expectOneReceipt(registrationId, student.firstName);
    }
  });

  it("the very same send twice stores one receipt", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { student, registrationId, paymentToken } = await linkSent();
      const upload = await receipt();
      const now = nextNow();
      const results = await Promise.all([submitPaymentReceipt(paymentToken, upload, now), submitPaymentReceipt(paymentToken, upload, now)]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      await expectOneReceipt(registrationId, student.firstName);
    }
  });

  it("a send that started before another receipt came in is refused, and its file is removed", async () => {
    const { student, registrationId, paymentToken } = await linkSent();
    const result = await changedMeanwhile(registrationId, { paymentStatus: "PENDING_REVIEW" }, async () =>
      submitPaymentReceipt(paymentToken, await receipt(), nextNow()),
    );
    expect(result).toEqual({ ok: false, code: "CLOSED" });
    expect((await load(registrationId))!.payments).toEqual([]);
    expect(await storedReceipts(student.firstName)).toEqual([]);
    expect(await db.storedFile.count({ where: { studentId: student.id } })).toBe(0);
  });

  it("a second send against the approval of the first: one receipt, paid", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { admin, student, registrationId, paymentToken } = await linkSent();
      await submitPaymentReceipt(paymentToken, await receipt(), nextNow());
      const { payments } = (await load(registrationId))!;
      const late = await receipt();
      const [approved, sent] = await Promise.all([
        approveReceipt(admin.id, payments[0].id, 1700),
        submitPaymentReceipt(paymentToken, late, nextNow()),
      ]);
      expect(approved.ok).toBe(true);
      expect(sent).toEqual({ ok: false, code: "CLOSED" });
      expect(await load(registrationId)).toMatchObject({ paymentStatus: "APPROVED", payments: [{ status: "APPROVED" }] });
      expect(await storedReceipts(student.firstName)).toEqual([payments[0].receiptFile.path]);
    }
  });

  it("a send against the student's own cancel: nothing is left behind, in either order", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { student, registrationId, editToken, paymentToken } = await linkSent();
      const [cancelled] = await Promise.all([
        cancelExistingFormByToken(editToken, soon()),
        submitPaymentReceipt(paymentToken, await receipt(), nextNow()),
      ]);
      expect(cancelled).toEqual({ ok: true });
      expect(await load(registrationId)).toBeNull();
      expect(await storedReceipts(student.firstName)).toEqual([]);
      expect(await db.storedFile.count({ where: { studentId: student.id } })).toBe(0);
    }
  });

  it.each(["new", "existing"] as const)("%s form: a cancel that had read the registration before the receipt came in removes that receipt too", async (form) => {
    const made = form === "existing" ? await linkSent() : await newFormWaiting();
    const { studentId, paymentToken } = (await load(made.registrationId))!;
    const { firstName } = await db.student.findUniqueOrThrow({ where: { id: studentId } });
    const cancel = form === "existing" ? cancelExistingFormByToken : cancelNewFormByToken;
    // The receipt is stored while the cancel waits: the cancel holds what it read before.
    let cancelling: Promise<{ ok: boolean }> | undefined;
    await db.$transaction(async (tx) => {
      await lockRegistration(tx, made.registrationId);
      cancelling = cancel(made.editToken, soon());
      cancelling.catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 800));
      const upload = await receipt();
      const path = `HSU/test/${firstName}.jpg`;
      await createAdminClient().storage.from(storageBucket()).move(upload.tempReceiptPath, path);
      const file = await tx.storedFile.create({
        data: { kind: "PAYMENT_RECEIPT", bucket: storageBucket(), path, fileName: "r.jpg", originalName: "r.jpg", mimeType: "image/jpeg", sizeBytes: 1, studentId },
      });
      await tx.paymentSubmission.create({ data: { registrationId: made.registrationId, receiptFileId: file.id, amountExpected: 1700 } });
      await tx.registration.update({ where: { id: made.registrationId }, data: { paymentStatus: "PENDING_REVIEW" } });
    });
    expect(await cancelling).toMatchObject({ ok: true });
    expect(await load(made.registrationId)).toBeNull();
    expect(await db.storedFile.count()).toBe(0);
    expect(await objectExists(`HSU/test/${firstName}.jpg`)).toBe(false);
    expect((await getPaymentPage(paymentToken!, soon())).status).toBe("missing");
  });

  it("a send against the student's change of term: the receipt expects the amount of the term it ends in", async () => {
    const other = await otherTerm();
    for (let round = 0; round < ROUNDS; round++) {
      const { student, registrationId, editToken, paymentToken } = await linkSent();
      const [edited, sent] = await Promise.all([
        editExistingFormByToken(editToken, { termId: other.id, courseId: courses.science.id, hasScholarship: true }, soon()),
        submitPaymentReceipt(paymentToken, await receipt(), nextNow()),
      ]);
      expect([edited, sent]).toEqual([{ ok: true }, { ok: true }]);
      const registration = await expectOneReceipt(registrationId, student.firstName);
      expect(registration).toMatchObject({ termId: other.id, amountDue: 2000, payments: [{ amountExpected: 2000 }] });
    }
  });

  it("a send against the same student paying through the edit link: one receipt is stored", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { student, registrationId, editToken, paymentToken } = await linkSent();
      const [byEdit, byPage] = [await receipt(), await receipt()];
      const [edited, sent] = await Promise.all([
        editExistingFormByToken(editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: false, ...byEdit }, nextNow()),
        submitPaymentReceipt(paymentToken, byPage, nextNow()),
      ]);
      expect([edited.ok, sent.ok].filter(Boolean)).toHaveLength(1);
      if (!edited.ok) expect(edited.code).toBe("RECEIPT_SENT");
      await expectOneReceipt(registrationId, student.firstName);
    }
  });

  it("Send payment link against Mark as checked: the link is sent, the claim never gets stuck", async () => {
    const [one, two] = [await createStaff("ADMIN"), await createStaff("ADMIN")];
    for (let round = 0; round < ROUNDS; round++) {
      const { registrationId, flagId } = await claim();
      const [sent] = await Promise.all([sendPaymentLink(one.id, flagId), resolveScholarshipClaim(two.id, flagId)]);
      expect(sent.ok).toBe(true);
      const registration = (await load(registrationId))!;
      expect(registration).toMatchObject({ paymentStatus: "NOT_SUBMITTED", flags: [{ resolved: true, resolvedById: one.id }] });
      expect(registration.paymentToken).not.toBeNull();
      expect(await db.auditEntry.count({ where: { OR: [{ entityId: registrationId }, { entityId: flagId }] } })).toBe(1);
    }
  });

  it("Send payment link against the student paying through the edit link: it ends in review, with one receipt", async () => {
    const admin = await createStaff("ADMIN");
    for (let round = 0; round < ROUNDS; round++) {
      const { student, registrationId, editToken, flagId } = await claim();
      const upload = await receipt();
      const [edited] = await Promise.all([
        editExistingFormByToken(editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: false, ...upload }, nextNow()),
        sendPaymentLink(admin.id, flagId),
      ]);
      expect(edited).toEqual({ ok: true });
      const registration = await expectOneReceipt(registrationId, student.firstName);
      expect(registration).toMatchObject({ claimsSponsorship: false, flags: [{ resolved: true }] });
    }
  });

  it("Send payment link against the student's cancel: the registration is gone, whichever came first", async () => {
    const admin = await createStaff("ADMIN");
    for (let round = 0; round < ROUNDS; round++) {
      const { registrationId, editToken, flagId } = await claim();
      const [cancelled] = await Promise.all([cancelExistingFormByToken(editToken, soon()), sendPaymentLink(admin.id, flagId)]);
      expect(cancelled).toEqual({ ok: true });
      expect(await load(registrationId)).toBeNull();
      expect(await db.staffFlag.count({ where: { registrationId } })).toBe(0);
    }
  });
});

describe("the secret", () => {
  it("never reaches the audit history, whatever happens to the registration", async () => {
    const other = await otherTerm();
    const { admin, registrationId, editToken, paymentToken } = await linkSent();
    await sendPaymentLink(admin.id, (await load(registrationId))!.flags[0].id);
    await editExistingFormByToken(editToken, { termId: other.id, courseId: courses.science.id, hasScholarship: true }, soon());
    await submitPaymentReceipt(paymentToken, await receipt(), nextNow());
    await approveReceipt(admin.id, (await load(registrationId))!.payments[0].id, 2000);
    const cancelled = await linkSent();
    await cancelExistingFormByToken(cancelled.editToken, soon());
    const waiting = await newFormWaiting();
    const newToken = (await load(waiting.registrationId))!.paymentToken!;
    await cancelNewFormByToken(waiting.editToken, soon());

    const entries = await db.auditEntry.findMany();
    expect(entries.length).toBeGreaterThanOrEqual(6);
    for (const secret of [paymentToken, cancelled.paymentToken, newToken]) expect(JSON.stringify(entries)).not.toContain(secret);
  });

  it("isn't in what the staff pages load, only in the message for an Admin", async () => {
    const { student, admin, registrationId, paymentToken } = await linkSent();
    expect(JSON.stringify(await getStudentPage(student.id))).not.toContain(paymentToken);
    expect(JSON.stringify(await paymentLinkMessage(admin.id, registrationId, SITE))).toContain(paymentToken);
  });
});
