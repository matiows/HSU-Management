import type { StudentStatus } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken } from "@/lib/new-student";
import { listNotPaid } from "@/lib/not-paid";
import { sendPaymentLink } from "@/lib/payment-link";
import { countReceiptsToReview, getReceipt } from "@/lib/payments";
import { GIVE_SCHOLARSHIP } from "@/lib/scholarship-give-rules";
import { coveredMessage, giveScholarship, studentScholarship } from "@/lib/scholarship-giving";
import { COVER } from "@/lib/scholarship-review-rules";
import { applicationMessage, countToReview, coverRegistration } from "@/lib/scholarships";
import { ensurePrivateBucket } from "@/lib/storage";
import { recordStudentMessage } from "@/lib/student-messages";
import { getStudentPage, listStudentChangeHistory, resolveScholarshipClaim } from "@/lib/students";
import { undoApproval, undoOffer } from "@/lib/undo-approval";
import { approve as approveLastReceipt, moved, somebody } from "./course-change-helpers";
import { addHistory, createCatalog, createStudent, createTermWith, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { decline, existingForm, linkSent, load, newForm, nextNow, type Term } from "./registered-helpers";
import {
  applied,
  appliedToo,
  approve,
  cancelSeen,
  claimOf,
  covered,
  give,
  given,
  giveInput,
  grantsOf,
  NOTE,
  offeredTo,
  putBack,
  staffCancel,
  statusOf,
  turnedDown,
} from "./scholarship-helpers";

/** Slice 8 ticket 03: an Admin gives a scholarship without an application, from a claim or on the student's page. */

assertLocalSupabase(process.env);

const ADMINS_ONLY = "Only Admins and Super Admins can review scholarships.";
const CANCELLED = "This registration was cancelled.";
const HAS_ONE = "This changed since you opened it. The student has a scholarship by now. Nothing was given. Check it again.";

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
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-give)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-give)", startsOn: "2027-03-01" });
});

const setSilently = (studentId: string, status: StudentStatus) => db.student.update({ where: { id: studentId }, data: { status } });
const entries = (action: string) => db.auditEntry.findMany({ where: { action }, orderBy: { createdAt: "asc" } });
const optionsOf = async (studentId: string) =>
  (await offeredTo((await createStaff("ADMIN")).id, studentId)).options.map(({ courseNameEn, registered }) => [courseNameEn, registered?.termLabel ?? "waits"]);

describe("who may", () => {
  it.each(["TEACHER", "ASSISTANT"] as const)("a %s gives nothing, and doesn't get the note", async (role) => {
    const made = await existingForm(place(), { claims: true, withReceipt: false });
    const admin = await createStaff("ADMIN");
    const input = await giveInput(admin.id, made.studentId, made);
    const staff = await createStaff(role);
    const refused = { ok: false, error: ADMINS_ONLY };
    expect(await giveScholarship(staff.id, input)).toEqual(refused);
    expect(await giveScholarship(staff.id, { studentId: made.studentId, note: NOTE, course: { courseId: courses.apologetics.id } })).toEqual(refused);
    expect(await grantsOf(made.studentId)).toEqual([]);

    await given(made);
    const section = (await studentScholarship(staff.id, made.studentId))!;
    expect(section).toMatchObject({ text: expect.stringMatching(/^Has a scholarship since .+, given by Test ADMIN\.$/), give: null, covered: [{ note: null }] });
    expect(JSON.stringify(section)).not.toContain(NOTE);
    expect(await coveredMessage(staff.id, made.registrationId)).toBeNull();
    const about = { registrationId: made.registrationId, receiptId: null, kind: "scholarshipCovers" };
    expect(await recordStudentMessage(staff.id, about)).toEqual(refused);
  });

  it("nor an Admin whose account was switched off; a Super Admin does", async () => {
    const made = await existingForm(place());
    const admin = await createStaff("ADMIN");
    const input = await giveInput(admin.id, made.studentId, made);
    await db.staffUser.update({ where: { id: admin.id }, data: { active: false } });
    expect((await giveScholarship(admin.id, input)).ok).toBe(false);
    expect((await studentScholarship(admin.id, made.studentId))!.give).toBeNull();
    expect((await give((await createStaff("SUPER_ADMIN")).id, made.studentId, made)).ok).toBe(true);
  });

  it("without a note nothing happens", async () => {
    const made = await existingForm(place());
    const admin = await createStaff("ADMIN");
    for (const course of [made, { courseId: courses.apologetics.id }]) {
      expect(await give(admin.id, made.studentId, course, "  ")).toEqual({ ok: false, error: "Write a short note." });
      expect(await give(admin.id, made.studentId, course, "x".repeat(501))).toEqual({ ok: false, error: "Keep the note under 500 characters." });
    }
    expect(await grantsOf(made.studentId)).toEqual([]);
  });
});

describe("a course they are registered for", () => {
  it("is covered at once, as after an approved application", async () => {
    const made = await existingForm(place());
    await setSilently(made.studentId, "NOT_ACTIVE");
    const admin = await createStaff("ADMIN");
    expect(await give(admin.id, made.studentId, made)).toEqual({
      ok: true,
      value: { studentId: made.studentId, registrationId: made.registrationId, courseNameEn: "Science and Religion" },
    });
    expect(await load(made.registrationId)).toMatchObject({ paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0, feeAmount: 1700, scholarshipPercent: 100 });
    expect(await grantsOf(made.studentId)).toMatchObject([
      {
        registrationId: made.registrationId,
        courseId: courses.science.id,
        percent: 100,
        status: "ACTIVE",
        applicationId: null,
        carriedFromId: null,
        note: NOTE,
        grantedById: admin.id,
        paymentStatusBefore: "PENDING_REVIEW",
        studentStatusBefore: "NOT_ACTIVE",
      },
    ]);
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
    // The receipt leaves Payment review.
    expect(await countReceiptsToReview()).toBe(0);
    const [{ id: receiptId }] = (await load(made.registrationId))!.payments;
    expect(await getReceipt(receiptId)).toMatchObject({ covered: true, statusLabel: "Covered by scholarship" });
  });

  it("a Graduated student stays Graduated", async () => {
    const made = await existingForm(place());
    await setSilently(made.studentId, "GRADUATED");
    await given(made);
    expect(await statusOf(made.studentId)).toBe("GRADUATED");
  });

  it("the section says since when, by whom, for which course, and whether they were told", async () => {
    const made = await existingForm(place());
    const [sara, dawit] = [await createStaff("ADMIN"), await createStaff("SUPER_ADMIN")];
    const before = (await studentScholarship(sara.id, made.studentId))!;
    expect(before).toMatchObject({ text: "No scholarship on file.", covered: [], waiting: null, note: null });
    await given(made);
    const section = (await studentScholarship(dawit.id, made.studentId))!;
    expect(section.covered).toEqual([
      {
        registrationId: made.registrationId,
        courseNameEn: "Science and Religion",
        termLabel: term.label,
        given: expect.stringMatching(/^Covered \d+ \w+ \d{4} by Test ADMIN$/),
        told: "Not told yet",
        note: NOTE,
        applicationId: null,
      },
    ]);
    expect(section.note).toBeNull(); // it stands with the course
  });

  it.each([
    ["paid", async (made: Awaited<ReturnType<typeof existingForm>>) => approveLastReceipt(made)],
    ["covered", async (made: Awaited<ReturnType<typeof existingForm>>) => given(made)],
  ] as const)("%s by now: not offered, and refused", async (what, then) => {
    const made = await existingForm(place());
    const admin = await createStaff("ADMIN");
    const input = await giveInput(admin.id, made.studentId, made);
    await then(made);
    const grants = await grantsOf(made.studentId);
    const result = await giveScholarship(admin.id, input);
    expect(result.ok).toBe(false);
    if (!result.ok && what === "paid") {
      expect(result.error).toBe("This changed since you opened it. Their receipt was approved meanwhile. Nothing was given. Check it again.");
      // Also when the page knew it: a paid course can't be covered afterwards.
      const { termCourseId, amountDue, payments } = (await load(made.registrationId))!;
      const seen = { termCourseId, paymentStatus: "APPROVED", amountDue, receiptId: payments[0].id, hasScholarship: false } as const;
      expect(await giveScholarship(admin.id, { ...input, course: { registrationId: made.registrationId, claimId: null, seen } })).toEqual({
        ok: false,
        error: "This course is paid, so a scholarship can't cover it. Nothing was given.",
      });
    }
    if (!result.ok && what === "covered") {
      expect(result.error).toMatch(/^A scholarship covers this course by now: given by Test ADMIN, .+\. Nothing was changed\.$/);
    }
    expect(await grantsOf(made.studentId)).toEqual(grants);
    expect(await optionsOf(made.studentId)).not.toContainEqual(["Science and Religion", term.label]);
  });

  it("a past course, one of another student, and one that was cancelled are refused", async () => {
    const student = await somebody();
    const history = await addHistory(student.id, courses.bible.id, "PASSED", "2026-02-01");
    const other = await existingForm(place());
    const admin = await createStaff("ADMIN");
    const input = await giveInput(admin.id, other.studentId, other);
    const { termCourseId, paymentStatus, amountDue } = history;
    const seen = { termCourseId, paymentStatus, amountDue, receiptId: null, hasScholarship: false };
    expect((await giveScholarship(admin.id, { studentId: student.id, note: NOTE, course: { registrationId: history.id, claimId: null, seen } })).ok).toBe(false);
    expect(await giveScholarship(admin.id, { ...input, studentId: student.id })).toEqual({ ok: false, error: CANCELLED });
    expect((await cancelExistingFormByToken(other.editToken, nextNow())).ok).toBe(true);
    expect(await giveScholarship(admin.id, input)).toEqual({ ok: false, error: CANCELLED });
    expect(await db.scholarshipGrant.count()).toBe(0);
  });

  it("changed since the page was opened: nothing is given, and the next try counts", async () => {
    const made = await existingForm(place());
    const admin = await createStaff("ADMIN");
    const input = await giveInput(admin.id, made.studentId, made);
    await moved(made.registrationId, nextTerm, courses.apologetics);
    expect(await giveScholarship(admin.id, input)).toEqual({
      ok: false,
      error: `This changed since you opened it. It is for Apologetics, ${nextTerm.label} now. Nothing was given. Check it again.`,
    });
    expect(await grantsOf(made.studentId)).toEqual([]);
    expect((await give(admin.id, made.studentId, made)).ok).toBe(true);
    expect(await grantsOf(made.studentId)).toMatchObject([{ courseId: courses.apologetics.id }]);
  });
});

describe("a receipt for the course", () => {
  it("the popup says first that the money goes back outside the site", async () => {
    const waiting = await existingForm(place());
    const declinedOne = await existingForm(place());
    await decline(declinedOne.registrationId);
    const without = await existingForm(place(), { claims: true, withReceipt: false });
    const admin = await createStaff("ADMIN");
    const noteOf = async ({ studentId }: { studentId: string }) => (await offeredTo(admin.id, studentId)).options.map(({ receiptNote }) => receiptNote);
    expect(await noteOf(waiting)).toEqual(["A receipt for this course waits for review. If you give the scholarship, give the money back outside the site.", null]);
    expect(await noteOf(declinedOne)).toEqual([
      "Their receipt for this course was declined. If you give the scholarship and money came in, give it back outside the site.",
      null,
    ]);
    expect(await noteOf(without)).toEqual([null, null]);
  });
});

describe("the course they would take next", () => {
  it("waits: nothing changes for the student, and no message", async () => {
    const student = await createStudent({ status: "NOT_ACTIVE" });
    await addHistory(student.id, courses.bible.id, "PASSED", "2026-02-01");
    const admin = await createStaff("ADMIN");
    expect(await optionsOf(student.id)).toEqual([["Science and Religion", "waits"]]);
    const before = await db.registration.findMany({ where: { studentId: student.id } });
    expect(await give(admin.id, student.id, { courseId: courses.science.id })).toEqual({
      ok: true,
      value: { studentId: student.id, registrationId: null, courseNameEn: "Science and Religion" },
    });
    expect(await grantsOf(student.id)).toMatchObject([
      {
        courseId: courses.science.id,
        registrationId: null,
        percent: 100,
        status: "ACTIVE",
        applicationId: null,
        carriedFromId: null,
        note: NOTE,
        grantedById: admin.id,
        paymentStatusBefore: null,
        studentStatusBefore: null,
      },
    ]);
    expect(await db.registration.findMany({ where: { studentId: student.id } })).toEqual(before);
    expect(await statusOf(student.id)).toBe("NOT_ACTIVE");
    expect(await studentScholarship(admin.id, student.id)).toMatchObject({
      text: expect.stringMatching(/^Has a scholarship since .+, given by Test ADMIN\.$/),
      waiting: { text: "Will cover Science and Religion when they register.", note: NOTE },
      note: null,
      covered: [],
      give: { options: [], nothing: "They have a scholarship already, so a second one can't be given." },
    });
  });

  it("a student without courses: the first one", async () => {
    const student = await somebody();
    expect(await optionsOf(student.id)).toEqual([["Bible Study", "waits"]]);
    expect((await give((await createStaff("ADMIN")).id, student.id, { courseId: courses.bible.id })).ok).toBe(true);
  });

  it("any other course is refused, also after the last one", async () => {
    const student = await somebody();
    const admin = await createStaff("ADMIN");
    const refusal = (what: string) => ({ ok: false, error: `This changed since you opened it. ${what} Nothing was given. Check it again.` });
    expect(await give(admin.id, student.id, { courseId: courses.apologetics.id })).toEqual(refusal("Their next course is Bible Study now."));
    expect((await give(admin.id, student.id, { courseId: "nothing" })).ok).toBe(false);
    await addHistory(student.id, courses.apologetics.id, "PASSED", "2026-02-01");
    expect(await give(admin.id, student.id, { courseId: courses.apologetics.id })).toEqual(refusal("There is no next course for them any more."));
    expect(await offeredTo(admin.id, student.id)).toEqual({
      options: [],
      nothing:
        "Nothing to give a scholarship for: no course they are registered for still has to be paid, and there is no next course after Apologetics.",
    });
    expect(await grantsOf(student.id)).toEqual([]);
  });

  it("they registered for it since the page was opened: the Admin reads it, and covers it with the next try", async () => {
    const student = await somebody();
    await addHistory(student.id, courses.bible.id, "PASSED", "2026-02-01");
    const admin = await createStaff("ADMIN");
    const made = await existingForm(place(), {}, student.id);
    expect(await give(admin.id, student.id, { courseId: courses.science.id })).toEqual({
      ok: false,
      error: `This changed since you opened it. The student registered for Science and Religion, ${term.label} meanwhile. Nothing was given. Check it again.`,
    });
    expect((await give(admin.id, student.id, made)).ok).toBe(true);
    expect(await grantsOf(student.id)).toHaveLength(1);
  });

  it("a student who is gone is refused", async () => {
    const admin = await createStaff("ADMIN");
    expect(await give(admin.id, "nobody", { courseId: courses.bible.id })).toEqual({ ok: false, error: "That student is not in the directory." });
    expect(await studentScholarship(admin.id, "nobody")).toBeNull();
  });

  it("they register without the tick: the section doesn't say that it will cover it any more", async () => {
    const student = await somebody();
    await given({ studentId: student.id, registrationId: "" }, { courseId: courses.bible.id });
    const made = await existingForm(place(), {}, student.id, courses.bible.id);
    const admin = await createStaff("ADMIN");
    const section = (await studentScholarship(admin.id, student.id))!;
    expect(section.waiting!.text).toBe("It is for Bible Study. They are registered for that course, but it isn't covered yet.");
    // The Admin covers it with the same one.
    expect(section.give!.options).toMatchObject([{ id: made.registrationId, courseNameEn: "Bible Study" }]);
    await given(made);
    const [waiting, covers] = await grantsOf(student.id);
    expect(covers).toMatchObject({ registrationId: made.registrationId, carriedFromId: waiting.id });
    expect((await studentScholarship(admin.id, student.id))!).toMatchObject({ waiting: null, covered: [{ note: NOTE }], note: NOTE });
  });
});

describe("a student who has a scholarship already", () => {
  it("gets no second one; the same one covers a repeated course when an Admin says so", async () => {
    const student = await somebody();
    const first = await given(await existingForm(place(), {}, student.id, courses.bible.id));
    await db.registration.update({ where: { id: first.registrationId }, data: { result: "FAILED" } });
    const again = await existingForm(next(), { claims: true, withReceipt: false }, student.id, courses.bible.id);
    const admin = await createStaff("ADMIN");
    const { options, nothing } = await offeredTo(admin.id, student.id);
    expect(options.map(({ id }) => id)).toEqual([again.registrationId]);
    expect(nothing).toBeNull();

    const claim = await claimOf(again.registrationId);
    expect((await give(admin.id, student.id, { registrationId: again.registrationId, claimId: claim.id }, "Second try.")).ok).toBe(true);
    const [one, two] = await grantsOf(student.id);
    expect(two).toMatchObject({ registrationId: again.registrationId, carriedFromId: one.id, note: "Second try.", grantedById: admin.id });
    const section = (await studentScholarship(admin.id, student.id))!;
    expect(section.covered.map(({ registrationId, note }) => [registrationId, note])).toEqual([
      [again.registrationId, "Second try."],
      [first.registrationId, NOTE],
    ]);
  });

  it("a next course isn't given: the page showed none, and the server refuses it", async () => {
    const made = await given(await existingForm(place()));
    const admin = await createStaff("ADMIN");
    expect(await give(admin.id, made.studentId, { courseId: courses.apologetics.id })).toEqual({ ok: false, error: HAS_ONE });
    expect(await grantsOf(made.studentId)).toHaveLength(1);
  });

  it("given by somebody else since the page was opened: read first, then the same one covers this course too", async () => {
    const one = await existingForm(place());
    const two = await existingForm(next(), {}, one.studentId, courses.apologetics.id);
    const admin = await createStaff("ADMIN");
    const input = await giveInput(admin.id, one.studentId, two);
    await given(one);
    expect(await giveScholarship(admin.id, input)).toEqual({ ok: false, error: HAS_ONE });
    expect(await grantsOf(one.studentId)).toHaveLength(1);
    await given(two);
    const [first, second] = await grantsOf(one.studentId);
    expect(second.carriedFromId).toBe(first.id);
  });

  it("one that ended doesn't count: a new one can be given", async () => {
    const student = await somebody();
    const admin = await createStaff("ADMIN");
    await db.scholarshipGrant.create({
      data: { studentId: student.id, courseId: courses.bible.id, percent: 100, status: "REVOKED", revokedAt: new Date("2026-12-01T09:00:00Z"), revokedById: admin.id },
    });
    expect((await studentScholarship(admin.id, student.id))!.text).toBe("No scholarship now. The last one ended 1 Dec 2026, by Test ADMIN.");
    expect((await give(admin.id, student.id, { courseId: courses.bible.id })).ok).toBe(true);
    const running = (await grantsOf(student.id)).find(({ status }) => status === "ACTIVE")!;
    expect(running.carriedFromId).toBeNull();
  });
});

describe("an application for that course waits", () => {
  it("nothing is given: the Admin is sent to the application", async () => {
    const made = await applied(place(), "existing", { withReceipt: true });
    const admin = await createStaff("ADMIN");
    const { options } = await offeredTo(admin.id, made.studentId);
    expect(options).toMatchObject([
      { courseNameEn: "Science and Religion", applicationId: made.applicationId },
      { courseNameEn: "Apologetics", applicationId: null },
    ]);
    expect(await give(admin.id, made.studentId, made)).toEqual({
      ok: false,
      error: "An application for this course waits for review. Decide it there. Nothing was given.",
    });
    expect(await grantsOf(made.studentId)).toEqual([]);
    expect(await countToReview()).toBe(1);
  });

  it("also when the application is for the same course in another term", async () => {
    const made = await applied(place(), "existing");
    await db.registration.update({ where: { id: made.registrationId }, data: { result: "FAILED" } });
    const again = await existingForm(next(), {}, made.studentId);
    const admin = await createStaff("ADMIN");
    expect((await offeredTo(admin.id, made.studentId)).options.map(({ applicationId }) => applicationId)).toEqual([made.applicationId, made.applicationId, null]);
    expect((await give(admin.id, made.studentId, again)).ok).toBe(false);
  });

  it("a declined one doesn't stop it, and can't go back to review once the course is covered", async () => {
    const made = await turnedDown(await applied(place()));
    const admin = await createStaff("ADMIN");
    expect((await listNotPaid()).total).toBe(1);
    expect((await give(admin.id, made.studentId, made)).ok).toBe(true);
    expect((await listNotPaid()).total).toBe(0);
    expect(await putBack(admin.id, made.applicationId)).toEqual({ ok: false, error: "A scholarship covers this course now. Nothing was changed." });
    expect((await load(made.registrationId))!.scholarshipApplications).toMatchObject([{ status: "DECLINED" }]);
    // Message 4, not the one of the application.
    expect((await coveredMessage(admin.id, made.registrationId))!.about.kind).toBe("scholarshipCovers");
    expect(await applicationMessage(admin.id, made.applicationId, "https://college.example")).toBeNull();
  });
});

describe("“I already have a scholarship”", () => {
  it("covering the course answers the claim, and history says which one", async () => {
    const made = await existingForm(place(), { claims: true, withReceipt: false });
    const claim = await claimOf(made.registrationId);
    const admin = await createStaff("ADMIN");
    expect((await give(admin.id, made.studentId, { registrationId: made.registrationId, claimId: claim.id })).ok).toBe(true);
    expect(await claimOf(made.registrationId)).toMatchObject({ resolved: true, resolvedById: admin.id, resolvedAt: expect.any(Date), note: claim.note });
    expect(await countToReview()).toBe(0);
    const [entry] = await entries(COVER);
    expect(entry).toMatchObject({ staffUserId: admin.id, after: { why: "claim", closedClaims: [claim.id] } });
  });

  it("whoever covers it: from the section, by an approved application, and by the site itself", async () => {
    const admin = await createStaff("ADMIN");
    const direct = await existingForm(place(), { claims: true });
    await given(direct);
    expect(await claimOf(direct.registrationId)).toMatchObject({ resolved: true });

    const both = await applied(place());
    const flag = { registrationId: both.registrationId, type: "SPONSORSHIP_CLAIM_MISMATCH" } as const;
    await db.staffFlag.create({ data: flag });
    const old = await db.staffFlag.create({ data: { ...flag, resolved: true, resolvedAt: new Date("2026-11-01"), note: "Resolved: older" } });
    const conflict = await db.staffFlag.create({ data: { registrationId: both.registrationId, type: "RESULT_CONFLICT" } });
    expect((await approve(admin.id, both.applicationId)).ok).toBe(true);
    expect(await db.staffFlag.count({ where: { ...flag, resolved: false } })).toBe(0);
    // Only the open one, and only claims.
    expect(await db.staffFlag.findUnique({ where: { id: old.id } })).toMatchObject({ resolvedById: null, resolvedAt: new Date("2026-11-01") });
    expect(await db.staffFlag.findUnique({ where: { id: conflict.id } })).toMatchObject({ resolved: false });

    const bySite = await existingForm(place(), { claims: true, withReceipt: false });
    await db.$transaction((tx) => coverRegistration(tx, { registrationId: bySite.registrationId, actor: { actorLabel: "Existing student form" }, why: "claim" }));
    expect(await claimOf(bySite.registrationId)).toMatchObject({ resolved: true, resolvedById: null });

    const closed = (await entries(COVER)).map(({ after }) => (after as { closedClaims?: string[] }).closedClaims?.length ?? 0);
    expect(closed).toEqual([1, 1, 1]);
    // Without an open claim there is nothing to say.
    await given(await existingForm(place()));
    expect((await entries(COVER)).at(-1)!.after).not.toHaveProperty("closedClaims");
  });

  it("answered by somebody else since the page was opened: nothing is given", async () => {
    const admin = await createStaff("ADMIN");
    const checked = await existingForm(place(), { claims: true });
    const claim = await claimOf(checked.registrationId);
    const input = await giveInput(admin.id, checked.studentId, { registrationId: checked.registrationId, claimId: claim.id });
    await resolveScholarshipClaim((await createStaff("SUPER_ADMIN")).id, claim.id);
    const refused = await giveScholarship(admin.id, input);
    expect(refused).toEqual({
      ok: false,
      error: expect.stringMatching(/^This claim was answered meanwhile by Test SUPER_ADMIN, .+\. Nothing was given\. Check it again\.$/),
    });

    const linked = await existingForm(place(), { claims: true, withReceipt: false });
    const second = await claimOf(linked.registrationId);
    const stale = await giveInput(admin.id, linked.studentId, { registrationId: linked.registrationId, claimId: second.id });
    await sendPaymentLink(admin.id, second.id);
    expect(await giveScholarship(admin.id, stale)).toMatchObject({ ok: false, error: expect.stringContaining("This claim was answered meanwhile by Test ADMIN") });
    // A claim of another registration doesn't count.
    const strange = await giveInput(admin.id, linked.studentId, { registrationId: linked.registrationId, claimId: claim.id });
    expect((await giveScholarship(admin.id, strange)).ok).toBe(false);
    expect(await db.scholarshipGrant.count()).toBe(0);
    // From the section it counts: the course still has to be paid.
    expect((await give(admin.id, linked.studentId, linked)).ok).toBe(true);
  });

  it("the other buttons say why, once the course is covered", async () => {
    const admin = await createStaff("ADMIN");
    const COVERED_BY_NOW = { ok: false, error: "A scholarship covers this course now. Nothing was changed." };
    const withReceipt = await given(await existingForm(place(), { claims: true }));
    expect(await resolveScholarshipClaim(admin.id, (await claimOf(withReceipt.registrationId)).id)).toEqual(COVERED_BY_NOW);
    const without = await given(await existingForm(place(), { claims: true, withReceipt: false }));
    expect(await sendPaymentLink(admin.id, (await claimOf(without.registrationId)).id)).toEqual(COVERED_BY_NOW);
    expect((await load(without.registrationId))!.paymentToken).toBeNull();
  });

  it("the box says what is on file: none, one but a repeated course, one, or one that ended", async () => {
    const labels = async (studentId: string) => (await getStudentPage(studentId))!.scholarshipClaims.map(({ label, detail }) => [label, detail]);
    const none = await existingForm(place(), { claims: true, withReceipt: false });
    expect(await labels(none.studentId)).toEqual([["Says they have a scholarship, but none is on file", null]]);

    const student = await somebody();
    const first = await given(await existingForm(place(), {}, student.id, courses.bible.id));
    await db.registration.update({ where: { id: first.registrationId }, data: { result: "FAILED" } });
    const again = await existingForm(next(), { claims: true, withReceipt: false }, student.id, courses.bible.id);
    const since = expect.stringMatching(/^Since \d+ \w+ \d{4}, given by Test ADMIN\.$/);
    expect(await labels(student.id)).toEqual([["Has a scholarship, but this is a repeated course", since]]);

    // Staff moved them to the next course: not a repeat any more.
    await moved(again.registrationId, nextTerm, courses.science);
    expect(await labels(student.id)).toEqual([["Has a scholarship, but it doesn't cover this course yet", since]]);

    const admin = await createStaff("ADMIN");
    await db.scholarshipGrant.updateMany({
      where: { studentId: student.id },
      data: { status: "REVOKED", revokedAt: new Date("2026-12-10T09:00:00Z"), revokedById: admin.id },
    });
    expect(await labels(student.id)).toEqual([["Had a scholarship that ended", "It ended 10 Dec 2026, by Test ADMIN."]]);
  });
});

describe("telling the student", () => {
  it("message 4 for a course covered directly, until it was used", async () => {
    const made = await given(await existingForm(place()));
    const admin = await createStaff("ADMIN");
    const message = (await coveredMessage(admin.id, made.registrationId))!;
    expect(message).toMatchObject({
      about: { registrationId: made.registrationId, receiptId: null, kind: "scholarshipCovers" },
      courseNameEn: "Science and Religion",
      termLabel: term.label,
      told: null,
    });
    const name = `${made.basic.firstName} Tadesse Wolde`;
    expect(message.texts.en.body).toBe(`Hello ${name}, your scholarship covers Science and Religion (${term.label}). You don't have to pay anything for this course.`);
    expect(message.texts.am.body).toBe(`ሰላም ${name}፣ የሳይንስ እና ሃይማኖት (${term.label}) ክፍያዎ በስኮላርሺፕዎ ተሸፍኗል። ለዚህ ኮርስ ምንም መክፈል አይጠበቅብዎትም።`);
    expect(JSON.stringify(message)).not.toContain(NOTE);

    expect((await recordStudentMessage(admin.id, message.about)).ok).toBe(true);
    expect((await coveredMessage(admin.id, made.registrationId))!.told).toMatchObject({ by: "Test ADMIN" });
    const section = (await studentScholarship(admin.id, made.studentId))!;
    expect(section.covered[0].told).toMatch(/^Message: \d+ \w+ by Test ADMIN$/);
  });

  it("covered by an approved application: message 1, never both", async () => {
    const made = await covered(await applied(place()));
    const admin = await createStaff("ADMIN");
    expect(await coveredMessage(admin.id, made.registrationId)).toBeNull();
    expect((await applicationMessage(admin.id, made.applicationId, "https://college.example"))!.about.kind).toBe("scholarshipApproved");
    const row = async () => (await studentScholarship(admin.id, made.studentId))!.covered[0];
    expect(await row()).toMatchObject({ applicationId: made.applicationId, told: "Not told yet" });
    await recordStudentMessage(admin.id, { registrationId: made.registrationId, receiptId: null, kind: "scholarshipCovers" });
    expect((await row()).told).toBe("Not told yet"); // the other message isn't this one
    await recordStudentMessage(admin.id, { registrationId: made.registrationId, receiptId: null, kind: "scholarshipApproved" });
    expect((await row()).told).toMatch(/^Message: /);
  });

  it("nothing for a course that isn't covered, and for one that is gone", async () => {
    const made = await existingForm(place());
    const admin = await createStaff("ADMIN");
    expect(await coveredMessage(admin.id, made.registrationId)).toBeNull();
    expect(await coveredMessage(admin.id, "nothing")).toBeNull();
  });
});

describe("history", () => {
  it("says who gave it, why and for which course; the note is nowhere but with the scholarship", async () => {
    const SECRET = "Zebra-Quilt";
    const direct = await given(await existingForm(place()), undefined, SECRET);
    const claimed = await existingForm(place(), { claims: true, withReceipt: false });
    await given(claimed, { registrationId: claimed.registrationId, claimId: (await claimOf(claimed.registrationId)).id }, SECRET);
    const student = await somebody();
    await given({ studentId: student.id, registrationId: "" }, { courseId: courses.bible.id }, SECRET);

    const lines = async (studentId: string) =>
      (await listStudentChangeHistory(studentId)).entries.map(({ summary, staffName, detail }) => [summary, staffName, detail]);
    expect(await lines(direct.studentId)).toEqual([
      ["Covered a course with a scholarship", "Test ADMIN", `Given by an Admin, without an application\nScience and Religion · ${term.label}`],
    ]);
    expect(await lines(claimed.studentId)).toEqual([
      ["Covered a course with a scholarship", "Test ADMIN", `Given for “I already have a scholarship”\nScience and Religion · ${term.label}`],
    ]);
    expect(await lines(student.id)).toEqual([["Gave a scholarship", "Test ADMIN", "Will cover Bible Study when they register."]]);
    const [waiting] = await entries(GIVE_SCHOLARSHIP);
    expect(waiting).toMatchObject({ entityType: "Student", entityId: student.id, after: { studentId: student.id, course: "Bible Study" } });
    expect(JSON.stringify(await db.auditEntry.findMany())).not.toContain(SECRET);
    expect(JSON.stringify([await getStudentPage(direct.studentId), await getStudentPage(student.id)])).not.toContain(SECRET);
  });

  it("undoing an approval still sees that a scholarship covers another course since", async () => {
    const paid = await existingForm(place());
    await setSilently(paid.studentId, "NOT_ACTIVE");
    const receiptId = await approveLastReceipt(paid);
    const admin = await createStaff("ADMIN");
    expect((await undoOffer(admin.id, receiptId))!.status).toMatchObject({ from: "ACTIVE", to: "NOT_ACTIVE" });
    // One that waits makes nobody Active, so it changes nothing here.
    await given(paid, { courseId: courses.apologetics.id });
    expect((await undoOffer(admin.id, receiptId))!.status).toMatchObject({ from: "ACTIVE", to: "NOT_ACTIVE" });

    const other = await given(await existingForm(next(), { claims: true, withReceipt: false }, paid.studentId, courses.apologetics.id));
    const { approvedAt, status } = (await undoOffer(admin.id, receiptId))!;
    expect(status).toMatchObject({ from: "ACTIVE", to: "ACTIVE" });
    const seen = { approvedAt, from: status.from, to: status.to };
    expect((await undoApproval(admin.id, receiptId, { reason: "Wrong student.", seen })).ok).toBe(true);
    expect(await statusOf(paid.studentId)).toBe("ACTIVE");
    expect((await load(other.registrationId))!.paymentStatus).toBe("COVERED_BY_SCHOLARSHIP");
  });
});

describe("cancelling, moving and deleting", () => {
  const waitsFor = async (studentId: string) => (await studentScholarship((await createStaff("ADMIN")).id, studentId))!.waiting?.text ?? null;

  it("a covered course that staff cancel waits again until they register", async () => {
    const made = await given(await existingForm(place()));
    expect((await staffCancel((await createStaff("ADMIN")).id, made.registrationId)).ok).toBe(true);
    expect(await grantsOf(made.studentId)).toMatchObject([{ registrationId: null, status: "ACTIVE", note: NOTE }]);
    expect(await waitsFor(made.studentId)).toBe("Will cover Science and Religion when they register.");
  });

  it("only the newest course says where it stands: cancelling an earlier one doesn't make it wait", async () => {
    const one = await given(await existingForm(place()));
    await given(await existingForm(next(), {}, one.studentId, courses.apologetics.id));
    await staffCancel((await createStaff("ADMIN")).id, one.registrationId);
    expect(await waitsFor(one.studentId)).toBeNull();
    const section = (await studentScholarship((await createStaff("ADMIN")).id, one.studentId))!;
    expect(section.covered.map(({ courseNameEn }) => courseNameEn)).toEqual(["Apologetics"]);
    expect(section.note).toBe(NOTE); // of the first one, whose course is gone
  });

  it("a covered course that staff move stays covered, for the new course", async () => {
    const made = await given(await existingForm(place()));
    await moved(made.registrationId, nextTerm, courses.apologetics);
    expect(await grantsOf(made.studentId)).toMatchObject([{ registrationId: made.registrationId, courseId: courses.apologetics.id }]);
  });

  it("moving another course leaves one that waits as it is", async () => {
    const made = await given(await existingForm(place()), { courseId: courses.apologetics.id });
    await moved(made.registrationId, nextTerm, courses.science);
    const [grant] = await grantsOf(made.studentId);
    expect(grant).toMatchObject({ registrationId: null, courseId: courses.apologetics.id, status: "ACTIVE" });
    // To the very course it waits for: staff read that it isn't covered, and an Admin decides.
    await moved(made.registrationId, nextTerm, courses.apologetics);
    expect(await grantsOf(made.studentId)).toEqual([grant]);
    expect(await waitsFor(made.studentId)).toBe("It is for Apologetics. They are registered for that course, but it isn't covered yet.");
  });

  it("a student with a scholarship that waits is never deleted with their registration by staff", async () => {
    const made = await newForm(place(), { applied: false });
    await decline(made.registrationId);
    const admin = await createStaff("ADMIN");
    const seen = await cancelSeen(made.registrationId);
    expect((await getStudentPage(made.studentId, { withDelete: true }))!.history[0].cancel).toMatchObject({ canDeleteStudent: true });
    await given(made, { courseId: courses.science.id });
    expect((await getStudentPage(made.studentId, { withDelete: true }))!.history[0].cancel).toMatchObject({ canDeleteStudent: false });
    expect(await staffCancel(admin.id, made.registrationId, seen, true)).toMatchObject({ ok: false, error: expect.stringContaining("can't be deleted") });
    expect((await staffCancel(admin.id, made.registrationId, seen)).ok).toBe(true);
    expect(await grantsOf(made.studentId)).toHaveLength(1);
  });

  it("nor when a new student cancels: the scholarship stays, with the student", async () => {
    const made = await newForm(place());
    await given(made, { courseId: courses.science.id });
    const other = await newForm(place());
    const [kept, deleted] = [await cancelNewFormByToken(made.editToken, nextNow()), await cancelNewFormByToken(other.editToken, nextNow())];
    expect([kept, deleted]).toEqual([{ ok: true, deletedStudent: false }, { ok: true, deletedStudent: true }]);
    expect(await load(made.registrationId)).toBeNull();
    expect(await grantsOf(made.studentId)).toMatchObject([{ courseId: courses.science.id, status: "ACTIVE", registrationId: null }]);
    expect(await db.student.count({ where: { id: other.studentId } })).toBe(0);
    expect(await db.auditEntry.count({ where: { action: "student.newForm.cancel", entityId: made.studentId } })).toBe(0);
    // Nothing on file any more: the first course would be their next one, but the scholarship stands.
    expect(await waitsFor(made.studentId)).toBe("Will cover Science and Religion when they register.");
  });

  it("a payment link that was sent before stays off the page once it is covered", async () => {
    const made = await linkSent(place());
    await given(made);
    expect((await listNotPaid()).total).toBe(0);
  });
});
