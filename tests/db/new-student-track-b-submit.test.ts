import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createCourse } from "@/lib/courses";
import {
  cancelNewFormByToken,
  editNewFormByToken,
  getThankYouByToken,
  submitNewStudentForm,
} from "@/lib/new-student";
import { assertLocalSupabase } from "@/lib/local-only";
import { ensurePrivateBucket, storageBucket } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase";
import { updateContacts } from "@/lib/settings";
import { createTerm, openTermNow, type TermInput } from "@/lib/terms";
import { createStaff, db, resetDatabase } from "./helpers";

assertLocalSupabase(process.env);

const FALL_3 = "2026-2027: Fall 3 (11-12/2026)";
const SPRING_1 = "2027-2028: Spring 1 (1-2/2027)";
// Bump by a second per submit so receipt file names (Addis timestamp) stay unique.
let now = new Date("2026-11-15T12:00:00.000Z");
function nextNow() {
  now = new Date(now.getTime() + 1000);
  return now;
}

const JPEG_BYTES = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGfAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEABj8Cf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAT8hf//Z",
  "base64",
);

const scholarshipAnswers = {
  situation: "employed" as const,
  canPay: "no" as const,
  needReason: "Need help with the fee.",
  courseHelp: "Want to study carefully.",
  other: "Nothing else.",
};

let adminId: string;
let courseIds: string[];

const termInput = (overrides: Partial<TermInput> = {}): TermInput => ({
  label: FALL_3,
  startsOn: "",
  endsOn: "",
  fee: "1600",
  courseIds,
  ...overrides,
});

async function makeOpenTerm(overrides: Partial<TermInput> = {}) {
  const result = await createTerm(adminId, termInput(overrides));
  if (!result.ok) throw new Error(result.error);
  const opened = await openTermNow(adminId, result.value.termId, true, now);
  if (!opened.ok) throw new Error(opened.error);
  return result.value.termId;
}

async function putTemp(path: string) {
  const { error } = await createAdminClient().storage.from(storageBucket()).upload(path, JPEG_BYTES, {
    contentType: "image/jpeg",
    upsert: true,
  });
  if (error) throw new Error(error.message);
}

function basic(termId: string, overrides: Record<string, unknown> = {}) {
  const tag = randomUUID().slice(0, 8);
  return {
    // Unique first name keeps receipt Storage keys unique across tests (same Addis second).
    firstName: `Abebe${tag}`,
    middleName: "Tesfaye",
    lastName: "Kebede",
    phone: `+251 911-${randomUUID().replace(/\D/g, "").slice(0, 6).padEnd(6, "0")}`,
    email: `trackb-${tag}@example.com`,
    termId,
    wantsScholarship: false,
    bankAccountId: null as string | null,
    tempReceiptPath: null as string | null,
    originalReceiptName: null as string | null,
    receiptMimeType: null as string | null,
    scholarshipAnswers: null,
    ...overrides,
  };
}

beforeAll(async () => {
  await ensurePrivateBucket();
});

beforeEach(async () => {
  await resetDatabase();
  now = new Date("2026-11-15T12:00:00.000Z");
  adminId = (await createStaff("ADMIN")).id;
  courseIds = [];
  for (const [code, nameEn, nameAm] of [
    ["HMA-ETHM-501", "Bible Study", "መጽሐፍ ቅዱስ ጥናት"],
    ["HMA-ETHM-502", "Science and Religion", "ሳይንስ"],
    ["HMA-ETHM-503", "Apologetics", "ዕቅበተ"],
  ] as const) {
    const result = await createCourse(adminId, { code, nameAm, nameEn });
    if (!result.ok) throw new Error(result.error);
    courseIds.push(result.value.courseId);
  }
  await updateContacts(adminId, {
    supportEmail: "help@example.com",
    supportPhone: "0911000000",
    supportTelegram: "help_bot",
    lateMediaTelegram: "",
  });
});

describe("Track B submit paths", () => {
  it("pay-only creates PENDING_REVIEW payment + StoredFile after promote", async () => {
    const termId = await makeOpenTerm({ fee: "1700" });
    const bank = await db.bankAccount.create({
      data: { bankName: "CBE", accountName: "St. Philip", accountNumber: "1000", sortOrder: 0 },
    });
    const tempPath = `tmp/${randomUUID()}.jpg`;
    await putTemp(tempPath);

    const result = await submitNewStudentForm(
      basic(termId, {
        tempReceiptPath: tempPath,
        originalReceiptName: "slip.jpg",
        receiptMimeType: "image/jpeg",
        bankAccountId: bank.id,
      }),
      nextNow(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const registration = await db.registration.findUniqueOrThrow({
      where: { id: result.value.registrationId },
      include: { payments: { include: { receiptFile: true } }, scholarshipApplications: true },
    });
    expect(registration).toMatchObject({
      wantsScholarship: false,
      paymentStatus: "PENDING_REVIEW",
      feeAmount: 1700,
      amountDue: 1700,
      scholarshipPercent: 0,
    });
    expect(registration.scholarshipApplications).toHaveLength(0);
    expect(registration.payments).toHaveLength(1);
    expect(registration.payments[0]).toMatchObject({
      bankAccountId: bank.id,
      amountExpected: 1700,
      status: "PENDING",
    });
    expect(registration.payments[0].receiptFile).toMatchObject({
      kind: "PAYMENT_RECEIPT",
      mimeType: "image/jpeg",
      originalName: "slip.jpg",
    });
    expect(registration.payments[0].receiptFile.path).toMatch(/^HSU\/.+\/receipt\//);
    expect(result.value.thankYouPathKind).toBe("receipt");

    const { error } = await createAdminClient()
      .storage.from(storageBucket())
      .download(registration.payments[0].receiptFile.path);
    expect(error).toBeNull();
  });

  it("scholarship-only creates AWAITING_SCHOLARSHIP + application for starter course", async () => {
    const termId = await makeOpenTerm();
    const result = await submitNewStudentForm(
      basic(termId, {
        wantsScholarship: true,
        scholarshipAnswers,
      }),
      nextNow(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const registration = await db.registration.findUniqueOrThrow({
      where: { id: result.value.registrationId },
      include: {
        payments: true,
        scholarshipApplications: { include: { courses: true } },
      },
    });
    expect(registration).toMatchObject({
      wantsScholarship: true,
      paymentStatus: "AWAITING_SCHOLARSHIP",
      feeAmount: 1600,
      amountDue: 1600,
      scholarshipPercent: 0,
    });
    expect(registration.payments).toHaveLength(0);
    expect(registration.scholarshipApplications).toHaveLength(1);
    expect(registration.scholarshipApplications[0].answers).toMatchObject(scholarshipAnswers);
    expect(registration.scholarshipApplications[0].courses.map((c) => c.courseId)).toEqual([courseIds[0]]);
    expect(result.value.thankYouPathKind).toBe("scholarship");
  });

  it("both paths keep PENDING_REVIEW and create payment + scholarship", async () => {
    const termId = await makeOpenTerm({ fee: "1800" });
    const tempPath = `tmp/${randomUUID()}.jpg`;
    await putTemp(tempPath);

    const result = await submitNewStudentForm(
      basic(termId, {
        wantsScholarship: true,
        scholarshipAnswers,
        tempReceiptPath: tempPath,
        originalReceiptName: "both.jpg",
        receiptMimeType: "image/jpeg",
        bankAccountId: null,
      }),
      nextNow(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const registration = await db.registration.findUniqueOrThrow({
      where: { id: result.value.registrationId },
      include: { payments: true, scholarshipApplications: true },
    });
    expect(registration.paymentStatus).toBe("PENDING_REVIEW");
    expect(registration.wantsScholarship).toBe(true);
    expect(registration.payments).toHaveLength(1);
    expect(registration.payments[0].bankAccountId).toBeNull();
    expect(registration.payments[0].amountExpected).toBe(1800);
    expect(registration.scholarshipApplications).toHaveLength(1);
    expect(result.value.thankYouPathKind).toBe("both");
  });

  it("rejects pay-only without a receipt", async () => {
    const termId = await makeOpenTerm();
    const result = await submitNewStudentForm(basic(termId), nextNow());
    expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
  });
});

describe("Track B edit/cancel cleanup", () => {
  it("updates pending amountExpected when the term changes", async () => {
    const fallId = await makeOpenTerm({ fee: "1600" });
    const springId = await makeOpenTerm({ label: SPRING_1, fee: "1900" });
    const tempPath = `tmp/${randomUUID()}.jpg`;
    await putTemp(tempPath);

    const submittedAt = nextNow();
    const created = await submitNewStudentForm(
      basic(fallId, {
        tempReceiptPath: tempPath,
        originalReceiptName: "a.jpg",
        receiptMimeType: "image/jpeg",
      }),
      submittedAt,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const paymentBefore = await db.paymentSubmission.findFirstOrThrow({
      where: { registrationId: created.value.registrationId },
      include: { receiptFile: true },
    });
    const pathBefore = paymentBefore.receiptFile.path;

    const edited = await editNewFormByToken(
      created.value.editToken,
      {
        firstName: "Abebe",
        middleName: "Tesfaye",
        lastName: "Kebede",
        phone: created.value.summary.phone,
        email: created.value.summary.email,
        termId: springId,
      },
      submittedAt,
    );
    expect(edited.ok).toBe(true);

    const registration = await db.registration.findUniqueOrThrow({
      where: { id: created.value.registrationId },
      include: { payments: { include: { receiptFile: true } } },
    });
    expect(registration).toMatchObject({ feeAmount: 1900, amountDue: 1900 });
    expect(registration.payments[0].amountExpected).toBe(1900);
    expect(registration.payments[0].receiptFile.path).toBe(pathBefore);
  });

  it("cancel deletes payment, scholarship, storage object, and registration", async () => {
    const termId = await makeOpenTerm();
    const tempPath = `tmp/${randomUUID()}.jpg`;
    await putTemp(tempPath);

    const submittedAt = nextNow();
    const created = await submitNewStudentForm(
      basic(termId, {
        wantsScholarship: true,
        scholarshipAnswers,
        tempReceiptPath: tempPath,
        originalReceiptName: "gone.jpg",
        receiptMimeType: "image/jpeg",
      }),
      submittedAt,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const payment = await db.paymentSubmission.findFirstOrThrow({
      where: { registrationId: created.value.registrationId },
      include: { receiptFile: true },
    });
    const storagePath = payment.receiptFile.path;

    const cancelled = await cancelNewFormByToken(created.value.editToken, submittedAt);
    expect(cancelled).toMatchObject({ ok: true, deletedStudent: true });

    expect(await db.registration.findUnique({ where: { id: created.value.registrationId } })).toBeNull();
    expect(await db.paymentSubmission.count()).toBe(0);
    expect(await db.storedFile.count()).toBe(0);
    expect(await db.scholarshipApplication.count()).toBe(0);
    expect(await db.student.findUnique({ where: { id: created.value.studentId } })).toBeNull();

    const { error } = await createAdminClient().storage.from(storageBucket()).download(storagePath);
    expect(error).not.toBeNull();

    const thanks = await getThankYouByToken(created.value.editToken, submittedAt);
    expect(thanks.status).toBe("missing");
  });
});
