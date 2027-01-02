import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { editExistingFormByToken } from "@/lib/existing-student-edit";
import { listLateResults } from "@/lib/late-results";
import { assertLocalSupabase } from "@/lib/local-only";
import { editNewFormByToken } from "@/lib/new-student";
import { ensurePrivateBucket } from "@/lib/storage";
import { batchSetRegistrationResults, resolveResultConflict, saveStudentResults, setRegistrationResult } from "@/lib/students";
import { moved, somebody } from "./course-change-helpers";
import { addHistory, createCatalog, createTermWith, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { existingForm, load, newForm, nextNow, type Made, type Term } from "./registered-helpers";

/** Warnings about late results (owner, 2 Jan 2027): the student's own change corrects them, and a checked one stays away. */

assertLocalSupabase(process.env);

let courses: Courses;
let term: Term;
let other: Term;
let teacher: Awaited<ReturnType<typeof createStaff>>;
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
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-warn)", startsOn: "2027-01-04" });
  other = await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-warn)", startsOn: "2027-03-01" });
  teacher = await createStaff("TEACHER");
});

const warnings = (registrationId: string) =>
  db.staffFlag.findMany({ where: { registrationId, type: "RESULT_CONFLICT" }, orderBy: { createdAt: "asc" } });
const openWarnings = async (registrationId: string) => (await warnings(registrationId)).filter(({ resolved }) => !resolved);

async function fail(registrationId: string) {
  expect((await setRegistrationResult(teacher.id, registrationId, "FAILED")).ok).toBe(true);
}

/** Registered for Science and Religion after Bible Study was passed; then the result of Bible Study becomes Failed. */
async function failedAfterAll() {
  const made = await existingForm(place());
  const bible = await db.registration.findFirstOrThrow({ where: { studentId: made.studentId, choice: "IMPORTED_HISTORY" } });
  await fail(bible.id);
  expect(await openWarnings(bible.id)).toHaveLength(1);
  return { made, bible };
}

async function studentPicks(made: Made, to: Term, course: { id: string }, hasScholarship = false) {
  const result = await editExistingFormByToken(made.editToken, { termId: to.id, courseId: course.id, hasScholarship }, nextNow());
  if (!result.ok) throw new Error(`${result.code} ${result.error}`);
}

describe("the student's own change, with the link of 48 hours", () => {
  it("to a course that fits the result: the warning is closed, by nobody of the staff", async () => {
    const { made, bible } = await failedAfterAll();
    await studentPicks(made, term, courses.bible);
    expect((await load(made.registrationId))!.choice).toBe("RETAKE");
    expect(await warnings(bible.id)).toMatchObject([{ resolved: true, resolvedById: null }]);
    expect((await warnings(bible.id))[0].resolvedAt).not.toBeNull();
    expect(await listLateResults()).toMatchObject({ total: 0 });
  });

  it("to another term: the form knows the result by now, so the choice fits it and the warning is closed", async () => {
    const { made, bible } = await failedAfterAll();
    await studentPicks(made, other, courses.science);
    expect((await load(made.registrationId))!.choice).toBe("CONTINUE_AFTER_FAIL");
    expect(await openWarnings(bible.id)).toEqual([]);
  });

  it("when it still doesn't fit: the same warning, with the new term", async () => {
    const student = await somebody();
    const bible = await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    await addHistory(student.id, courses.science.id, "PASSED", "2026-03-01");
    const made = await existingForm(place(), {}, student.id, courses.apologetics.id);
    await fail(bible.id);
    const [before] = await openWarnings(bible.id);

    await studentPicks(made, other, courses.apologetics);
    const [now, ...more] = await openWarnings(bible.id);
    expect(more).toEqual([]);
    expect(now).toMatchObject({ id: before.id, createdAt: before.createdAt });
    expect(now.note).toContain(`Conflicts with Apologetics · ${other.label} — Next course`);
  });

  it("raises nothing new: they chose with the results as they are; and a checked one stays away", async () => {
    const student = await somebody();
    const bible = await addHistory(student.id, courses.bible.id, "FAILED", "2026-01-01");
    await addHistory(student.id, courses.science.id, "PASSED", "2026-03-01");
    const made = await existingForm(place(), {}, student.id, courses.bible.id);
    await studentPicks(made, term, courses.apologetics); // the same as when they had chosen it at once
    expect(await warnings(bible.id)).toEqual([]);

    const late = await failedAfterAll();
    const [flag] = await openWarnings(late.bible.id);
    expect((await resolveResultConflict(teacher.id, flag.id, "We know.")).ok).toBe(true);
    await studentPicks(late.made, other, courses.science);
    expect(await warnings(late.bible.id)).toMatchObject([{ id: flag.id, resolvedById: teacher.id }]);
  });

  it("only the tick “I have a scholarship”: nothing about the course changed, so the warning stays as it is", async () => {
    const { made, bible } = await failedAfterAll();
    const before = await warnings(bible.id);
    await studentPicks(made, term, courses.science, true);
    expect(await warnings(bible.id)).toEqual(before);
  });

  it("New form, in a course that staff picked: the warning names the new term", async () => {
    const made = await newForm(place());
    await moved(made.registrationId, term, courses.science);
    const bible = await addHistory(made.studentId, courses.bible.id, "PASSED", "2026-01-01");
    await fail(bible.id);
    expect((await openWarnings(bible.id))[0].note).toContain(term.label);

    const edited = await editNewFormByToken(made.editToken, { ...made.basic, termId: other.id }, nextNow());
    expect(edited).toEqual({ ok: true });
    const [now, ...more] = await openWarnings(bible.id);
    expect(more).toEqual([]);
    expect(now.note).toContain(`Conflicts with Science and Religion · ${other.label} — Next course`);
  });

  it("at the same moment as the result: whichever comes first, the warning is about the course they have", async () => {
    for (let round = 0; round < 6; round++) {
      const made = await existingForm(place());
      const bible = await db.registration.findFirstOrThrow({ where: { studentId: made.studentId, choice: "IMPORTED_HISTORY" } });
      const [, saved] = await Promise.all([studentPicks(made, other, courses.science), setRegistrationResult(teacher.id, bible.id, "FAILED")]);
      expect(saved.ok).toBe(true);
      const { choice } = (await load(made.registrationId))!;
      const open = await openWarnings(bible.id);
      expect(open).toHaveLength(choice === "NEXT_COURSE" ? 1 : 0);
      for (const flag of open) expect(flag.note).toContain(other.label);
    }
  });
});

describe("a warning that staff marked as checked", () => {
  async function checked() {
    const { made, bible } = await failedAfterAll();
    const [flag] = await openWarnings(bible.id);
    expect((await resolveResultConflict(teacher.id, flag.id, "Talked to them.")).ok).toBe(true);
    return { made, bible, flag };
  }

  it("stays away when the same result is saved again, one by one, together, and for the whole class", async () => {
    const { made, bible, flag } = await checked();
    await fail(bible.id);
    expect((await saveStudentResults(teacher.id, made.studentId, [{ registrationId: bible.id, result: "FAILED" }])).ok).toBe(true);
    const all = { courseId: courses.bible.id, termId: bible.termId, studentIds: [made.studentId], result: "FAILED" };
    expect(await batchSetRegistrationResults(teacher.id, all)).toEqual({ ok: true, value: { updated: 1, skipped: 0 } });
    expect(await warnings(bible.id)).toMatchObject([{ id: flag.id, resolved: true, resolvedById: teacher.id }]);
  });

  it("comes back when the result really changes and is Failed again", async () => {
    const { bible } = await checked();
    expect((await setRegistrationResult(teacher.id, bible.id, "PASSED")).ok).toBe(true);
    expect(await openWarnings(bible.id)).toEqual([]);
    await fail(bible.id);
    expect(await openWarnings(bible.id)).toHaveLength(1);
  });

  it("one that is still open stays open, with its waiting time, when the same result is saved again", async () => {
    const { bible } = await failedAfterAll();
    const before = await warnings(bible.id);
    await fail(bible.id);
    expect(await warnings(bible.id)).toEqual(before);
  });
});
