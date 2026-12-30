import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { changeCourse } from "@/lib/course-change";
import { markEnrolled, markNotEnrolled } from "@/lib/enrollment";
import { submitExistingStudentForm } from "@/lib/existing-student";
import { cancelExistingFormByToken, editExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken } from "@/lib/new-student";
import { submitPaymentReceipt } from "@/lib/payment-page";
import { approveReceipt } from "@/lib/payments";
import { cancelRegistration } from "@/lib/registration-cancel";
import { ensurePrivateBucket } from "@/lib/storage";
import { saveStudentResults, setRegistrationResult } from "@/lib/students";
import { changeEntries, inputFor, moved, placeOf, tick } from "./course-change-helpers";
import { createCatalog, createTermWith, otherFile, receipt, registerIn, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { FORMS, declined, existingForm, forms, load, meanwhile, newForm, nextNow, type Term } from "./registered-helpers";

/** Slice 7 ticket 08: a change of course or term, and something else at the same moment. */

assertLocalSupabase(process.env);

const ROUNDS = 12;
const GONE = "This registration was already cancelled. Nothing was changed.";

let courses: Courses;
let term: Term;
let other: Term;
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
  // The same fee, so that no amount stands in the way of the other one.
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-race)", startsOn: "2027-01-04" });
  other = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 2 (test-race)", startsOn: "2027-03-01" });
});

const CLEARLY_FIRST = 250;

/**
 * Runs both at once. Each is clearly first once, or a slow computer might never show one of the two
 * orders; in the other rounds one and then the other is a little ahead.
 */
async function race<A, B>(round: number, one: () => Promise<A>, two: () => Promise<B>, step = 4): Promise<[A, B]> {
  // In ms: from two well ahead to one well ahead.
  const ahead = [CLEARLY_FIRST, -CLEARLY_FIRST][round] ?? ((round % 6) - 2) * step;
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
  return Promise.all([wait(-ahead).then(one), wait(ahead).then(two)]);
}

/** Counts who won, so a test that never saw one of the two orders says so. */
function tally() {
  const wins = { change: 0, other: 0 };
  return { add: (changed: boolean) => (wins[changed ? "change" : "other"] += 1), both: () => expect(wins.change * wins.other, JSON.stringify(wins)).toBeGreaterThan(0) };
}

describe("exactly one of the two counts", () => {
  it("whoever holds the registration first: a tick, an untick, an approval, a result, a cancel, another course", { timeout: 15_000 }, async () => {
    const staff = await createStaff("ADMIN");
    const update = (id: string, data: Prisma.RegistrationUncheckedUpdateInput) => (tx: Prisma.TransactionClient) => tx.registration.update({ where: { id }, data });
    const cases: [string, boolean, (id: string) => (tx: Prisma.TransactionClient) => Promise<unknown>, string][] = [
      ["tick", false, (id) => update(id, { enrolledOnHsuAt: new Date(), enrolledOnHsuById: staff.id }), "This registration changed. The student was marked as enrolled on HSU meanwhile. Nothing was changed. Check it again."],
      ["untick", true, (id) => update(id, { enrolledOnHsuAt: null, enrolledOnHsuById: null }), "This registration changed. The student isn't marked as enrolled on HSU any more. Nothing was changed. Check it again."],
      ["approval", false, (id) => update(id, { paymentStatus: "APPROVED" }), "This registration changed. The payment was approved meanwhile. Nothing was changed. Check it again."],
      ["result", false, (id) => update(id, { result: "PASSED" }), "This course already has a result: Passed, so the course and term can't be changed. Nothing was changed."],
      ["another course", false, (id) => update(id, { termCourseId: placeOf(term, courses.bible) }), `This registration changed. It is for Bible Study, ${term.label} now. Nothing was changed. Check it again.`],
      [
        "cancel",
        false,
        (id) => async (tx) => {
          await tx.paymentSubmission.deleteMany({ where: { registrationId: id } });
          await tx.registration.delete({ where: { id } });
        },
        GONE,
      ],
    ];
    for (const [what, enrolled, first, error] of cases) {
      const made = await existingForm(place());
      if (enrolled) await tick(made);
      const input = await inputFor(made.registrationId, other, courses.apologetics);
      const result = await meanwhile(made.registrationId, () => changeCourse(staff.id, made.registrationId, input, nextNow()), first(made.registrationId));
      expect([what, result]).toEqual([what, { ok: false, error }]);
      expect(await changeEntries(made.registrationId)).toEqual([]);
    }
  });

  it.each(FORMS)("%s form: the student's own edit", async (form) => {
    const staff = await createStaff("TEACHER");
    const wins = tally();
    for (let round = 0; round < ROUNDS; round++) {
      const made = await forms[form](place(), { upload: { bytes: otherFile() } });
      const input = await inputFor(made.registrationId, term, courses.apologetics);
      const edit = (): Promise<{ ok: true } | { ok: false; code: string }> =>
        form === "new"
          ? editNewFormByToken(made.editToken, { ...made.basic, termId: other.id, seenTermCourseId: made.termCourseId }, nextNow())
          : editExistingFormByToken(
              made.editToken,
              { termId: other.id, courseId: courses.science.id, hasScholarship: false, seenTermCourseId: made.termCourseId },
              nextNow(),
            );
      const [changed, edited] = await race(round, () => changeCourse(staff.id, made.registrationId, input, nextNow()), edit);
      expect(changed.ok).toBe(!edited.ok);
      wins.add(changed.ok);
      if (!changed.ok) expect(changed.error).toMatch(/^This registration changed\. It is for .+ now\. Nothing was changed\. Check it again\.$/);
      if (!edited.ok) expect(edited.code).toBe("MOVED");
      const now = (await load(made.registrationId))!;
      expect(now.termCourseId).toBe(changed.ok ? placeOf(term, courses.apologetics) : placeOf(other, form === "new" ? courses.bible : courses.science));
      expect(now.termId).toBe(changed.ok ? term.id : other.id);
      expect(await changeEntries(made.registrationId)).toHaveLength(changed.ok ? 1 : 0);
    }
    wins.both();
  });

  it.each(FORMS)("%s form: the student's own cancel", async (form) => {
    const staff = await createStaff("TEACHER");
    const wins = tally();
    const own = form === "new" ? cancelNewFormByToken : cancelExistingFormByToken;
    for (let round = 0; round < ROUNDS; round++) {
      const made = await forms[form](place(), { upload: { bytes: otherFile() } });
      const input = await inputFor(made.registrationId, other, courses.apologetics);
      const [changed, cancelled] = await race(round, () => changeCourse(staff.id, made.registrationId, input, nextNow()), () => own(made.editToken, nextNow(), made.termCourseId));
      expect(changed.ok).toBe(!cancelled.ok);
      wins.add(changed.ok);
      if (!changed.ok) expect(changed.error).toBe(GONE);
      if (!cancelled.ok) expect(cancelled.code).toBe("MOVED");
      expect((await load(made.registrationId))?.termId).toBe(changed.ok ? other.id : undefined);
    }
    wins.both();
  });

  it("a staff cancel", async () => {
    const admin = await createStaff("ADMIN");
    const wins = tally();
    for (let round = 0; round < ROUNDS; round++) {
      const made = await declined(place(), "existing", { upload: { bytes: otherFile() } });
      const input = await inputFor(made.registrationId, other, courses.science);
      const seen = { termCourseId: made.termCourseId, enrolled: false, declinedReceipts: 1, moneyReceipts: 0, hasApplication: false, covered: false };
      const [changed, cancelled] = await race(
        round,
        () => changeCourse(admin.id, made.registrationId, input, nextNow()),
        () => cancelRegistration(admin.id, made.registrationId, { reason: "Test.", deleteStudent: false, seen }),
      );
      expect(changed.ok).toBe(!cancelled.ok);
      wins.add(changed.ok);
      if (!changed.ok) expect(changed.error).toBe(GONE);
      if (!cancelled.ok) expect(cancelled.error).toBe(`This registration changed. It is for Science and Religion, ${other.label} now. Nothing was cancelled. Check it again.`);
    }
    wins.both();
  });

  it("an approval", async () => {
    const [teacher, assistant] = [await createStaff("TEACHER"), await createStaff("ASSISTANT")];
    const wins = tally();
    for (let round = 0; round < ROUNDS; round++) {
      const made = await existingForm(place(), { upload: { bytes: otherFile() } });
      const receiptId = (await load(made.registrationId))!.payments[0].id;
      const input = await inputFor(made.registrationId, other, courses.science);
      const [changed, approved] = await race(
        round,
        () => changeCourse(teacher.id, made.registrationId, input, nextNow()),
        () => approveReceipt(assistant.id, receiptId, 1700, nextNow(), made.termCourseId),
      );
      expect(changed.ok).toBe(!approved.ok);
      wins.add(changed.ok);
      if (!changed.ok) expect(changed.error).toBe("This registration changed. The payment was approved meanwhile. Nothing was changed. Check it again.");
      if (!approved.ok) expect(approved.error).toBe(`This registration changed: it is for Science and Religion, ${other.label} now. Check the receipt again.`);
      expect(await load(made.registrationId)).toMatchObject(changed.ok ? { termId: other.id, paymentStatus: "PENDING_REVIEW" } : { termId: term.id, paymentStatus: "APPROVED" });
    }
    wins.both();
  });

  it("a result", async () => {
    const teacher = await createStaff("TEACHER");
    const wins = tally();
    for (let round = 0; round < ROUNDS; round++) {
      const made = await existingForm(place(), { upload: { bytes: otherFile() } });
      const { registrationId, studentId, termCourseId } = made;
      const input = await inputFor(registrationId, term, courses.apologetics);
      const [changed, saved] = await race(
        round,
        () => changeCourse(teacher.id, registrationId, input, nextNow()),
        () => saveStudentResults(teacher.id, studentId, [{ registrationId, result: "PASSED", termCourseId }]),
      );
      expect(changed.ok).toBe(!saved.ok);
      wins.add(changed.ok);
      if (!changed.ok) expect(changed.error).toMatch(/^This course already has a result: Passed/);
      if (!saved.ok) expect(saved.error).toBe(`This registration changed: it is for Apologetics, ${term.label} now. Nothing was saved. Reload the page and try again.`);
      expect(await load(registrationId)).toMatchObject(changed.ok ? { result: "UNSET", termCourseId: placeOf(term, courses.apologetics) } : { result: "PASSED", termCourseId });
    }
    wins.both();
  });

  it("the tick “enrolled on HSU”, on and off", async () => {
    const teacher = await createStaff("TEACHER");
    for (const wasTicked of [false, true]) {
      const wins = tally();
      for (let round = 0; round < ROUNDS; round++) {
        const made = await existingForm(place(), { upload: { bytes: otherFile() } });
        if (wasTicked) await tick(made);
        const input = await inputFor(made.registrationId, other, courses.science);
        const mark = wasTicked ? markNotEnrolled : markEnrolled;
        const [changed, marked] = await race(
          round,
          () => changeCourse(teacher.id, made.registrationId, input, nextNow()),
          () => mark(teacher.id, [{ registrationId: made.registrationId, termCourseId: made.termCourseId, name: "Sara" }]),
        );
        expect(changed.ok).toBe(!marked.ok);
        wins.add(changed.ok);
        if (!changed.ok) expect(changed.error).toMatch(/^This registration changed\. The student (was marked as|isn't marked as) enrolled on HSU/);
        if (!marked.ok) expect(marked.error).toMatch(/(it is now for Science and Religion|is already marked as not enrolled).* Nothing was changed\.$/);
        expect(Boolean((await load(made.registrationId))!.enrolledOnHsuAt)).toBe(!changed.ok && !wasTicked);
      }
      wins.both();
    }
  });

  it("five people change the same one to different places: one counts, the others read what it is now", async () => {
    const people = await Promise.all([...Array(5)].map(() => createStaff("ASSISTANT")));
    for (let round = 0; round < ROUNDS / 2; round++) {
      const made = await existingForm(place(), { upload: { bytes: otherFile() } });
      const targets = [[term, courses.apologetics], [other, courses.science], [other, courses.apologetics], [term, courses.apologetics], [other, courses.science]] as const;
      const inputs = await Promise.all(targets.map(([where, course]) => inputFor(made.registrationId, where, course)));
      const results = await Promise.all(people.map((person, index) => changeCourse(person.id, made.registrationId, inputs[index], nextNow())));
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      for (const result of results) if (!result.ok) expect(result.error).toMatch(/^This registration changed\. It is for .+ now\./);
      expect(await changeEntries(made.registrationId)).toHaveLength(1);
      expect((await load(made.registrationId))!.termCourseId).toBe(inputs[results.findIndex((result) => result.ok)].termCourseId);
    }
  });
});

describe("one course per term, whoever is first", () => {
  it("the student registers for the new term through the Existing form", async () => {
    const teacher = await createStaff("TEACHER");
    const wins = tally();
    for (let round = 0; round < ROUNDS; round++) {
      const made = await existingForm(place(), { upload: { bytes: otherFile() } });
      const upload = await receipt({ bytes: otherFile() });
      const input = await inputFor(made.registrationId, other, courses.apologetics);
      const [changed, registered] = await race(
        round,
        () => changeCourse(teacher.id, made.registrationId, input, nextNow()),
        () =>
          submitExistingStudentForm(
            { studentId: made.studentId, termId: other.id, courseId: courses.apologetics.id, considerMe: false, hasScholarship: false, bankAccountId: null, scholarshipAnswers: null, feedback: null, ...upload },
            nextNow(),
          ),
        25, // moving the file in Storage takes a while
      );
      expect(changed.ok).toBe(!registered.ok);
      wins.add(changed.ok);
      if (!changed.ok) expect(changed.error).toBe(`The student already has a course in ${other.label}. Nothing was changed.`);
      if (!registered.ok) expect(["ALREADY_REGISTERED", "INELIGIBLE_COURSE", "INELIGIBLE_TERM"]).toContain(registered.code);
      expect(await db.registration.count({ where: { studentId: made.studentId, termId: other.id } })).toBe(1);
    }
    wins.both();
  });

  it("a second registration that is just being saved: the change waits for it, and is refused", async () => {
    const teacher = await createStaff("TEACHER");
    const made = await existingForm(place());
    const input = await inputFor(made.registrationId, other, courses.apologetics);
    const before = await load(made.registrationId);
    let changing: ReturnType<typeof changeCourse> | undefined;
    await db.$transaction(async (tx) => {
      await tx.registration.create({
        data: { studentId: made.studentId, termId: other.id, termCourseId: placeOf(other, courses.science), choice: "NEXT_COURSE", feeAmount: 1700, amountDue: 1700 },
      });
      changing = changeCourse(teacher.id, made.registrationId, input, nextNow());
      changing.catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 800));
    });
    expect(await changing).toEqual({ ok: false, error: `The student already has a course in ${other.label}. Nothing was changed.` });
    expect(await load(made.registrationId)).toEqual(before);
  });

  it("two courses of one student moved to the same term, and a student who moves there themselves", async () => {
    const teacher = await createStaff("TEACHER");
    const third = await createTermWith([courses.science.id, courses.apologetics.id, courses.bible.id], { open: true, fee: 1700, label: "2026-2027: Winter 3 (test-race)", startsOn: "2027-05-01" });
    for (let round = 0; round < ROUNDS; round++) {
      const made = await newForm(place(), { upload: { bytes: otherFile() } });
      const second = await registerIn(made.studentId, other, courses.science.id);
      const input = await inputFor(second.id, third, courses.science);
      const rivalInput = await inputFor(made.registrationId, third, courses.bible);
      const move = (): Promise<{ ok: boolean }> =>
        round % 2 === 0
          ? changeCourse(teacher.id, made.registrationId, rivalInput, nextNow())
          : editNewFormByToken(made.editToken, { ...made.basic, termId: third.id }, nextNow());
      const [changed, rival] = await race(round, () => changeCourse(teacher.id, second.id, input, nextNow()), move);
      expect(changed.ok).toBe(!rival.ok);
      if (!changed.ok) expect(changed.error).toBe(`The student already has a course in ${third.label}. Nothing was changed.`);
      expect(await db.registration.count({ where: { studentId: made.studentId, termId: third.id } })).toBe(1);
      expect(await db.registration.count({ where: { studentId: made.studentId } })).toBe(2);
    }
  });
});

describe("both count, one after the other", () => {
  it("a receipt the student sends isn't lost, and waits with the new amount", async () => {
    const teacher = await createStaff("TEACHER");
    await db.term.update({ where: { id: other.id }, data: { fee: 2000 } });
    for (let round = 0; round < ROUNDS; round++) {
      const made = await declined(place(), "existing", { upload: { bytes: otherFile() } });
      const upload = await receipt({ bytes: otherFile() });
      const input = await inputFor(made.registrationId, other, courses.science);
      const [changed, sent] = await race(round, () => changeCourse(teacher.id, made.registrationId, input, nextNow()), () => submitPaymentReceipt(made.paymentToken, upload, nextNow()), 25);
      expect([changed.ok, sent.ok]).toEqual([true, true]);
      expect(await load(made.registrationId)).toMatchObject({ termId: other.id, amountDue: 2000, paymentStatus: "PENDING_REVIEW", payments: [{ status: "DECLINED" }, { status: "PENDING", amountExpected: 2000 }] });
    }
  });

  it("a result for an earlier course: whatever comes first, the flag fits how it is now", async () => {
    const teacher = await createStaff("TEACHER");
    for (let round = 0; round < ROUNDS; round++) {
      const made = await existingForm(place(), { upload: { bytes: otherFile() } });
      const bible = await db.registration.findFirstOrThrow({ where: { studentId: made.studentId, choice: "IMPORTED_HISTORY" } });
      const input = await inputFor(made.registrationId, other, courses.science);
      const [changed, saved] = await race(
        round,
        () => changeCourse(teacher.id, made.registrationId, input, nextNow()),
        () => setRegistrationResult(teacher.id, bible.id, "FAILED"),
      );
      expect([changed.ok, saved.ok]).toEqual([true, true]);
      const { choice } = (await load(made.registrationId))!;
      const flags = await db.staffFlag.findMany({ where: { registrationId: bible.id, resolved: false } });
      if (choice === "CONTINUE_AFTER_FAIL") expect(flags).toEqual([]);
      else expect(flags.map(({ note }) => note)).toEqual([expect.stringContaining(`Science and Religion · ${other.label} — Next course`)]);
    }
  });

  it("a course is taken out of the new term: the change goes through, or says so; never an error", async () => {
    const teacher = await createStaff("TEACHER");
    const made = await existingForm(place());
    const input = await inputFor(made.registrationId, other, courses.apologetics);
    let changing: ReturnType<typeof changeCourse> | undefined;
    await db.$transaction(async (tx) => {
      await tx.termCourse.delete({ where: { id: input.termCourseId } });
      changing = changeCourse(teacher.id, made.registrationId, input, nextNow());
      changing.catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 800));
    });
    expect(await changing).toEqual({ ok: false, error: "That course isn't in that term any more. Nothing was changed." });
    expect((await moved(made.registrationId, other, courses.science)).termLabel).toBe(other.label);
  });
});
