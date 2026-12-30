import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { changeCourse } from "@/lib/course-change";
import { markEnrolled } from "@/lib/enrollment";
import { submitExistingStudentForm } from "@/lib/existing-student";
import { cancelExistingFormByToken, editExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { submitPaymentReceipt } from "@/lib/payment-page";
import { approveReceipt } from "@/lib/payments";
import { giveScholarship } from "@/lib/scholarship-giving";
import { COVER } from "@/lib/scholarship-review-rules";
import { ensurePrivateBucket } from "@/lib/storage";
import { setStudentStatus } from "@/lib/students";
import { inputFor } from "./course-change-helpers";
import { addHistory, createCatalog, createStudent, createTermWith, receipt, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { decline, existingForm, load, newForm, nextNow, type Made, type Term } from "./registered-helpers";
import { cancelSeen, ending, giveInput, grantsOf, onScholarship, queued, queuedAtStudent, staffCancel, standsAt, statusOf, ticked, type For } from "./scholarship-helpers";

/**
 * Slice 8 ticket 04: the site covers a course at the same moment as something else happens. Real calls
 * against the database, in both orders: nothing hangs, nothing is half done, and nothing is ever covered by
 * a scholarship that ended.
 */

assertLocalSupabase(process.env);

const ROUNDS = 5;
const COVERED = "COVERED_BY_SCHOLARSHIP";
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
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-nexts)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-nexts)", startsOn: "2027-03-01" });
});

type Answer = { ok: boolean; code?: string; error?: string };

/** Every covered course with its one row and nothing due, every other one with the full fee and its claim, and one scholarship at most. */
async function expectWhole(studentId: string) {
  const grants = await grantsOf(studentId);
  const registrations = await db.registration.findMany({ where: { studentId }, include: { flags: true, payments: true, termCourse: true } });
  expect(grants.filter(({ carriedFromId }) => carriedFromId === null).length).toBeLessThanOrEqual(1);
  const covered = registrations.filter(({ paymentStatus }) => paymentStatus === COVERED);
  expect(covered.map(({ id }) => id).sort()).toEqual(grants.flatMap(({ registrationId }) => registrationId ?? []).sort());
  for (const { id, termCourse, amountDue, scholarshipPercent, flags } of covered) {
    expect([amountDue, scholarshipPercent, flags.filter(({ resolved }) => !resolved)]).toEqual([0, 100, []]);
    const row = grants.find(({ registrationId }) => registrationId === id)!;
    expect(row.courseId).toBe(termCourse.courseId);
    // The line in the history that covered it is the one of this row.
    const entry = await db.auditEntry.findFirstOrThrow({ where: { action: COVER, entityId: id }, orderBy: { createdAt: "desc" } });
    expect((entry.after as { grantId: string }).grantId).toBe(row.id);
  }
  for (const { amountDue, feeAmount, scholarshipPercent, claimsSponsorship, paymentStatus, flags } of registrations.filter((one) => !covered.includes(one))) {
    expect([amountDue, scholarshipPercent]).toEqual([feeAmount, 0]);
    if (claimsSponsorship && paymentStatus === "AWAITING_SCHOLARSHIP") expect(flags.filter(({ resolved }) => !resolved)).toHaveLength(1);
  }
  // The course it covered first is in a term that is over.
  const now = covered.filter(({ termId }) => [term.id, nextTerm.id].includes(termId));
  return { covered: now.map(({ id }) => id), registrations: registrations.map(({ id }) => id), running: grants.some(({ status }) => status === "ACTIVE") };
}

/** Really at once, taking turns at who starts. */
const atOnce = async <A, B>(round: number, one: () => Promise<A>, other: () => Promise<B>): Promise<[A, B]> => {
  if (round % 2) return Promise.all([one(), other()]);
  const second = other();
  return Promise.all([one(), second]);
};

/** "I already have a scholarship", as the form sends it. */
const submit = (studentId: string, course: { id: string }, into = term) => () =>
  submitExistingStudentForm({ studentId, termId: into.id, courseId: course.id, hasScholarship: true }, nextNow());
const registered = (result: Awaited<ReturnType<ReturnType<typeof submit>>>) => {
  if (!result.ok) throw new Error(result.error);
  return result.value.registrationId;
};

async function giving(studentId: string, course: For) {
  const admin = await createStaff("ADMIN");
  const input = await giveInput(admin.id, studentId, course);
  return () => giveScholarship(admin.id, input);
}

/** They passed Bible Study, and have nothing. */
async function without() {
  const { id } = await createStudent({ firstName: `Lidia${randomUUID().slice(0, 8)}`, status: "DEFERRED" });
  await addHistory(id, courses.bible.id, "PASSED", "2026-01-01");
  return id;
}

describe("Submit", () => {
  it("while an Admin gives a scholarship that waits: covered, or the Admin reads that they registered", async () => {
    const one = await without();
    const [given, first] = await queuedAtStudent(one, await giving(one, { courseId: courses.science.id }), submit(one, courses.science));
    expect(given.ok).toBe(true);
    expect((await expectWhole(one)).covered).toEqual([registered(first)]);

    const two = await without();
    const [second, refused] = await queuedAtStudent(two, submit(two, courses.science), await giving(two, { courseId: courses.science.id }));
    expect(await standsAt(registered(second))).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", openClaims: 1 });
    expect(refused).toEqual({
      ok: false,
      error: `This changed since you opened it. The student registered for Science and Religion, ${term.label} meanwhile. Nothing was given. Check it again.`,
    });
    expect(await expectWhole(two)).toMatchObject({ covered: [], running: false });

    for (let round = 0; round < ROUNDS; round++) {
      const student = await without();
      const [scholarship, result] = await atOnce(round, await giving(student, { courseId: courses.science.id }), submit(student, courses.science));
      expect((await expectWhole(student)).covered).toEqual(scholarship.ok ? [registered(result)] : []);
    }
  });

  it("while the scholarship is ended: covered before the end, or a normal claim", async () => {
    const one = await onScholarship(courses.bible, { status: "DEFERRED" });
    const [covered, ended] = await queuedAtStudent(one.studentId, submit(one.studentId, courses.science), await ending(one.studentId));
    expect(ended.ok).toBe(true);
    // A course already covered stays covered.
    expect(await standsAt(registered(covered))).toMatchObject({ paymentStatus: COVERED, amountDue: 0, openClaims: 0 });
    expect((await grantsOf(one.studentId)).map(({ status }) => status)).toEqual(["REVOKED", "REVOKED"]);

    const two = await onScholarship(courses.bible, { status: "DEFERRED" });
    const [, late] = await queuedAtStudent(two.studentId, await ending(two.studentId), submit(two.studentId, courses.science));
    expect(await standsAt(registered(late))).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1700, openClaims: 1 });
    expect([await statusOf(two.studentId), (await grantsOf(two.studentId)).length]).toEqual(["DEFERRED", 1]);

    for (let round = 0; round < ROUNDS; round++) {
      const { studentId } = await onScholarship(courses.bible);
      const [result, end] = await atOnce(round, submit(studentId, courses.science), await ending(studentId));
      expect(end.ok).toBe(true);
      const { covered, running } = await expectWhole(studentId);
      const rows = await grantsOf(studentId);
      expect([covered.length, running]).toEqual([rows.length - 1, false]);
      expect((await standsAt(registered(result)))!.paymentStatus).toBe(covered.length ? COVERED : "AWAITING_SCHOLARSHIP");
    }
  });

  it("twice for the same term: one registration, covered once", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { studentId } = await onScholarship(courses.bible);
      const results = await atOnce(round, submit(studentId, courses.science), submit(studentId, courses.science));
      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      expect(results.find(({ ok }) => !ok)).toMatchObject({ code: "ALREADY_REGISTERED" });
      expect((await expectWhole(studentId)).covered).toHaveLength(1);
      expect(await grantsOf(studentId)).toHaveLength(2);
    }
  });

  it("twice for two terms: the second time it isn't the next course any more, so an Admin decides", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { studentId } = await onScholarship(courses.bible);
      const results = await atOnce(round, submit(studentId, courses.science), submit(studentId, courses.science, nextTerm));
      const ids = results.map(registered);
      const { covered, registrations } = await expectWhole(studentId);
      expect([covered.length, registrations.filter((id) => ids.includes(id)).length]).toEqual([1, 2]);
      const stands = await Promise.all(ids.map(standsAt));
      expect(stands.map((one) => one!.paymentStatus).sort()).toEqual(["AWAITING_SCHOLARSHIP", COVERED]);
      expect(await grantsOf(studentId)).toHaveLength(2);
    }
  });

  it("while staff cancel their only course and delete the student: gone, or staff read that there is more on file", async () => {
    const make = async () => {
      const made = await newForm(place(), { withReceipt: false, applied: true });
      const [admin, seen] = [await createStaff("ADMIN"), await cancelSeen(made.registrationId)];
      return { made, remove: () => staffCancel(admin.id, made.registrationId, seen, true), register: submit(made.studentId, courses.science, nextTerm) };
    };
    const one = await make();
    const [removed, late] = await queuedAtStudent(one.made.studentId, one.remove, one.register);
    expect([removed.ok, late]).toEqual([true, expect.objectContaining({ ok: false, code: "MISSING", error: "Student not found." })]);
    expect([await db.student.count({ where: { id: one.made.studentId } }), await db.registration.count({ where: { studentId: one.made.studentId } })]).toEqual([0, 0]);

    const two = await make();
    const [kept, refused] = await queuedAtStudent(two.made.studentId, two.register, two.remove);
    expect([kept.ok, refused]).toEqual([true, { ok: false, error: expect.stringMatching(/^This student can't be deleted, because there is more on file/) }]);
    for (let round = 0; round < ROUNDS; round++) {
      const { made, remove, register } = await make();
      const [gone, result] = await atOnce(round, remove, register);
      expect([gone.ok, result.ok].filter(Boolean)).toHaveLength(1);
      expect(await db.student.count({ where: { id: made.studentId } })).toBe(gone.ok ? 0 : 1);
    }
  });
});

/** What the student does on their edit link, for a course that the site covered. */
const DOES = {
  "changes the term": (made: Made) => (): Promise<Answer> => editExistingFormByToken(made.editToken, { termId: nextTerm.id, courseId: courses.science.id, hasScholarship: true }, nextNow()),
  "changes to a repeat": (made: Made) => (): Promise<Answer> => editExistingFormByToken(made.editToken, { termId: term.id, courseId: courses.bible.id, hasScholarship: true }, nextNow()),
  cancels: (made: Made) => (): Promise<Answer> => cancelExistingFormByToken(made.editToken, nextNow()),
};
type Does = keyof typeof DOES;
const EVERY = Object.keys(DOES) as Does[];

/** What staff do to the same registration, with the page open as it is now. */
const STAFF = {
  "a staff cancel": async ({ registrationId }: Made) => {
    const [staff, seen] = [await createStaff("ASSISTANT"), await cancelSeen(registrationId)];
    return (): Promise<Answer> => staffCancel(staff.id, registrationId, seen);
  },
  "a staff course change": async ({ registrationId }: Made) => {
    const [staff, input] = [await createStaff("TEACHER"), await inputFor(registrationId, nextTerm, courses.apologetics)];
    return (): Promise<Answer> => changeCourse(staff.id, registrationId, input, nextNow());
  },
  "“Mark as enrolled”": async ({ registrationId }: Made) => {
    const [staff, { termCourseId }] = [await createStaff("TEACHER"), (await load(registrationId))!];
    return (): Promise<Answer> => markEnrolled(staff.id, [{ registrationId, termCourseId, name: "Marta" }], nextNow());
  },
};
type Staff = keyof typeof STAFF;

const covering = async () => {
  const student = await onScholarship(courses.bible, { result: "FAILED", status: "DEFERRED" });
  return ticked(place(), student.studentId, courses.science);
};
/** The status fits what is on file, or staff cancelled the course, which leaves the student as they are. */
const expectStatus = async (studentId: string, covered: number, staffCancelled = false) =>
  expect(await statusOf(studentId)).toBe(covered > 0 || staffCancelled ? "ACTIVE" : "DEFERRED");

describe("the student's edit or cancel, and staff", () => {
  const CASES = EVERY.flatMap((does) => (Object.keys(STAFF) as Staff[]).map((staff) => [does, staff] as const));
  /** What the student reads when staff came first. */
  const LATE: Record<Staff, Record<"edit" | "cancel", string>> = {
    "a staff cancel": { edit: "EXPIRED", cancel: "MISSING" },
    "a staff course change": { edit: "MOVED", cancel: "MOVED" },
    "“Mark as enrolled”": { edit: "EXPIRED", cancel: "EXPIRED" },
  };

  it.each(CASES)("the student %s, %s", async (does, staff) => {
    const staffFirst = await covering();
    const [done, late] = await queued(staffFirst.registrationId, await STAFF[staff](staffFirst), DOES[does](staffFirst));
    expect(done.ok).toBe(true);
    expect(late).toMatchObject({ ok: false, code: LATE[staff][does === "cancels" ? "cancel" : "edit"] });
    const after = await expectWhole(staffFirst.studentId);
    const cancelled = staff === "a staff cancel";
    expect(after.covered).toHaveLength(cancelled ? 0 : 1);
    await expectStatus(staffFirst.studentId, after.covered.length, cancelled);

    const studentFirst = await covering();
    const [answer, refused] = await queued(studentFirst.registrationId, DOES[does](studentFirst), await STAFF[staff](studentFirst));
    expect(answer).toEqual({ ok: true });
    // One plain sentence about what is different, and that nothing was done.
    expect(refused.ok).toBe(false);
    expect(refused.error).toMatch(/(Nothing was (changed|cancelled|marked)|Reload)/);
    expect(refused.error).toMatch(does === "cancels" ? /cancelled/ : does === "changes the term" ? /Winter 2/ : /Bible Study/);
    const then = await expectWhole(studentFirst.studentId);
    expect(then.covered).toHaveLength(does === "changes the term" ? 1 : 0);
    await expectStatus(studentFirst.studentId, then.covered.length);

    for (let round = 0; round < ROUNDS; round++) {
      const made = await covering();
      const [one, other] = await atOnce(round, DOES[does](made), await STAFF[staff](made));
      expect([one.ok, other.ok].filter(Boolean)).toHaveLength(1);
      const { covered } = await expectWhole(made.studentId);
      await expectStatus(made.studentId, covered.length, cancelled && other.ok);
    }
  });
});

describe("the student's edit or cancel, and the scholarship", () => {
  it.each(EVERY)("the student %s while it is ended: a covered course stays covered, and an ended one covers nothing new", async (does) => {
    for (const endFirst of [true, false]) {
      const made = await covering();
      const end = await ending(made.studentId);
      const [one, two] = await (endFirst ? queuedAtStudent(made.studentId, end, DOES[does](made)) : queuedAtStudent(made.studentId, DOES[does](made), end));
      expect([one.ok, two.ok]).toEqual([true, true]);
      const { covered, running } = await expectWhole(made.studentId);
      expect([covered.length, running]).toEqual([does === "changes the term" ? 1 : 0, false]);
      await expectStatus(made.studentId, covered.length);
    }
    for (let round = 0; round < ROUNDS; round++) {
      const made = await covering();
      const results = await atOnce(round, DOES[does](made), await ending(made.studentId));
      expect(results.every(({ ok }) => ok)).toBe(true);
      expect((await expectWhole(made.studentId)).running).toBe(false);
    }
  });

  it("the student changes from a repeat to the next course while it is ended: covered before the end, or the claim stays open", async () => {
    const make = async () => {
      const { studentId } = await onScholarship(courses.bible, { result: "FAILED", status: "DEFERRED" });
      const made = await ticked(place(), studentId, courses.bible);
      return { made, edit: () => editExistingFormByToken(made.editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: true }, nextNow()) };
    };
    for (const endFirst of [true, false]) {
      const { made, edit } = await make();
      const end = await ending(made.studentId);
      await (endFirst ? queuedAtStudent(made.studentId, end, edit) : queuedAtStudent(made.studentId, edit, end));
      const { covered } = await expectWhole(made.studentId);
      expect(covered).toHaveLength(endFirst ? 0 : 1);
      await expectStatus(made.studentId, covered.length);
    }
    for (let round = 0; round < ROUNDS; round++) {
      const { made, edit } = await make();
      await atOnce(round, edit, await ending(made.studentId));
      const { covered } = await expectWhole(made.studentId);
      await expectStatus(made.studentId, covered.length);
    }
  });

  it("an Admin covers the repeat while the student changes it to the next course: one scholarship covers one of the two", async () => {
    const make = async () => {
      const { studentId } = await onScholarship(courses.bible, { result: "FAILED", status: "DEFERRED" });
      const made = await ticked(place(), studentId, courses.bible);
      const edit = () => editExistingFormByToken(made.editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: true }, nextNow());
      return { made, edit, cover: await giving(studentId, made) };
    };
    const one = await make();
    const [given, late] = await queued(one.made.registrationId, one.cover, one.edit);
    expect([given.ok, late]).toEqual([true, expect.objectContaining({ ok: false, code: "EXPIRED", error: "This response can no longer be edited." })]);
    expect((await expectWhole(one.made.studentId)).covered).toHaveLength(1);

    const two = await make();
    const [edited, refused] = await queued(two.made.registrationId, two.edit, two.cover);
    expect(edited).toEqual({ ok: true });
    expect(refused).toEqual({ ok: false, error: expect.stringMatching(/^A scholarship covers this course by now: given by the site, .+\. Nothing was changed\.$/) });
    expect((await expectWhole(two.made.studentId)).covered).toHaveLength(1);
    for (let round = 0; round < ROUNDS; round++) {
      const { made, edit, cover } = await make();
      const results: Answer[] = await atOnce(round, edit, cover);
      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      expect((await expectWhole(made.studentId)).covered).toHaveLength(1);
    }
  });

  it("two courses of theirs at once: the edit of one, and a Submit for the other", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { studentId } = await onScholarship(courses.bible, { result: "FAILED" });
      const made = await ticked(place(), studentId, courses.bible);
      const edit = () => editExistingFormByToken(made.editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: true }, nextNow());
      const [edited, second] = await atOnce(round, edit, submit(studentId, courses.science, nextTerm));
      expect([edited.ok, second.ok]).toEqual([true, true]);
      // Science once as the next course, and once more as one that an Admin decides about.
      expect((await expectWhole(studentId)).covered).toHaveLength(1);
    }
  });

  it("an edit into the term that a Submit takes at the same moment: one of the two has it", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const made = await covering();
      const [edited, submitted] = await atOnce(round, DOES["changes the term"](made), submit(made.studentId, courses.bible, nextTerm));
      expect([edited.ok, submitted.ok].filter(Boolean)).toHaveLength(1);
      if (!edited.ok) expect(edited.code).toBe("INELIGIBLE_TERM");
      if (!submitted.ok) expect(submitted.code).toBe("ALREADY_REGISTERED");
      await expectWhole(made.studentId);
    }
  });
});

describe("a receipt and a status at the same moment", () => {
  it("a receipt on the payment page while an edit has the site cover the course: it is always taken, and then nothing covers it", async () => {
    const make = async () => {
      const { studentId } = await onScholarship(courses.bible, { status: "DEFERRED" });
      const made = await ticked(place(), studentId, courses.science, { withReceipt: true });
      await decline(made.registrationId);
      const { paymentToken } = (await load(made.registrationId))!;
      const upload = await receipt();
      return { made, pay: () => submitPaymentReceipt(paymentToken!, upload, nextNow()) };
    };
    for (const payFirst of [true, false]) {
      const { made, pay } = await make();
      const edit = DOES["changes the term"](made);
      const [one, two] = await (payFirst ? queued(made.registrationId, pay, edit) : queued(made.registrationId, edit, pay));
      expect([one, two]).toEqual([{ ok: true }, { ok: true }]);
      expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", amountDue: 2000, feeAmount: 2000, scholarshipPercent: 0 });
      expect((await load(made.registrationId))!.payments.map(({ status, amountExpected }) => [status, amountExpected])).toEqual([["DECLINED", 1700], ["PENDING", 2000]]);
      expect((await expectWhole(made.studentId)).covered).toEqual([]);
      await expectStatus(made.studentId, 0);
    }
  });

  it.each(["cancels", "changes to a repeat"] as const)("the student %s while staff set the status: what staff set stays", async (does) => {
    const make = async () => {
      const [made, teacher] = [await covering(), await createStaff("TEACHER")];
      return { made, set: () => setStudentStatus(teacher.id, made.studentId, "NOT_ACTIVE") };
    };
    for (const staffFirst of [true, false]) {
      const { made, set } = await make();
      const go = DOES[does](made);
      const [one, two] = await (staffFirst ? queuedAtStudent<Answer, Answer>(made.studentId, set, go) : queuedAtStudent<Answer, Answer>(made.studentId, go, set));
      expect([one.ok, two.ok, await statusOf(made.studentId)]).toEqual([true, true, "NOT_ACTIVE"]);
    }
    for (let round = 0; round < ROUNDS; round++) {
      const { made, set } = await make();
      const [done, changed] = await atOnce(round, DOES[does](made), set);
      expect([done.ok, changed.ok, await statusOf(made.studentId)]).toEqual([true, true, "NOT_ACTIVE"]);
    }
  });

  it.each(["cancels", "changes to a repeat"] as const)("the student %s while a payment for another course is approved: that keeps them Active", async (does) => {
    for (const approvalFirst of [true, false]) {
      const made = await covering();
      const other = (await load((await existingForm({ term: nextTerm, courses }, {}, made.studentId, courses.apologetics.id)).registrationId))!;
      const assistant = await createStaff("ASSISTANT");
      const approve = () => approveReceipt(assistant.id, other.payments[0].id, 2000, nextNow());
      const go = DOES[does](made);
      const [one, two] = await (approvalFirst ? queuedAtStudent<Answer, Answer>(made.studentId, approve, go) : queuedAtStudent<Answer, Answer>(made.studentId, go, approve));
      expect([one.ok, two.ok, await statusOf(made.studentId)]).toEqual([true, true, "ACTIVE"]);
    }
  });
});
