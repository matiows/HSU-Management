import { randomUUID } from "node:crypto";
import type { Prisma, StudentStatus } from "@prisma/client";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { submitExistingStudentForm } from "@/lib/existing-student";
import {
  cancelExistingFormByToken,
  editExistingFormByToken,
  getExistingThankYouByToken,
} from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken, getThankYouByToken, submitNewStudentForm } from "@/lib/new-student";
import { paymentLinkMessage } from "@/lib/payment-link";
import {
  approveReceipt,
  countReceiptsToReview,
  getReceipt,
  listReceiptsToReview,
  listReviewedReceipts,
  nextReceiptToReview,
  receiptFileLink,
} from "@/lib/payments";
import { DOWNLOAD_LINK_SECONDS, ensurePrivateBucket, storageBucket } from "@/lib/storage";
import { receiptMessage } from "@/lib/student-messages";
import { getStudentPage, listStudentChangeHistory } from "@/lib/students";
import { createStaff, db, resetDatabase } from "./helpers";
import {
  JPEG_BYTES,
  NOW,
  addHistory,
  createCatalog,
  createStudent,
  createTermWith,
  objectExists,
  receipt,
  type Courses,
} from "./existing-helpers";

/** Slice 7 ticket 01: staff see receipts and approve them. */

assertLocalSupabase(process.env);

const PAYMENTS_ONLY = "Only Assistants, Admins and Super Admins can review payments.";
const CANCELLED = "This registration was cancelled.";
const MINUTE = 60 * 1000;

let courses: Courses;
let term: Awaited<ReturnType<typeof createTermWith>>;
let at = NOW;
/** One second per submit so receipt names (Addis timestamp) stay unique. */
const nextNow = () => (at = new Date(at.getTime() + 1000));

beforeAll(async () => {
  await ensurePrivateBucket();
});

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  term = await createTermWith([courses.bible.id, courses.science.id], { open: true, fee: 1700 });
});

type ReceiptData = Pick<
  Prisma.PaymentSubmissionUncheckedCreateInput,
  "createdAt" | "status" | "bankAccountId" | "reviewedById" | "reviewedAt"
>;

/** A receipt whose file isn't really in Storage. */
async function addReceipt(registration: { id: string; studentId: string }, data: ReceiptData = {}) {
  const file = await db.storedFile.create({
    data: {
      kind: "PAYMENT_RECEIPT",
      bucket: storageBucket(),
      path: `HSU/test/${randomUUID()}.jpg`,
      fileName: "receipt.jpg",
      originalName: "slip.jpg",
      mimeType: "image/jpeg",
      sizeBytes: JPEG_BYTES.length,
      studentId: registration.studentId,
    },
  });
  return db.paymentSubmission.create({
    data: { registrationId: registration.id, receiptFileId: file.id, amountExpected: 1700, ...data },
  });
}

/** A registration made on a form, with a receipt that waits for review. */
async function waiting(options: ReceiptData & { studentStatus?: StudentStatus; name?: string } = {}) {
  const { studentStatus = "PROSPECTIVE", name = "Abebe", ...receiptData } = options;
  const student = await createStudent({
    firstName: name,
    status: studentStatus,
    phone: "0911000111",
    email: "abebe@example.com",
  });
  const registration = await db.registration.create({
    data: {
      studentId: student.id,
      termId: term.id,
      termCourseId: term.termCourses.find((tc) => tc.courseId === courses.bible.id)!.id,
      choice: "NEW_STUDENT",
      feeAmount: 1700,
      amountDue: 1700,
      paymentStatus: "PENDING_REVIEW",
    },
  });
  const payment = await addReceipt(registration, receiptData);
  return { student, registration, payment };
}

describe("a student cancels while staff open the page", () => {
  /** Students send a receipt and cancel without a break while `read` runs over and over. */
  async function whileStudentsComeAndGo(data: ReceiptData, read: (made: { receiptId: string; registrationId: string }) => Promise<unknown>) {
    let isReading = true;
    let newest = { receiptId: "", registrationId: "" };
    const comeAndGo = async () => {
      while (isReading) {
        const { student, registration, payment } = await waiting(data);
        await db.registration.update({ where: { id: registration.id }, data: { paymentToken: randomUUID(), paymentStatus: "NOT_SUBMITTED" } });
        newest = { receiptId: payment.id, registrationId: registration.id };
        // Long enough for a read of this very receipt to have started.
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 6));
        // In one go, as the student's own cancel does.
        await db.$transaction([
          db.paymentSubmission.delete({ where: { id: payment.id } }),
          db.storedFile.delete({ where: { id: payment.receiptFileId } }),
          db.registration.delete({ where: { id: registration.id } }),
          db.student.delete({ where: { id: student.id } }),
        ]);
      }
    };
    const students = Promise.all([comeAndGo(), comeAndGo(), comeAndGo()]);
    try {
      // Several at a time, so some start right before a student goes.
      for (let i = 0; i < 150; i++) await Promise.all([1, 2, 3, 4].map(() => read(newest)));
    } finally {
      isReading = false;
      await students;
    }
  }

  it("“To review” still loads", () => whileStudentsComeAndGo({}, listReceiptsToReview));

  it("“Reviewed” still loads", () => whileStudentsComeAndGo({ status: "DECLINED", reviewedAt: NOW }, () => listReviewedReceipts(1)));

  it("the receipt is there or not, never an error", () => whileStudentsComeAndGo({}, ({ receiptId }) => getReceipt(receiptId)));

  it("so are the messages about a receipt and with the payment link", async () => {
    const admin = await createStaff("ADMIN");
    await whileStudentsComeAndGo({ status: "DECLINED", reviewedAt: NOW }, ({ receiptId, registrationId }) =>
      Promise.all([receiptMessage(admin.id, receiptId, "https://x.test"), paymentLinkMessage(admin.id, registrationId, "https://x.test")]),
    );
  });
});

const approvals = () => db.auditEntry.findMany({ where: { action: "registration.approveReceipt" } });

const answers = {
  situation: "employed" as const,
  canPay: "no" as const,
  needReason: "Need help with the fee.",
  courseHelp: "Want to study carefully.",
  other: "Nothing else.",
};

const NEW_BASIC = { firstName: "Mulu", middleName: "Bekele", lastName: "Ayele", phone: "0911234567", email: "mulu@example.com" };

/** Registers through the real New form, with a real file in local Storage. */
async function newFormRegistration(wantsScholarship = false) {
  const firstName = `Mulu${randomUUID().slice(0, 6)}`;
  const result = await submitNewStudentForm(
    {
      ...NEW_BASIC,
      firstName,
      phone: `09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
      email: `${firstName}@example.com`,
      termId: term.id,
      wantsScholarship,
      scholarshipAnswers: wantsScholarship ? answers : null,
      ...(await receipt()),
    },
    nextNow(),
  );
  if (!result.ok) throw new Error(result.error);
  return withPayment(result.value);
}

/** Registers through the real Existing form, with a real file in local Storage. */
async function existingFormRegistration(ticks: { considerMe?: boolean; hasScholarship?: boolean } = {}) {
  const student = await createStudent({ firstName: `Sara${randomUUID().slice(0, 6)}`, status: "NOT_ACTIVE" });
  await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
  const result = await submitExistingStudentForm(
    {
      studentId: student.id,
      termId: term.id,
      courseId: courses.science.id,
      considerMe: ticks.considerMe ?? false,
      hasScholarship: ticks.hasScholarship ?? false,
      bankAccountId: null,
      scholarshipAnswers: ticks.considerMe ? answers : null,
      feedback: null,
      ...(await receipt()),
    },
    nextNow(),
  );
  if (!result.ok) throw new Error(`${result.code} ${result.error}`);
  return withPayment(result.value);
}

async function withPayment({ registrationId, editToken }: { registrationId: string; editToken: string }) {
  const registration = await db.registration.findUniqueOrThrow({
    where: { id: registrationId },
    include: { payments: { include: { receiptFile: true } } },
  });
  return { registration, payment: registration.payments[0], editToken };
}

const soon = () => new Date(at.getTime() + MINUTE);

describe("approveReceipt", () => {
  it("marks the receipt and the registration as paid and the student as Active, in one history entry", async () => {
    const assistant = await createStaff("ASSISTANT");
    const { student, registration, payment } = await waiting();
    const now = new Date("2027-01-03T13:05:00.000Z");

    expect(await approveReceipt(assistant.id, payment.id, 1700, now)).toEqual({ ok: true, value: { studentId: student.id } });

    expect(await db.paymentSubmission.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({
      status: "APPROVED",
      reviewedById: assistant.id,
      reviewedAt: now,
      statusBeforeApproval: "PROSPECTIVE",
    });
    expect((await db.registration.findUniqueOrThrow({ where: { id: registration.id } })).paymentStatus).toBe("APPROVED");
    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).status).toBe("ACTIVE");

    const entries = await db.auditEntry.findMany();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      staffUserId: assistant.id,
      action: "registration.approveReceipt",
      entityType: "Registration",
      entityId: registration.id,
      before: {
        studentId: student.id,
        paymentId: payment.id,
        receiptStatus: "PENDING",
        paymentStatus: "PENDING_REVIEW",
        studentStatus: "PROSPECTIVE",
      },
      after: {
        studentId: student.id,
        paymentId: payment.id,
        receiptStatus: "APPROVED",
        paymentStatus: "APPROVED",
        studentStatus: "ACTIVE",
      },
    });
    const history = await listStudentChangeHistory(student.id);
    expect(history.entries).toMatchObject([{ summary: "Approved a receipt", staffName: assistant.name }]);
  });

  it.each<[StudentStatus, StudentStatus]>([
    ["PROSPECTIVE", "ACTIVE"],
    ["ACTIVE", "ACTIVE"],
    ["NOT_ACTIVE", "ACTIVE"],
    ["WITHDRAWAL_SUBMITTED", "ACTIVE"],
    ["DEFERRED", "ACTIVE"],
    ["GRADUATED", "GRADUATED"],
  ])("a student who is %s becomes %s, and the status from before is stored", async (before, after) => {
    const admin = await createStaff("ADMIN");
    const { student, payment } = await waiting({ studentStatus: before });
    expect((await approveReceipt(admin.id, payment.id, 1700)).ok).toBe(true);
    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).status).toBe(after);
    expect((await db.paymentSubmission.findUniqueOrThrow({ where: { id: payment.id } })).statusBeforeApproval).toBe(before);
  });

  it("is refused for a Teacher, a deactivated account and an unknown one", async () => {
    const teacher = await createStaff("TEACHER");
    const gone = await createStaff("ASSISTANT");
    await db.staffUser.update({ where: { id: gone.id }, data: { active: false } });
    const { payment } = await waiting();
    for (const actorId of [teacher.id, gone.id, "nobody"]) {
      expect(await approveReceipt(actorId, payment.id, 1700)).toEqual({ ok: false, error: PAYMENTS_ONLY });
    }
    expect((await db.paymentSubmission.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("PENDING");
    expect(await approvals()).toHaveLength(0);
  });

  it("counts once when two people approve at the same moment; the other reads who did it", async () => {
    const people = await Promise.all(
      [...Array(6).keys()].map((n) =>
        db.staffUser.create({ data: { email: `reviewer-${n}@test.local`, name: `Reviewer ${n}`, role: "ASSISTANT" } }),
      ),
    );
    for (let round = 0; round < 5; round++) {
      const { registration, payment } = await waiting();
      const results = await Promise.all(people.map((person) => approveReceipt(person.id, payment.id, 1700)));

      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const winner = people[results.findIndex((r) => r.ok)];
      for (const result of results) {
        if (result.ok) continue;
        expect(result.error).toMatch(new RegExp(`^Already reviewed\\. Approved by ${winner.name}, .+\\. Nothing was changed\\.$`));
      }
      expect((await db.paymentSubmission.findUniqueOrThrow({ where: { id: payment.id } })).reviewedById).toBe(winner.id);
      expect(await db.auditEntry.count({ where: { entityId: registration.id } })).toBe(1);
    }
  });

  it("changes nothing when the receipt was already reviewed", async () => {
    const [first, second] = [await createStaff("ADMIN"), await createStaff("ASSISTANT")];
    const { student, payment } = await waiting();
    await approveReceipt(first.id, payment.id, 1700, new Date("2027-01-03T13:05:00.000Z"));
    // A Teacher changes the status afterwards; a late second approval must not touch it again.
    await db.student.update({ where: { id: student.id }, data: { status: "DEFERRED" } });

    expect(await approveReceipt(second.id, payment.id, 1700)).toEqual({
      ok: false,
      error: "Already reviewed. Approved by Test ADMIN, 3 Jan 2027, 4:05 PM. Nothing was changed.",
    });
    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).status).toBe("DEFERRED");
    expect((await db.paymentSubmission.findUniqueOrThrow({ where: { id: payment.id } })).statusBeforeApproval).toBe("PROSPECTIVE");
    expect(await approvals()).toHaveLength(1);
  });

  it("is refused when the amount due changed after the reviewer opened the receipt", async () => {
    const admin = await createStaff("ADMIN");
    const { registration, payment } = await waiting();
    // What the edit link does when the student moves to a term with another fee.
    await db.registration.update({ where: { id: registration.id }, data: { feeAmount: 2000, amountDue: 2000 } });
    expect(await approveReceipt(admin.id, payment.id, 1700)).toEqual({
      ok: false,
      error: "The student changed this registration: the amount due is now 2,000 birr. Check the receipt again.",
    });
    expect(await approvals()).toHaveLength(0);
    expect((await approveReceipt(admin.id, payment.id, 2000)).ok).toBe(true);
  });
});

describe("a student who cancels or edits around an approval", () => {
  const cancels = {
    new: (token: string) => cancelNewFormByToken(token, soon()),
    existing: (token: string) => cancelExistingFormByToken(token, soon()),
  };
  const registers = { new: () => newFormRegistration(), existing: () => existingFormRegistration() };

  /** Holds the registration as an approval does while `action` has already read it, then commits the approval. */
  async function approvedMeanwhile<T>(registrationId: string, paymentId: string, action: () => Promise<T>): Promise<T> {
    let started: Promise<T> | undefined;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`select "id" from "Registration" where "id" = ${registrationId} for update`;
      started = action();
      started.catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 500));
      await tx.paymentSubmission.update({ where: { id: paymentId }, data: { status: "APPROVED" } });
      await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: "APPROVED" } });
    });
    return started!;
  }

  for (const form of ["new", "existing"] as const) {
    it(`${form} form: cancelled first, the reviewer reads that and nothing is written`, async () => {
      const admin = await createStaff("ADMIN");
      const { payment, editToken } = await registers[form]();
      expect((await cancels[form](editToken)).ok).toBe(true);
      expect(await approveReceipt(admin.id, payment.id, 1700)).toEqual({ ok: false, error: CANCELLED });
      expect(await approvals()).toHaveLength(0);
      expect(await getReceipt(payment.id)).toBeNull();
    });

    it(`${form} form: approved first, the edit link has ended`, async () => {
      const admin = await createStaff("ADMIN");
      const { registration, payment, editToken } = await registers[form]();
      expect((await approveReceipt(admin.id, payment.id, 1700)).ok).toBe(true);
      expect(await cancels[form](editToken)).toMatchObject({ ok: false, code: "EXPIRED" });
      expect(await db.registration.count({ where: { id: registration.id } })).toBe(1);
    });

    it(`${form} form: a cancel that started before the approval can't remove a paid registration`, async () => {
      const { registration, payment, editToken } = await registers[form]();
      const result = await approvedMeanwhile(registration.id, payment.id, () => cancels[form](editToken));
      expect(result).toMatchObject({ ok: false, code: "EXPIRED" });
      expect(await db.paymentSubmission.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: "APPROVED" });
      expect(await objectExists(payment.receiptFile.path)).toBe(true);
    });

    it(`${form} form: cancel and approve at the same moment, exactly one of them happens`, async () => {
      const admin = await createStaff("ADMIN");
      for (let round = 0; round < 4; round++) {
        const { registration, payment, editToken } = await registers[form]();
        const [approved, cancelled] = await Promise.all([approveReceipt(admin.id, payment.id, 1700), cancels[form](editToken)]);
        expect([approved.ok, cancelled.ok].filter(Boolean)).toHaveLength(1);
        const left = await db.registration.findUnique({ where: { id: registration.id }, include: { payments: true } });
        if (approved.ok) {
          expect(left).toMatchObject({ paymentStatus: "APPROVED", payments: [{ status: "APPROVED" }] });
          expect(await objectExists(payment.receiptFile.path)).toBe(true);
        } else {
          expect(approved.error).toBe(CANCELLED);
          expect(left).toBeNull();
        }
      }
    });

    it(`${form} form: two cancels at the same moment remove it once`, async () => {
      const { editToken } = await registers[form]();
      const results = await Promise.all([cancels[form](editToken), cancels[form](editToken)]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.find((r) => !r.ok)).toMatchObject({ code: "MISSING" });
    });
  }

  it("new form: an edit that started before the approval doesn't change a paid registration", async () => {
    const other = await createTermWith([courses.bible.id], { open: true, fee: 2000 });
    const { registration, payment, editToken } = await registers.new();
    const student = await db.student.findUniqueOrThrow({ where: { id: registration.studentId } });
    const result = await approvedMeanwhile(registration.id, payment.id, () =>
      editNewFormByToken(
        editToken,
        { ...NEW_BASIC, firstName: "Changed", phone: student.phone!, email: student.email!, termId: other.id },
        soon(),
      ),
    );
    expect(result).toMatchObject({ ok: false, code: "EXPIRED" });
    expect(await db.registration.findUniqueOrThrow({ where: { id: registration.id } })).toMatchObject({
      termId: term.id,
      amountDue: 1700,
      paymentStatus: "APPROVED",
    });
    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).firstName).toBe(student.firstName);
  });

  it("existing form: ticking “I already have a scholarship” just then doesn't put it back in review", async () => {
    const { registration, payment, editToken } = await registers.existing();
    const result = await approvedMeanwhile(registration.id, payment.id, () =>
      editExistingFormByToken(editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: true }, soon()),
    );
    expect(result).toMatchObject({ ok: false, code: "EXPIRED" });
    expect(await db.registration.findUniqueOrThrow({ where: { id: registration.id } })).toMatchObject({
      paymentStatus: "APPROVED",
      claimsSponsorship: false,
    });
    expect(await db.staffFlag.count()).toBe(0);
  });
});

describe("the thank-you pages after an approval", () => {
  it("new form: confirmed and read-only; an application still shows as received", async () => {
    const admin = await createStaff("ADMIN");
    const paid = await newFormRegistration();
    const both = await newFormRegistration(true);
    expect(await getThankYouByToken(paid.editToken, soon())).toMatchObject({ status: "editable", statusLines: ["receipt"] });
    expect(await getThankYouByToken(both.editToken, soon())).toMatchObject({ status: "editable", statusLines: ["both"] });

    await approveReceipt(admin.id, paid.payment.id, 1700);
    await approveReceipt(admin.id, both.payment.id, 1700);
    expect(await getThankYouByToken(paid.editToken, soon())).toMatchObject({ status: "readonly", statusLines: ["confirmed"] });
    expect(await getThankYouByToken(both.editToken, soon())).toMatchObject({
      status: "readonly",
      statusLines: ["confirmed", "scholarship"],
    });
  });

  it("existing form: confirmed and read-only; a claim is still being checked", async () => {
    const admin = await createStaff("ADMIN");
    for (const [ticks, before, after] of [
      [{}, ["receipt"], ["confirmed"]],
      [{ considerMe: true }, ["both"], ["confirmed", "scholarship"]],
      [{ hasScholarship: true }, ["receipt", "claim"], ["confirmed", "claim"]],
    ] as const) {
      const { payment, editToken } = await existingFormRegistration(ticks);
      expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({ status: "editable", statusLines: before });
      await approveReceipt(admin.id, payment.id, 1700);
      expect(await getExistingThankYouByToken(editToken, soon())).toMatchObject({
        status: "readonly",
        statusLines: after,
        edit: null,
      });
    }
  });
});

describe("the lists", () => {
  const minutesAgo = (n: number) => new Date(NOW.getTime() - n * MINUTE);

  it("To review holds only waiting receipts, oldest first", async () => {
    const newest = await waiting({ name: "Newest", createdAt: minutesAgo(1) });
    const oldest = await waiting({ name: "Oldest", createdAt: minutesAgo(90) });
    const middle = await waiting({ name: "Middle", createdAt: minutesAgo(30) });
    const done = await waiting({ createdAt: minutesAgo(200) });
    await db.paymentSubmission.update({ where: { id: done.payment.id }, data: { status: "APPROVED" } });

    const rows = await listReceiptsToReview();
    expect(rows.map((row) => row.id)).toEqual([oldest.payment.id, middle.payment.id, newest.payment.id]);
    expect(rows[0]).toEqual({
      id: oldest.payment.id,
      studentName: "Oldest Kebede",
      termLabel: term.label,
      courseNameEn: "Bible Study",
      receivedAt: minutesAgo(90),
      usedBefore: false,
    });
    expect(await countReceiptsToReview()).toBe(3);
  });

  it("Reviewed is newest first, 50 per page, with who approved it and when", async () => {
    const admin = await createStaff("ADMIN");
    const { registration } = await waiting();
    for (let n = 0; n < 51; n++) {
      await addReceipt(registration, { status: "APPROVED", reviewedById: admin.id, reviewedAt: minutesAgo(n) });
    }
    const first = await listReviewedReceipts(1);
    expect(first).toMatchObject({ total: 51, page: 1, pageSize: 50, pageCount: 2 });
    expect(first.rows).toHaveLength(50);
    expect(first.rows[0]).toMatchObject({ status: "APPROVED", reviewedBy: { name: admin.name }, reviewedAt: minutesAgo(0) });
    const second = await listReviewedReceipts(2);
    expect(second.rows.map((row) => row.reviewedAt)).toEqual([minutesAgo(50)]);
    // An address with a page that doesn't exist (any more) shows the last one.
    expect((await listReviewedReceipts(9)).page).toBe(2);
    expect(await countReceiptsToReview()).toBe(1);
  });

  it("the next receipt is the next oldest one still waiting, also when others were reviewed in between", async () => {
    const admin = await createStaff("ADMIN");
    const [a, b, c, d] = await Promise.all([40, 30, 20, 10].map((n) => waiting({ createdAt: minutesAgo(n) })));
    const next = async (after: { payment: { id: string } }) => nextReceiptToReview(after.payment.id);

    await approveReceipt(admin.id, a.payment.id, 1700);
    expect(await next(a)).toBe(b.payment.id);
    // Someone else reviews B while this person looks at A.
    await approveReceipt(admin.id, b.payment.id, 1700);
    expect(await next(a)).toBe(c.payment.id);
    // Starting in the middle goes on from there, then comes back to the ones that were skipped.
    await approveReceipt(admin.id, d.payment.id, 1700);
    expect(await next(d)).toBe(c.payment.id);
    await approveReceipt(admin.id, c.payment.id, 1700);
    expect(await next(c)).toBeNull();
  });

  it("receipts that came in at the same moment are each visited once", async () => {
    const admin = await createStaff("ADMIN");
    const same = await Promise.all([1, 2, 3].map(() => waiting({ createdAt: minutesAgo(5) })));
    const visited: string[] = [];
    let id: string | null = (await listReceiptsToReview())[0].id;
    while (id) {
      visited.push(id);
      await approveReceipt(admin.id, id, 1700);
      id = await nextReceiptToReview(id);
    }
    expect([...visited].sort()).toEqual(same.map((s) => s.payment.id).sort());
  });
});

describe("one receipt", () => {
  it("gives everything the reviewer compares, and earlier receipts of the same registration", async () => {
    const admin = await createStaff("ADMIN");
    const bank = await db.bankAccount.create({
      data: { bankName: "Test Bank", accountName: "St. Philip", accountNumber: "1000 22" },
    });
    const { student, registration, payment } = await waiting({ createdAt: NOW, bankAccountId: bank.id });
    const earlier = await addReceipt(registration, {
      createdAt: new Date(NOW.getTime() - 60 * MINUTE),
      status: "DECLINED",
      reviewedById: admin.id,
      reviewedAt: new Date(NOW.getTime() - 30 * MINUTE),
    });
    await addReceipt(registration, { createdAt: new Date(NOW.getTime() + MINUTE) }); // later: not listed
    await waiting({ createdAt: new Date(NOW.getTime() - 90 * MINUTE) }); // someone else's

    expect(await getReceipt(payment.id)).toMatchObject({
      id: payment.id,
      status: "PENDING",
      receivedAt: NOW,
      isPdf: false,
      student: { id: student.id, name: "Abebe Kebede", phone: "0911000111", email: "abebe@example.com" },
      termLabel: term.label,
      courseNameEn: "Bible Study",
      amountDue: 1700,
      bank: { bankName: "Test Bank", accountNumber: "1000 22" },
      earlier: [{ id: earlier.id, status: "DECLINED", reviewedBy: { name: admin.name } }],
    });
    expect(await getReceipt("nothing")).toBeNull();
  });
});

describe("the receipt file", () => {
  /** A waiting receipt whose file really is in local Storage. */
  async function stored() {
    const { payment } = await newFormRegistration();
    return payment;
  }

  it.each(["ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const)("%s gets an address that ends within minutes", async (role) => {
    const payment = await stored();
    const link = await receiptFileLink((await createStaff(role)).id, payment.id);
    if (!link.ok) throw new Error(link.error);

    const response = await fetch(link.value);
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(JPEG_BYTES)).toBe(true);

    const url = new URL(link.value);
    const { iat, exp } = JSON.parse(Buffer.from(url.searchParams.get("token")!.split(".")[1], "base64url").toString());
    expect(exp - iat).toBe(DOWNLOAD_LINK_SECONDS);
    expect(DOWNLOAD_LINK_SECONDS).toBeLessThanOrEqual(5 * 60);
    expect(link.value).not.toContain(process.env.SUPABASE_SECRET_KEY!);

    // Without its token, or on the public address, the same file is refused.
    expect((await fetch(url.origin + url.pathname)).ok).toBe(false);
    expect((await fetch(url.origin + url.pathname.replace("/object/sign/", "/object/public/"))).ok).toBe(false);
  });

  it("a Teacher, a deactivated Assistant and an unknown account get none", async () => {
    const payment = await stored();
    const teacher = await createStaff("TEACHER");
    const gone = await createStaff("ASSISTANT");
    await db.staffUser.update({ where: { id: gone.id }, data: { active: false } });
    for (const actorId of [teacher.id, gone.id, "nobody"]) {
      expect(await receiptFileLink(actorId, payment.id)).toEqual({ ok: false, error: PAYMENTS_ONLY });
    }
  });

  it("says so when the receipt or its file is gone", async () => {
    const admin = await createStaff("ADMIN");
    const { payment } = await waiting();
    for (const id of [payment.id, "nothing"]) {
      expect(await receiptFileLink(admin.id, id)).toEqual({ ok: false, error: "This receipt's file could not be found." });
    }
  });
});

describe("student page", () => {
  it("shows the payment state of each course, none for past courses, and the newest receipt", async () => {
    const { student, registration, payment } = await waiting({ createdAt: NOW });
    const past = await addHistory(student.id, courses.science.id, "PASSED", "2025-01-01");
    const row = async (id: string) => (await getStudentPage(student.id))!.history.find((r) => r.id === id)!;

    expect(await row(registration.id)).toMatchObject({ paymentState: "TO_REVIEW", receiptId: payment.id });
    expect(await row(past.id)).toMatchObject({ paymentState: null, receiptId: null });

    await db.paymentSubmission.update({ where: { id: payment.id }, data: { status: "DECLINED" } });
    const newer = await addReceipt(registration, { createdAt: new Date(NOW.getTime() + MINUTE) });
    expect((await row(registration.id)).receiptId).toBe(newer.id);

    await approveReceipt((await createStaff("ADMIN")).id, newer.id, 1700);
    expect(await row(registration.id)).toMatchObject({ paymentState: "PAID", receiptId: newer.id });
  });

  it("a scholarship claim follows the receipt once it is approved", async () => {
    const { registration, payment } = await existingFormRegistration({ hasScholarship: true });
    const claim = async () => (await getStudentPage(registration.studentId))!.scholarshipClaims[0];
    expect(await claim()).toMatchObject({ paymentState: "TO_REVIEW" });
    await approveReceipt((await createStaff("ADMIN")).id, payment.id, 1700);
    expect(await claim()).toMatchObject({ paymentState: "PAID" });
  });
});
