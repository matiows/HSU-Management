import { beforeEach, describe, expect, it } from "vitest";
import { createStaff, db, registerStudent, resetDatabase } from "./helpers";
import { createCourse } from "@/lib/courses";
import { createTerm, type TermInput } from "@/lib/terms";

const termInput = (label: string): TermInput => ({
  label,
  startsOn: "",
  endsOn: "",
  fee: "1600",
  courseIds: [],
});

beforeEach(async () => {
  await resetDatabase();
});

describe("Track B payment schema", () => {
  it("accepts PaymentStatus.AWAITING_SCHOLARSHIP on a registration", async () => {
    const admin = await createStaff("ADMIN");
    const course = await createCourse(admin.id, {
      code: "HMA-ETHM-501",
      nameAm: "መጽሐፍ ቅዱስ ጥናት",
      nameEn: "Bible Study",
    });
    if (!course.ok) throw new Error(course.error);
    const term = await createTerm(admin.id, {
      ...termInput("2026-2027: Fall 3 (11-12/2026)"),
      courseIds: [course.value.courseId],
    });
    if (!term.ok) throw new Error(term.error);

    const registration = await registerStudent(term.value.termId, course.value.courseId);
    await db.registration.update({
      where: { id: registration.id },
      data: { paymentStatus: "AWAITING_SCHOLARSHIP" },
    });
    const row = await db.registration.findUniqueOrThrow({ where: { id: registration.id } });
    expect(row.paymentStatus).toBe("AWAITING_SCHOLARSHIP");
  });

  it("allows PaymentSubmission.bankAccountId to be null", async () => {
    const admin = await createStaff("ADMIN");
    const course = await createCourse(admin.id, {
      code: "HMA-ETHM-501",
      nameAm: "መጽሐፍ ቅዱስ ጥናት",
      nameEn: "Bible Study",
    });
    if (!course.ok) throw new Error(course.error);
    const term = await createTerm(admin.id, {
      ...termInput("2026-2027: Fall 3 (11-12/2026)"),
      courseIds: [course.value.courseId],
    });
    if (!term.ok) throw new Error(term.error);

    const registration = await registerStudent(term.value.termId, course.value.courseId);
    const studentId = registration.studentId;

    const file = await db.storedFile.create({
      data: {
        kind: "PAYMENT_RECEIPT",
        bucket: "hsu-files",
        path: "HSU/2026-2027_Fall_3/HMA-ETHM-501/receipt/test.jpg",
        fileName: "test.jpg",
        originalName: "receipt.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 12,
        studentId,
      },
    });

    const payment = await db.paymentSubmission.create({
      data: {
        registrationId: registration.id,
        bankAccountId: null,
        receiptFileId: file.id,
        amountExpected: 1600,
      },
    });
    expect(payment.bankAccountId).toBeNull();
  });

  it("still links a bank when one is chosen", async () => {
    const admin = await createStaff("ADMIN");
    const course = await createCourse(admin.id, {
      code: "HMA-ETHM-501",
      nameAm: "መጽሐፍ ቅዱስ ጥናት",
      nameEn: "Bible Study",
    });
    if (!course.ok) throw new Error(course.error);
    const term = await createTerm(admin.id, {
      ...termInput("2026-2027: Fall 3 (11-12/2026)"),
      courseIds: [course.value.courseId],
    });
    if (!term.ok) throw new Error(term.error);
    const registration = await registerStudent(term.value.termId, course.value.courseId);

    const bank = await db.bankAccount.create({
      data: { bankName: "CBE", accountName: "St. Philip", accountNumber: "1000", sortOrder: 0 },
    });
    const file = await db.storedFile.create({
      data: {
        kind: "PAYMENT_RECEIPT",
        bucket: "hsu-files",
        path: "HSU/x/y/receipt/a.jpg",
        fileName: "a.jpg",
        originalName: "a.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 1,
        studentId: registration.studentId,
      },
    });
    const payment = await db.paymentSubmission.create({
      data: {
        registrationId: registration.id,
        bankAccountId: bank.id,
        receiptFileId: file.id,
        amountExpected: 1600,
      },
    });
    expect(payment.bankAccountId).toBe(bank.id);
  });
});
