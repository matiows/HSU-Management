import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { changeCourse } from "@/lib/course-change";
import { markEnrolled } from "@/lib/enrollment";
import { submitExistingStudentForm } from "@/lib/existing-student";
import { cancelExistingFormByToken, editExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken } from "@/lib/new-student";
import { submitPaymentReceipt } from "@/lib/payment-page";
import { approveReceipt } from "@/lib/payments";
import { giveScholarship } from "@/lib/scholarship-giving";
import { END_SCHOLARSHIP, UNDO_SCHOLARSHIP } from "@/lib/scholarship-undo-rules";
import { approveApplication } from "@/lib/scholarships";
import { ensurePrivateBucket } from "@/lib/storage";
import { setStudentStatus } from "@/lib/students";
import { approve as approveLastReceipt, inputFor } from "./course-change-helpers";
import { createCatalog, createTermWith, receipt, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { declined, existingForm, load, newForm, nextNow, type Made, type Term } from "./registered-helpers";
import {
  applied,
  atOnce,
  cancelSeen,
  covered,
  ending,
  expectWholeIn,
  give,
  given,
  giveInput,
  grantsOf,
  hasEnded,
  onScholarship,
  pageSeen,
  queued,
  queuedAtStudent,
  staffCancel,
  standsAt,
  statusOf,
  takenBack,
  ticked,
  undoing,
} from "./scholarship-helpers";

/**
 * Slice 8 ticket 05: an undo or an ending at the same moment as something else. Real calls against the
 * database, in both orders: one of them counts first, nothing hangs, nothing is half done, and whoever comes
 * second reads what happened.
 */

assertLocalSupabase(process.env);

const ROUNDS = 5;
const COVERED = "COVERED_BY_SCHOLARSHIP";
let courses: Courses;
let term: Term;
let nextTerm: Term;
const place = () => ({ term, courses });
const next = () => ({ term: nextTerm, courses });
const whole = (studentId: string) => expectWholeIn([term.id, nextTerm.id], studentId);
const admin = () => createStaff("ADMIN");

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  const every = [courses.bible.id, courses.science.id, courses.apologetics.id];
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-undos)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-undos)", startsOn: "2027-03-01" });
});

type Answer = { ok: boolean; code?: string; error?: string };
type Click = () => Promise<Answer>;
const count = (action: string) => db.auditEntry.count({ where: { action } });

/** The site covered the next course; before that they were Deferred. The edit link is still open. */
const bySite = async () => {
  const student = await onScholarship(courses.bible, { result: "FAILED", status: "DEFERRED" });
  return ticked(place(), student.studentId, courses.science);
};
/** An Admin covered the course of a student from the New form, whose receipt waits. */
const byAdmin = async () => given(await newForm(place()));

describe("two clicks", () => {
  it("six Admins undo the same: it happens once, and the others read who did it", async () => {
    const made = await covered(await applied(place(), "existing", { withReceipt: true }));
    const before = await statusOf(made.studentId);
    const clicks = await Promise.all(Array.from({ length: 6 }, () => undoing(made.registrationId)));
    const results = await Promise.all(clicks.map((click) => click()));
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    for (const result of results) if (!result.ok) expect(result.error).toMatch(/^This was already undone by Test ADMIN, .+\. Nothing was changed\.$/);
    expect(await count(UNDO_SCHOLARSHIP)).toBe(1);
    await whole(made.studentId);
    expect([before, await statusOf(made.studentId)]).toEqual(["ACTIVE", "ACTIVE"]);
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", amountDue: 1700 });
  });

  it("six Admins end the same: it happens once", async () => {
    const { studentId } = await onScholarship(courses.bible);
    const clicks = await Promise.all(Array.from({ length: 6 }, () => ending(studentId)));
    const results = await Promise.all(clicks.map((click) => click()));
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    for (const result of results) if (!result.ok) expect(result.error).toMatch(/^This scholarship was already ended by Test ADMIN, .+\. Nothing was changed\.$/);
    expect(await count(END_SCHOLARSHIP)).toBe(1);
  });

  it("undone again just after it was covered again: the new one stays", async () => {
    const made = await given(await existingForm(place(), { claims: true }));
    const old = await undoing(made.registrationId);
    await takenBack(made.registrationId);
    const { id } = await admin();
    const input = await giveInput(id, made.studentId, made);
    const [covers, late] = await queued(made.registrationId, () => giveScholarship(id, input), old);
    expect([covers.ok, late]).toEqual([true, { ok: false, error: expect.stringMatching(/^The course was covered again since you opened this: given by Test ADMIN, /) }]);
    expect((await whole(made.studentId)).covered).toEqual([made.registrationId]);
  });
});

describe("an undo and an ending", () => {
  it("the first course: undone, and there is nothing to end; or ended first, and undone all the same", async () => {
    const one = await byAdmin();
    const [undone, nothing] = await queuedAtStudent(one.studentId, await undoing(one.registrationId), await ending(one.studentId));
    expect([undone.ok, nothing]).toEqual([true, { ok: false, error: expect.stringMatching(/^This scholarship was undone by Test ADMIN, .+\. Nothing was changed\.$/) }]);
    const two = await byAdmin();
    const [ended, then] = await queuedAtStudent(two.studentId, await ending(two.studentId), await undoing(two.registrationId));
    expect([ended.ok, then.ok]).toEqual([true, true]);
    for (const { studentId } of [one, two]) {
      expect(await whole(studentId)).toMatchObject({ covered: [], running: false });
      expect(await grantsOf(studentId)).toMatchObject([{ status: "REVOKED", undoneAt: expect.any(Date) }]);
    }
    for (let round = 0; round < ROUNDS; round++) {
      const made = await byAdmin();
      const [undo] = await atOnce(round, await undoing(made.registrationId), await ending(made.studentId));
      expect(undo.ok).toBe(true);
      expect(await whole(made.studentId)).toMatchObject({ covered: [], running: false });
    }
  });

  it("a course it was carried on to: the popup said that the scholarship stays, so ended first nothing is undone", async () => {
    const one = await bySite();
    const [undone, ended] = await queuedAtStudent(one.studentId, await undoing(one.registrationId), await ending(one.studentId));
    expect([undone.ok, ended.ok]).toEqual([true, true]);
    expect(await whole(one.studentId)).toMatchObject({ covered: [], running: false });
    const two = await bySite();
    const [first, refused] = await queuedAtStudent(two.studentId, await ending(two.studentId), await undoing(two.registrationId));
    expect([first.ok, refused]).toEqual([
      true,
      { ok: false, error: "This changed since you opened it. The scholarship itself ended meanwhile. Nothing was undone. Check it again." },
    ]);
    expect(await whole(two.studentId)).toMatchObject({ covered: [two.registrationId], running: false });
    for (let round = 0; round < ROUNDS; round++) {
      const made = await bySite();
      const [undo, end] = await atOnce(round, await undoing(made.registrationId), await ending(made.studentId));
      expect(end.ok).toBe(true);
      expect(await whole(made.studentId)).toMatchObject({ covered: undo.ok ? [] : [made.registrationId], running: false });
    }
  });
});

// ---------- Somebody else changes the same registration ----------

type Case = {
  make: () => Promise<Made>;
  /** With the page open as it is now. */
  other: (made: Made) => Promise<Click>;
  /** When the undo came first: what the other one gets, and how the registration stands. */
  undoFirst: { answer: unknown; stands: unknown };
  /** When the other one came first: what the Admin reads. `null`: it is undone all the same. */
  otherFirst: { reads: RegExp | null; stands: unknown };
  /** A third way, when they really come at once. */
  orElse?: { stands: unknown };
};
const CLAIM = { paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1700, openClaims: 1 };
const RECEIPT = { paymentStatus: "PENDING_REVIEW", amountDue: 1700, openClaims: 0 };
const IS_COVERED = { paymentStatus: COVERED, amountDue: 0, openClaims: 0 };
const OK = { ok: true };
const says = (error: RegExp) => ({ ok: false, error: expect.stringMatching(error) });
const edit = (into: () => Term, course: () => { id: string }, more: () => Promise<object> = async () => ({})) => async (made: Made): Promise<Click> => {
  const file = await more();
  return () => editExistingFormByToken(made.editToken, { termId: into().id, courseId: course().id, hasScholarship: true, ...file }, nextNow());
};

const CASES: Record<string, Case> = {
  "the student changes the term": {
    make: bySite,
    other: edit(() => nextTerm, () => courses.science),
    // With the tick the site covers it again (owner, 30 Dec 2026).
    undoFirst: { answer: OK, stands: IS_COVERED },
    otherFirst: { reads: /^This changed since you opened it\. It is for Science and Religion, .+ Winter 2 .+ Nothing was undone\. Check it again\.$/, stands: IS_COVERED },
  },
  "the student changes to a repeat": {
    make: bySite,
    other: edit(() => term, () => courses.bible),
    undoFirst: { answer: OK, stands: CLAIM },
    otherFirst: { reads: /^No scholarship covers this course any more\. Nothing was changed\.$/, stands: CLAIM },
  },
  "the student takes the claim back and sends a receipt": {
    make: bySite,
    other: edit(() => term, () => courses.science, async () => ({ hasScholarship: false, ...(await receipt()) })),
    undoFirst: { answer: OK, stands: RECEIPT },
    otherFirst: { reads: /^No scholarship covers this course any more\. Nothing was changed\.$/, stands: RECEIPT },
  },
  "the student cancels": {
    make: bySite,
    other: async (made) => () => cancelExistingFormByToken(made.editToken, nextNow()),
    undoFirst: { answer: OK, stands: null },
    otherFirst: { reads: /^This registration was cancelled\.$/, stands: null },
  },
  "the student cancels a course an Admin covered": {
    make: byAdmin,
    other: async (made) => () => cancelNewFormByToken(made.editToken, nextNow()),
    // Their link was read while the course was covered; the next try works.
    undoFirst: { answer: expect.objectContaining({ ok: false, code: "EXPIRED" }), stands: RECEIPT },
    otherFirst: { reads: null, stands: RECEIPT },
    orElse: { stands: null },
  },
  "staff cancel it": {
    make: bySite,
    other: async ({ registrationId }) => {
      const [{ id }, seen] = [await createStaff("ASSISTANT"), await cancelSeen(registrationId)];
      return () => staffCancel(id, registrationId, seen);
    },
    undoFirst: { answer: says(/The scholarship doesn't cover the course any more\. Nothing was cancelled\. Check it again\.$/), stands: CLAIM },
    otherFirst: { reads: /^This registration was cancelled\.$/, stands: null },
  },
  "staff cancel it and delete the student": {
    make: byAdmin,
    other: async ({ registrationId }) => {
      const [{ id }, seen] = [await admin(), await cancelSeen(registrationId)];
      return () => staffCancel(id, registrationId, seen, true);
    },
    undoFirst: { answer: says(/^A receipt is waiting for review\. Approve or decline it first\. Nothing was cancelled\.$/), stands: RECEIPT },
    otherFirst: { reads: null, stands: RECEIPT },
  },
  "staff change the course": {
    make: bySite,
    other: async ({ registrationId }) => {
      const [{ id }, input] = [await createStaff("TEACHER"), await inputFor(registrationId, nextTerm, courses.apologetics)];
      return () => changeCourse(id, registrationId, input, nextNow());
    },
    undoFirst: { answer: says(/The scholarship doesn't cover the course any more\..* Nothing was changed\. Check it again\.$/), stands: CLAIM },
    otherFirst: { reads: /^This changed since you opened it\. It is for Apologetics, .+ Winter 2 .+ Nothing was undone\. Check it again\.$/, stands: IS_COVERED },
  },
  "“Mark as enrolled”": {
    make: bySite,
    other: async ({ registrationId }) => {
      const [{ id }, { termCourseId }] = [await createStaff("TEACHER"), (await load(registrationId))!];
      return () => markEnrolled(id, [{ registrationId, termCourseId, name: "Marta" }], nextNow());
    },
    undoFirst: { answer: expect.objectContaining({}), stands: CLAIM },
    otherFirst: { reads: null, stands: CLAIM },
  },
  "an Assistant approves the receipt, from a page opened before it was covered": {
    make: byAdmin,
    other: async ({ registrationId }) => {
      const [{ id }, registration] = [await createStaff("ASSISTANT"), (await load(registrationId))!];
      return () => approveReceipt(id, registration.payments[0].id, 1700, nextNow());
    },
    undoFirst: { answer: expect.objectContaining(OK), stands: { ...RECEIPT, paymentStatus: "APPROVED" } },
    otherFirst: { reads: null, stands: RECEIPT },
  },
  "a Teacher sets the status": {
    make: bySite,
    other: async ({ studentId }) => {
      const { id } = await createStaff("TEACHER");
      return () => setStudentStatus(id, studentId, "NOT_ACTIVE");
    },
    undoFirst: { answer: expect.objectContaining(OK), stands: CLAIM },
    otherFirst: { reads: /^This changed since you opened it\. The student's status stays Not active, because someone changed it .+ Nothing was undone\. Check it again\.$/, stands: IS_COVERED },
  },
};

describe("an undo, while somebody else changes the same registration", () => {
  it.each(Object.entries(CASES))("%s", async (_what, { make, other, undoFirst, otherFirst }) => {
    const one = await make();
    const [undone, late] = await queuedAtStudent(one.studentId, await undoing(one.registrationId), await other(one));
    expect([undone.ok, late]).toEqual([true, undoFirst.answer]);
    const stands = await standsAt(one.registrationId);
    if (undoFirst.stands) expect(stands).toMatchObject(undoFirst.stands);
    else expect(stands).toBeNull();
    await whole(one.studentId);

    const two = await make();
    const click = await other(two);
    const undo = await undoing(two.registrationId);
    await click(); // counted, or refused because the course is covered
    const result = await undo();
    expect(result).toEqual(otherFirst.reads ? says(otherFirst.reads) : expect.objectContaining(OK));
    const then = await standsAt(two.registrationId);
    if (otherFirst.stands) expect(then).toMatchObject(otherFirst.stands);
    else expect(then).toBeNull();
    await whole(two.studentId);
  });

  it.each(Object.entries(CASES))("%s: really at once, one of the two ways it can end", async (_what, { make, other, ...ways }) => {
    for (let round = 0; round < ROUNDS; round++) {
      const made = await make();
      await atOnce(round, await undoing(made.registrationId), await other(made));
      const stands = await standsAt(made.registrationId);
      const possible = [ways.undoFirst, ways.otherFirst, ways.orElse].flatMap((way) => (way ? [way.stands && expect.objectContaining(way.stands)] : []));
      expect(possible).toContainEqual(stands);
      await whole(made.studentId);
    }
  });

  it("the student sends a receipt on their payment page, for a course the site covered", async () => {
    const make = async () => {
      const student = await onScholarship(courses.bible, { result: "FAILED", status: "DEFERRED" });
      const made = await declined(place(), "existing", { claims: true });
      // The same student as the site would cover: their receipt was declined, and then they changed the term.
      await db.registration.update({ where: { id: made.registrationId }, data: { studentId: student.studentId } });
      expect(await editExistingFormByToken(made.editToken, { termId: nextTerm.id, courseId: courses.science.id, hasScholarship: true }, nextNow())).toEqual(OK);
      expect((await standsAt(made.registrationId))!.paymentStatus).toBe(COVERED);
      const file = await receipt();
      return { ...made, studentId: student.studentId, send: () => submitPaymentReceipt(made.paymentToken, file, nextNow()) };
    };
    const one = await make();
    expect((await queued(one.registrationId, await undoing(one.registrationId), one.send)).map(({ ok }) => ok)).toEqual([true, true]);
    const two = await make();
    const [sent, late] = await queued(two.registrationId, two.send, await undoing(two.registrationId));
    expect([sent.ok, late]).toEqual([true, says(/^No scholarship covers this course any more\. Nothing was changed\.$/)]);
    for (const { registrationId, studentId } of [one, two]) {
      expect(await standsAt(registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", amountDue: 2000, openClaims: 1 });
      await whole(studentId);
    }
  });
});

// ---------- Another course of the same student ----------

describe("an undo of the first course, while the scholarship goes on to another one", () => {
  type Second = { registrationId?: string; click: Click };
  const SECOND: Record<string, { prepare: (studentId: string) => Promise<Second>; late: unknown }> = {
    "Submit for the next course": {
      prepare: async (studentId) => ({
        click: () => submitExistingStudentForm({ studentId, termId: nextTerm.id, courseId: courses.science.id, hasScholarship: true }, nextNow()),
      }),
      late: expect.objectContaining(OK), // a normal claim
    },
    "“Cover with their scholarship”": {
      prepare: async (studentId) => {
        const { registrationId } = await existingForm(next(), {}, studentId, courses.science.id);
        const { id } = await admin();
        const input = await giveInput(id, studentId, { registrationId });
        return { registrationId, click: () => giveScholarship(id, input) };
      },
      late: says(/^This changed since you opened it\. The student has no scholarship any more\. Nothing was given\. Check it again\.$/),
    },
    "an application is approved": {
      prepare: async (studentId) => {
        const { registrationId } = await existingForm(next(), { applied: true, withReceipt: false }, studentId, courses.science.id);
        const { id: applicationId } = await db.scholarshipApplication.findFirstOrThrow({ where: { registrationId } });
        const { id } = await admin();
        const seen = await pageSeen(id, applicationId);
        return { registrationId, click: () => approveApplication(id, applicationId, seen, nextNow()) };
      },
      late: says(/^This changed since you opened it\. The student has no scholarship any more\. Nothing was approved\. Check it again\.$/),
    },
  };

  it.each(Object.entries(SECOND))("%s: refused with the later course named, or undone first and nothing comes from it", async (_what, { prepare, late }) => {
    const one = await byAdmin();
    const first = await prepare(one.studentId);
    const [undone, answer] = await queuedAtStudent(one.studentId, await undoing(one.registrationId), first.click);
    expect([undone.ok, answer]).toEqual([true, late]);
    expect(await whole(one.studentId)).toMatchObject({ covered: [], running: false });

    const two = await byAdmin();
    const second = await prepare(two.studentId);
    const [went, refused] = await queuedAtStudent(two.studentId, second.click, await undoing(two.registrationId));
    expect([went.ok, refused]).toEqual([
      true,
      says(/^This changed since you opened it\. The scholarship went on to Science and Religion · .+Winter 2 .+\. Undo that course first\. Nothing was undone\.$/),
    ]);
    expect((await whole(two.studentId)).covered).toHaveLength(2);

    for (let round = 0; round < ROUNDS; round++) {
      const made = await byAdmin();
      const { click } = await prepare(made.studentId);
      const [undo] = await atOnce(round, await undoing(made.registrationId), click);
      expect(await whole(made.studentId)).toMatchObject(undo.ok ? { covered: [], running: false } : { covered: expect.arrayContaining([made.registrationId]), running: true });
    }
  });

  it("two courses of two scholarships are undone at once: neither waits for the other for ever", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const made = await byAdmin();
      await hasEnded(made.studentId);
      const second = await given(await existingForm(next(), {}, made.studentId, courses.science.id));
      const [one, other] = await atOnce(round, await undoing(made.registrationId), await undoing(second.registrationId));
      // The status of one may depend on the other: then its Admin looks again.
      expect(one.ok || other.ok).toBe(true);
      for (const [result, { registrationId }] of [[one, made], [other, second]] as const) if (!result.ok) await takenBack(registrationId);
      expect(await whole(made.studentId)).toMatchObject({ covered: [], running: false });
    }
  });

  it("another receipt of theirs is approved: the status fits what the popup said, or the Admin looks again", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const made = await byAdmin();
      const paid = await existingForm(next(), {}, made.studentId, courses.science.id);
      const [undo] = await atOnce<Answer, unknown>(round, await undoing(made.registrationId), () => approveLastReceipt(paid));
      if (!undo.ok) expect(undo.error).toMatch(/The student's status stays Active, because a payment of theirs was approved after this course was covered\./);
      expect(await statusOf(made.studentId)).toBe("ACTIVE");
      await whole(made.studentId);
    }
  });
});

describe("an ending", () => {
  it("while the course it waits for is submitted: covered before the end, or a normal claim", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const student = await db.student.create({ data: { firstName: `Liya${round}`, lastName: "Waits", source: "CSV_IMPORT", status: "DEFERRED" } });
      expect((await give((await admin()).id, student.id, { courseId: courses.bible.id })).ok).toBe(true);
      const submit = () => submitExistingStudentForm({ studentId: student.id, termId: term.id, courseId: courses.bible.id, hasScholarship: true }, nextNow());
      const [end, sent] = await atOnce(round, await ending(student.id), submit);
      expect([end.ok, sent.ok]).toEqual([true, true]);
      const { covered: now, running } = await whole(student.id);
      expect(running).toBe(false);
      expect(await statusOf(student.id)).toBe(now.length ? "ACTIVE" : "DEFERRED");
    }
  });

  it("while an Admin covers another course with it: covered and ended, or refused because there is none any more", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const made = await byAdmin();
      const { registrationId } = await existingForm(next(), {}, made.studentId, courses.science.id);
      const { id } = await admin();
      const input = await giveInput(id, made.studentId, { registrationId });
      const [end, covers] = await atOnce<Answer, Answer>(round, await ending(made.studentId), () => giveScholarship(id, input));
      expect(end.ok).toBe(true);
      if (!covers.ok) expect(covers.error).toMatch(/The student has no scholarship any more\. Nothing was given\. Check it again\.$/);
      expect(await whole(made.studentId)).toMatchObject({ running: false, covered: expect.objectContaining({ length: covers.ok ? 2 : 1 }) });
    }
  });

  it("while their only registration is cancelled, by staff who delete the student too, or by the student: they stay on file, and it ended", async () => {
    for (const byStaff of [true, false]) {
      for (let round = 0; round < ROUNDS; round++) {
        const made = await newForm(place(), { withReceipt: false, applied: true });
        expect((await give((await admin()).id, made.studentId, { courseId: courses.science.id })).ok).toBe(true);
        const [{ id }, seen] = [await admin(), await cancelSeen(made.registrationId)];
        const cancel: Click = byStaff ? () => staffCancel(id, made.registrationId, seen, true) : () => cancelNewFormByToken(made.editToken, nextNow());
        const [end, gone] = await atOnce(round, await ending(made.studentId), cancel);
        expect(end.ok).toBe(true);
        if (byStaff) expect(gone).toEqual(says(/^This student can't be deleted, because there is more on file/));
        else expect(gone).toEqual({ ok: true, deletedStudent: false });
        expect(await db.student.count({ where: { id: made.studentId } })).toBe(1);
        expect(await whole(made.studentId)).toMatchObject({ running: false });
      }
    }
  });
});
