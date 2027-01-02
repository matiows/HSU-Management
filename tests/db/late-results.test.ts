import { randomUUID } from "node:crypto";
import type { CourseResult, PaymentStatus, RegistrationChoice, StudentStatus } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelExistingFormByToken } from "@/lib/existing-student-edit";
import { homeNumbers } from "@/lib/home";
import { LATE_RESULTS_PAGE_SIZE, listLateResults } from "@/lib/late-results";
import { assertLocalSupabase } from "@/lib/local-only";
import { approveReceipt } from "@/lib/payments";
import { cancelRegistration } from "@/lib/registration-cancel";
import { conflictNoteFor } from "@/lib/result-conflict-rules";
import { ensurePrivateBucket } from "@/lib/storage";
import { formatStudentName, parseDirectoryParams } from "@/lib/student-directory-rules";
import {
  addPastHistory,
  batchSetRegistrationResults,
  deleteStaffHistory,
  listDirectory,
  resolveResultConflict,
  saveStudentResults,
  setRegistrationResult,
} from "@/lib/students";
import { pickedTerm } from "@/lib/term-rules";
import { moved, somebody } from "./course-change-helpers";
import { addHistory, createCatalog, createTermWith, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { existingForm, nextNow, type Made, type Term as OpenTerm } from "./registered-helpers";

/** Dashboard ticket 02: which results are missing once a term is over, and warnings about late results in one list. */

assertLocalSupabase(process.env);

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

const now = new Date("2027-01-04T09:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

let courses: Courses;
beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
});

async function term(name: string, startsOn: string, endsOn: string, academicYear = "2026-2027") {
  const { label, season, seasonNumber } = pickedTerm({ academicYear, term: name })!;
  return db.term.create({
    data: {
      label,
      academicYear,
      season,
      seasonNumber,
      startsOn: new Date(startsOn),
      endsOn: new Date(endsOn),
      fee: 1600,
      opensAutomatically: false,
      termCourses: { create: [{ courseId: courses.bible.id }, { courseId: courses.science.id }] },
    },
    include: { termCourses: true },
  });
}
type Term = Awaited<ReturnType<typeof term>>;

const fall3 = () => term("Fall 3", "2026-11-09", "2027-01-03");

type Options = {
  choice?: RegistrationChoice;
  paymentStatus?: PaymentStatus;
  ticked?: boolean;
  result?: CourseResult;
  studentId?: string;
  status?: StudentStatus;
  lastName?: string;
  course?: { id: string };
};
/** Paid and not ticked as enrolled, unless asked for. */
async function register(place: Term, { ticked = false, studentId, status = "ACTIVE", lastName = "Ayele", course = courses.bible, ...data }: Options = {}) {
  const id = studentId ?? (await db.student.create({ data: { firstName: `Mulu${randomUUID().slice(0, 6)}`, lastName, source: "NEW_FORM", status } })).id;
  return db.registration.create({
    data: {
      studentId: id,
      termId: place.id,
      termCourseId: place.termCourses.find(({ courseId }) => courseId === course.id)!.id,
      choice: "NEXT_COURSE",
      paymentStatus: "APPROVED",
      feeAmount: 1600,
      amountDue: 1600,
      enrolledOnHsuAt: ticked ? ago(40) : null,
      ...data,
    },
  });
}

const missingLines = async (at = now) =>
  (await homeNumbers("TEACHER", at)).waiting.filter(({ href }) => href.includes("result=")).map(({ count, text, note, href }) => ({ line: `${count} ${text}, ${note}`, count, href }));
const missing = async (at = now) => (await missingLines(at)).map(({ line }) => line);
/** Whom the directory lists at an address. */
const listedAt = (href: string) => listDirectory(parseDirectoryParams(Object.fromEntries(new URL(href, "http://site").searchParams)));

describe("results missing", () => {
  const STATUSES = ["APPROVED", "COVERED_BY_SCHOLARSHIP", "PENDING_REVIEW", "DECLINED", "NOT_SUBMITTED", "AWAITING_SCHOLARSHIP"] as const;
  const TOOK_IT = ["APPROVED", "COVERED_BY_SCHOLARSHIP"];
  const PEOPLE: StudentStatus[] = ["ACTIVE", "GRADUATED", "NOT_ACTIVE", "WITHDRAWAL_SUBMITTED", "PROSPECTIVE", "DEFERRED"];

  it("the number is the list that the line opens: every kind of registration, in it and not in it", async () => {
    const [older, ended] = [await term("Fall 1", "2026-09-07", "2026-10-31"), await fall3()];
    const running = await term("Spring 1", "2027-01-04", "2027-02-28");
    const expected: string[] = [];
    let n = 0;
    for (const paymentStatus of STATUSES) {
      for (const ticked of [true, false]) {
        for (const choice of ["NEW_STUDENT", "NEXT_COURSE", "RETAKE", "CONTINUE_AFTER_FAIL", "STAFF_SELECTED", "IMPORTED_HISTORY"] as const) {
          for (const result of ["UNSET", "PASSED", "FAILED"] as const) {
            n += 1;
            const { studentId } = await register(ended, { paymentStatus, ticked, choice, result, status: PEOPLE[n % 6], course: n % 2 ? courses.bible : courses.science });
            const past = choice === "STAFF_SELECTED" || choice === "IMPORTED_HISTORY";
            if (result === "UNSET" && (past || ticked || TOOK_IT.includes(paymentStatus))) expected.push(studentId);
          }
        }
      }
    }
    // Missing a result in both terms; and somebody who took the older one but never paid for the other.
    const both = (await register(ended)).studentId;
    await register(older, { studentId: both });
    expected.push(both);
    const onlyOlder = (await register(older)).studentId;
    await register(ended, { studentId: onlyOlder, paymentStatus: "DECLINED" });
    await register(running); // not over yet

    expect(expected).toHaveLength(57); // 24 past ones, 32 from a form, and the one in both terms
    const lines = await missingLines();
    expect(lines.map(({ line }) => line)).toEqual(["2 results missing in Fall 1, ended 31 Oct 2026", "57 results missing in Fall 3, ended 3 Jan 2027"]);

    const [inOlder, inEnded] = [await listedAt(lines[0].href), await listedAt(lines[1].href)];
    expect([inOlder.total, inEnded.total]).toEqual(lines.map(({ count }) => count));
    expect(inOlder.rows.map(({ id }) => id).sort()).toEqual([both, onlyOlder].sort());
    const { rows: secondPage } = await listedAt(`${lines[1].href}&page=2`);
    expect([...inEnded.rows, ...secondPage].map(({ id }) => id).sort()).toEqual(expected.sort());
    // "Not set" still lists everybody without a result, whoever they are.
    expect((await listDirectory({ termId: ended.id, result: "UNSET" })).total).toBe(6 * 2 * 6 + 2);
  });

  it("from midnight in Addis Ababa after the last day, not on the last day itself", async () => {
    await register(await fall3());
    expect(await missing(new Date("2027-01-03T20:59:59.999Z"))).toEqual([]);
    expect(await missing(new Date("2027-01-03T21:00:00Z"))).toEqual(["1 result missing in Fall 3, ended 3 Jan 2027"]);
  });

  it("one line per term that is over, the oldest first, also one of years ago; not a term where nothing is missing", async () => {
    const [newest, oldest, middle, done] = [
      await fall3(),
      await term("Fall 3", "2025-11-10", "2026-01-04", "2025-2026"),
      await term("Spring 1", "2026-01-05", "2026-02-28", "2025-2026"),
      await term("Fall 1", "2026-09-07", "2026-10-31"),
    ];
    for (const place of [newest, oldest, middle, middle]) await register(place);
    await register(done, { result: "PASSED" });
    await register(done, { paymentStatus: "PENDING_REVIEW" });
    expect(await missing()).toEqual([
      "1 result missing in Fall 3, ended 4 Jan 2026",
      "2 results missing in Spring 1, ended 28 Feb 2026",
      "1 result missing in Fall 3, ended 3 Jan 2027",
    ]);
  });

  it("any status counts, “Withdrawal submitted” too; with the result Failed they don't", async () => {
    const teacher = await createStaff("TEACHER");
    const place = await fall3();
    const made = await register(place, { status: "WITHDRAWAL_SUBMITTED" });
    expect(await missing()).toEqual(["1 result missing in Fall 3, ended 3 Jan 2027"]);
    expect((await setRegistrationResult(teacher.id, made.id, "FAILED")).ok).toBe(true);
    expect(await missing()).toEqual([]);
  });

  it("a receipt that is approved after the term ended counts from then on", async () => {
    const place = await fall3();
    const made = await register(place, { paymentStatus: "PENDING_REVIEW" });
    const file = await db.storedFile.create({
      data: { kind: "PAYMENT_RECEIPT", bucket: "hsu-files", path: `HSU/test/${made.id}.jpg`, fileName: made.id, originalName: "slip.jpg", mimeType: "image/jpeg", sizeBytes: 1, studentId: made.studentId },
    });
    const receipt = await db.paymentSubmission.create({ data: { registrationId: made.id, receiptFileId: file.id, amountExpected: 1600 } });
    expect(await missing()).toEqual([]);
    expect((await approveReceipt((await createStaff("ASSISTANT")).id, receipt.id, 1600, now)).ok).toBe(true);
    expect(await missing()).toEqual(["1 result missing in Fall 3, ended 3 Jan 2027"]);
  });

  it("the line goes with the last result, set in the batch list for everybody at once", async () => {
    const teacher = await createStaff("TEACHER");
    const place = await fall3();
    const people = [await register(place), await register(place, { ticked: true, paymentStatus: "DECLINED" }), await register(place, { course: courses.science })];
    const set = (course: { id: string }, studentIds: string[]) =>
      batchSetRegistrationResults(teacher.id, { courseId: course.id, termId: place.id, studentIds, result: "PASSED" });
    expect(await set(courses.bible, [people[0].studentId, people[1].studentId])).toEqual({ ok: true, value: { updated: 2, skipped: 0 } });
    expect(await missing()).toEqual(["1 result missing in Fall 3, ended 3 Jan 2027"]);
    await set(courses.science, [people[2].studentId]);
    expect(await missing()).toEqual([]);
  });
});

describe("the directory's filter “Not set (took the course)”", () => {
  it("works together with the course, the status, the search and the pages", async () => {
    const place = await fall3();
    const other = await term("Fall 1", "2026-09-07", "2026-10-31");
    const wanted = await register(place, { lastName: "Tesfaye", status: "DEFERRED" });
    await register(place, { lastName: "Tesfaye", status: "DEFERRED", paymentStatus: "DECLINED" }); // never took it
    await register(place, { lastName: "Tesfaye", status: "DEFERRED", course: courses.science });
    await register(place, { lastName: "Tesfaye" });
    await register(place, { status: "DEFERRED" });
    await register(other, { lastName: "Tesfaye", status: "DEFERRED" });
    // Missing one in the other term, and never paid in this one: not about the same registration.
    const mixed = await register(other, { lastName: "Tesfaye", status: "DEFERRED" });
    await register(place, { studentId: mixed.studentId, paymentStatus: "AWAITING_SCHOLARSHIP" });

    const filters = { q: "tesfaye", status: "DEFERRED", termId: place.id, courseId: courses.bible.id, result: "MISSING" } as const;
    const { rows, total } = await listDirectory(filters);
    expect(total).toBe(1);
    expect(rows[0]).toMatchObject({ id: wanted.studentId, filteredResult: "UNSET" }); // the batch list says "Not set"
    expect((await listDirectory({ result: "MISSING" })).total).toBe(6);

    for (let i = 0; i < 50; i++) await register(place, { lastName: "Tesfaye", status: "DEFERRED" });
    const [first, second] = [await listDirectory({ ...filters, page: 1 }), await listDirectory({ ...filters, page: 2 })];
    expect([first.total, first.pageCount, first.rows.length, second.rows.length]).toEqual([51, 2, 50, 1]);
    expect(new Set([...first.rows, ...second.rows].map(({ id }) => id)).size).toBe(51);
  });

  it("is never taken for a result: no way of saving one accepts it", async () => {
    const teacher = await createStaff("TEACHER");
    const place = await fall3();
    const { id, studentId } = await register(place);
    const refused = { ok: false, error: "Choose Not set, Passed or Failed." };
    expect(await setRegistrationResult(teacher.id, id, "MISSING")).toEqual(refused);
    expect(await saveStudentResults(teacher.id, studentId, [{ registrationId: id, result: "MISSING" }])).toEqual(refused);
    expect(await batchSetRegistrationResults(teacher.id, { courseId: courses.bible.id, termId: place.id, studentIds: [studentId], result: "MISSING" })).toEqual(refused);
    const past = await term("Fall 1", "2026-09-07", "2026-10-31");
    expect(await addPastHistory(teacher.id, studentId, { termId: past.id, courseId: courses.bible.id, result: "MISSING" }, now)).toEqual(refused);
    expect(await db.registration.findMany({ where: { studentId }, select: { id: true, result: true } })).toEqual([{ id, result: "UNSET" }]);
  });
});

/** What Home says about warnings, and the list behind it. */
async function warnings(at = new Date()) {
  const { waiting } = await homeNumbers("ADMIN", at);
  const line = waiting.find(({ href }) => href === "/students/late-results");
  const list = await listLateResults();
  expect(line?.count ?? 0).toBe(list.total);
  return list.rows;
}

describe("the list of warnings about late results", () => {
  /** A flag on a result, as the site writes it. */
  async function flag(registration: { id: string }, createdAt: Date, data: { id?: string; termLabel?: string; resolved?: boolean } = {}) {
    const { termLabel = "2026-2027: Spring 1 (1-2/2027)", ...rest } = data;
    const note = conflictNoteFor({ laterRegistrationId: "later-one", courseNameEn: "Science and Religion", termLabel, choice: "NEXT_COURSE" });
    return db.staffFlag.create({ data: { type: "RESULT_CONFLICT", registrationId: registration.id, note, createdAt, ...rest } });
  }

  it("who, the course and term of the result, what it contradicts and since when; nothing else about the student", async () => {
    const place = await fall3();
    const student = await db.student.create({
      data: { title: "Dn.", firstName: "Mulu", middleName: "Kassa", lastName: "Ayele", phone: "0911000000", email: "mulu@example.com", source: "NEW_FORM" },
    });
    const made = await register(place, { studentId: student.id, result: "FAILED" });
    const { id } = await flag(made, ago(3));
    const { rows, ...numbers } = await listLateResults();
    expect(numbers).toEqual({ total: 1, page: 1, pageSize: 50, pageCount: 1 });
    expect(rows).toEqual([
      {
        id,
        studentId: student.id,
        studentName: formatStudentName(student),
        courseNameEn: "Bible Study",
        termLabel: place.label,
        result: "FAILED",
        contradicts: "Conflicts with Science and Religion · 2026-2027: Spring 1 (1-2/2027) — Next course",
        since: ago(3),
      },
    ]);
  });

  it("the oldest first, in a fixed order when two are from the same moment; two warnings are two rows; not checked ones or claims", async () => {
    const place = await fall3();
    const [one, two] = [await register(place, { result: "FAILED" }), await register(place, { result: "PASSED" })];
    await flag(one, ago(2), { id: "c" });
    await flag(one, ago(2), { id: "a", termLabel: "2026-2027: Spring 3 (3-4/2027)" });
    await flag(two, ago(2), { id: "b" });
    await flag(two, ago(5), { id: "z" });
    await flag(two, ago(9), { resolved: true });
    await db.staffFlag.create({ data: { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId: two.id, createdAt: ago(8) } });
    const rows = await warnings(now);
    expect(rows.map(({ id, studentId }) => [id, studentId])).toEqual([["z", two.studentId], ["a", one.studentId], ["b", two.studentId], ["c", one.studentId]]);
    const { waiting } = await homeNumbers("TEACHER", now);
    expect(waiting.find(({ href }) => href === "/students/late-results")).toMatchObject({ count: 4, text: "warnings about late results", note: "oldest waiting 5 days" });
  });

  it("50 per page; a page that doesn't exist is the last one; without any it is empty", async () => {
    expect(LATE_RESULTS_PAGE_SIZE).toBe(50);
    expect(await listLateResults(7)).toEqual({ rows: [], total: 0, page: 1, pageSize: 50, pageCount: 1 });
    const made = await register(await fall3(), { result: "FAILED" });
    for (let i = 0; i < 51; i++) await flag(made, ago(60 - i), { id: `f${String(i).padStart(2, "0")}` });
    const [first, second, beyond] = [await listLateResults(1), await listLateResults(2), await listLateResults(9)];
    expect([first.total, first.pageCount, first.rows.length]).toEqual([51, 2, 50]);
    expect([first.rows[0].id, second.rows.map(({ id }) => id)]).toEqual(["f00", ["f50"]]);
    expect(beyond).toEqual(second);
  });
});

describe("a warning goes away, from the list and from Home", () => {
  let open: OpenTerm;
  let upcoming: OpenTerm;
  const place = () => ({ term: open, courses });

  beforeAll(async () => {
    await ensurePrivateBucket();
  });

  beforeEach(async () => {
    const every = [courses.bible.id, courses.science.id, courses.apologetics.id];
    open = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-late)", startsOn: "2027-01-04" });
    upcoming = await createTermWith(every, { fee: 1700, label: "2026-2027: Winter 2 (test-late)", startsOn: "2027-03-01" });
  });

  /** They passed Bible Study and chose Science; then HSU's result comes in: failed. */
  async function lateResult({ claims = false } = {}): Promise<{ teacher: string; bible: string; made: Made }> {
    const teacher = await createStaff("TEACHER");
    const made = await existingForm(place(), claims ? { claims: true, withReceipt: false } : {});
    const bible = await db.registration.findFirstOrThrow({ where: { studentId: made.studentId, choice: "IMPORTED_HISTORY" } });
    expect(await warnings()).toEqual([]);
    expect((await setRegistrationResult(teacher.id, bible.id, "FAILED")).ok).toBe(true);
    expect(await warnings()).toMatchObject([
      { studentId: made.studentId, courseNameEn: "Bible Study", result: "FAILED", contradicts: `Conflicts with Science and Religion · ${open.label} — Next course` },
    ]);
    return { teacher: teacher.id, bible: bible.id, made };
  }

  it("“Mark as checked”", async () => {
    const { teacher } = await lateResult();
    const [{ id }] = await warnings();
    expect((await resolveResultConflict(teacher, id, "We know.")).ok).toBe(true);
    expect(await warnings()).toEqual([]);
  });

  it.each(["PASSED", "UNSET"] as const)("another result is saved: %s", async (result) => {
    const { teacher, bible, made } = await lateResult();
    expect((await saveStudentResults(teacher, made.studentId, [{ registrationId: bible, result }])).ok).toBe(true);
    expect(await warnings()).toEqual([]);
  });

  it("another result is saved in the batch list", async () => {
    const { teacher, bible, made } = await lateResult();
    const { termId } = await db.registration.findUniqueOrThrow({ where: { id: bible } });
    await batchSetRegistrationResults(teacher, { courseId: courses.bible.id, termId, studentIds: [made.studentId], result: "PASSED" });
    expect(await warnings()).toEqual([]);
  });

  const cancel = async (made: Made, deleteStudent: boolean) => {
    const seen = { termCourseId: made.termCourseId, enrolled: false, declinedReceipts: 0, moneyReceipts: 0, hasApplication: false, covered: false };
    return cancelRegistration((await createStaff("ADMIN")).id, made.registrationId, { reason: "Never paid.", deleteStudent, seen });
  };

  it("staff cancel the later registration", async () => {
    const { made } = await lateResult({ claims: true });
    expect((await cancel(made, false)).ok).toBe(true);
    expect(await warnings()).toEqual([]);
  });

  it("the student cancels it with their own link", async () => {
    const { made } = await lateResult();
    expect(await cancelExistingFormByToken(made.editToken, nextNow())).toEqual({ ok: true });
    expect(await warnings()).toEqual([]);
  });

  it("the later registration moves to a course that fits the result", async () => {
    const { teacher, made } = await lateResult();
    await moved(made.registrationId, open, courses.bible, teacher); // "Retake"
    expect(await warnings()).toEqual([]);
  });

  it("only its term changes: the warning stays, one row, with the new term", async () => {
    const { teacher, made } = await lateResult();
    const [{ id, since }] = await warnings();
    await moved(made.registrationId, upcoming, courses.science, teacher);
    expect(await warnings()).toMatchObject([{ id, since, contradicts: `Conflicts with Science and Religion · ${upcoming.label} — Next course` }]);
  });

  it("the past course with that result is deleted", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await somebody();
    await existingForm(place(), {}, student.id, courses.science.id);
    const past = await createTermWith([courses.bible.id], { startsOn: "2026-02-01" });
    const added = await addPastHistory(teacher.id, student.id, { termId: past.id, courseId: courses.bible.id, result: "FAILED" });
    if (!added.ok) throw new Error(added.error);
    // Their choice was made without a past course on file: "Next course" either way.
    expect(await warnings()).toHaveLength(1);
    expect((await deleteStaffHistory(teacher.id, added.value.registrationId)).ok).toBe(true);
    expect(await warnings()).toEqual([]);
  });

  it("two warnings about one result: each goes by itself", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await somebody();
    const bible = await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    const science = await addHistory(student.id, courses.science.id, "PASSED", "2026-03-01");
    await db.registration.update({ where: { id: science.id }, data: { choice: "NEXT_COURSE" } });
    await existingForm(place(), {}, student.id, courses.apologetics.id);
    await setRegistrationResult(teacher.id, bible.id, "FAILED");
    const rows = await warnings();
    expect(rows.map(({ studentId, courseNameEn }) => [studentId, courseNameEn])).toEqual([[student.id, "Bible Study"], [student.id, "Bible Study"]]);
    expect(new Set(rows.map(({ contradicts }) => contradicts.slice(0, 30))).size).toBe(2);
    await resolveResultConflict(teacher.id, rows[0].id);
    expect((await warnings()).map(({ id }) => id)).toEqual([rows[1].id]);
  });
});
