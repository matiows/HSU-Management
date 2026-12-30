import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelExistingFormByToken, editExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken } from "@/lib/new-student";
import { sendPaymentLink } from "@/lib/payment-link";
import { submitPaymentReceipt } from "@/lib/payment-page";
import { approveReceipt, declineReceipt } from "@/lib/payments";
import { GIVE_SCHOLARSHIP } from "@/lib/scholarship-give-rules";
import { giveScholarship } from "@/lib/scholarship-giving";
import { COVER } from "@/lib/scholarship-review-rules";
import { ensurePrivateBucket } from "@/lib/storage";
import { resolveScholarshipClaim } from "@/lib/students";
import { change, inputFor, somebody } from "./course-change-helpers";
import { addHistory, createCatalog, createTermWith, receipt, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { UNREADABLE, decline, existingForm, linkSent, load, newForm, nextNow, type Made, type Term } from "./registered-helpers";
import {
  applied,
  approve,
  cancelSeen,
  claimOf,
  declineIt,
  giveInput,
  grantsOf,
  pageSeen,
  queued,
  queuedAtStudent,
  staffCancel,
  statusOf,
  type For,
} from "./scholarship-helpers";

/**
 * Slice 8 ticket 03: an Admin gives a scholarship at the same moment as something else happens to the
 * student. Real calls against the database, in both orders: a student has one scholarship or none, and
 * whoever comes second reads why nothing happened.
 */

assertLocalSupabase(process.env);

const ROUNDS = 5;
const CANCELLED = { ok: false, error: "This registration was cancelled." };
const COVERED_BY_NOW = { ok: false, error: "A scholarship covers this course now. Nothing was changed." };
const APPLICATION_WAITS = { ok: false, error: "An application for this course waits for review. Decide it there. Nothing was given." };
const refused = (what: string) => ({ ok: false, error: `This changed since you opened it. ${what} Nothing was given. Check it again.` });
const HAS_ONE = refused("The student has a scholarship by now.");
const ALREADY_COVERED = { ok: false, error: expect.stringMatching(/^A scholarship covers this course by now: given by Test ADMIN, .+\. Nothing was changed\.$/) };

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
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-gives)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-gives)", startsOn: "2027-03-01" });
});

type Answer = { ok: boolean };

/** One scholarship or none, each covered course with its one row and its one line in History, nothing half done. */
async function expectWhole(studentId: string) {
  const student = await db.student.findUnique({ where: { id: studentId } });
  const grants = await grantsOf(studentId);
  const registrations = await db.registration.findMany({ where: { studentId } });
  if (!student) {
    expect([grants, registrations]).toEqual([[], []]);
    return { scholarships: 0, covered: [] as string[], waiting: 0 };
  }
  const first = grants.filter(({ carriedFromId }) => carriedFromId === null);
  expect(first.length).toBeLessThanOrEqual(1);
  expect(grants.every(({ status }) => status === "ACTIVE")).toBe(true);
  const covered = registrations.filter(({ paymentStatus }) => paymentStatus === "COVERED_BY_SCHOLARSHIP");
  expect(covered.map(({ id }) => id).sort()).toEqual(grants.flatMap(({ registrationId }) => registrationId ?? []).sort());
  for (const { id, termCourseId, amountDue, scholarshipPercent } of covered) {
    expect([amountDue, scholarshipPercent]).toEqual([0, 100]);
    const { courseId } = await db.termCourse.findUniqueOrThrow({ where: { id: termCourseId } });
    expect(grants.find(({ registrationId }) => registrationId === id)!.courseId).toBe(courseId);
    expect(await db.auditEntry.count({ where: { action: COVER, entityId: id } })).toBe(1);
    expect(await db.staffFlag.count({ where: { registrationId: id, resolved: false } })).toBe(0);
  }
  for (const { amountDue, feeAmount, scholarshipPercent } of registrations.filter((one) => !covered.includes(one))) {
    expect([amountDue, scholarshipPercent]).toEqual([feeAmount, 0]);
  }
  const waiting = await db.auditEntry.count({ where: { action: GIVE_SCHOLARSHIP, entityId: studentId } });
  expect(await db.auditEntry.count({ where: { action: COVER, before: { path: ["studentId"], equals: studentId } } })).toBe(grants.length - waiting);
  if (covered.length > 0) expect(await statusOf(studentId)).toBe("ACTIVE");
  return { scholarships: first.length, covered: covered.map(({ id }) => id), waiting };
}

/** An Admin with the popup open as things are now. */
async function giving(studentId: string, course: For) {
  const admin = await createStaff("ADMIN");
  const input = await giveInput(admin.id, studentId, course);
  return () => giveScholarship(admin.id, input);
}

/** Really at once, taking turns at who starts. */
const atOnce = async <A, B>(round: number, one: () => Promise<A>, other: () => Promise<B>): Promise<[A, B]> => {
  if (round % 2) return Promise.all([one(), other()]);
  const second = other();
  return Promise.all([one(), second]);
};

/** Gives while `other` happens to the same registration, several times: one of the two counts. */
async function rounds(make: () => Promise<{ made: Made; other: () => Promise<Answer>; course?: For }>) {
  for (let round = 0; round < ROUNDS; round++) {
    const { made, other, course = made } = await make();
    const [scholarship, rest] = await atOnce(round, await giving(made.studentId, course), other);
    expect([scholarship.ok, rest.ok].filter(Boolean)).toHaveLength(1);
    expect((await expectWhole(made.studentId)).scholarships).toBe(scholarship.ok ? 1 : 0);
  }
}

describe("two Admins at the same moment", () => {
  it("the same course: one gives it, the other reads who did", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const made = await existingForm(place());
      const results = await Promise.all([await giving(made.studentId, made), await giving(made.studentId, made), await giving(made.studentId, made)].map((go) => go()));
      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      for (const result of results) if (!result.ok) expect(result).toEqual(ALREADY_COVERED);
      expect(await expectWhole(made.studentId)).toMatchObject({ scholarships: 1, covered: [made.registrationId] });
    }
  });

  it("one from the claim, one from the section", async () => {
    for (const claimFirst of [true, false]) {
      const made = await existingForm(place(), { claims: true, withReceipt: false });
      const claim = await claimOf(made.registrationId);
      const fromClaim = await giving(made.studentId, { registrationId: made.registrationId, claimId: claim.id });
      const fromSection = await giving(made.studentId, made);
      const [first, second] = await (claimFirst ? queued(made.registrationId, fromClaim, fromSection) : queued(made.registrationId, fromSection, fromClaim));
      expect(first.ok).toBe(true);
      expect(second).toEqual(ALREADY_COVERED);
      expect(await expectWhole(made.studentId)).toMatchObject({ scholarships: 1, covered: [made.registrationId] });
      const entry = await db.auditEntry.findFirstOrThrow({ where: { action: COVER, entityId: made.registrationId } });
      expect(entry.after).toMatchObject({ why: claimFirst ? "claim" : "direct", closedClaims: [claim.id] });
    }
  });

  it("a course they are registered for, and the next one that waits", async () => {
    for (const registeredFirst of [true, false]) {
      const made = await existingForm(place());
      const now = await giving(made.studentId, made);
      const later = await giving(made.studentId, { courseId: courses.apologetics.id });
      const [first, second] = await (registeredFirst ? queuedAtStudent(made.studentId, now, later) : queuedAtStudent(made.studentId, later, now));
      expect(first.ok).toBe(true);
      expect(second).toEqual(HAS_ONE);
      expect(await expectWhole(made.studentId)).toMatchObject({ scholarships: 1, waiting: registeredFirst ? 0 : 1 });
      // The next try counts, with the same scholarship.
      if (!registeredFirst) {
        expect((await (await giving(made.studentId, made))()).ok).toBe(true);
        expect(await expectWhole(made.studentId)).toMatchObject({ scholarships: 1, covered: [made.registrationId] });
      }
    }
    for (let round = 0; round < ROUNDS; round++) {
      const made = await existingForm(place());
      const results = await atOnce(round, await giving(made.studentId, made), await giving(made.studentId, { courseId: courses.apologetics.id }));
      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      expect((await expectWhole(made.studentId)).scholarships).toBe(1);
    }
  });

  it("two courses they are registered for", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const one = await existingForm(place());
      const two = await existingForm(next(), {}, one.studentId, courses.apologetics.id);
      const results = await atOnce(round, await giving(one.studentId, one), await giving(one.studentId, two));
      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      expect(results.find(({ ok }) => !ok)).toEqual(HAS_ONE);
      expect((await expectWhole(one.studentId)).covered).toHaveLength(1);
    }
  });

  it("the next course twice", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const student = await somebody();
      const results = await atOnce(round, await giving(student.id, { courseId: courses.bible.id }), await giving(student.id, { courseId: courses.bible.id }));
      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      expect(results.find(({ ok }) => !ok)).toEqual(HAS_ONE);
      expect(await expectWhole(student.id)).toMatchObject({ scholarships: 1, waiting: 1 });
    }
  });
});

describe("an application is decided at the same moment", () => {
  it("approved: for the same course only the application counts, for the next course whichever comes first", async () => {
    const made = await applied(place());
    const admin = await createStaff("ADMIN");
    const seen = await pageSeen(admin.id, made.applicationId);
    const approving = () => approve(admin.id, made.applicationId, seen);
    expect(await (await giving(made.studentId, made))()).toEqual(APPLICATION_WAITS);
    const [first, second] = await queued(made.registrationId, approving, await giving(made.studentId, made));
    expect([first.ok, second]).toEqual([true, ALREADY_COVERED]);
    expect((await expectWhole(made.studentId)).scholarships).toBe(1);

    for (const approvalFirst of [true, false]) {
      const other = await applied(place());
      const page = await pageSeen(admin.id, other.applicationId);
      const approval = () => approve(admin.id, other.applicationId, page);
      const later = await giving(other.studentId, { courseId: courses.apologetics.id });
      const [one, two] = await (approvalFirst ? queuedAtStudent(other.studentId, approval, later) : queuedAtStudent(other.studentId, later, approval));
      expect(one.ok).toBe(true);
      const byNow = "This changed since you opened it. The student has a scholarship by now.";
      expect(two).toEqual(approvalFirst ? HAS_ONE : { ok: false, error: `${byNow} Nothing was approved. Check it again.` });
      expect((await expectWhole(other.studentId)).scholarships).toBe(1);
    }
  });

  it("declined: while it waits nothing is given; after that the Admin reads that they have to pay now", async () => {
    for (const declineFirst of [true, false]) {
      const made = await applied(place());
      const admin = await createStaff("ADMIN");
      const seen = await pageSeen(admin.id, made.applicationId);
      const declining = () => declineIt(admin.id, made.applicationId, seen);
      const give = await giving(made.studentId, made);
      const [first, second] = await (declineFirst ? queued(made.registrationId, declining, give) : queued(made.registrationId, give, declining));
      if (declineFirst) expect([first.ok, second]).toEqual([true, refused("The payment now says: Not paid.")]);
      else expect([first, second.ok]).toEqual([APPLICATION_WAITS, true]);
      expect((await expectWhole(made.studentId)).scholarships).toBe(0);
      expect((await (await giving(made.studentId, made))()).ok).toBe(true);
    }
  });
});

describe("a receipt at the same moment", () => {
  const lastReceipt = async ({ registrationId }: Made) => (await load(registrationId))!.payments.at(-1)!.id;

  it.each(["approved", "declined"] as const)("%s by a colleague: whichever comes first counts", async (review) => {
    const make = async () => {
      const made = await existingForm(place());
      const [assistant, receiptId] = [await createStaff("ASSISTANT"), await lastReceipt(made)];
      const other = () =>
        review === "approved" ? approveReceipt(assistant.id, receiptId, 1700, nextNow()) : declineReceipt(assistant.id, receiptId, 1700, UNREADABLE, nextNow());
      return { made, other };
    };
    const one = await make();
    const [given, late] = await queued(one.made.registrationId, await giving(one.made.studentId, one.made), one.other);
    expect([given.ok, late]).toEqual([true, COVERED_BY_NOW]);
    const two = await make();
    const [reviewed, refusal] = await queued(two.made.registrationId, two.other, await giving(two.made.studentId, two.made));
    expect([reviewed.ok, refusal]).toEqual([true, refused(`Their receipt was ${review} meanwhile.`)]);
    expect((await expectWhole(two.made.studentId)).scholarships).toBe(0);
    await rounds(make);
  });

  it("a new one, sent by the student: it isn't taken, without a reason, or the Admin reads that it came in", async () => {
    const make = async () => {
      const made = await linkSent(place());
      const upload = await receipt();
      return { made, other: () => submitPaymentReceipt(made.paymentToken, upload, nextNow()) };
    };
    const one = await make();
    const [given, late] = await queued(one.made.registrationId, await giving(one.made.studentId, one.made), one.other);
    expect([given.ok, late]).toEqual([true, { ok: false, code: "CLOSED" }]);
    expect((await load(one.made.registrationId))!.payments).toEqual([]);
    const two = await make();
    const [sent, refusal] = await queued(two.made.registrationId, two.other, await giving(two.made.studentId, two.made));
    expect([sent.ok, refusal]).toEqual([true, refused("The student sent a receipt meanwhile.")]);
    await rounds(make);
  });
});

describe("the student at the same moment", () => {
  type Edit = { made: Made; other: () => Promise<Answer>; /** What the Admin then reads. */ read: string };
  const edits = {
    "another term, Existing form": async () => {
      const made = await existingForm(place(), { claims: true, withReceipt: false });
      const edit = { termId: nextTerm.id, courseId: courses.science.id, hasScholarship: true };
      return { made, other: () => editExistingFormByToken(made.editToken, edit, nextNow()), read: `It is for Science and Religion, ${nextTerm.label} now.` };
    },
    "another term, New form": async () => {
      const made = await newForm(place());
      const edit = { ...made.basic, termId: nextTerm.id };
      return { made, other: () => editNewFormByToken(made.editToken, edit, nextNow()), read: `It is for Bible Study, ${nextTerm.label} now.` };
    },
    "takes the tick away and sends a receipt": async () => {
      const made = await existingForm(place(), { claims: true, withReceipt: false });
      const edit = { termId: term.id, courseId: courses.science.id, hasScholarship: false, ...(await receipt()) };
      return { made, other: () => editExistingFormByToken(made.editToken, edit, nextNow()), read: "The student sent a receipt meanwhile." };
    },
  } satisfies Record<string, () => Promise<Edit>>;

  it.each(Object.keys(edits) as (keyof typeof edits)[])("edits (%s): refused as an ended link, or the Admin reads what is different", async (which) => {
    const make: () => Promise<Edit> = edits[which];
    const one = await make();
    const [given, late] = await queued(one.made.registrationId, await giving(one.made.studentId, one.made), one.other);
    expect(given.ok).toBe(true);
    expect(late).toMatchObject({ ok: false, code: "EXPIRED", error: "This response can no longer be edited." });
    expect((await expectWhole(one.made.studentId)).covered).toEqual([one.made.registrationId]);

    const two = await make();
    const [edited, refusal] = await queued(two.made.registrationId, two.other, await giving(two.made.studentId, two.made));
    expect([edited.ok, refusal]).toEqual([true, refused(two.read)]);
    expect((await expectWhole(two.made.studentId)).scholarships).toBe(0);
    await rounds(make);
  });

  it("takes the tick away while the Admin answers the claim: it isn't open any more", async () => {
    const { made, other } = await edits["takes the tick away and sends a receipt"]();
    const claim = await claimOf(made.registrationId);
    const [edited, refusal] = await queued(made.registrationId, other, await giving(made.studentId, { registrationId: made.registrationId, claimId: claim.id }));
    expect(edited.ok).toBe(true);
    expect(refusal).toEqual({
      ok: false,
      error: "This claim isn't open any more. This changed since you opened it. The student sent a receipt meanwhile. Nothing was given. Check it again.",
    });
  });

  it.each(["new", "existing"] as const)("%s form, cancels: refused as an ended link, or there is nothing left to cover", async (form) => {
    const make = async () => {
      const made = form === "new" ? await newForm(place()) : await existingForm(place());
      const cancel = form === "new" ? cancelNewFormByToken : cancelExistingFormByToken;
      return { made, other: () => cancel(made.editToken, nextNow()) as Promise<Answer> };
    };
    const one = await make();
    const [given, late] = await queued(one.made.registrationId, await giving(one.made.studentId, one.made), one.other);
    expect(given.ok).toBe(true);
    expect(late).toMatchObject({ ok: false, code: "EXPIRED" });
    const two = await make();
    const [cancelled, refusal] = await queued(two.made.registrationId, two.other, await giving(two.made.studentId, two.made));
    expect([cancelled.ok, refusal]).toEqual([true, CANCELLED]);
    expect((await expectWhole(two.made.studentId)).scholarships).toBe(0);
    await rounds(make);
  });

  it("a new student cancels while one for their next course is given: never a scholarship without its student", async () => {
    const make = async () => {
      const made = await newForm(place());
      return { made, cancel: () => cancelNewFormByToken(made.editToken, nextNow()), later: await giving(made.studentId, { courseId: courses.science.id }) };
    };
    const one = await make();
    const [given, kept] = await queuedAtStudent(one.made.studentId, one.later, one.cancel);
    expect([given.ok, kept]).toEqual([true, { ok: true, deletedStudent: false }]);
    expect(await expectWhole(one.made.studentId)).toMatchObject({ scholarships: 1, waiting: 1 });
    const two = await make();
    const [deleted, refusal] = await queuedAtStudent(two.made.studentId, two.cancel, two.later);
    expect([deleted, refusal]).toEqual([{ ok: true, deletedStudent: true }, { ok: false, error: "That student is not in the directory." }]);
    for (let round = 0; round < ROUNDS; round++) {
      const { made, cancel, later } = await make();
      const [cancelled, scholarship] = await atOnce(round, cancel, later);
      expect(cancelled).toEqual({ ok: true, deletedStudent: !(await db.student.count({ where: { id: made.studentId } })) });
      expect((await expectWhole(made.studentId)).scholarships).toBe(scholarship.ok ? 1 : 0);
    }
  });

  it("registers for the very course: the Admin reads it, or the scholarship waits and the registration comes after", async () => {
    const make = async () => {
      const student = await somebody();
      await addHistory(student.id, courses.bible.id, "PASSED", "2026-02-01");
      return { studentId: student.id, submit: () => existingForm(place(), {}, student.id), later: await giving(student.id, { courseId: courses.science.id }) };
    };
    const one = await make();
    const [made, refusal] = await queuedAtStudent(one.studentId, one.submit, one.later);
    expect(refusal).toEqual(refused(`The student registered for Science and Religion, ${term.label} meanwhile.`));
    expect((await expectWhole(one.studentId)).scholarships).toBe(0);
    expect((await load(made.registrationId))!.paymentStatus).toBe("PENDING_REVIEW");

    const two = await make();
    const [given, after] = await queuedAtStudent(two.studentId, two.later, two.submit);
    expect(given.ok).toBe(true);
    // Nothing covers it by itself: the section says so, and the Admin decides.
    expect((await load(after.registrationId))!.paymentStatus).toBe("PENDING_REVIEW");
    expect(await expectWhole(two.studentId)).toMatchObject({ scholarships: 1, waiting: 1, covered: [] });
    for (let round = 0; round < ROUNDS; round++) {
      const { studentId, submit, later } = await make();
      const [, scholarship] = await atOnce(round, submit, later);
      if (!scholarship.ok) expect(scholarship.error).toContain("The student registered for Science and Religion");
      expect(await expectWhole(studentId)).toMatchObject({ scholarships: scholarship.ok ? 1 : 0, covered: [] });
    }
  });

  it("registers for another course while one is covered: both count", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const one = await existingForm(place());
      const submit = () => existingForm(next(), {}, one.studentId, courses.apologetics.id);
      const [scholarship, two] = await atOnce(round, await giving(one.studentId, one), submit);
      expect(scholarship.ok).toBe(true);
      expect((await load(two.registrationId))!.paymentStatus).toBe("PENDING_REVIEW");
      expect((await expectWhole(one.studentId)).covered).toEqual([one.registrationId]);
    }
  });
});

describe("staff at the same moment", () => {
  it("cancel it: the popup first has to say that a scholarship covers the course, or there is nothing left to cover", async () => {
    const make = async () => {
      const made = await existingForm(place(), { claims: true, withReceipt: false });
      const [assistant, seen] = [await createStaff("ASSISTANT"), await cancelSeen(made.registrationId)];
      return { made, other: () => staffCancel(assistant.id, made.registrationId, seen) };
    };
    const one = await make();
    const [given, late] = await queued(one.made.registrationId, await giving(one.made.studentId, one.made), one.other);
    const changed = "This registration changed. A scholarship covers the course now. Nothing was cancelled. Check it again.";
    expect([given.ok, late]).toEqual([true, { ok: false, error: changed }]);
    const two = await make();
    const [cancelled, refusal] = await queued(two.made.registrationId, two.other, await giving(two.made.studentId, two.made));
    expect([cancelled.ok, refusal]).toEqual([true, CANCELLED]);
    await rounds(make);
  });

  it("cancel it and delete the student, while one for the next course is given", async () => {
    const make = async () => {
      const made = await newForm(place(), { applied: true, withReceipt: false });
      const [admin, seen] = [await createStaff("ADMIN"), await cancelSeen(made.registrationId)];
      return { made, remove: () => staffCancel(admin.id, made.registrationId, seen, true), later: await giving(made.studentId, { courseId: courses.science.id }) };
    };
    const one = await make();
    const [given, late] = await queuedAtStudent(one.made.studentId, one.later, one.remove);
    expect(given.ok).toBe(true);
    expect(late).toMatchObject({ ok: false, error: expect.stringContaining("This student can't be deleted, because there is more on file about them.") });
    expect(await load(one.made.registrationId)).not.toBeNull();
    const two = await make();
    const [removed, refusal] = await queuedAtStudent(two.made.studentId, two.remove, two.later);
    expect([removed.ok, refusal]).toEqual([true, { ok: false, error: "That student is not in the directory." }]);
    for (let round = 0; round < ROUNDS; round++) {
      const { made, remove, later } = await make();
      const [scholarship, rest] = await atOnce(round, later, remove);
      expect([scholarship.ok, rest.ok].filter(Boolean)).toHaveLength(1);
      expect((await expectWhole(made.studentId)).scholarships).toBe(scholarship.ok ? 1 : 0);
    }
  });

  it("change the course or term: refused once, or the Admin reads the new one", async () => {
    const make = async () => {
      const made = await existingForm(place());
      const [teacher, input] = [await createStaff("TEACHER"), await inputFor(made.registrationId, nextTerm, courses.apologetics)];
      return { made, other: () => change(teacher.id, made.registrationId, nextTerm, courses.apologetics, input) };
    };
    const one = await make();
    const [given, late] = await queued(one.made.registrationId, await giving(one.made.studentId, one.made), one.other);
    const changed = "This registration changed. A scholarship covers the course now. Nothing was changed. Check it again.";
    expect([given.ok, late]).toEqual([true, { ok: false, error: changed }]);
    const two = await make();
    const [moved, refusal] = await queued(two.made.registrationId, two.other, await giving(two.made.studentId, two.made));
    expect([moved.ok, refusal]).toEqual([true, refused(`It is for Apologetics, ${nextTerm.label} now.`)]);
    await rounds(make);
  });

  it("change it while one for the next course is given: both count, one after the other", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const made = await existingForm(place());
      const [teacher, input] = [await createStaff("TEACHER"), await inputFor(made.registrationId, nextTerm, courses.science)];
      const later = await giving(made.studentId, { courseId: courses.apologetics.id });
      const [scholarship, rest] = await atOnce(round, later, () => change(teacher.id, made.registrationId, nextTerm, courses.science, input));
      expect([scholarship.ok, rest.ok]).toEqual([true, true]);
      expect(await expectWhole(made.studentId)).toMatchObject({ scholarships: 1, waiting: 1 });
    }
  });

  it("send the payment link: whichever comes first answers the claim", async () => {
    const make = async () => {
      const made = await existingForm(place(), { claims: true, withReceipt: false });
      const [admin, claim] = [await createStaff("SUPER_ADMIN"), await claimOf(made.registrationId)];
      const course = { registrationId: made.registrationId, claimId: claim.id };
      return { made, course, other: () => sendPaymentLink(admin.id, claim.id) };
    };
    const one = await make();
    const [given, late] = await queued(one.made.registrationId, await giving(one.made.studentId, one.course), one.other);
    expect([given.ok, late]).toEqual([true, COVERED_BY_NOW]);
    expect((await load(one.made.registrationId))!.paymentToken).toBeNull();
    const two = await make();
    const [sent, refusal] = await queued(two.made.registrationId, two.other, await giving(two.made.studentId, two.course));
    expect(sent.ok).toBe(true);
    expect(refusal).toEqual({
      ok: false,
      error: expect.stringMatching(
        /^This claim was answered meanwhile by Test SUPER_ADMIN, .+\. This changed since you opened it\. The payment now says: Not paid\. Nothing was given\. Check it again\.$/,
      ),
    });
    await rounds(make);
  });

  it("mark the claim as checked: whichever comes first answers it", async () => {
    const make = async () => {
      const made = await existingForm(place(), { claims: true });
      const [admin, claim] = [await createStaff("SUPER_ADMIN"), await claimOf(made.registrationId)];
      const course = { registrationId: made.registrationId, claimId: claim.id };
      return { made, course, other: () => resolveScholarshipClaim(admin.id, claim.id, "Asked by phone.") };
    };
    const one = await make();
    const [given, late] = await queued(one.made.registrationId, await giving(one.made.studentId, one.course), one.other);
    expect([given.ok, late]).toEqual([true, COVERED_BY_NOW]);
    expect((await claimOf(one.made.registrationId)).note ?? "").not.toContain("Asked by phone.");
    const two = await make();
    const [checked, refusal] = await queued(two.made.registrationId, two.other, await giving(two.made.studentId, two.course));
    expect(checked.ok).toBe(true);
    expect(refusal).toEqual({
      ok: false,
      error: expect.stringMatching(/^This claim was answered meanwhile by Test SUPER_ADMIN, .+\. Nothing was given\. Check it again\.$/),
    });
    await rounds(make);
  });
});

describe("a receipt that was declined earlier", () => {
  it("“Back to review” and giving: one of them counts", async () => {
    const { backToReview } = await import("@/lib/payments");
    await rounds(async () => {
      const made = await existingForm(place());
      const receiptId = await decline(made.registrationId);
      const admin = await createStaff("ADMIN");
      return { made, other: () => backToReview(admin.id, receiptId) };
    });
  });
});
