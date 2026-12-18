import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { submitExistingStudentForm, type ExistingFormSubmitInput } from "@/lib/existing-student";
import { assertLocalSupabase } from "@/lib/local-only";
import { ensurePrivateBucket, storageBucket } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase";
import { db, resetDatabase } from "./helpers";
import { NOW, addHistory, createCatalog, createStudent, createTermWith, type Courses } from "./existing-helpers";

assertLocalSupabase(process.env);

const JPEG_BYTES = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGfAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEABj8Cf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAT8hf//Z",
  "base64",
);

const answers = {
  situation: "employed" as const,
  canPay: "no" as const,
  needReason: "Need help with the fee.",
  courseHelp: "Want to study carefully.",
  other: "Nothing else.",
};

let courses: Courses;
let at = NOW;
/** One second per submit so receipt names (Addis timestamp) stay unique. */
const nextNow = () => (at = new Date(at.getTime() + 1000));

async function putTemp() {
  const path = `tmp/${randomUUID()}.jpg`;
  const { error } = await createAdminClient().storage.from(storageBucket()).upload(path, JPEG_BYTES, {
    contentType: "image/jpeg",
    upsert: true,
  });
  if (error) throw new Error(error.message);
  return path;
}

async function receipt() {
  return { tempReceiptPath: await putTemp(), originalReceiptName: "slip.jpg", receiptMimeType: "image/jpeg" };
}

async function objectExists(path: string) {
  const folder = path.slice(0, path.lastIndexOf("/"));
  const name = path.slice(path.lastIndexOf("/") + 1);
  const { data } = await createAdminClient().storage.from(storageBucket()).list(folder, { search: name });
  return (data ?? []).some((o) => o.name === name);
}

/** A student who passed Bible Study, and an open term with all three courses. */
async function passedBible(fee = 1700) {
  const student = await createStudent({ firstName: `Mulu${randomUUID().slice(0, 6)}`, lastName: "Ayele" });
  const previous = await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
  const term = await createTermWith([courses.bible.id, courses.science.id, courses.apologetics.id], { open: true, fee });
  return { student, previous, term };
}

function input(over: Partial<ExistingFormSubmitInput> & Pick<ExistingFormSubmitInput, "studentId" | "termId" | "courseId">): ExistingFormSubmitInput {
  return { considerMe: false, hasScholarship: false, bankAccountId: null, scholarshipAnswers: null, feedback: null, ...over };
}

async function loadRegistration(id: string) {
  return db.registration.findUniqueOrThrow({
    where: { id },
    include: {
      termCourse: true,
      payments: { include: { receiptFile: true } },
      scholarshipApplications: { include: { courses: true } },
      flags: true,
    },
  });
}

beforeAll(async () => {
  await ensurePrivateBucket();
});

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
});

describe("submitExistingStudentForm: registration", () => {
  it("pay only: NEXT_COURSE, fee snapshot, token, receipt promoted, status unchanged", async () => {
    const { student, term } = await passedBible(1700);
    const bank = await db.bankAccount.create({ data: { bankName: "CBE", accountName: "SPC", accountNumber: "1" } });
    const result = await submitExistingStudentForm(
      input({ studentId: student.id, termId: term.id, courseId: courses.science.id, bankAccountId: bank.id, ...(await receipt()) }),
      nextNow(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.thankYouPath).toBe(`/register/existing/thanks/${encodeURIComponent(result.value.editToken)}`);

    const reg = await loadRegistration(result.value.registrationId);
    const tc = term.termCourses.find((x) => x.courseId === courses.science.id)!;
    expect(reg).toMatchObject({
      studentId: student.id,
      termId: term.id,
      termCourseId: tc.id,
      choice: "NEXT_COURSE",
      feeAmount: 1700,
      amountDue: 1700,
      scholarshipPercent: 0,
      paymentStatus: "PENDING_REVIEW",
      wantsScholarship: false,
      claimsSponsorship: false,
      feedbackAnswers: null,
      editToken: result.value.editToken,
    });
    expect(reg.editTokenExpiresAt?.getTime()).toBe(at.getTime() + 48 * 3600 * 1000);
    expect(reg.payments).toHaveLength(1);
    expect(reg.payments[0]).toMatchObject({ bankAccountId: bank.id, amountExpected: 1700, status: "PENDING" });
    expect(reg.payments[0].receiptFile.path).toMatch(/^HSU\/2026-2027_Fall_\d+\/HMA-ETHM-502\/receipt\//);
    expect(reg.payments[0].receiptFile.studentId).toBe(student.id);
    expect(await objectExists(reg.payments[0].receiptFile.path)).toBe(true);
    expect(reg.scholarshipApplications).toHaveLength(0);
    expect(reg.flags).toHaveLength(0);

    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).status).toBe("ACTIVE");
    expect(await db.auditEntry.count()).toBe(0);
  });

  it("saves feedback about the latest registration, omitted when empty", async () => {
    const { student, previous, term } = await passedBible();
    const r1 = await submitExistingStudentForm(
      input({
        studentId: student.id,
        termId: term.id,
        courseId: courses.science.id,
        considerMe: true,
        scholarshipAnswers: answers,
        feedback: { rating: "4", comment: "  More examples please " },
      }),
      nextNow(),
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect((await loadRegistration(r1.value.registrationId)).feedbackAnswers).toEqual({
      aboutRegistrationId: previous.id,
      rating: 4,
      comment: "More examples please",
    });

    const other = await createStudent({ firstName: "NoFeedback" });
    await addHistory(other.id, courses.bible.id, "PASSED", "2026-01-01");
    const r2 = await submitExistingStudentForm(
      input({
        studentId: other.id,
        termId: term.id,
        courseId: courses.science.id,
        considerMe: true,
        scholarshipAnswers: answers,
        feedback: { rating: "", comment: "  " },
      }),
      nextNow(),
    );
    expect(r2.ok && (await loadRegistration(r2.value.registrationId)).feedbackAnswers).toBeNull();
  });

  it("records NEW_STUDENT for a student with no history", async () => {
    const student = await createStudent();
    const term = await createTermWith([courses.bible.id], { open: true });
    const r = await submitExistingStudentForm(
      input({ studentId: student.id, termId: term.id, courseId: courses.bible.id, considerMe: true, scholarshipAnswers: answers }),
      nextNow(),
    );
    expect(r.ok && (await loadRegistration(r.value.registrationId)).choice).toBe("NEW_STUDENT");
  });

  it("records CONTINUE_AFTER_FAIL and RETAKE after a fail", async () => {
    const term = await createTermWith([courses.bible.id, courses.science.id], { open: true });
    const a = await createStudent({ firstName: "A" });
    await addHistory(a.id, courses.bible.id, "FAILED", "2026-01-01");
    const b = await createStudent({ firstName: "B" });
    await addHistory(b.id, courses.bible.id, "FAILED", "2026-01-01");

    const next = await submitExistingStudentForm(
      input({ studentId: a.id, termId: term.id, courseId: courses.science.id, considerMe: true, scholarshipAnswers: answers }),
      nextNow(),
    );
    const again = await submitExistingStudentForm(
      input({ studentId: b.id, termId: term.id, courseId: courses.bible.id, considerMe: true, scholarshipAnswers: answers }),
      nextNow(),
    );
    expect(next.ok && (await loadRegistration(next.value.registrationId)).choice).toBe("CONTINUE_AFTER_FAIL");
    expect(again.ok && (await loadRegistration(again.value.registrationId)).choice).toBe("RETAKE");
  });

  it("records RETAKE for an earlier fail never passed", async () => {
    const term = await createTermWith([courses.bible.id, courses.apologetics.id], { open: true });
    const s = await createStudent();
    await addHistory(s.id, courses.bible.id, "FAILED", "2025-01-01");
    await addHistory(s.id, courses.science.id, "PASSED", "2026-01-01");
    const r = await submitExistingStudentForm(
      input({ studentId: s.id, termId: term.id, courseId: courses.bible.id, considerMe: true, scholarshipAnswers: answers }),
      nextNow(),
    );
    expect(r.ok && (await loadRegistration(r.value.registrationId)).choice).toBe("RETAKE");
  });
});

describe("submitExistingStudentForm: payment paths", () => {
  it("consider me without receipt: AWAITING_SCHOLARSHIP + application for the chosen course", async () => {
    const { student, term } = await passedBible();
    const r = await submitExistingStudentForm(
      input({ studentId: student.id, termId: term.id, courseId: courses.science.id, considerMe: true, scholarshipAnswers: answers }),
      nextNow(),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const reg = await loadRegistration(r.value.registrationId);
    expect(reg).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", wantsScholarship: true, claimsSponsorship: false });
    expect(reg.payments).toHaveLength(0);
    expect(reg.scholarshipApplications).toHaveLength(1);
    expect(reg.scholarshipApplications[0]).toMatchObject({ studentId: student.id, status: "PENDING", answers });
    expect(reg.scholarshipApplications[0].courses.map((c) => c.courseId)).toEqual([courses.science.id]);
  });

  it("consider me with receipt: PENDING_REVIEW + payment + application", async () => {
    const { student, term } = await passedBible();
    const r = await submitExistingStudentForm(
      input({
        studentId: student.id,
        termId: term.id,
        courseId: courses.science.id,
        considerMe: true,
        scholarshipAnswers: answers,
        ...(await receipt()),
      }),
      nextNow(),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const reg = await loadRegistration(r.value.registrationId);
    expect(reg.paymentStatus).toBe("PENDING_REVIEW");
    expect(reg.payments).toHaveLength(1);
    expect(reg.scholarshipApplications).toHaveLength(1);
  });

  it("'I already have a scholarship' without receipt: AWAITING_SCHOLARSHIP + unresolved flag", async () => {
    const { student, term } = await passedBible();
    const r = await submitExistingStudentForm(
      input({ studentId: student.id, termId: term.id, courseId: courses.science.id, hasScholarship: true }),
      nextNow(),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const reg = await loadRegistration(r.value.registrationId);
    expect(reg).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", wantsScholarship: false, claimsSponsorship: true });
    expect(reg.payments).toHaveLength(0);
    expect(reg.scholarshipApplications).toHaveLength(0);
    expect(reg.flags.map((f) => [f.type, f.resolved])).toEqual([["SPONSORSHIP_CLAIM_MISMATCH", false]]);
  });

  it("'I already have a scholarship' with receipt: PENDING_REVIEW + payment + flag", async () => {
    const { student, term } = await passedBible();
    const r = await submitExistingStudentForm(
      input({ studentId: student.id, termId: term.id, courseId: courses.science.id, hasScholarship: true, ...(await receipt()) }),
      nextNow(),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const reg = await loadRegistration(r.value.registrationId);
    expect(reg).toMatchObject({ paymentStatus: "PENDING_REVIEW", claimsSponsorship: true });
    expect(reg.payments).toHaveLength(1);
    expect(reg.flags).toHaveLength(1);
  });

  it("rejects both ticks together, and pay-only without a receipt", async () => {
    const { student, term } = await passedBible();
    const both = await submitExistingStudentForm(
      input({ studentId: student.id, termId: term.id, courseId: courses.science.id, considerMe: true, hasScholarship: true, scholarshipAnswers: answers }),
      nextNow(),
    );
    expect(both).toMatchObject({ ok: false, code: "VALIDATION", error: "BOTH_TICKED" });
    const none = await submitExistingStudentForm(
      input({ studentId: student.id, termId: term.id, courseId: courses.science.id }),
      nextNow(),
    );
    expect(none).toMatchObject({ ok: false, code: "VALIDATION", error: "RECEIPT_REQUIRED" });
    expect(await db.registration.count({ where: { termId: term.id } })).toBe(0);
  });
});

describe("submitExistingStudentForm: server re-checks", () => {
  it("rejects an unknown student", async () => {
    const term = await createTermWith([courses.bible.id], { open: true });
    const r = await submitExistingStudentForm(
      input({ studentId: "nope", termId: term.id, courseId: courses.bible.id, considerMe: true, scholarshipAnswers: answers }),
      nextNow(),
    );
    expect(r).toMatchObject({ ok: false, code: "MISSING" });
  });

  it("rejects a closed term and a course that isn't one of the cards", async () => {
    const { student, term } = await passedBible();
    const closed = await createTermWith([courses.science.id]);
    const r1 = await submitExistingStudentForm(
      input({ studentId: student.id, termId: closed.id, courseId: courses.science.id, considerMe: true, scholarshipAnswers: answers }),
      nextNow(),
    );
    expect(r1).toMatchObject({ ok: false, code: "INELIGIBLE_TERM" });
    for (const courseId of [courses.bible.id, courses.apologetics.id]) {
      const r = await submitExistingStudentForm(
        input({ studentId: student.id, termId: term.id, courseId, considerMe: true, scholarshipAnswers: answers }),
        nextNow(),
      );
      expect(r, courseId).toMatchObject({ ok: false, code: "INELIGIBLE_COURSE" });
    }
  });

  it("rejects incomplete scholarship answers, bad feedback and an unknown bank", async () => {
    const { student, term } = await passedBible();
    const base = { studentId: student.id, termId: term.id, courseId: courses.science.id };
    expect(
      await submitExistingStudentForm(input({ ...base, considerMe: true, scholarshipAnswers: { ...answers, other: "" } }), nextNow()),
    ).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(
      await submitExistingStudentForm(
        input({ ...base, considerMe: true, scholarshipAnswers: answers, feedback: { rating: "9", comment: "" } }),
        nextNow(),
      ),
    ).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(
      await submitExistingStudentForm(input({ ...base, bankAccountId: "nope", ...(await receipt()) }), nextNow()),
    ).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await db.registration.count({ where: { termId: term.id } })).toBe(0);
  });

  it("rejects a term the student is already registered in", async () => {
    const { student, term } = await passedBible();
    const first = await submitExistingStudentForm(
      input({ studentId: student.id, termId: term.id, courseId: courses.science.id, hasScholarship: true }),
      nextNow(),
    );
    expect(first.ok).toBe(true);
    const second = await submitExistingStudentForm(
      input({ studentId: student.id, termId: term.id, courseId: courses.science.id, hasScholarship: true }),
      nextNow(),
    );
    expect(second).toMatchObject({ ok: false, code: "ALREADY_REGISTERED" });
  });

  it("a concurrent double submit creates one registration", async () => {
    const { student, term } = await passedBible();
    const payload = input({ studentId: student.id, termId: term.id, courseId: courses.science.id, hasScholarship: true });
    const results = await Promise.all([submitExistingStudentForm(payload, nextNow()), submitExistingStudentForm(payload, nextNow())]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ ok: false, code: "ALREADY_REGISTERED" });
    expect(await db.registration.count({ where: { studentId: student.id, termId: term.id } })).toBe(1);
    expect(await db.staffFlag.count()).toBe(1);
  });

  it("a concurrent double submit with the same receipt creates one registration and one file", async () => {
    const { student, term } = await passedBible();
    const payload = input({ studentId: student.id, termId: term.id, courseId: courses.science.id, ...(await receipt()) });
    const results = await Promise.all([submitExistingStudentForm(payload, nextNow()), submitExistingStudentForm(payload, nextNow())]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ ok: false, code: "ALREADY_REGISTERED" });
    expect(await db.registration.count({ where: { studentId: student.id, termId: term.id } })).toBe(1);
    expect(await db.storedFile.count()).toBe(1);
  });
});
