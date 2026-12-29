import type { StudentStatus } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listWaiting } from "@/lib/enrollment";
import { assertLocalSupabase } from "@/lib/local-only";
import { approveReceipt, backToReview, countReceiptsToReview, declineReceipt, getReceipt, listReceiptsToReview, nextReceiptToReview } from "@/lib/payments";
import { COVER } from "@/lib/scholarship-review-rules";
import {
  applicationMessage,
  approveApplication,
  countToReview,
  coverRegistration,
  getApplication,
  listReviewed,
  listToReview,
} from "@/lib/scholarships";
import { ensurePrivateBucket } from "@/lib/storage";
import { recordStudentMessage } from "@/lib/student-messages";
import { getStudentPage, listStudentChangeHistory, setStudentStatus } from "@/lib/students";
import { undoApproval, undoOffer } from "@/lib/undo-approval";
import { approve as approveLastReceipt, moved, offerFor } from "./course-change-helpers";
import { createCatalog, createTermWith, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { decline, existingForm, load, newForm, nextNow, storedReceipts, type Term } from "./registered-helpers";
import { applied, appliedToo, approve, cancelSeen, covered, grantsOf, pageSeen, staffCancel, statusOf } from "./scholarship-helpers";

/** Slice 8 ticket 01: Admins see applications and claims, read an application and approve it. */

assertLocalSupabase(process.env);

const ADMINS_ONLY = "Only Admins and Super Admins can review scholarships.";
const COVERED_BY_NOW = "A scholarship covers this course now. Nothing was changed.";
const CANCELLED = "This registration was cancelled.";

let courses: Courses;
let term: Term;
let nextTerm: Term;
const place = () => ({ term, courses });
const next = () => ({ term: nextTerm, courses });

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  const every = [courses.bible.id, courses.science.id, courses.apologetics.id];
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-grant)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-grant)", startsOn: "2027-03-01" });
});

const setSilently = (studentId: string, status: StudentStatus) => db.student.update({ where: { id: studentId }, data: { status } });
const coverEntries = (registrationId: string) => db.auditEntry.findMany({ where: { action: COVER, entityId: registrationId } });
const lastReceipt = async (registrationId: string) => (await load(registrationId))!.payments.at(-1)!;

describe("who may", () => {
  it.each(["TEACHER", "ASSISTANT"] as const)("a %s reads no application and approves none", async (role) => {
    const made = await applied(place());
    const admin = await createStaff("ADMIN");
    const seen = await pageSeen(admin.id, made.applicationId);
    const staff = await createStaff(role);
    expect(await getApplication(staff.id, made.applicationId)).toBeNull();
    expect(await approveApplication(staff.id, made.applicationId, seen)).toEqual({ ok: false, error: ADMINS_ONLY });
    expect((await load(made.registrationId))!.paymentStatus).toBe("AWAITING_SCHOLARSHIP");

    await covered(made);
    expect(await applicationMessage(staff.id, made.applicationId, "https://college.example")).toBeNull();
    const about = { registrationId: made.registrationId, receiptId: null, kind: "scholarshipApproved" };
    expect(await recordStudentMessage(staff.id, about)).toEqual({ ok: false, error: ADMINS_ONLY });
  });

  it("nor does an Admin whose account was switched off", async () => {
    const made = await applied(place());
    const admin = await createStaff("ADMIN");
    const seen = await pageSeen(admin.id, made.applicationId);
    await db.staffUser.update({ where: { id: admin.id }, data: { active: false } });
    expect(await getApplication(admin.id, made.applicationId)).toBeNull();
    expect((await approveApplication(admin.id, made.applicationId, seen)).ok).toBe(false);
  });
});

describe("To review", () => {
  it("applications and open claims in one list, oldest first, each once", async () => {
    const first = await applied(place());
    const claim = await existingForm(place(), { claims: true, withReceipt: false });
    const third = await applied(place(), "new", { withReceipt: true });
    await existingForm(place()); // neither
    const checked = await existingForm(place(), { claims: true });
    await db.staffFlag.updateMany({ where: { registrationId: checked.registrationId }, data: { resolved: true } });

    const list = await listToReview(1);
    expect(list.rows.map(({ kind, studentId, studentName, courseNameEn, termLabel }) => ({ kind, studentId, studentName, courseNameEn, termLabel }))).toEqual([
      { kind: "application", studentId: first.studentId, studentName: `${first.basic.firstName} Tadesse Wolde`, courseNameEn: "Science and Religion", termLabel: term.label },
      { kind: "claim", studentId: claim.studentId, studentName: `${claim.basic.firstName} Tadesse Wolde`, courseNameEn: "Science and Religion", termLabel: term.label },
      { kind: "application", studentId: third.studentId, studentName: `${third.basic.firstName} Bekele Ayele`, courseNameEn: "Bible Study", termLabel: term.label },
    ]);
    expect(list.rows[0]).toMatchObject({ id: first.applicationId, cameIn: expect.any(Date) });
    expect(await countToReview()).toBe(3);

    await covered(first);
    expect((await listToReview(1)).rows.map(({ studentId }) => studentId)).toEqual([claim.studentId, third.studentId]);
    expect(await countToReview()).toBe(2);
    // Gone with its registration.
    const admin = await createStaff("ADMIN");
    await decline(third.registrationId);
    expect((await staffCancel(admin.id, third.registrationId)).ok).toBe(true);
    expect((await listToReview(1)).rows.map(({ studentId }) => studentId)).toEqual([claim.studentId]);
  });

  it("50 per page, right across both kinds; a page past the last is the last", async () => {
    const students = await db.student.createManyAndReturn({
      data: Array.from({ length: 53 }, (_, i) => ({ firstName: `S${String(i).padStart(2, "0")}`, lastName: "Many", source: "NEW_FORM" as const })),
      select: { id: true, firstName: true },
    });
    const termCourseId = term.termCourses[0].id;
    const at = (i: number) => new Date(Date.UTC(2026, 10, 1, 0, i));
    for (const [i, { id: studentId }] of students.entries()) {
      const { id: registrationId } = await db.registration.create({
        data: { studentId, termId: term.id, termCourseId, choice: "NEXT_COURSE", feeAmount: 1700, amountDue: 1700, paymentStatus: "AWAITING_SCHOLARSHIP" },
      });
      if (i % 2) await db.staffFlag.create({ data: { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId, createdAt: at(i) } });
      else await db.scholarshipApplication.create({ data: { studentId, registrationId, answers: {}, createdAt: at(i) } });
    }
    const names = (list: Awaited<ReturnType<typeof listToReview>>) => list.rows.map(({ studentName }) => studentName);
    const all = students.map(({ firstName }) => `${firstName} Many`);
    const [one, two] = [await listToReview(1), await listToReview(2)];
    expect(names(one)).toEqual(all.slice(0, 50));
    expect(names(two)).toEqual(all.slice(50));
    expect(one).toMatchObject({ total: 53, page: 1, pageSize: 50, pageCount: 2 });
    expect(await listToReview(9)).toEqual(two);
    expect(await countToReview()).toBe(53);
  });
});

describe("one application", () => {
  it("shows the answers, the student, the course and fee, and their courses with results", async () => {
    const made = await applied(place());
    const admin = await createStaff("ADMIN");
    expect(await getApplication(admin.id, made.applicationId)).toMatchObject({
      id: made.applicationId,
      status: "PENDING",
      answers: [
        { question: "What is your situation?", answer: "Employed" },
        { question: "Can you pay the course fee without help?", answer: expect.stringMatching(/^No/) },
        { answer: "Need help with the fee." },
        { answer: "Want to study carefully." },
        { answer: "Nothing else." },
      ],
      student: { id: made.studentId, name: `${made.basic.firstName} Tadesse Wolde`, phone: "0911223344", email: "sara@example.com" },
      termLabel: term.label,
      courseNameEn: "Science and Religion",
      fee: 1700,
      paymentState: "WAITING_FOR_SCHOLARSHIP",
      receipt: null,
      scholarship: null,
      courses: [
        { courseNameEn: "Science and Religion", termLabel: term.label, result: "UNSET", paymentState: "WAITING_FOR_SCHOLARSHIP", current: true },
        { courseNameEn: "Bible Study", result: "PASSED", paymentState: null, current: false },
      ],
    });
    expect(await getApplication(admin.id, "gone")).toBeNull();
  });

  it.each([
    ["waiting", async () => {}, "PENDING"],
    ["approved", (id: string) => approveLastReceipt({ registrationId: id }), "APPROVED"],
    ["declined", (id: string) => decline(id), "DECLINED"],
  ] as const)("says that a receipt was sent: %s", async (_what, review, status) => {
    const made = await applied(place(), "existing", { withReceipt: true });
    await review(made.registrationId);
    const { id } = await lastReceipt(made.registrationId);
    const admin = await createStaff("ADMIN");
    expect((await getApplication(admin.id, made.applicationId))!.receipt).toMatchObject({ id, status });
  });

  it("says that the student has a scholarship already", async () => {
    const first = await covered(await applied(place()));
    const second = await appliedToo(next(), first.studentId, courses.apologetics.id);
    const admin = await createStaff("ADMIN");
    const page = (await getApplication(admin.id, second.applicationId))!;
    expect(page.scholarship).toEqual({ courseNameEn: "Science and Religion" });
    expect(page.seen.hasScholarship).toBe(true);
    // Only what an Admin still has to know before deciding.
    expect((await getApplication(admin.id, first.applicationId))!.scholarship).toBeNull();
  });

  it("approved for a student who has a scholarship: the same one goes on, never a second (spec 3)", async () => {
    const first = await covered(await applied(place()));
    const second = await covered(await appliedToo(next(), first.studentId, courses.apologetics.id));
    const [one, two] = await grantsOf(first.studentId);
    expect([one, two]).toMatchObject([
      { registrationId: first.registrationId, carriedFromId: null },
      { registrationId: second.registrationId, carriedFromId: one.id },
    ]);
  });

  it("one that was ended doesn't go on: it is a new scholarship", async () => {
    const first = await covered(await applied(place()));
    await db.scholarshipGrant.updateMany({ where: { studentId: first.studentId }, data: { status: "REVOKED" } });
    const second = await appliedToo(next(), first.studentId, courses.apologetics.id);
    expect((await getApplication((await createStaff("ADMIN")).id, second.applicationId))!.scholarship).toBeNull();
    await covered(second);
    expect((await grantsOf(first.studentId))[1]).toMatchObject({ status: "ACTIVE", carriedFromId: null });
  });
});

describe("approving", () => {
  it.each(["ADMIN", "SUPER_ADMIN"] as const)("%s: covered, nothing due, Active, one line in History without the answers", async (role) => {
    const made = await applied(place());
    await setSilently(made.studentId, "DEFERRED");
    const admin = await createStaff(role);
    const now = nextNow();
    expect(await approve(admin.id, made.applicationId, undefined, now)).toEqual({
      ok: true,
      value: { studentId: made.studentId, registrationId: made.registrationId },
    });
    expect(await load(made.registrationId)).toMatchObject({
      paymentStatus: "COVERED_BY_SCHOLARSHIP",
      amountDue: 0,
      feeAmount: 1700, // kept, to put it back after an undo
      scholarshipPercent: 100,
      wantsScholarship: true,
      scholarshipApplications: [{ status: "APPROVED", reviewedById: admin.id, reviewedAt: now }],
    });
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
    const grants = await grantsOf(made.studentId);
    expect(grants).toMatchObject([
      {
        courseId: courses.science.id,
        registrationId: made.registrationId,
        percent: 100,
        status: "ACTIVE",
        applicationId: made.applicationId,
        grantedById: admin.id,
        carriedFromId: null,
        note: null,
        paymentStatusBefore: "AWAITING_SCHOLARSHIP",
        studentStatusBefore: "DEFERRED",
      },
    ]);

    const entries = await coverEntries(made.registrationId);
    expect(entries).toMatchObject([
      {
        staffUserId: admin.id,
        entityType: "Registration",
        before: { studentId: made.studentId, paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1700, studentStatus: "DEFERRED" },
        after: { studentId: made.studentId, paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0, studentStatus: "ACTIVE", grantId: grants[0].id },
      },
    ]);
    const everything = JSON.stringify(await db.auditEntry.findMany());
    for (const answer of ["Need help with the fee.", "Want to study carefully.", "Nothing else."]) expect(everything).not.toContain(answer);

    const { entries: lines } = await listStudentChangeHistory(made.studentId);
    expect(lines.find(({ action }) => action === COVER)).toMatchObject({
      summary: "Covered a course with a scholarship",
      detail: `Scholarship application approved\nScience and Religion · ${term.label}`,
      staffName: admin.name,
    });
  });

  it("a graduate stays Graduated", async () => {
    const made = await applied(place());
    await setSilently(made.studentId, "GRADUATED");
    await covered(made);
    expect(await statusOf(made.studentId)).toBe("GRADUATED");
  });

  it("“Covered by scholarship” wherever staff see the payment", async () => {
    const made = await covered(await applied(place()));
    const page = (await getStudentPage(made.studentId))!;
    expect(page.history.find(({ id }) => id === made.registrationId)!.paymentState).toBe("COVERED");
    const { rows } = await listWaiting(term.id);
    expect(rows.find(({ registrationId }) => registrationId === made.registrationId)!.paymentState).toBe("COVERED");
  });

  it("a second time: says who decided, and changes nothing", async () => {
    const made = await applied(place());
    const [first, second] = [await createStaff("ADMIN"), await createStaff("SUPER_ADMIN")];
    const seen = await pageSeen(second.id, made.applicationId);
    await approve(first.id, made.applicationId, undefined, new Date("2027-01-03T13:05:00.000Z"));
    expect(await approve(second.id, made.applicationId, seen)).toEqual({
      ok: false,
      error: "Already decided. Approved by Test ADMIN, 3 Jan 2027, 4:05 PM. Nothing was changed.",
    });
    expect(await grantsOf(made.studentId)).toHaveLength(1);
    expect(await coverEntries(made.registrationId)).toHaveLength(1);
  });

  it("nothing is left half done when a step fails", async () => {
    const made = await applied(place());
    await setSilently(made.studentId, "PROSPECTIVE");
    const admin = await createStaff("ADMIN");
    const seen = await pageSeen(admin.id, made.applicationId);
    // The scholarship can't be stored: another one names this registration already.
    await db.scholarshipGrant.create({ data: { studentId: made.studentId, courseId: courses.science.id, percent: 100, status: "REVOKED", registrationId: made.registrationId } });
    await expect(approveApplication(admin.id, made.applicationId, seen)).rejects.toThrow();
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1700, scholarshipApplications: [{ status: "PENDING", reviewedById: null }] });
    expect(await statusOf(made.studentId)).toBe("PROSPECTIVE");
    expect(await coverEntries(made.registrationId)).toHaveLength(0);
  });

  it("a cancelled registration has nothing to approve", async () => {
    const made = await applied(place());
    const admin = await createStaff("ADMIN");
    const seen = await pageSeen(admin.id, made.applicationId);
    await staffCancel(admin.id, made.registrationId);
    expect(await approve(admin.id, made.applicationId, seen)).toEqual({ ok: false, error: CANCELLED });
    expect(await getApplication(admin.id, made.applicationId)).toBeNull();
  });
});

describe("what the page said is what happens", () => {
  const changedText = (what: string) => `This changed since you opened it. ${what} Nothing was approved. Check it again.`;

  it.each([
    ["the term was changed", (id: string) => moved(id, nextTerm, courses.science), (t: { next: Term }) => `It is for Science and Religion, ${t.next.label} now.`],
    ["the receipt was approved", (id: string) => approveLastReceipt({ registrationId: id }), () => "Their receipt was approved meanwhile."],
    ["the receipt was declined", (id: string) => decline(id), () => "Their receipt was declined meanwhile."],
  ] as const)("%s: refused once, and says so", async (_what, meanwhile, text) => {
    const made = await applied(place(), "existing", { withReceipt: true });
    const admin = await createStaff("ADMIN");
    const seen = await pageSeen(admin.id, made.applicationId);
    await meanwhile(made.registrationId);
    expect(await approve(admin.id, made.applicationId, seen)).toEqual({ ok: false, error: changedText(text({ next: nextTerm })) });
    expect(await grantsOf(made.studentId)).toEqual([]);
    expect((await approve(admin.id, made.applicationId)).ok).toBe(true);
  });

  it("the student got a scholarship for another course", async () => {
    const first = await applied(place());
    const second = await appliedToo(next(), first.studentId, courses.apologetics.id);
    const admin = await createStaff("ADMIN");
    const seen = await pageSeen(admin.id, second.applicationId);
    await covered(first);
    expect(await approve(admin.id, second.applicationId, seen)).toEqual({ ok: false, error: changedText("The student has a scholarship by now.") });
    expect((await approve(admin.id, second.applicationId)).ok).toBe(true);
  });
});

describe("the receipt of a covered registration", () => {
  it("a waiting one leaves “To review”, and can't be approved, declined or skipped to any more", async () => {
    const before = await existingForm(place());
    const made = await applied(place(), "existing", { withReceipt: true });
    const after = await existingForm(place());
    const [one, receipt, three] = [await lastReceipt(before.registrationId), await lastReceipt(made.registrationId), await lastReceipt(after.registrationId)];
    expect(await countReceiptsToReview()).toBe(3);
    await covered(made);

    expect((await listReceiptsToReview()).map(({ id }) => id)).toEqual([one.id, three.id]);
    expect(await countReceiptsToReview()).toBe(2);
    expect(await nextReceiptToReview(one.id)).toBe(three.id);
    expect(await nextReceiptToReview(three.id)).toBe(one.id);
    expect(await getReceipt(receipt.id)).toMatchObject({ covered: true, status: "PENDING", statusLabel: "Covered by scholarship", canGoBack: false, amountDue: 0 });

    const staff = await createStaff("ASSISTANT");
    // From a page opened before (1,700 birr due), and from one opened now.
    for (const amount of [1700, 0]) {
      expect(await approveReceipt(staff.id, receipt.id, amount)).toEqual({ ok: false, error: COVERED_BY_NOW });
      expect(await declineReceipt(staff.id, receipt.id, amount, { reason: "unreadable", ownWords: "" })).toEqual({ ok: false, error: COVERED_BY_NOW });
    }
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "COVERED_BY_SCHOLARSHIP", payments: [{ status: "PENDING" }] });
  });

  it("a declined one can't go back to review", async () => {
    const made = await applied(place(), "existing", { withReceipt: true });
    const receiptId = await decline(made.registrationId);
    await covered(made);
    expect(await backToReview((await createStaff("ASSISTANT")).id, receiptId)).toEqual({ ok: false, error: COVERED_BY_NOW });
    expect((await getReceipt(receiptId))!.canGoBack).toBe(false);
  });

  it("the approval of one can't be undone", async () => {
    const made = await applied(place(), "existing", { withReceipt: true });
    const receiptId = await approveLastReceipt(made);
    const admin = await createStaff("ADMIN");
    const offer = (await undoOffer(admin.id, receiptId))!;
    await covered(made);
    expect(await undoOffer(admin.id, receiptId)).toBeNull();
    const seen = { approvedAt: offer.approvedAt, from: offer.status.from, to: offer.status.to };
    expect(await undoApproval(admin.id, receiptId, { reason: "Wrong student.", seen })).toEqual({ ok: false, error: COVERED_BY_NOW });
    expect((await load(made.registrationId))!.payments).toMatchObject([{ status: "APPROVED" }]);
  });
});

describe("undoing the approval of another payment", () => {
  it.each([true, false])("the student stays Active when a scholarship covered another course since (%s)", async (covers) => {
    const paid = await existingForm(place());
    await setSilently(paid.studentId, "PROSPECTIVE");
    const receiptId = await approveLastReceipt(paid);
    const second = await appliedToo(next(), paid.studentId, courses.apologetics.id);
    if (covers) await covered(second);
    const admin = await createStaff("ADMIN");
    const { approvedAt, status } = (await undoOffer(admin.id, receiptId))!;
    expect(status).toEqual(covers ? { from: "ACTIVE", to: "ACTIVE", why: "COVERED_SINCE" } : { from: "ACTIVE", to: "PROSPECTIVE", why: null });
    expect((await undoApproval(admin.id, receiptId, { reason: "Wrong student.", seen: { approvedAt, from: status.from, to: status.to } })).ok).toBe(true);
    expect(await statusOf(paid.studentId)).toBe(covers ? "ACTIVE" : "PROSPECTIVE");
  });
});

describe("telling the student", () => {
  it("message 1 is ready once it is covered, and “Reviewed” says whether they were told", async () => {
    const made = await applied(place());
    const admin = await createStaff("ADMIN");
    expect(await applicationMessage(admin.id, made.applicationId, "https://college.example")).toBeNull();
    await covered(made, admin.id);

    const message = (await applicationMessage(admin.id, made.applicationId, "https://college.example"))!;
    expect(message).toMatchObject({
      about: { registrationId: made.registrationId, receiptId: null, kind: "scholarshipApproved" },
      email: "sara@example.com",
      told: null,
    });
    expect(message.texts.en.body).toBe(
      `Hello ${made.basic.firstName} Tadesse Wolde, your scholarship application for Science and Religion (${term.label}) was approved. You don't have to pay anything for this course. Congratulations.`,
    );
    expect((await listReviewed(1)).rows).toMatchObject([{ id: made.applicationId, told: "Not told yet" }]);

    expect((await recordStudentMessage(admin.id, message.about, new Date("2027-01-03T08:00:00.000Z"))).ok).toBe(true);
    expect((await listReviewed(1)).rows[0].told).toBe("Message: 3 Jan by Test ADMIN");
    expect((await applicationMessage(admin.id, made.applicationId, "https://college.example"))!.told).toMatchObject({ by: "Test ADMIN" });
  });

  it("“Reviewed”: only decided ones, the last decision first", async () => {
    const [one, two] = [await applied(place()), await applied(place())];
    await applied(place());
    await covered(two);
    await covered(one);
    const { rows, total } = await listReviewed(1);
    expect(rows.map(({ id }) => id)).toEqual([one.applicationId, two.applicationId]);
    expect(rows[0]).toMatchObject({ status: "APPROVED", reviewedBy: { name: "Test ADMIN" }, courseNameEn: "Science and Religion", termLabel: term.label });
    expect(total).toBe(2);
  });
});

describe("another course or term for a covered registration (owner, 29 Dec 2026)", () => {
  it.each(["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const)("%s: it stays covered, nothing is due, and the scholarship is for the new course", async (role) => {
    const made = await covered(await applied(place(), "existing", { withReceipt: true }));
    const offer = (await offerFor(made.registrationId))!;
    expect(offer).toMatchObject({ refused: null, seen: { paid: false, covered: true, amountDue: 0 } });
    const staff = await createStaff(role);
    // Bible Study, which they passed already: also a repeated course stays covered.
    await db.registration.updateMany({ where: { studentId: made.studentId, id: { not: made.registrationId } }, data: { result: "FAILED" } });
    await moved(made.registrationId, nextTerm, courses.bible, staff.id);

    expect(await load(made.registrationId)).toMatchObject({ termId: nextTerm.id, paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0, feeAmount: 1700, scholarshipPercent: 100 });
    expect(await grantsOf(made.studentId)).toMatchObject([{ courseId: courses.bible.id, registrationId: made.registrationId, status: "ACTIVE" }]);
    expect(await countReceiptsToReview()).toBe(0);
  });

  it("covered while the popup was open: refused once", async () => {
    const made = await applied(place());
    const offer = (await offerFor(made.registrationId))!;
    await covered(made);
    const { changeCourse } = await import("@/lib/course-change");
    const target = nextTerm.termCourses.find(({ courseId }) => courseId === courses.science.id)!;
    expect(await changeCourse((await createStaff("ASSISTANT")).id, made.registrationId, { termCourseId: target.id, amountDue: 2000, seen: offer.seen }, nextNow())).toEqual({
      ok: false,
      error: "This registration changed. A scholarship covers the course now. Nothing was changed. Check it again.",
    });
  });
});

describe("cancelling a covered registration (spec 9)", () => {
  it.each([
    ["without a receipt", {}, async () => {}],
    ["with a waiting receipt", { withReceipt: true }, async () => {}],
    ["with an approved receipt", { withReceipt: true }, (id: string) => approveLastReceipt({ registrationId: id })],
  ] as const)("%s: it goes with everything of it, and the scholarship stays with the student", async (_what, ticks, review) => {
    const made = await applied(place(), "existing", ticks);
    await review(made.registrationId);
    await covered(made);
    const assistant = await createStaff("ASSISTANT");
    expect(await staffCancel(assistant.id, made.registrationId)).toMatchObject({ ok: true });
    expect(await load(made.registrationId)).toBeNull();
    expect(await db.scholarshipApplication.count()).toBe(0);
    expect(await storedReceipts(made.basic.firstName)).toEqual([]);
    expect(await grantsOf(made.studentId)).toMatchObject([{ status: "ACTIVE", registrationId: null, applicationId: null, courseId: courses.science.id }]);
    const { entries: lines } = await listStudentChangeHistory(made.studentId);
    expect(lines.some(({ detail }) => detail?.includes("Covered by scholarship"))).toBe(true);
  });

  it("covered while the popup was open: refused once", async () => {
    const made = await applied(place());
    const seen = await cancelSeen(made.registrationId);
    await covered(made);
    expect(await staffCancel((await createStaff("ASSISTANT")).id, made.registrationId, seen)).toEqual({
      ok: false,
      error: "This registration changed. A scholarship covers the course now. Nothing was cancelled. Check it again.",
    });
  });

  it("somebody with a scholarship is never deleted with it", async () => {
    const made = await covered(await applied(place(), "new"));
    const admin = await createStaff("ADMIN");
    const refused = await staffCancel(admin.id, made.registrationId, undefined, true);
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("This student can't be deleted") });
    expect(await load(made.registrationId)).not.toBeNull();
  });
});

describe("coverRegistration, for the tickets after this one", () => {
  it("without an application and without a staff member (the site itself)", async () => {
    const made = await existingForm(place(), { withReceipt: false, claims: true });
    const result = await db.$transaction((tx) =>
      coverRegistration(tx, { registrationId: made.registrationId, actor: { actorLabel: "Existing student form" }, why: "application", note: "By the site." }),
    );
    expect(result).toMatchObject({ ok: true, value: { studentId: made.studentId } });
    expect(await grantsOf(made.studentId)).toMatchObject([{ grantedById: null, applicationId: null, note: "By the site.", registrationId: made.registrationId }]);
    expect(await coverEntries(made.registrationId)).toMatchObject([{ staffUserId: null, actorLabel: "Existing student form" }]);
    // A note is private: never in History.
    expect(JSON.stringify(await db.auditEntry.findMany())).not.toContain("By the site.");
  });

  it("never twice, and never one that is gone", async () => {
    const made = await covered(await applied(place()));
    const cover = (registrationId: string) =>
      db.$transaction((tx) => coverRegistration(tx, { registrationId, actor: { actorLabel: "x" }, why: "application" }));
    expect(await cover(made.registrationId)).toEqual({ ok: false, error: "A scholarship already covers this course. Nothing was changed." });
    expect(await cover("gone")).toEqual({ ok: false, error: CANCELLED });
    expect(await grantsOf(made.studentId)).toHaveLength(1);
  });

  it("a status set by hand afterwards is left alone", async () => {
    const made = await covered(await applied(place()));
    await setStudentStatus((await createStaff("TEACHER")).id, made.studentId, "NOT_ACTIVE");
    expect(await statusOf(made.studentId)).toBe("NOT_ACTIVE");
    await newForm(place()); // another student changes nothing here
    expect(await statusOf(made.studentId)).toBe("NOT_ACTIVE");
  });
});
