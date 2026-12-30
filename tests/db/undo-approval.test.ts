import type { Prisma, StudentStatus } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { STUDENT_STATUS_OPTIONS } from "@/lib/student-directory-rules";
import { cancelExistingFormByToken, editExistingFormByToken, getExistingThankYouByToken } from "@/lib/existing-student-edit";
import { markEnrolled } from "@/lib/enrollment";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken, getThankYouByToken } from "@/lib/new-student";
import { getPaymentPage } from "@/lib/payment-page";
import { approveReceipt, backToReview, declineReceipt, getReceipt, listReceiptsToReview, listReviewedReceipts } from "@/lib/payments";
import { cancelRegistration } from "@/lib/registration-cancel";
import { ensurePrivateBucket } from "@/lib/storage";
import { receiptMessage, recordStudentMessage } from "@/lib/student-messages";
import { getStudentPage, listStudentChangeHistory, setRegistrationResult, setStudentStatus } from "@/lib/students";
import { undoApproval, undoOffer, type UndoInput } from "@/lib/undo-approval";
import { createCatalog, createTermWith, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import {
  FORMS,
  UNREADABLE,
  declined,
  existingForm,
  forms,
  load,
  meanwhile,
  nextNow,
  sendReceipt,
  storedReceipts,
  type Made,
  type Term,
  type Ticks,
} from "./registered-helpers";

/** Slice 7 ticket 06: an Admin undoes an approval made by mistake. */

assertLocalSupabase(process.env);

const ROUNDS = 6;
const HOUR = 60 * 60 * 1000;
const SITE = "https://college.example";
const REASON = "Zebra-Quilt: the slip belongs to another student.";
const UNDO_ONLY = "Only Admins and Super Admins can undo an approval.";
const CANCELLED = "This registration was cancelled.";
const NOT_ANY_MORE = "This approval can't be undone any more. Nothing was changed.";

let courses: Courses;
let term: Term;
let nextTerm: Term;
const place = () => ({ term, courses });

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  const every = [courses.bible.id, courses.science.id, courses.apologetics.id];
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-undo)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 2 (test-undo)", startsOn: "2027-03-01" });
});

const statusOf = async (studentId: string) => (await db.student.findUniqueOrThrow({ where: { id: studentId } })).status;
const setSilently = (studentId: string, status: StudentStatus) => db.student.update({ where: { id: studentId }, data: { status } });
const entries = (action: string, registrationId: string) =>
  db.auditEntry.findMany({ where: { action, entityId: registrationId }, orderBy: { createdAt: "asc" } });
const undoEntries = (registrationId: string) => entries("registration.undoApproval", registrationId);

/** Approves the last receipt of a registration. */
async function approve(made: Made, { by, now = nextNow() }: { by?: string; now?: Date } = {}) {
  const registration = (await load(made.registrationId))!;
  const receiptId = registration.payments.at(-1)!.id;
  const result = await approveReceipt(by ?? (await createStaff("ASSISTANT")).id, receiptId, registration.amountDue, now);
  if (!result.ok) throw new Error(result.error);
  return { ...made, receiptId };
}

/** A student with this status, registered with a receipt that an Assistant approved. */
async function approved(status: StudentStatus = "PROSPECTIVE", form: (typeof FORMS)[number] = "existing", ticks: Ticks = {}) {
  const made = await forms[form](place(), ticks);
  await setSilently(made.studentId, status);
  return approve(made);
}

/** The next course of a student who has one already, its receipt still waiting. */
const another = (student: { studentId: string }) => existingForm({ term: nextTerm, courses }, {}, student.studentId, courses.apologetics.id);

/** What the popup would send, as things are now. */
async function seenBy(actorId: string, receiptId: string): Promise<UndoInput["seen"]> {
  const offer = await undoOffer(actorId, receiptId);
  if (!offer) throw new Error("no undo offered");
  return { approvedAt: offer.approvedAt, from: offer.status.from, to: offer.status.to };
}

/** As the popup sends it: read now unless given. */
async function undo(actorId: string, receiptId: string, { reason = REASON, seen }: Partial<UndoInput> = {}) {
  return undoApproval(actorId, receiptId, { reason, seen: seen ?? (await seenBy(actorId, receiptId)) });
}

/** The registration waits for review exactly while one receipt does, and every file is still there. */
async function expectConsistent({ registrationId, basic }: Made) {
  const registration = (await load(registrationId))!;
  const waiting = registration.payments.filter((payment) => payment.status === "PENDING");
  expect(waiting.length).toBeLessThanOrEqual(1);
  expect(registration.paymentStatus === "PENDING_REVIEW").toBe(waiting.length === 1);
  expect(await storedReceipts(basic.firstName)).toEqual(registration.payments.map((payment) => payment.receiptFile.path).sort());
  return registration;
}

describe("undoApproval", () => {
  it.each(["ADMIN", "SUPER_ADMIN"] as const)("%s: the receipt waits again in its old place, the student is as before, and History keeps both", async (role) => {
    const older = await existingForm(place());
    const assistant = await createStaff("ASSISTANT");
    const made = await existingForm(place());
    await setSilently(made.studentId, "DEFERRED");
    const newer = await existingForm(place());
    const reviewedAt = nextNow();
    const { receiptId, registrationId, studentId } = await approve(made, { by: assistant.id, now: reviewedAt });
    expect(await statusOf(studentId)).toBe("ACTIVE");

    const admin = await db.staffUser.create({ data: { email: `${role}@undo.local`.toLowerCase(), name: "Hanna Undo", role } });
    expect(await undoOffer(admin.id, receiptId)).toEqual({
      approvedAt: reviewedAt.toISOString(),
      status: { from: "ACTIVE", to: "DEFERRED", why: null },
    });
    expect(await undo(admin.id, receiptId, { reason: `  ${REASON}\n` })).toEqual({ ok: true, value: { studentId } });

    const registration = await expectConsistent(made);
    expect(registration).toMatchObject({
      paymentStatus: "PENDING_REVIEW",
      amountDue: 1700,
      payments: [
        {
          id: receiptId,
          status: "PENDING",
          reviewedById: null,
          reviewedAt: null,
          reviewReason: null,
          reviewMessage: null,
          statusBeforeApproval: null,
          amountExpected: 1700,
        },
      ],
    });
    expect(await statusOf(studentId)).toBe("DEFERRED");
    const waiting = [older, made, newer].map(async ({ registrationId: id }) => (await load(id))!.payments[0].id);
    expect((await listReceiptsToReview()).map((row) => row.id)).toEqual(await Promise.all(waiting));
    expect((await listReviewedReceipts(1)).rows).toEqual([]);
    expect((await getStudentPage(studentId))!.history.find((row) => row.id === registrationId)).toMatchObject({ paymentState: "TO_REVIEW" });

    const history = await undoEntries(registrationId);
    expect(history).toMatchObject([
      {
        staffUserId: admin.id,
        entityType: "Registration",
        before: {
          studentId,
          paymentId: receiptId,
          receiptStatus: "APPROVED",
          paymentStatus: "APPROVED",
          studentStatus: "ACTIVE",
          reviewedById: assistant.id,
          reviewedAt: reviewedAt.toISOString(),
          statusBeforeApproval: "DEFERRED",
        },
        after: { studentId, paymentId: receiptId, receiptStatus: "PENDING", paymentStatus: "PENDING_REVIEW", studentStatus: "DEFERRED", reason: REASON },
      },
    ]);
    // The approval keeps its name: "Also delete this student" looks for it.
    expect(await entries("registration.approveReceipt", registrationId)).toHaveLength(1);
    expect((await listStudentChangeHistory(studentId)).entries).toMatchObject([
      { summary: "Undid the approval of a receipt", detail: `Reason: ${REASON}`, staffName: "Hanna Undo" },
      { summary: "Approved a receipt", detail: null, staffName: assistant.name },
    ]);
  });

  it("without a reason, or with one that is too long, nothing happens", async () => {
    const admin = await createStaff("ADMIN");
    const { receiptId, registrationId, studentId } = await approved();
    for (const [reason, error] of [
      ["", "Write the reason."],
      [" \n ", "Write the reason."],
      ["x".repeat(501), "Keep the reason under 500 characters."],
    ]) {
      expect(await undo(admin.id, receiptId, { reason })).toEqual({ ok: false, error });
    }
    expect(await load(registrationId)).toMatchObject({ paymentStatus: "APPROVED", payments: [{ status: "APPROVED", statusBeforeApproval: "PROSPECTIVE" }] });
    expect(await statusOf(studentId)).toBe("ACTIVE");
    expect(await undoEntries(registrationId)).toHaveLength(0);
  });

  it("isn't offered to, and is refused for, an Assistant, a Teacher, a deactivated Admin and an unknown account", async () => {
    const { receiptId, registrationId, studentId } = await approved();
    const seen = await seenBy((await createStaff("ADMIN")).id, receiptId);
    const gone = await createStaff("ADMIN");
    await db.staffUser.update({ where: { id: gone.id }, data: { active: false } });
    for (const actorId of [(await createStaff("ASSISTANT")).id, (await createStaff("TEACHER")).id, gone.id, "nobody"]) {
      expect(await undoOffer(actorId, receiptId)).toBeNull();
      expect(await undoApproval(actorId, receiptId, { reason: REASON, seen })).toEqual({ ok: false, error: UNDO_ONLY });
    }
    expect(await load(registrationId)).toMatchObject({ paymentStatus: "APPROVED", payments: [{ status: "APPROVED" }] });
    expect(await statusOf(studentId)).toBe("ACTIVE");
  });

  it("the amount expected follows what the student owes by now, and the next review is about that", async () => {
    const admin = await createStaff("ADMIN");
    const made = await approved();
    await db.registration.update({ where: { id: made.registrationId }, data: { feeAmount: 2000, amountDue: 2000 } });
    expect((await undo(admin.id, made.receiptId)).ok).toBe(true);
    expect(await expectConsistent(made)).toMatchObject({ amountDue: 2000, payments: [{ amountExpected: 2000 }] });
    expect((await approveReceipt(admin.id, made.receiptId, 1700)).ok).toBe(false);
    expect((await approveReceipt(admin.id, made.receiptId, 2000)).ok).toBe(true);
  });

  it("then it is reviewed like any other: declined with the payment link, or approved with a status of its own to go back to", async () => {
    const admin = await createStaff("ADMIN");
    const [bad, good] = [await approved(), await approved()];
    await undo(admin.id, bad.receiptId);
    expect((await declineReceipt(admin.id, bad.receiptId, 1700, UNREADABLE)).ok).toBe(true);
    expect(await load(bad.registrationId)).toMatchObject({ paymentStatus: "DECLINED", paymentToken: expect.any(String) });
    expect(await statusOf(bad.studentId)).toBe("PROSPECTIVE");
    expect(await undoOffer(admin.id, bad.receiptId)).toBeNull();

    await undo(admin.id, good.receiptId);
    const teacher = await createStaff("TEACHER");
    await setStudentStatus(teacher.id, good.studentId, "WITHDRAWAL_SUBMITTED");
    await approve(good, { by: admin.id });
    expect((await load(good.registrationId))!.payments[0]).toMatchObject({ status: "APPROVED", statusBeforeApproval: "WITHDRAWAL_SUBMITTED" });
    expect((await undo(admin.id, good.receiptId)).ok).toBe(true);
    expect(await statusOf(good.studentId)).toBe("WITHDRAWAL_SUBMITTED");
    expect(await undoEntries(good.registrationId)).toHaveLength(2);
  });

  it("the course has a pass or fail by now: the payment is undone, the result stays", async () => {
    const admin = await createStaff("ADMIN");
    const made = await approved();
    expect((await setRegistrationResult(admin.id, made.registrationId, "PASSED")).ok).toBe(true);
    expect((await undo(admin.id, made.receiptId)).ok).toBe(true);
    expect(await expectConsistent(made)).toMatchObject({ paymentStatus: "PENDING_REVIEW", result: "PASSED" });
    expect((await listReceiptsToReview()).map((row) => row.id)).toEqual([made.receiptId]);
  });

  it("the mark “enrolled on HSU” stays", async () => {
    const admin = await createStaff("ADMIN");
    const made = await approved();
    expect((await markEnrolled(admin.id, [{ registrationId: made.registrationId, termCourseId: made.termCourseId, name: "x" }], nextNow())).ok).toBe(true);
    expect((await undo(admin.id, made.receiptId)).ok).toBe(true);
    expect(await load(made.registrationId)).toMatchObject({ enrolledOnHsuAt: expect.any(Date), enrolledOnHsuById: admin.id });
  });
});

describe("the student's status", () => {
  let admin: { id: string };
  let teacher: { id: string };

  beforeEach(async () => {
    [admin, teacher] = [await createStaff("ADMIN"), await createStaff("TEACHER")];
  });

  const plan = async (receiptId: string) => (await undoOffer(admin.id, receiptId))!.status;
  /** The popup says it, and it is what happens. */
  async function expectAfterUndo({ receiptId, studentId }: { receiptId: string; studentId: string }, from: StudentStatus, to: StudentStatus, why: string | null) {
    expect(await plan(receiptId)).toEqual({ from, to, why });
    expect(await undo(admin.id, receiptId)).toEqual({ ok: true, value: { studentId } });
    expect(await statusOf(studentId)).toBe(to);
  }

  it.each(STUDENT_STATUS_OPTIONS.map(({ value }) => value))("was %s before the approval, and is so again", async (before) => {
    const made = await approved(before);
    const set = before === "GRADUATED" ? "GRADUATED" : "ACTIVE";
    await expectAfterUndo(made, set, before, before === set ? "SAME" : null);
  });

  it("staff changed it since: it stays as they set it", async () => {
    const made = await approved();
    await setStudentStatus(teacher.id, made.studentId, "NOT_ACTIVE");
    await expectAfterUndo(made, "NOT_ACTIVE", "NOT_ACTIVE", "SET_SINCE");
    expect(await undoEntries(made.registrationId)).toMatchObject([{ before: { studentStatus: "NOT_ACTIVE" }, after: { studentStatus: "NOT_ACTIVE" } }]);
  });

  it("Active, Not active, Active again: somebody decided that they are Active, so they stay it", async () => {
    const made = await approved();
    await setStudentStatus(teacher.id, made.studentId, "NOT_ACTIVE");
    await setStudentStatus(teacher.id, made.studentId, "ACTIVE");
    await expectAfterUndo(made, "ACTIVE", "ACTIVE", "SET_SINCE");
  });

  it("changed without a line in the history (an import): it stays too", async () => {
    const made = await approved();
    await setSilently(made.studentId, "GRADUATED");
    await expectAfterUndo(made, "GRADUATED", "GRADUATED", "SET_SINCE");
  });

  it("a change from before the approval doesn't count, nor one of another student", async () => {
    const made = await existingForm(place());
    await setStudentStatus(teacher.id, made.studentId, "NOT_ACTIVE");
    await setStudentStatus(teacher.id, made.studentId, "DEFERRED");
    const { receiptId } = await approve(made);
    const somebodyElse = await approved();
    await setStudentStatus(teacher.id, somebodyElse.studentId, "NOT_ACTIVE");
    await expectAfterUndo({ ...made, receiptId }, "ACTIVE", "DEFERRED", null);
  });

  it("approved a second time: only what happened since that counts", async () => {
    const made = await approved();
    await undo(admin.id, made.receiptId);
    await setStudentStatus(teacher.id, made.studentId, "DEFERRED");
    await approve(made);
    await expectAfterUndo(made, "ACTIVE", "DEFERRED", null);
  });

  it("another course was paid since: that keeps them Active", async () => {
    const first = await approved();
    const second = await approve(await another(first));
    await expectAfterUndo(first, "ACTIVE", "ACTIVE", "PAID_SINCE");
    // The other one is untouched.
    expect(await load(second.registrationId)).toMatchObject({ paymentStatus: "APPROVED", payments: [{ status: "APPROVED", statusBeforeApproval: "ACTIVE" }] });
    // Undone as well, the oldest first: Active is what they were before it, so staff set the status by hand.
    await expectAfterUndo(second, "ACTIVE", "ACTIVE", "SAME");
  });

  it("another course was paid since, but that was undone too: nothing keeps them Active", async () => {
    const first = await approved();
    const second = await approve(await another(first));
    await expectAfterUndo(second, "ACTIVE", "ACTIVE", "SAME");
    await expectAfterUndo(first, "ACTIVE", "PROSPECTIVE", null);
  });

  it("another course still waits for review: it doesn't keep them Active", async () => {
    const first = await approved();
    await another(first);
    await expectAfterUndo(first, "ACTIVE", "PROSPECTIVE", null);
  });

  it("another course was paid before: undoing this one leaves them as that left them", async () => {
    const first = await approved();
    const second = await approve(await another(first));
    await expectAfterUndo(second, "ACTIVE", "ACTIVE", "SAME");
    expect(await load(first.registrationId)).toMatchObject({ paymentStatus: "APPROVED" });
  });

  it("the status from before was never stored: it stays, and the popup knows", async () => {
    const made = await approved();
    await db.paymentSubmission.update({ where: { id: made.receiptId }, data: { statusBeforeApproval: null } });
    await expectAfterUndo(made, "ACTIVE", "ACTIVE", "UNKNOWN");
  });

  it("the history has no line about the approval: nobody can say what happened since, so it stays", async () => {
    const made = await existingForm(place());
    const [payment] = (await load(made.registrationId))!.payments;
    await db.paymentSubmission.update({ where: { id: payment.id }, data: { status: "APPROVED", reviewedAt: nextNow(), statusBeforeApproval: "PROSPECTIVE" } });
    await db.registration.update({ where: { id: made.registrationId }, data: { paymentStatus: "APPROVED" } });
    await setSilently(made.studentId, "ACTIVE");
    await expectAfterUndo({ receiptId: payment.id, studentId: made.studentId }, "ACTIVE", "ACTIVE", "UNKNOWN");
  });

  describe("changed between opening the popup and pressing the button: nothing is undone, and it says how it is now", () => {
    const refusedWith = (sentence: string) => ({
      ok: false,
      error: `This changed since you opened it. ${sentence} Nothing was undone. Check it again.`,
    });
    const expectStillApproved = async (made: { registrationId: string }) => {
      expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "APPROVED", payments: [{ status: "APPROVED", statusBeforeApproval: "PROSPECTIVE" }] });
      expect(await undoEntries(made.registrationId)).toHaveLength(0);
    };

    it("by a Teacher, also when it ends on the same status", async () => {
      const made = await approved();
      const seen = await seenBy(admin.id, made.receiptId);
      await setStudentStatus(teacher.id, made.studentId, "NOT_ACTIVE");
      expect(await undo(admin.id, made.receiptId, { seen })).toEqual(
        refusedWith("The student's status stays Not active, because someone changed it after the approval."),
      );
      await setStudentStatus(teacher.id, made.studentId, "ACTIVE");
      expect(await undo(admin.id, made.receiptId, { seen })).toEqual(
        refusedWith("The student's status stays Active, because someone changed it after the approval."),
      );
      expect(await statusOf(made.studentId)).toBe("ACTIVE");
      await expectStillApproved(made);
      // Read again, it goes ahead.
      expect((await undo(admin.id, made.receiptId)).ok).toBe(true);
      expect(await statusOf(made.studentId)).toBe("ACTIVE");
    });

    it("by another approval, and by undoing that one", async () => {
      const first = await approved();
      const seen = await seenBy(admin.id, first.receiptId);
      const second = await approve(await another(first));
      expect(await undo(admin.id, first.receiptId, { seen })).toEqual(
        refusedWith("The student's status stays Active, because another payment of theirs was approved after this one."),
      );
      const staying = await seenBy(admin.id, first.receiptId);
      expect((await undo(admin.id, second.receiptId)).ok).toBe(true);
      expect(await undo(admin.id, first.receiptId, { seen: staying })).toEqual(refusedWith("The student's status goes back from Active to Prospective."));
      await expectStillApproved(first);
    });
  });
});

describe("what can't be undone", () => {
  it("a receipt that isn't approved, one that doesn't exist, and a cancelled registration", async () => {
    const admin = await createStaff("ADMIN");
    const seen: UndoInput["seen"] = { approvedAt: null, from: "ACTIVE", to: "PROSPECTIVE" };
    const waiting = await existingForm(place());
    const [payment] = (await load(waiting.registrationId))!.payments;
    const isDeclined = await declined(place());
    for (const receiptId of [payment.id, (await load(isDeclined.registrationId))!.payments[0].id]) {
      expect(await undoOffer(admin.id, receiptId)).toBeNull();
      expect(await undo(admin.id, receiptId, { seen })).toEqual({ ok: false, error: NOT_ANY_MORE });
    }
    expect(await undoOffer(admin.id, "nothing")).toBeNull();
    expect(await undo(admin.id, "nothing", { seen })).toEqual({ ok: false, error: CANCELLED });
    expect(await db.auditEntry.count({ where: { action: "registration.undoApproval" } })).toBe(0);
  });

  it("undone by a colleague and cancelled by the student since", async () => {
    const [admin, other] = [await createStaff("ADMIN"), await createStaff("ADMIN")];
    const made = await approved();
    const seen = await seenBy(admin.id, made.receiptId);
    await undo(other.id, made.receiptId);
    expect((await cancelExistingFormByToken(made.editToken, nextNow())).ok).toBe(true);
    expect(await undo(admin.id, made.receiptId, { seen })).toEqual({ ok: false, error: CANCELLED });
  });

  it("a newer receipt waits: there are never two that wait", async () => {
    const admin = await createStaff("ADMIN");
    const made = await approved();
    const seen = await seenBy(admin.id, made.receiptId);
    // No page takes one after an approval; this writes it straight to the database.
    const [{ receiptFile }] = (await load(made.registrationId))!.payments;
    const file = await db.storedFile.create({
      data: { kind: "PAYMENT_RECEIPT", bucket: receiptFile.bucket, path: "HSU/test/newer.jpg", fileName: "n.jpg", originalName: "n.jpg", mimeType: "image/jpeg", sizeBytes: 1, studentId: made.studentId },
    });
    await db.paymentSubmission.create({ data: { registrationId: made.registrationId, receiptFileId: file.id, amountExpected: 1700 } });
    expect(await undoOffer(admin.id, made.receiptId)).toBeNull();
    expect(await undo(admin.id, made.receiptId, { seen })).toEqual({ ok: false, error: "The student already sent a new receipt. Nothing was changed." });
    expect((await load(made.registrationId))!.payments.map(({ status }) => status)).toEqual(["APPROVED", "PENDING"]);
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
  });

  it("a scholarship covers the course by now (Slice 8)", async () => {
    const admin = await createStaff("ADMIN");
    const made = await approved();
    const seen = await seenBy(admin.id, made.receiptId);
    await db.registration.update({ where: { id: made.registrationId }, data: { paymentStatus: "COVERED_BY_SCHOLARSHIP" } });
    expect(await undoOffer(admin.id, made.receiptId)).toBeNull();
    expect(await undo(admin.id, made.receiptId, { seen })).toEqual({ ok: false, error: "A scholarship covers this course now. Nothing was changed." });
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "COVERED_BY_SCHOLARSHIP", payments: [{ status: "APPROVED" }] });
  });

  it("an approval that was undone still counts as approved: the student can't be deleted as a fake entry", async () => {
    const admin = await createStaff("ADMIN");
    const made = await approved("PROSPECTIVE", "new");
    await undo(admin.id, made.receiptId);
    await declineReceipt(admin.id, made.receiptId, 1700, UNREADABLE);
    const seen = { termCourseId: made.termCourseId, enrolled: false, declinedReceipts: 1, moneyReceipts: 0, hasApplication: false, covered: false };
    expect(await cancelRegistration(admin.id, made.registrationId, { reason: "Test entry.", deleteStudent: true, seen })).toMatchObject({
      ok: false,
      error: expect.stringContaining("This student can't be deleted"),
    });
    expect(await cancelRegistration(admin.id, made.registrationId, { reason: "Test entry.", deleteStudent: false, seen })).toMatchObject({ ok: true });
  });
});

describe("the message to the student", () => {
  it("message 1 is no longer offered; “told” from before the undo doesn't count for a new approval, and nothing warns", async () => {
    const admin = await createStaff("ADMIN");
    const made = await approved();
    const about = (await receiptMessage(admin.id, made.receiptId, SITE))!.about;
    expect(about.kind).toBe("paymentApproved");
    await recordStudentMessage(admin.id, about, nextNow());
    expect((await listReviewedReceipts(1)).rows[0].told).toMatch(/^Message: /);

    await undo(admin.id, made.receiptId);
    expect(await receiptMessage(admin.id, made.receiptId, SITE)).toBeNull();
    expect(await getReceipt(made.receiptId)).toMatchObject({ status: "PENDING", reviewedBy: null, reviewedAt: null, toldDeclined: null, canGoBack: false });

    await approve(made);
    expect((await receiptMessage(admin.id, made.receiptId, SITE))!.told).toBeNull();
    expect((await listReviewedReceipts(1)).rows[0].told).toBe("Not told yet");
  });

  it("told of a decline first, then that it was approved: after the undo the page doesn't bring the decline up again", async () => {
    const admin = await createStaff("ADMIN");
    const made = await declined(place());
    const receiptId = (await load(made.registrationId))!.payments[0].id;
    await recordStudentMessage(admin.id, { registrationId: made.registrationId, receiptId, kind: "paymentDeclined" }, nextNow());
    await backToReview(admin.id, receiptId);
    // Approved, but nobody told them: what they know is still the decline.
    await approve(made);
    await undo(admin.id, receiptId);
    expect((await getReceipt(receiptId))!.toldDeclined).toMatchObject({ by: admin.name });
    await approve(made);
    await recordStudentMessage(admin.id, { registrationId: made.registrationId, receiptId, kind: "paymentApproved" }, nextNow());
    await undo(admin.id, receiptId);
    expect((await getReceipt(receiptId))!.toldDeclined).toBeNull();
  });
});

const cancels = { new: cancelNewFormByToken, existing: cancelExistingFormByToken };
/** The student moves to another term with their edit link. */
const edit = async (form: (typeof FORMS)[number], made: Made, termId: string) =>
  form === "new"
    ? editNewFormByToken(made.editToken, { ...made.basic, termId }, nextNow())
    : editExistingFormByToken(made.editToken, { termId, courseId: courses.science.id, hasScholarship: false }, nextNow());

describe("the student after an undo", () => {
  const view = { new: getThankYouByToken, existing: getExistingThankYouByToken };

  it.each(FORMS)("%s form: “pending review” again on every page, never the reason or who", async (form) => {
    const admin = await createStaff("ADMIN");
    for (const [ticks, line] of [
      [{}, "receipt"],
      [{ applied: true }, "both"],
    ] as const) {
      // Declined first, so they have a payment page as well.
      const made = await declined(place(), form, ticks);
      expect(await sendReceipt(made.paymentToken)).toEqual({ ok: true });
      const { receiptId } = await approve(made);
      expect((await getPaymentPage(made.paymentToken, nextNow())).status).toBe("paid");
      expect((await undo(admin.id, receiptId)).ok).toBe(true);

      const pages = [await view[form](made.editToken, nextNow()), await getPaymentPage(made.paymentToken, nextNow())];
      expect(pages[0]).toMatchObject({ status: "editable", statusLines: [line], paymentPath: null });
      expect(pages[1].status).toBe("review");
      for (const word of [REASON, "Zebra-Quilt", admin.name, "PROSPECTIVE"]) expect(JSON.stringify(pages)).not.toContain(word);
      // One receipt at a time: this one waits.
      expect(await sendReceipt(made.paymentToken)).toEqual({ ok: false, code: "CLOSED" });
      expect((await expectConsistent(made)).payments.map(({ status }) => status)).toEqual(["DECLINED", "PENDING"]);
    }
  });

  it.each(FORMS)("%s form: the 48-hour edit link works again, for an edit and for a cancel", async (form) => {
    const admin = await createStaff("ADMIN");
    const made = await approved("PROSPECTIVE", form);
    expect(await edit(form, made, nextTerm.id)).toMatchObject({ ok: false, code: "EXPIRED" });
    await undo(admin.id, made.receiptId);
    expect(await edit(form, made, nextTerm.id)).toEqual({ ok: true });
    expect(await expectConsistent(made)).toMatchObject({ termId: nextTerm.id, paymentStatus: "PENDING_REVIEW" });
    expect(await cancels[form](made.editToken, nextNow())).toMatchObject({ ok: true });
    expect(await load(made.registrationId)).toBeNull();
    expect(await storedReceipts(made.basic.firstName)).toEqual([]);
  });

  it.each(FORMS)("%s form: not after 48 hours, nor once they are marked as enrolled on HSU", async (form) => {
    const admin = await createStaff("ADMIN");
    const [late, enrolled] = [await approved("PROSPECTIVE", form), await approved("PROSPECTIVE", form)];
    await markEnrolled(admin.id, [{ registrationId: enrolled.registrationId, termCourseId: enrolled.termCourseId, name: "x" }], nextNow());
    await undo(admin.id, late.receiptId);
    await undo(admin.id, enrolled.receiptId);
    const after = new Date(nextNow().getTime() + 49 * HOUR);
    expect(await view[form](late.editToken, after)).toMatchObject({ status: "readonly", statusLines: ["receipt"] });
    expect(await cancels[form](late.editToken, after)).toMatchObject({ ok: false, code: "EXPIRED" });
    expect(await view[form](enrolled.editToken, nextNow())).toMatchObject({ status: "readonly", statusLines: ["receipt"] });
    expect(await cancels[form](enrolled.editToken, nextNow())).toMatchObject({ ok: false, code: "EXPIRED" });
    expect(await load(enrolled.registrationId)).not.toBeNull();
  });
});

describe("at the same moment", () => {
  it("six Admins undo one approval: it happens once, and the others read who did it", async () => {
    const people = await Promise.all(
      [...Array(6).keys()].map((n) => db.staffUser.create({ data: { email: `undo-${n}@test.local`, name: `Admin ${n}`, role: "ADMIN" } })),
    );
    for (let round = 0; round < ROUNDS; round++) {
      const made = await approved("NOT_ACTIVE");
      const seen = await seenBy(people[0].id, made.receiptId);
      const results = await Promise.all(people.map((person) => undo(person.id, made.receiptId, { seen })));
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const winner = people[results.findIndex((r) => r.ok)];
      for (const result of results) {
        if (!result.ok) expect(result.error).toMatch(new RegExp(`^This approval was already undone by ${winner.name}, \\d+ \\w+ \\d{4}, .+\\. Nothing was changed\\.$`));
      }
      expect(await undoEntries(made.registrationId)).toMatchObject([{ staffUserId: winner.id }]);
      expect(await expectConsistent(made)).toMatchObject({ paymentStatus: "PENDING_REVIEW" });
      expect(await statusOf(made.studentId)).toBe("NOT_ACTIVE");
    }
  });

  it("undone and approved again since the popup was opened: that newer approval stays", async () => {
    const [slow, quick] = [await createStaff("ADMIN"), await createStaff("ADMIN")];
    const made = await approved();
    const seen = await seenBy(slow.id, made.receiptId);
    await undo(quick.id, made.receiptId);
    const reviewer = await db.staffUser.create({ data: { email: "again@test.local", name: "Again Test", role: "ASSISTANT" } });
    await approve(made, { by: reviewer.id, now: new Date("2027-01-03T13:05:00.000Z") });
    expect(await undo(slow.id, made.receiptId, { seen })).toEqual({
      ok: false,
      error: "This receipt was reviewed again since you opened it. Approved by Again Test, 3 Jan 2027, 4:05 PM. Nothing was changed.",
    });
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "APPROVED", payments: [{ status: "APPROVED", reviewedById: reviewer.id }] });
    expect(await undoEntries(made.registrationId)).toHaveLength(1);
  });

  /** Holds the student while `action` has already started, runs `first`, then lets go. */
  async function whileStudentIsHeld<T>(studentId: string, action: () => Promise<T>, first: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    let started: Promise<T> | undefined;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Student" WHERE "id" = ${studentId} FOR UPDATE`;
      started = action();
      started.catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 800));
      await first(tx);
    });
    return started!;
  }

  it("a status that is just being saved wins: the undo reads it, and changes nothing", async () => {
    const [admin, teacher] = [await createStaff("ADMIN"), await createStaff("TEACHER")];
    // Also back on Active: only the line in the history tells it from the approval's own.
    for (const status of ["NOT_ACTIVE", "ACTIVE"] as const) {
      const made = await approved();
      const seen = await seenBy(admin.id, made.receiptId);
      const result = await whileStudentIsHeld(
        made.studentId,
        () => undo(admin.id, made.receiptId, { seen }),
        async (tx) => {
          await tx.student.update({ where: { id: made.studentId }, data: { status } });
          await tx.auditEntry.create({
            data: { staffUserId: teacher.id, action: "student.setStatus", entityType: "Student", entityId: made.studentId, before: { status: "ACTIVE" }, after: { status } },
          });
        },
      );
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("because someone changed it after the approval. Nothing was undone.") });
      expect(await statusOf(made.studentId)).toBe(status);
      expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "APPROVED" });
    }
  });

  it("a Teacher saves another status: whoever is first, the student ends up as the Teacher said", async () => {
    const [admin, teacher] = [await createStaff("ADMIN"), await createStaff("TEACHER")];
    for (let round = 0; round < ROUNDS * 2; round++) {
      const made = await approved();
      const seen = await seenBy(admin.id, made.receiptId);
      const both = [() => undo(admin.id, made.receiptId, { seen }), () => setStudentStatus(teacher.id, made.studentId, "DEFERRED")];
      await Promise.all((round % 2 ? both : both.reverse()).map((change) => change()));
      expect(await statusOf(made.studentId)).toBe("DEFERRED");
      const { paymentStatus } = await expectConsistent(made);
      expect(await undoEntries(made.registrationId)).toHaveLength(paymentStatus === "PENDING_REVIEW" ? 1 : 0);
    }
  });

  it("another course of the student is approved: they are Active afterwards, whoever was first", async () => {
    const [admin, assistant] = [await createStaff("ADMIN"), await createStaff("ASSISTANT")];
    for (let round = 0; round < ROUNDS; round++) {
      const first = await approved();
      const second = await another(first);
      const [waiting] = (await load(second.registrationId))!.payments;
      const seen = await seenBy(admin.id, first.receiptId);
      const [undone, paid] = await Promise.all([undo(admin.id, first.receiptId, { seen }), approveReceipt(assistant.id, waiting.id, 1700)]);
      expect(paid.ok).toBe(true);
      expect(await statusOf(first.studentId)).toBe("ACTIVE");
      const [{ statusBeforeApproval }] = (await load(second.registrationId))!.payments;
      // Undone first: the other approval found them as they were. Second: it was refused, as the popup promised something else.
      expect(statusBeforeApproval).toBe(undone.ok ? "PROSPECTIVE" : "ACTIVE");
      expect(await load(first.registrationId)).toMatchObject({ paymentStatus: undone.ok ? "PENDING_REVIEW" : "APPROVED" });
    }
  });

  it("two courses of one student are undone: neither waits for the other for ever", async () => {
    const admins = [await createStaff("ADMIN"), await createStaff("ADMIN")];
    for (let round = 0; round < ROUNDS; round++) {
      const first = await approved();
      const second = await approve(await another(first));
      const receipts = [first.receiptId, second.receiptId];
      const seen = await Promise.all(receipts.map((id) => seenBy(admins[0].id, id)));
      const results = await Promise.all(receipts.map((id, n) => undo(admins[n].id, id, { seen: seen[n] })));
      // The newer one always goes. The older one is refused if that came first: then nothing keeps them Active.
      expect(results[1].ok).toBe(true);
      if (!results[0].ok) expect(results[0].error).toContain("goes back from Active to Prospective");
      expect(await statusOf(first.studentId)).toBe("ACTIVE");
    }
  });

  it.each(FORMS)("%s form: the student cancels: refused while it is approved, or done once it waits again", async (form) => {
    const admin = await createStaff("ADMIN");
    for (let round = 0; round < ROUNDS; round++) {
      const made = await approved("PROSPECTIVE", form);
      const seen = await seenBy(admin.id, made.receiptId);
      const undoing = undo(admin.id, made.receiptId, { seen });
      if (round % 2) await new Promise((resolve) => setTimeout(resolve, round * 5));
      const [undone, cancelled] = await Promise.all([undoing, cancels[form](made.editToken, nextNow())]);
      expect(undone.ok).toBe(true);
      if (cancelled.ok) {
        expect(await load(made.registrationId)).toBeNull();
        expect(await storedReceipts(made.basic.firstName)).toEqual([]);
      } else {
        expect(cancelled.code).toBe("EXPIRED");
        expect(await expectConsistent(made)).toMatchObject({ paymentStatus: "PENDING_REVIEW" });
      }
    }
  });

  it.each(FORMS)("%s form: a cancel or an edit from a page that was opened before the approval, and lands after the undo", async (form) => {
    const pendingAgain = (made: Made) => async (tx: Prisma.TransactionClient) => {
      const where = { registrationId: made.registrationId };
      for (const [status, paymentStatus] of [["APPROVED", "APPROVED"], ["PENDING", "PENDING_REVIEW"]] as const) {
        await tx.paymentSubmission.updateMany({ where, data: { status } });
        await tx.registration.update({ where: { id: made.registrationId }, data: { paymentStatus } });
      }
    };
    const edited = await forms[form](place());
    const result = await meanwhile<{ ok: boolean }>(edited.registrationId, () => edit(form, edited, nextTerm.id), pendingAgain(edited));
    expect(result).toEqual({ ok: true });
    expect(await expectConsistent(edited)).toMatchObject({ termId: nextTerm.id, paymentStatus: "PENDING_REVIEW" });

    const gone = await forms[form](place());
    expect(await meanwhile<{ ok: boolean }>(gone.registrationId, () => cancels[form](gone.editToken, nextNow()), pendingAgain(gone))).toMatchObject({ ok: true });
    expect(await load(gone.registrationId)).toBeNull();
  });

  it("the student sends another receipt through the payment page: refused, one receipt waits", async () => {
    const admin = await createStaff("ADMIN");
    for (let round = 0; round < ROUNDS; round++) {
      const made = await declined(place());
      await sendReceipt(made.paymentToken);
      const { receiptId } = await approve(made);
      const seen = await seenBy(admin.id, receiptId);
      const [undone, sent] = await Promise.all([undo(admin.id, receiptId, { seen }), sendReceipt(made.paymentToken)]);
      expect(undone.ok).toBe(true);
      expect(sent).toEqual({ ok: false, code: "CLOSED" });
      expect((await expectConsistent(made)).payments.map(({ status }) => status)).toEqual(["DECLINED", "PENDING"]);
    }
  });

  it("an Assistant who still has the page open can't approve it at the very moment it is undone and lose the undo", async () => {
    const [admin, assistant] = [await createStaff("ADMIN"), await createStaff("ASSISTANT")];
    for (let round = 0; round < ROUNDS; round++) {
      const made = await approved();
      const seen = await seenBy(admin.id, made.receiptId);
      const [undone, again] = await Promise.all([undo(admin.id, made.receiptId, { seen }), approveReceipt(assistant.id, made.receiptId, 1700)]);
      expect(undone.ok).toBe(true);
      if (!again.ok) expect(again.error).toMatch(/^Already reviewed\. Approved by /);
      const { paymentStatus, payments } = await expectConsistent(made);
      expect(paymentStatus).toBe(again.ok ? "APPROVED" : "PENDING_REVIEW");
      expect(payments[0].statusBeforeApproval).toBe(again.ok ? "PROSPECTIVE" : null);
      expect(await statusOf(made.studentId)).toBe(again.ok ? "ACTIVE" : "PROSPECTIVE");
    }
  });
});
