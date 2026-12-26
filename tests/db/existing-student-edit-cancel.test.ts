import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { submitExistingStudentForm, type ExistingFormSubmitInput } from "@/lib/existing-student";
import {
  cancelExistingFormByToken,
  editExistingFormByToken,
  getExistingThankYouByToken,
  type ExistingEditInput,
} from "@/lib/existing-student-edit";
import { EXISTING_FORM_ACTOR_LABEL } from "@/lib/existing-student-rules";
import { assertLocalSupabase } from "@/lib/local-only";
import { ensurePrivateBucket } from "@/lib/storage";
import { listStudentChangeHistory } from "@/lib/students";
import { db, resetDatabase } from "./helpers";
import {
  NOW,
  addHistory,
  createCatalog,
  createStudent,
  createTermWith,
  objectExists,
  receipt,
  registerIn,
  type Courses,
} from "./existing-helpers";

/** Slice 6 ticket 05: thank-you, edit link, cancel for the Existing form. */

assertLocalSupabase(process.env);

const HOUR = 3600 * 1000;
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
const later = (hours: number) => new Date(at.getTime() + hours * HOUR);

beforeAll(async () => {
  await ensurePrivateBucket();
});

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
});

/** A student who passed Bible Study and two open terms; `submit` registers them. */
async function setup() {
  const student = await createStudent({
    firstName: `Mulu${randomUUID().slice(0, 6)}`,
    middleName: "T",
    lastName: "Ayele",
    email: "mulu@example.com",
    phone: "0911223344",
  });
  const previous = await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
  const termA = await createTermWith([courses.bible.id, courses.science.id], { open: true, fee: 1700 });
  const termB = await createTermWith([courses.science.id], { open: true, fee: 2000 });
  return { student, previous, termA, termB };
}

async function submit(over: Partial<ExistingFormSubmitInput> & Pick<ExistingFormSubmitInput, "studentId" | "termId" | "courseId">) {
  const result = await submitExistingStudentForm(
    { considerMe: false, hasScholarship: false, bankAccountId: null, scholarshipAnswers: null, feedback: null, ...over },
    nextNow(),
  );
  if (!result.ok) throw new Error(`submit failed: ${result.code} ${result.error}`);
  return result.value;
}

function edit(token: string, over: Partial<ExistingEditInput> & Pick<ExistingEditInput, "termId" | "courseId">, now = later(1)) {
  return editExistingFormByToken(token, { hasScholarship: false, ...over }, now);
}

async function loadRegistration(id: string) {
  return db.registration.findUniqueOrThrow({
    where: { id },
    include: {
      termCourse: true,
      payments: { include: { receiptFile: true } },
      scholarshipApplications: { include: { courses: true } },
      flags: { orderBy: { createdAt: "asc" } },
    },
  });
}

describe("getExistingThankYouByToken", () => {
  it("shows name, email, term, course, the status line and the edit choices", async () => {
    const { student, termA, termB } = await setup();
    const { editToken } = await submit({ studentId: student.id, termId: termA.id, courseId: courses.science.id, ...(await receipt()) });

    const view = await getExistingThankYouByToken(editToken, later(1));
    expect(view.status).toBe("editable");
    if (view.status !== "editable") return;
    expect(view.summary).toEqual({
      fullName: `${student.firstName} T Ayele`,
      email: "mulu@example.com",
      termLabel: termA.label,
      courseNameEn: "Science and Religion",
      courseNameAm: "ሳይንስ እና ሃይማኖት",
    });
    expect(view.statusLines).toEqual(["receipt"]);
    expect(view.edit).toMatchObject({
      termId: termA.id,
      courseId: courses.science.id,
      hasScholarship: false,
      hasApplication: false,
      hasReceipt: true,
    });
    // Both open terms (the current one included), each with its cards.
    expect(view.edit!.terms.map((t) => [t.id, t.cards.map((c) => c.courseId)])).toEqual(
      expect.arrayContaining([
        [termA.id, [courses.science.id]],
        [termB.id, [courses.science.id]],
      ]),
    );
    expect(view.edit!.terms).toHaveLength(2);
  });

  it("gives the status line for every path", async () => {
    const lines = async (over: Partial<ExistingFormSubmitInput>) => {
      const { student, termA } = await setup();
      const { editToken } = await submit({ studentId: student.id, termId: termA.id, courseId: courses.science.id, ...over });
      const view = await getExistingThankYouByToken(editToken, later(1));
      return view.status === "editable" ? view.statusLines : null;
    };
    expect(await lines({ considerMe: true, scholarshipAnswers: answers })).toEqual(["scholarship"]);
    expect(await lines({ considerMe: true, scholarshipAnswers: answers, ...(await receipt()) })).toEqual(["both"]);
    expect(await lines({ hasScholarship: true })).toEqual(["claim"]);
    expect(await lines({ hasScholarship: true, ...(await receipt()) })).toEqual(["receipt", "claim"]);
  });

  it("hides open terms the student is registered in elsewhere", async () => {
    const { student, termA, termB } = await setup();
    await registerIn(student.id, termB, courses.science.id);
    const { editToken } = await submit({ studentId: student.id, termId: termA.id, courseId: courses.science.id, hasScholarship: true });
    const view = await getExistingThankYouByToken(editToken, later(1));
    expect(view.status === "editable" && view.edit!.terms.map((t) => t.id)).toEqual([termA.id]);
  });

  it("is read-only after 48 hours, and once the term has closed", async () => {
    const { student, termA } = await setup();
    const { editToken } = await submit({ studentId: student.id, termId: termA.id, courseId: courses.science.id, hasScholarship: true });
    const expired = await getExistingThankYouByToken(editToken, later(49));
    expect(expired.status).toBe("readonly");
    expect(expired.status === "readonly" && expired.edit).toBeNull();
    expect(expired.status === "readonly" && expired.summary.termLabel).toBe(termA.label);

    await db.term.update({ where: { id: termA.id }, data: { closesAt: later(0.5) } });
    const closed = await getExistingThankYouByToken(editToken, later(1));
    expect(closed.status).toBe("readonly");
  });

  it("is read-only once the term is past its halfway day, with no edit and no cancel", async () => {
    const { student } = await setup();
    // 21 Oct – 15 Dec 2026 is 56 days: the last day is 18 Nov.
    const term = await createTermWith([courses.science.id], { open: true, startsOn: "2026-10-21" });
    const { editToken } = await submit({ studentId: student.id, termId: term.id, courseId: courses.science.id, hasScholarship: true });
    await db.registration.updateMany({ where: { editToken }, data: { editTokenExpiresAt: new Date("2026-11-20T00:00:00Z") } });
    const [lastMinute, midnight] = [new Date("2026-11-18T20:59:30Z"), new Date("2026-11-18T21:00:00Z")];

    expect((await getExistingThankYouByToken(editToken, lastMinute)).status).toBe("editable");
    expect((await getExistingThankYouByToken(editToken, midnight)).status).toBe("readonly");
    expect(await edit(editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: true }, midnight)).toMatchObject({ code: "EXPIRED" });
    expect(await cancelExistingFormByToken(editToken, midnight)).toMatchObject({ ok: false, code: "EXPIRED" });
  });

  it("is read-only once the receipt is approved", async () => {
    const { student, termA } = await setup();
    const { editToken, registrationId } = await submit({
      studentId: student.id,
      termId: termA.id,
      courseId: courses.science.id,
      ...(await receipt()),
    });
    await db.registration.update({ where: { id: registrationId }, data: { paymentStatus: "APPROVED" } });
    expect((await getExistingThankYouByToken(editToken, later(1))).status).toBe("readonly");
    expect(await edit(editToken, { termId: termA.id, courseId: courses.science.id, hasScholarship: true })).toMatchObject({
      ok: false,
      code: "EXPIRED",
    });
    expect(await cancelExistingFormByToken(editToken, later(1))).toMatchObject({ ok: false, code: "EXPIRED" });
  });

  it("is missing for an unknown token", async () => {
    expect((await getExistingThankYouByToken("nope", NOW)).status).toBe("missing");
  });
});

describe("editExistingFormByToken", () => {
  it("changes term: re-snapshots fee and amountExpected, keeps the receipt file", async () => {
    const { student, termA, termB } = await setup();
    const { editToken, registrationId } = await submit({
      studentId: student.id,
      termId: termA.id,
      courseId: courses.science.id,
      ...(await receipt()),
    });
    const before = await loadRegistration(registrationId);

    expect(await edit(editToken, { termId: termB.id, courseId: courses.science.id })).toEqual({ ok: true });
    const reg = await loadRegistration(registrationId);
    expect(reg).toMatchObject({ termId: termB.id, feeAmount: 2000, amountDue: 2000, choice: "NEXT_COURSE" });
    expect(reg.termCourse.id).toBe(termB.termCourses[0].id);
    expect(reg.payments[0].amountExpected).toBe(2000);
    expect(reg.payments[0].receiptFile.path).toBe(before.payments[0].receiptFile.path);
  });

  it("refuses a term the student is already registered in, or one not open", async () => {
    const { student, termA, termB } = await setup();
    const closed = await createTermWith([courses.science.id]);
    await registerIn(student.id, termB, courses.science.id);
    const { editToken } = await submit({ studentId: student.id, termId: termA.id, courseId: courses.science.id, hasScholarship: true });
    expect(await edit(editToken, { termId: termB.id, courseId: courses.science.id, hasScholarship: true })).toMatchObject({
      ok: false,
      code: "INELIGIBLE_TERM",
    });
    expect(await edit(editToken, { termId: closed.id, courseId: courses.science.id, hasScholarship: true })).toMatchObject({
      ok: false,
      code: "INELIGIBLE_TERM",
    });
  });

  it("changes course among the cards: choice recalculated, application moves, receipt stays", async () => {
    const student = await createStudent({ firstName: `Failed${randomUUID().slice(0, 6)}` });
    await addHistory(student.id, courses.bible.id, "FAILED", "2026-01-01");
    const term = await createTermWith([courses.bible.id, courses.science.id, courses.apologetics.id], { open: true });
    const { editToken, registrationId } = await submit({
      studentId: student.id,
      termId: term.id,
      courseId: courses.science.id,
      considerMe: true,
      scholarshipAnswers: answers,
      ...(await receipt()),
    });
    const before = await loadRegistration(registrationId);
    expect(before.choice).toBe("CONTINUE_AFTER_FAIL");

    expect(await edit(editToken, { termId: term.id, courseId: courses.bible.id })).toEqual({ ok: true });
    const reg = await loadRegistration(registrationId);
    expect(reg.choice).toBe("RETAKE");
    expect(reg.termCourse.courseId).toBe(courses.bible.id);
    expect(reg.scholarshipApplications[0].courses.map((c) => c.courseId)).toEqual([courses.bible.id]);
    expect(reg.scholarshipApplications[0].answers).toEqual(answers);
    expect(reg.payments[0].receiptFile.path).toBe(before.payments[0].receiptFile.path);

    // Not a card: apologetics is two courses ahead.
    expect(await edit(editToken, { termId: term.id, courseId: courses.apologetics.id })).toMatchObject({
      ok: false,
      code: "INELIGIBLE_COURSE",
    });
  });

  it("ticking raises the flag and keeps status by receipt; refused with an application", async () => {
    const { student, termA } = await setup();
    const { editToken, registrationId } = await submit({
      studentId: student.id,
      termId: termA.id,
      courseId: courses.science.id,
      ...(await receipt()),
    });
    expect(await edit(editToken, { termId: termA.id, courseId: courses.science.id, hasScholarship: true })).toEqual({ ok: true });
    const reg = await loadRegistration(registrationId);
    expect(reg).toMatchObject({ claimsSponsorship: true, wantsScholarship: false, paymentStatus: "PENDING_REVIEW" });
    expect(reg.flags.map((f) => [f.type, f.resolved])).toEqual([["SPONSORSHIP_CLAIM_MISMATCH", false]]);

    const other = await setup();
    const applied = await submit({
      studentId: other.student.id,
      termId: other.termA.id,
      courseId: courses.science.id,
      considerMe: true,
      scholarshipAnswers: answers,
    });
    expect(await edit(applied.editToken, { termId: other.termA.id, courseId: courses.science.id, hasScholarship: true })).toMatchObject({
      ok: false,
      code: "VALIDATION",
      error: "BOTH_TICKED",
    });
  });

  it("unticking without a receipt needs an upload; then the flag auto-resolves", async () => {
    const { student, termA } = await setup();
    const { editToken, registrationId } = await submit({
      studentId: student.id,
      termId: termA.id,
      courseId: courses.science.id,
      hasScholarship: true,
    });
    expect(await edit(editToken, { termId: termA.id, courseId: courses.science.id })).toMatchObject({
      ok: false,
      code: "VALIDATION",
      error: "RECEIPT_REQUIRED",
    });
    expect((await loadRegistration(registrationId)).claimsSponsorship).toBe(true);

    expect(await edit(editToken, { termId: termA.id, courseId: courses.science.id, ...(await receipt()) })).toEqual({ ok: true });
    const reg = await loadRegistration(registrationId);
    expect(reg).toMatchObject({ claimsSponsorship: false, paymentStatus: "PENDING_REVIEW" });
    expect(reg.payments).toHaveLength(1);
    expect(reg.payments[0]).toMatchObject({ amountExpected: 1700, status: "PENDING" });
    expect(await objectExists(reg.payments[0].receiptFile.path)).toBe(true);
    expect(reg.flags).toHaveLength(1);
    expect(reg.flags[0]).toMatchObject({ resolved: true, resolvedById: null });
    expect(reg.flags[0].resolvedAt).not.toBeNull();

    // Ticking again raises a new flag; the resolved one stays as history.
    expect(await edit(editToken, { termId: termA.id, courseId: courses.science.id, hasScholarship: true })).toEqual({ ok: true });
    expect((await loadRegistration(registrationId)).flags.map((f) => f.resolved)).toEqual([true, false]);
  });

  it("never replaces an uploaded receipt", async () => {
    const { student, termA } = await setup();
    const { editToken, registrationId } = await submit({
      studentId: student.id,
      termId: termA.id,
      courseId: courses.science.id,
      ...(await receipt()),
    });
    expect(await edit(editToken, { termId: termA.id, courseId: courses.science.id, ...(await receipt()) })).toMatchObject({
      ok: false,
      code: "VALIDATION",
      error: "RECEIPT_NOT_ALLOWED",
    });
    expect((await loadRegistration(registrationId)).payments).toHaveLength(1);
  });

  it("refuses edits after 48 hours and once the term has closed", async () => {
    const { student, termA } = await setup();
    const { editToken } = await submit({ studentId: student.id, termId: termA.id, courseId: courses.science.id, hasScholarship: true });
    expect(await edit(editToken, { termId: termA.id, courseId: courses.science.id }, later(49))).toMatchObject({
      ok: false,
      code: "EXPIRED",
    });
    await db.term.update({ where: { id: termA.id }, data: { closesAt: later(0.5) } });
    expect(await edit(editToken, { termId: termA.id, courseId: courses.science.id, hasScholarship: true })).toMatchObject({
      ok: false,
      code: "EXPIRED",
    });
  });

  it("writes one audit row per saved edit, as the Existing student form, in the change history", async () => {
    const { student, termA, termB } = await setup();
    const { editToken, registrationId } = await submit({
      studentId: student.id,
      termId: termA.id,
      courseId: courses.science.id,
      ...(await receipt()),
    });
    expect(await db.auditEntry.count()).toBe(0);
    // Nothing changed: nothing recorded.
    expect(await edit(editToken, { termId: termA.id, courseId: courses.science.id })).toEqual({ ok: true });
    expect(await db.auditEntry.count()).toBe(0);

    await edit(editToken, { termId: termB.id, courseId: courses.science.id });
    const rows = await db.auditEntry.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorLabel: EXISTING_FORM_ACTOR_LABEL,
      staffUserId: null,
      action: "registration.existingForm.edit",
      entityType: "Registration",
      entityId: registrationId,
    });
    expect(rows[0].before).toMatchObject({ studentId: student.id, termId: termA.id, feeAmount: 1700 });
    expect(rows[0].after).toMatchObject({ studentId: student.id, termId: termB.id, feeAmount: 2000 });

    const history = await listStudentChangeHistory(student.id);
    expect(history.entries.map((e) => [e.action, e.staffName])).toEqual([
      ["registration.existingForm.edit", "Existing student form"],
    ]);
    expect(history.entries[0].summary).toBe("Edited Existing-form registration");
  });
});

describe("cancelExistingFormByToken", () => {
  it("deletes the registration with feedback, payment, file, scholarship rows, flags and the Storage object", async () => {
    const { student, termA, previous } = await setup();
    const { editToken, registrationId } = await submit({
      studentId: student.id,
      termId: termA.id,
      courseId: courses.science.id,
      considerMe: true,
      scholarshipAnswers: answers,
      feedback: { rating: 5, comment: "Great" },
      ...(await receipt()),
    });
    const reg = await loadRegistration(registrationId);
    const path = reg.payments[0].receiptFile.path;
    // A flag on the registration (e.g. raised earlier) goes too.
    await db.staffFlag.create({ data: { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId } });

    expect(await cancelExistingFormByToken(editToken, later(1))).toEqual({ ok: true });

    expect(await db.registration.findUnique({ where: { id: registrationId } })).toBeNull();
    expect(await db.paymentSubmission.count({ where: { registrationId } })).toBe(0);
    expect(await db.storedFile.count({ where: { id: reg.payments[0].receiptFileId } })).toBe(0);
    expect(await db.scholarshipApplication.count({ where: { registrationId } })).toBe(0);
    expect(await db.scholarshipApplicationCourse.count()).toBe(0);
    expect(await db.staffFlag.count({ where: { registrationId } })).toBe(0);
    expect(await objectExists(path)).toBe(false);

    // Never the student, nor their earlier history.
    expect(await db.student.findUnique({ where: { id: student.id } })).not.toBeNull();
    expect(await db.registration.findUnique({ where: { id: previous.id } })).not.toBeNull();

    // The token stops working.
    expect((await getExistingThankYouByToken(editToken, later(1))).status).toBe("missing");
    expect(await cancelExistingFormByToken(editToken, later(1))).toMatchObject({ ok: false, code: "MISSING" });
    expect(await edit(editToken, { termId: termA.id, courseId: courses.science.id })).toMatchObject({
      ok: false,
      code: "EXPIRED",
    });
  });

  it("is audited as the Existing student form and stays in the student's change history", async () => {
    const { student, termA, termB } = await setup();
    const { editToken, registrationId } = await submit({ studentId: student.id, termId: termA.id, courseId: courses.science.id, hasScholarship: true });
    await edit(editToken, { termId: termB.id, courseId: courses.science.id, hasScholarship: true });
    await cancelExistingFormByToken(editToken, later(2));

    const rows = await db.auditEntry.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => [r.action, r.actorLabel, r.entityId])).toEqual([
      ["registration.existingForm.edit", EXISTING_FORM_ACTOR_LABEL, registrationId],
      ["registration.existingForm.cancel", EXISTING_FORM_ACTOR_LABEL, registrationId],
    ]);
    const history = await listStudentChangeHistory(student.id);
    expect(history.entries.map((e) => e.action).sort()).toEqual([
      "registration.existingForm.cancel",
      "registration.existingForm.edit",
    ]);
    expect(history.entries.find((e) => e.action.endsWith("cancel"))?.summary).toBe("Cancelled Existing-form registration");
  });

  it("is refused after 48 hours and once the term has closed", async () => {
    const { student, termA } = await setup();
    const { editToken, registrationId } = await submit({ studentId: student.id, termId: termA.id, courseId: courses.science.id, hasScholarship: true });
    expect(await cancelExistingFormByToken(editToken, later(49))).toMatchObject({ ok: false, code: "EXPIRED" });
    await db.term.update({ where: { id: termA.id }, data: { closesAt: later(0.5) } });
    expect(await cancelExistingFormByToken(editToken, later(1))).toMatchObject({ ok: false, code: "EXPIRED" });
    expect(await db.registration.findUnique({ where: { id: registrationId } })).not.toBeNull();
  });
});
