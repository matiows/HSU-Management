import { randomUUID } from "node:crypto";
import type { PaymentStatus, Prisma, RegistrationChoice } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ENROLLMENT_PAGE_SIZE,
  countWaiting,
  enrollmentMessage,
  enrollmentView,
  listEnrolled,
  listWaiting,
  markEnrolled,
  markNotEnrolled,
} from "@/lib/enrollment";
import { submitExistingStudentForm } from "@/lib/existing-student";
import { cancelExistingFormByToken, editExistingFormByToken, getExistingThankYouByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken, getThankYouByToken, submitNewStudentForm } from "@/lib/new-student";
import { getPaymentPage, submitPaymentReceipt } from "@/lib/payment-page";
import { approveReceipt } from "@/lib/payments";
import { lockRegistration, newEditToken } from "@/lib/registration-submit";
import { ensurePrivateBucket } from "@/lib/storage";
import { recordStudentMessage } from "@/lib/student-messages";
import { getStudentPage, listStudentChangeHistory, setRegistrationResult } from "@/lib/students";
import { createStaff, db, resetDatabase } from "./helpers";
import { NOW, addHistory, createCatalog, createStudent, createTermWith, receipt, type Courses } from "./existing-helpers";

/** Slice 7 ticket 04: who still has to be enrolled on HSU, marking them, and telling them. */

assertLocalSupabase(process.env);

const HOUR = 60 * 60 * 1000;
const ROUNDS = 6;
const ENROLLMENT_ONLY = "Only Teachers, Admins and Super Admins can mark students as enrolled on HSU.";

type Term = Awaited<ReturnType<typeof createTermWith>>;
let courses: Courses;
/** 4 Jan to 28 Feb 2027; halfway day 1 Feb. */
let term: Term;
let at = NOW;
/** One second per step, so receipt names (Addis timestamp) stay unique and rows have an order. */
const nextNow = () => (at = new Date(at.getTime() + 1000));

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  at = NOW;
  courses = await createCatalog();
  term = await createTermWith([courses.bible.id, courses.science.id], {
    open: true,
    fee: 1700,
    label: "2026-2027: Spring 1 (test-hsu)",
    startsOn: "2027-01-04",
  });
});

type Options = {
  in?: Term;
  course?: string;
  choice?: RegistrationChoice;
  paymentStatus?: PaymentStatus;
  result?: "UNSET" | "PASSED" | "FAILED";
  source?: "NEW_FORM" | "CSV_IMPORT" | "STAFF";
  name?: string;
  studentId?: string;
};

/** A registration written straight to the database; every one a second later than the last. */
async function register({ in: place = term, course = courses.bible.id, name = `Mulu${randomUUID().slice(0, 6)}`, source = "CSV_IMPORT", studentId, ...data }: Options = {}) {
  const id = studentId ?? (await createStudent({ firstName: name, lastName: "Ayele", source, phone: "0911223344", email: `${name.toLowerCase()}@example.com` })).id;
  const registration = await db.registration.create({
    data: {
      studentId: id,
      termId: place.id,
      termCourseId: place.termCourses.find((tc) => tc.courseId === course)!.id,
      choice: "NEXT_COURSE",
      feeAmount: 1700,
      amountDue: 1700,
      createdAt: nextNow(),
      ...data,
    },
  });
  return { registrationId: registration.id, termCourseId: registration.termCourseId, studentId: id, name: `${name} Ayele` };
}

type Made = Awaited<ReturnType<typeof register>>;

const basicOf = (firstName: string) => ({
  firstName,
  middleName: "Bekele",
  lastName: "Ayele",
  phone: `09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
  email: `${firstName}@example.com`,
});

/** Through the real forms, so with a real edit link. */
const forms = {
  async new() {
    const basic = basicOf(`Mulu${randomUUID().slice(0, 8)}`);
    const result = await submitNewStudentForm({ ...basic, termId: term.id, ...(await receipt()) }, nextNow());
    if (!result.ok) throw new Error(result.error);
    return made(result.value, basic);
  },
  async existing() {
    const basic = basicOf(`Sara${randomUUID().slice(0, 8)}`);
    const student = await createStudent(basic);
    await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    const result = await submitExistingStudentForm(
      { studentId: student.id, termId: term.id, courseId: courses.science.id, considerMe: false, hasScholarship: false, bankAccountId: null, scholarshipAnswers: null, feedback: null, ...(await receipt()) },
      nextNow(),
    );
    if (!result.ok) throw new Error(result.error);
    return made(result.value, basic);
  },
};
async function made({ registrationId, editToken }: { registrationId: string; editToken: string }, basic: ReturnType<typeof basicOf>) {
  const { studentId, termCourseId } = await load(registrationId);
  return { registrationId, editToken, studentId, termCourseId, basic, name: `${basic.firstName} Bekele Ayele` };
}
const FORMS = ["new", "existing"] as const;
type FormMade = Awaited<ReturnType<(typeof forms)["new"]>>;

const cancels = { new: cancelNewFormByToken, existing: cancelExistingFormByToken };
const pages = { new: getThankYouByToken, existing: getExistingThankYouByToken };
/** The student moves to another term, and the Existing form to another course as well. */
const moves = {
  new: (student: FormMade, to: Term) => editNewFormByToken(student.editToken, { ...student.basic, termId: to.id }, nextNow()),
  existing: (student: FormMade, to: Term) =>
    editExistingFormByToken(student.editToken, { termId: to.id, courseId: courses.science.id, hasScholarship: false }, nextNow()),
};
const otherTerm = () =>
  createTermWith([courses.bible.id, courses.science.id], { open: true, fee: 2000, label: "2026-2027: Spring 3 (test-hsu)", startsOn: "2027-03-08" });

const load = (id: string) => db.registration.findUniqueOrThrow({ where: { id } });
const marks = () => db.auditEntry.findMany({ where: { action: { startsWith: "registration.mark" } }, orderBy: { createdAt: "asc" } });
const waitingNames = async (termId = term.id) => (await listWaiting(termId)).rows.map((row) => row.name);
const enrolledNames = async (termId = term.id) => (await listEnrolled(termId)).rows.map((row) => row.name);

/** Holds the registration while `action` has already started, runs `first`, then lets go. */
async function meanwhile<T>(registrationId: string, action: () => Promise<T>, first: (tx: Prisma.TransactionClient) => Promise<unknown>): Promise<T> {
  let started: Promise<T> | undefined;
  await db.$transaction(async (tx) => {
    await lockRegistration(tx, registrationId);
    started = action();
    started.catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 800));
    await first(tx);
  });
  return started!;
}

describe("who is in “Not enrolled”", () => {
  it("everyone who registered through a student form, whatever they paid, oldest first", async () => {
    const statuses: PaymentStatus[] = ["NOT_SUBMITTED", "APPROVED", "PENDING_REVIEW", "DECLINED", "AWAITING_SCHOLARSHIP", "COVERED_BY_SCHOLARSHIP"];
    const all: Made[] = [];
    for (const paymentStatus of statuses) all.push(await register({ paymentStatus }));
    for (const choice of ["NEW_STUDENT", "NEXT_COURSE", "RETAKE", "CONTINUE_AFTER_FAIL"] as const) all.push(await register({ choice }));
    const list = await listWaiting(term.id);
    expect(list.rows.map((row) => row.registrationId)).toEqual(all.map((row) => row.registrationId));
    expect(list.total).toBe(10);
    expect(await countWaiting(term.id)).toBe(10);
    expect(list.rows.slice(0, 6).map((row) => row.paymentState)).toEqual([
      "NOT_PAID",
      "PAID",
      "TO_REVIEW",
      "DECLINED",
      "WAITING_FOR_SCHOLARSHIP",
      "COVERED",
    ]);
  });

  it("a row says who, the course, the payment and how to reach them", async () => {
    const student = await register({ name: "Hanna", course: courses.science.id, paymentStatus: "PENDING_REVIEW" });
    expect((await listWaiting(term.id)).rows).toEqual([
      {
        registrationId: student.registrationId,
        termCourseId: student.termCourseId,
        studentId: student.studentId,
        name: "Hanna Ayele",
        courseNameEn: "Science and Religion",
        paymentState: "TO_REVIEW",
        phone: "0911223344",
        email: "hanna@example.com",
        newToHsu: false,
      },
    ]);
  });

  it("no past courses, none with a pass or fail, none of another term, none that is marked", async () => {
    const other = await otherTerm();
    for (const choice of ["STAFF_SELECTED", "IMPORTED_HISTORY"] as const) await register({ choice });
    for (const result of ["PASSED", "FAILED"] as const) await register({ result });
    const later = await register({ in: other });
    const marked = await register();
    const waiting = await register();
    const teacher = await createStaff("TEACHER");
    await markEnrolled(teacher.id, [marked]);
    expect(await waitingNames()).toEqual([waiting.name]);
    expect(await waitingNames(other.id)).toEqual([later.name]);
    expect(await enrolledNames()).toEqual([marked.name]);
    expect([await countWaiting(term.id), await countWaiting(other.id)]).toEqual([1, 1]);
  });

  it("shows a page at a time and says how many there are", async () => {
    const count = ENROLLMENT_PAGE_SIZE + 3;
    const all: Made[] = [];
    for (let i = 0; i < count; i++) all.push(await register());
    const [first, second, beyond] = [await listWaiting(term.id), await listWaiting(term.id, 2), await listWaiting(term.id, 99)];
    expect(first).toMatchObject({ total: count, page: 1, pageSize: ENROLLMENT_PAGE_SIZE, pageCount: 2 });
    expect([...first.rows, ...second.rows].map((row) => row.registrationId)).toEqual(all.map((row) => row.registrationId));
    expect(beyond).toMatchObject({ page: 2, rows: second.rows });

    // Everyone on a page at once.
    const teacher = await createStaff("TEACHER");
    expect(await markEnrolled(teacher.id, first.rows)).toMatchObject({ ok: true });
    expect(await countWaiting(term.id)).toBe(3);
    expect((await listEnrolled(term.id)).total).toBe(ENROLLMENT_PAGE_SIZE);
    expect(await marks()).toHaveLength(ENROLLMENT_PAGE_SIZE);
  });

  it("“New to HSU”: from the New form and nothing before; never someone loaded from Populi", async () => {
    const past = await createTermWith([courses.bible.id], { startsOn: "2026-01-01" });
    await register({ name: "New", source: "NEW_FORM", choice: "NEW_STUDENT" });
    await register({ name: "Loaded", source: "CSV_IMPORT", choice: "NEW_STUDENT" });
    const passed = await register({ name: "Passed", source: "NEW_FORM", choice: "NEW_STUDENT", in: past, result: "PASSED" });
    await register({ studentId: passed.studentId, course: courses.science.id });
    const newToHsu = Object.fromEntries((await listWaiting(term.id)).rows.map((row) => [row.name, row.newToHsu]));
    expect(newToHsu).toEqual({ "New Ayele": true, "Loaded Ayele": false, "Passed Ayele": false });
  });
});

describe("a student disappears while staff open the page", () => {
  /** Registers and removes students without a break while `read` runs over and over. */
  async function whileStudentsComeAndGo(marked: boolean, read: (registrationId: string) => Promise<unknown>) {
    const teacher = await createStaff("TEACHER");
    let isReading = true;
    let newest = "";
    const comeAndGo = async () => {
      while (isReading) {
        const student = await register();
        if (marked) await db.registration.update({ where: { id: student.registrationId }, data: { enrolledOnHsuAt: NOW, enrolledOnHsuById: teacher.id } });
        newest = student.registrationId;
        // For the message: long enough for a read of this very student to have started.
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 6));
        // In one go, as the student's own cancel does.
        await db.$transaction([
          db.registration.delete({ where: { id: student.registrationId } }),
          db.student.delete({ where: { id: student.studentId } }),
        ]);
      }
    };
    const students = Promise.all([comeAndGo(), comeAndGo(), comeAndGo()]);
    try {
      // Several at a time, so some start right before a student goes.
      for (let i = 0; i < 150; i++) await Promise.all([1, 2, 3, 4].map(() => read(newest)));
    } finally {
      isReading = false;
      await students;
    }
  }

  it("“Not enrolled” still loads", async () => {
    await whileStudentsComeAndGo(false, () => listWaiting(term.id));
  });

  it("“Enrolled” still loads", async () => {
    await whileStudentsComeAndGo(true, () => listEnrolled(term.id));
  });

  it("the message is there or not, never an error", async () => {
    const teacher = await createStaff("TEACHER");
    await whileStudentsComeAndGo(true, (registrationId) => enrollmentMessage(teacher.id, registrationId, NOW));
  });
});

describe("the term the page opens on", () => {
  const during = (day: string) => new Date(`${day}T09:00:00Z`);

  it("comes from the dates, also when registration is closed; any term can be picked", async () => {
    const next = await otherTerm();
    await db.term.update({ where: { id: term.id }, data: { closesAt: NOW } });
    expect((await enrollmentView(undefined, during("2027-02-01"))).term).toMatchObject({ id: term.id });
    expect((await enrollmentView(undefined, during("2027-02-02"))).term).toMatchObject({ id: next.id });
    const picked = await enrollmentView(term.id, during("2027-02-02"));
    expect(picked.term).toEqual({ id: term.id, label: term.label });
    expect(picked.terms.map(({ id }) => id).sort()).toEqual([term.id, next.id].sort());
    // A term that isn't there (any more) in the address.
    expect((await enrollmentView("gone", during("2027-02-02"))).term).toMatchObject({ id: next.id });
  });

  it("no terms: none", async () => {
    await resetDatabase();
    expect(await enrollmentView(undefined, NOW)).toEqual({ terms: [], term: null, waitingBefore: null });
  });

  it("students still waiting in the term right before: counted as that term's list, whatever term is on screen, but not on that term", async () => {
    const next = await otherTerm();
    await db.term.update({ where: { id: term.id }, data: { season: "Spring", seasonNumber: 1 } });
    const later = await createTermWith([courses.bible.id], { startsOn: "2027-06-01" });
    for (let i = 0; i < 2; i++) await register();
    await register({ choice: "STAFF_SELECTED" });
    await register({ result: "PASSED" });
    const now = during("2027-02-10");
    const line = { termId: term.id, text: "2 students are still waiting in Spring 1" };
    expect((await enrollmentView(undefined, now)).waitingBefore).toEqual(line);
    expect((await enrollmentView(next.id, now)).waitingBefore).toEqual(line);
    expect((await enrollmentView(later.id, now)).waitingBefore).toEqual(line);
    expect((await enrollmentView(term.id, now)).waitingBefore).toBeNull();
    expect((await listWaiting(term.id)).total).toBe(2);
  });

  it("never for an older term, when nobody waits in the one right before", async () => {
    const old = await createTermWith([courses.bible.id], { startsOn: "2026-01-01" });
    await otherTerm();
    await register({ in: old });
    expect((await enrollmentView(undefined, during("2027-02-10"))).waitingBefore).toBeNull();
    // While the page opens on Spring 1, that older term is the one right before.
    expect((await enrollmentView(undefined, during("2027-01-10"))).waitingBefore).toMatchObject({ termId: old.id });
  });
});

describe("marking", () => {
  it("a Teacher, an Admin and a Super Admin mark several at once, and take it back", async () => {
    for (const role of ["TEACHER", "ADMIN", "SUPER_ADMIN"] as const) {
      const staff = await createStaff(role);
      const [a, b, c] = [await register(), await register(), await register()];
      const now = nextNow();
      expect(await markEnrolled(staff.id, [a, b], now)).toEqual({ ok: true, value: { studentIds: [a.studentId, b.studentId] } });
      expect(await waitingNames()).toEqual([c.name]);
      expect(await enrolledNames()).toEqual([a.name, b.name]);
      expect(await load(a.registrationId)).toMatchObject({ enrolledOnHsuAt: now, enrolledOnHsuById: staff.id });
      expect(await markNotEnrolled(staff.id, [a, b])).toEqual({ ok: true, value: { studentIds: [a.studentId, b.studentId] } });
      expect(await load(a.registrationId)).toMatchObject({ enrolledOnHsuAt: null, enrolledOnHsuById: null });
      // Back in line where they were.
      expect(await waitingNames()).toEqual([a.name, b.name, c.name]);
      await resetRegistrations();
    }
  });

  it("changes nothing else: not the payment, the result or the student", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await register({ paymentStatus: "NOT_SUBMITTED" });
    const [before, person] = [await load(student.registrationId), await db.student.findUniqueOrThrow({ where: { id: student.studentId } })];
    await markEnrolled(teacher.id, [student]);
    const { enrolledOnHsuAt, enrolledOnHsuById, updatedAt, ...after } = await load(student.registrationId);
    expect(before).toMatchObject(after);
    expect([enrolledOnHsuAt === null, enrolledOnHsuById, updatedAt >= before.updatedAt]).toEqual([false, teacher.id, true]);
    expect(await db.student.findUniqueOrThrow({ where: { id: student.studentId } })).toEqual(person);
  });

  it("is refused for an Assistant, a deactivated account and an unknown one", async () => {
    const assistant = await createStaff("ASSISTANT");
    const gone = await createStaff("TEACHER");
    await db.staffUser.update({ where: { id: gone.id }, data: { active: false } });
    const teacher = await createStaff("TEACHER");
    const [waiting, marked] = [await register(), await register()];
    await markEnrolled(teacher.id, [marked]);
    for (const actorId of [assistant.id, gone.id, "nobody"]) {
      expect(await markEnrolled(actorId, [waiting])).toEqual({ ok: false, error: ENROLLMENT_ONLY });
      expect(await markNotEnrolled(actorId, [marked])).toEqual({ ok: false, error: ENROLLMENT_ONLY });
    }
    expect(await waitingNames()).toEqual([waiting.name]);
    expect(await marks()).toHaveLength(1);
  });

  it("nobody selected", async () => {
    const teacher = await createStaff("TEACHER");
    for (const mark of [markEnrolled, markNotEnrolled]) {
      expect(await mark(teacher.id, [])).toEqual({ ok: false, error: "Select at least one student." });
    }
  });

  it("the same student twice in one go is one change", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await register();
    expect(await markEnrolled(teacher.id, [student, student])).toEqual({ ok: true, value: { studentIds: [student.studentId] } });
    expect(await marks()).toHaveLength(1);
  });

  it("is in each student's change history, both ways, with the course", async () => {
    const teacher = await createStaff("TEACHER");
    const [a, b] = [await register(), await register()];
    await markEnrolled(teacher.id, [a, b]);
    await markNotEnrolled(teacher.id, [a]);
    const detail = `Bible Study · ${term.label}`;
    expect((await listStudentChangeHistory(a.studentId)).entries).toMatchObject([
      { summary: "Marked as not enrolled on HSU", detail, staffName: teacher.name },
      { summary: "Marked as enrolled on HSU", detail, staffName: teacher.name },
    ]);
    expect((await listStudentChangeHistory(b.studentId)).entries).toMatchObject([{ summary: "Marked as enrolled on HSU", detail }]);
  });

  it("the history stays readable after the registration is gone", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await register();
    await markEnrolled(teacher.id, [student]);
    await markNotEnrolled(teacher.id, [student]);
    await db.registration.delete({ where: { id: student.registrationId } });
    expect((await listStudentChangeHistory(student.studentId)).entries.map((entry) => entry.summary)).toEqual([
      "Marked as not enrolled on HSU",
      "Marked as enrolled on HSU",
    ]);
  });
});

const resetRegistrations = () => db.registration.deleteMany({ where: { termId: term.id } });

describe("somebody was first: nothing is saved, and the message says why", () => {
  async function setting() {
    const [teacher, colleague] = [await createStaff("TEACHER"), await createStaff("ADMIN")];
    return { teacher, colleague, fine: await register({ name: "Fine" }), odd: await register({ name: "Odd" }) };
  }
  const untouched = async (student: Made) => {
    expect(await load(student.registrationId)).toMatchObject({ enrolledOnHsuAt: null, enrolledOnHsuById: null });
  };

  it("already marked, with who and when", async () => {
    const { teacher, colleague, fine, odd } = await setting();
    await markEnrolled(colleague.id, [odd], new Date("2027-01-03T13:05:00.000Z"));
    expect(await markEnrolled(teacher.id, [fine, odd])).toEqual({
      ok: false,
      error: "Odd Ayele is already marked as enrolled. Marked by Test ADMIN, 3 Jan 2027, 4:05 PM. Nothing was changed.",
    });
    await untouched(fine);
    expect(await load(odd.registrationId)).toMatchObject({ enrolledOnHsuById: colleague.id });
    expect(await marks()).toHaveLength(1);
    expect(await markNotEnrolled(teacher.id, [fine, odd])).toEqual({
      ok: false,
      error: "Fine Ayele is already marked as not enrolled. Nothing was changed.",
    });
    expect(await load(odd.registrationId)).toMatchObject({ enrolledOnHsuById: colleague.id });
  });

  it("cancelled: the name is the one staff had in front of them", async () => {
    const { teacher, fine, odd } = await setting();
    await db.registration.delete({ where: { id: odd.registrationId } });
    const error = "Odd Ayele's registration was cancelled. Nothing was changed.";
    expect(await markEnrolled(teacher.id, [fine, odd])).toEqual({ ok: false, error });
    await untouched(fine);
    await markEnrolled(teacher.id, [fine]);
    expect(await markNotEnrolled(teacher.id, [odd, fine])).toEqual({ ok: false, error });
  });

  it("got a result", async () => {
    const { teacher, fine, odd } = await setting();
    await setRegistrationResult(teacher.id, odd.registrationId, "FAILED");
    const error = "Odd Ayele already has a result for this course: Failed. Nothing was changed.";
    expect(await markEnrolled(teacher.id, [fine, odd])).toEqual({ ok: false, error });
    await untouched(fine);
    // Marked before the result came: it stays marked.
    await setRegistrationResult(teacher.id, odd.registrationId, "UNSET");
    await markEnrolled(teacher.id, [odd]);
    await setRegistrationResult(teacher.id, odd.registrationId, "FAILED");
    expect(await markNotEnrolled(teacher.id, [odd])).toEqual({ ok: false, error });
  });

  it("changed to another course: staff enrolled them in the one they saw", async () => {
    const { teacher, fine, odd } = await setting();
    const science = term.termCourses.find((tc) => tc.courseId === courses.science.id)!;
    await db.registration.update({ where: { id: odd.registrationId }, data: { termCourseId: science.id } });
    expect(await markEnrolled(teacher.id, [fine, odd])).toEqual({
      ok: false,
      error: `Odd Ayele's registration changed: it is now for Science and Religion, ${term.label}. Nothing was changed.`,
    });
    await untouched(fine);
    await untouched(odd);
  });

  it("names everyone in the way", async () => {
    const { teacher, colleague, fine, odd } = await setting();
    await markEnrolled(colleague.id, [odd], new Date("2027-01-03T13:05:00.000Z"));
    await db.registration.delete({ where: { id: fine.registrationId } });
    const result = await markEnrolled(teacher.id, [fine, odd]);
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) {
      expect(result.error).toContain("Fine Ayele's registration was cancelled.");
      expect(result.error).toContain("Odd Ayele is already marked as enrolled.");
    }
  });

  it("a course added by staff can't be marked", async () => {
    const { teacher } = await setting();
    const past = await register({ name: "Past", choice: "STAFF_SELECTED" });
    expect(await markEnrolled(teacher.id, [past])).toMatchObject({ ok: false });
    await untouched(past);
  });
});

describe("at the same moment", () => {
  it("two people mark the same students: one history entry each, one name, whatever order they picked them in", async () => {
    const [one, two] = [await createStaff("TEACHER"), await createStaff("ADMIN")];
    for (let round = 0; round < ROUNDS; round++) {
      const students = [];
      for (let i = 0; i < 8; i++) students.push(await register());
      const results = await Promise.all([markEnrolled(one.id, students), markEnrolled(two.id, [...students].reverse())]);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      const winner = results[0].ok ? one : two;
      const loser = results.find((result) => !result.ok)!;
      expect(!loser.ok && loser.error).toContain(`Marked by ${winner.name}`);
      const saved = await db.registration.findMany({ where: { id: { in: students.map((student) => student.registrationId) } } });
      expect(new Set(saved.map((row) => row.enrolledOnHsuById))).toEqual(new Set([winner.id]));
      const entries = await db.auditEntry.findMany({ where: { entityId: { in: saved.map((row) => row.id) } } });
      expect(entries).toHaveLength(8);
      expect(new Set(entries.map((entry) => entry.staffUserId))).toEqual(new Set([winner.id]));
    }
  });

  it("lists that only overlap: no deadlock, and the one who came second has nothing saved", async () => {
    const [one, two] = [await createStaff("TEACHER"), await createStaff("ADMIN")];
    for (let round = 0; round < ROUNDS; round++) {
      const students = [];
      for (let i = 0; i < 9; i++) students.push(await register());
      const [left, right] = [students.slice(0, 6), students.slice(3).reverse()];
      const results = await Promise.all([markEnrolled(one.id, left), markEnrolled(two.id, right)]);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      const won = (results[0].ok ? left : right).map((student) => student.registrationId).sort();
      const saved = await db.registration.findMany({ where: { id: { in: students.map((student) => student.registrationId) }, enrolledOnHsuAt: { not: null } } });
      expect(saved.map((row) => row.id).sort()).toEqual(won);
      await resetRegistrations();
    }
  });

  it("a result comes first: the mark is refused", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await register({ name: "Odd" });
    const result = await meanwhile(student.registrationId, () => markEnrolled(teacher.id, [student]), (tx) =>
      tx.registration.update({ where: { id: student.registrationId }, data: { result: "PASSED" } }),
    );
    expect(result).toEqual({ ok: false, error: "Odd Ayele already has a result for this course: Passed. Nothing was changed." });
  });

  for (const form of FORMS) {
    describe(`${form} form`, () => {
      it("the mark first, while the student's cancel is on its way: nothing is cancelled", async () => {
        const teacher = await createStaff("TEACHER");
        const student = await forms[form]();
        const cancelled = await meanwhile<{ ok: boolean }>(student.registrationId, () => cancels[form](student.editToken, nextNow()), (tx) =>
          tx.registration.update({ where: { id: student.registrationId }, data: { enrolledOnHsuAt: new Date(), enrolledOnHsuById: teacher.id } }),
        );
        expect(cancelled).toMatchObject({ ok: false, code: "EXPIRED" });
        expect(await db.registration.findUnique({ where: { id: student.registrationId }, include: { payments: true } })).toMatchObject({
          enrolledOnHsuById: teacher.id,
          payments: [{ status: "PENDING" }],
        });
      });

      it("the mark first, while the student's change is on its way: nothing is changed", async () => {
        const teacher = await createStaff("TEACHER");
        const [student, other] = [await forms[form](), await otherTerm()];
        const moved = await meanwhile<{ ok: boolean }>(student.registrationId, () => moves[form](student, other), (tx) =>
          tx.registration.update({ where: { id: student.registrationId }, data: { enrolledOnHsuAt: new Date(), enrolledOnHsuById: teacher.id } }),
        );
        expect(moved).toMatchObject({ ok: false, code: "EXPIRED" });
        expect(await load(student.registrationId)).toMatchObject({ termId: term.id, amountDue: 1700, enrolledOnHsuById: teacher.id });
      });

      it("the student's cancel first: the mark is refused by name", async () => {
        const teacher = await createStaff("TEACHER");
        const student = await forms[form]();
        const fine = await register();
        const marked = await meanwhile(student.registrationId, () => markEnrolled(teacher.id, [fine, student]), async (tx) => {
          await tx.paymentSubmission.deleteMany({ where: { registrationId: student.registrationId } });
          await tx.registration.delete({ where: { id: student.registrationId } });
        });
        expect(marked).toEqual({ ok: false, error: `${student.name}'s registration was cancelled. Nothing was changed.` });
        expect(await load(fine.registrationId)).toMatchObject({ enrolledOnHsuAt: null });
      });

      it("the student's change first: the mark is refused, because staff saw the other term", async () => {
        const teacher = await createStaff("TEACHER");
        const [student, other] = [await forms[form](), await otherTerm()];
        const marked = await meanwhile(student.registrationId, () => markEnrolled(teacher.id, [student]), (tx) =>
          tx.registration.update({ where: { id: student.registrationId }, data: { termId: other.id, termCourseId: other.termCourses[0].id } }),
        );
        expect(marked).toEqual({
          ok: false,
          error: `${student.name}'s registration changed: it is now for Bible Study, ${other.label}. Nothing was changed.`,
        });
        expect(await load(student.registrationId)).toMatchObject({ enrolledOnHsuAt: null });
      });

      it("in whatever order: never cancelled and marked, never marked for another course than staff saw", async () => {
        const teacher = await createStaff("TEACHER");
        const other = await otherTerm();
        for (let round = 0; round < ROUNDS; round++) {
          const [leaving, moving] = [await forms[form](), await forms[form]()];
          // A head start of a few ms, for each side in turn: each wins some.
          const later = (rounds: number, action: () => Promise<{ ok: boolean }>) =>
            new Promise((resolve) => setTimeout(resolve, round % 2 === rounds ? round * 3 : 0)).then(action);
          const [cancelled, markedLeaving, moved, markedMoving] = await Promise.all([
            later(0, () => cancels[form](leaving.editToken, nextNow())),
            later(1, () => markEnrolled(teacher.id, [leaving])),
            later(0, () => moves[form](moving, other)),
            later(1, () => markEnrolled(teacher.id, [moving])),
          ]);
          expect(cancelled.ok).toBe(!markedLeaving.ok);
          expect(await db.registration.count({ where: { id: leaving.registrationId } })).toBe(cancelled.ok ? 0 : 1);
          expect(moved.ok).toBe(!markedMoving.ok);
          const after = await load(moving.registrationId);
          expect(after.termId).toBe(moved.ok ? other.id : term.id);
          expect(after.enrolledOnHsuAt === null).toBe(moved.ok);
        }
      });
    });
  }
});

describe("the student's edit link", () => {
  for (const form of FORMS) {
    it(`${form} form: neither changes nor cancels once marked; without the mark it does again`, async () => {
      const teacher = await createStaff("TEACHER");
      const [student, other] = [await forms[form](), await otherTerm()];
      expect(await pages[form](student.editToken, nextNow())).toMatchObject({ status: "editable" });
      await markEnrolled(teacher.id, [student], nextNow());

      expect(await pages[form](student.editToken, nextNow())).toMatchObject({ status: "readonly", contacts: expect.anything() });
      expect(await moves[form](student, other)).toMatchObject({ ok: false, code: "EXPIRED" });
      expect(await cancels[form](student.editToken, nextNow())).toMatchObject({ ok: false, code: "EXPIRED" });
      expect(await load(student.registrationId)).toMatchObject({ termId: term.id });

      await markNotEnrolled(teacher.id, [student]);
      expect(await pages[form](student.editToken, nextNow())).toMatchObject({ status: "editable" });
      expect((await moves[form](student, other)).ok).toBe(true);
      expect((await cancels[form](student.editToken, nextNow())).ok).toBe(true);
      expect(await db.registration.count({ where: { id: student.registrationId } })).toBe(0);
    });

    it(`${form} form: taking the mark away after the 48 hours doesn't open it again`, async () => {
      const teacher = await createStaff("TEACHER");
      const student = await forms[form]();
      await markEnrolled(teacher.id, [student]);
      await markNotEnrolled(teacher.id, [student]);
      expect(await pages[form](student.editToken, new Date(at.getTime() + 49 * HOUR))).toMatchObject({ status: "readonly" });
    });

    it(`${form} form: the student's page data doesn't say who marked them, or that anybody did`, async () => {
      const teacher = await createStaff("TEACHER");
      const student = await forms[form]();
      await markEnrolled(teacher.id, [student]);
      const paymentToken = newEditToken();
      await db.registration.update({ where: { id: student.registrationId }, data: { paymentToken } });
      const seen = JSON.stringify([await pages[form](student.editToken, nextNow()), await getPaymentPage(paymentToken, nextNow())]);
      for (const secret of [teacher.id, teacher.name, "enrolledOnHsu"]) expect(seen).not.toContain(secret);
    });
  }

  it("the payment page still takes the receipt of a marked student who hasn't paid", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await register({ paymentStatus: "NOT_SUBMITTED", course: courses.science.id });
    const paymentToken = newEditToken();
    await db.registration.update({ where: { id: student.registrationId }, data: { paymentToken } });
    await markEnrolled(teacher.id, [student]);
    expect(await getPaymentPage(paymentToken, nextNow())).toMatchObject({ status: "upload" });
    expect(await submitPaymentReceipt(paymentToken, await receipt(), nextNow())).toMatchObject({ ok: true });
    expect(await getPaymentPage(paymentToken, nextNow())).toMatchObject({ status: "review" });

    // Approving it leaves the mark alone.
    const admin = await createStaff("ADMIN");
    const payment = await db.paymentSubmission.findFirstOrThrow({ where: { registrationId: student.registrationId } });
    expect((await approveReceipt(admin.id, payment.id, 1700)).ok).toBe(true);
    expect(await load(student.registrationId)).toMatchObject({ paymentStatus: "APPROVED", enrolledOnHsuById: teacher.id });
    expect((await listEnrolled(term.id)).rows).toMatchObject([{ paymentState: "PAID" }]);
  });
});

describe("telling the student", () => {
  const BEFORE = new Date("2027-01-03T20:59:00.000Z"); // 11:59 PM on 3 Jan in Addis Ababa
  const FIRST_DAY = new Date("2027-01-03T21:00:00.000Z"); // 12:00 AM on 4 Jan there

  it("message 5, with the start date until the term starts", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await register({ name: "Hanna", course: courses.science.id });
    expect(await enrollmentMessage(teacher.id, student.registrationId, BEFORE)).toBeNull(); // not enrolled yet
    await markEnrolled(teacher.id, [student]);
    const message = (await enrollmentMessage(teacher.id, student.registrationId, BEFORE))!;
    expect(message).toMatchObject({
      about: { registrationId: student.registrationId, receiptId: null, kind: "enrolledOnHsu" },
      email: "hanna@example.com",
      phone: "0911223344",
      told: null,
    });
    expect(message.texts.en).toEqual({
      subject: "Science and Religion · St. Philip College",
      body: `Hello Hanna Ayele, you're enrolled in Science and Religion (${term.label}) on HSU. The course starts on 4 Jan 2027. Sign in here to find it: https://learn.holysophia.net`,
    });
    expect(message.texts.am.body).toBe(
      `ሰላም Hanna Ayele፣ ለሳይንስ እና ሃይማኖት (${term.label}) በHSU ተመዝግበዋል። ኮርሱ በ4 Jan 2027 ይጀምራል። ኮርሱን ለማግኘት በዚህ ሊንክ ይግቡ፦ https://learn.holysophia.net`,
    );
    const started = (await enrollmentMessage(teacher.id, student.registrationId, FIRST_DAY))!;
    expect(started.texts.en.body).toBe(
      `Hello Hanna Ayele, you're enrolled in Science and Religion (${term.label}) on HSU. Sign in here to find it: https://learn.holysophia.net`,
    );
    expect(started.texts.am.body).not.toContain("ይጀምራል");
  });

  it("the longer one for a new student, also once they are marked; not for someone loaded from Populi", async () => {
    const teacher = await createStaff("TEACHER");
    const fresh = await register({ source: "NEW_FORM", choice: "NEW_STUDENT" });
    const loaded = await register({ source: "CSV_IMPORT", choice: "NEW_STUDENT" });
    await markEnrolled(teacher.id, [fresh, loaded]);
    const english = async (student: Made) => (await enrollmentMessage(teacher.id, student.registrationId, FIRST_DAY))!.texts.en.body;
    expect(await english(fresh)).toContain("on HSU. HSU has emailed you your username and a link to create your password.");
    expect(await english(loaded)).not.toContain("username");
  });

  it("only for those who may mark: an Assistant neither gets nor records it", async () => {
    const [teacher, assistant, admin] = [await createStaff("TEACHER"), await createStaff("ASSISTANT"), await createStaff("ADMIN")];
    const student = await register();
    await markEnrolled(teacher.id, [student]);
    const about = { registrationId: student.registrationId, receiptId: null, kind: "enrolledOnHsu" };
    expect(await enrollmentMessage(assistant.id, student.registrationId)).toBeNull();
    expect(await recordStudentMessage(assistant.id, about)).toEqual({ ok: false, error: ENROLLMENT_ONLY });
    expect(await recordStudentMessage(teacher.id, { ...about, receiptId: "x" })).toMatchObject({ ok: false });
    expect(await enrollmentMessage(admin.id, student.registrationId)).not.toBeNull();
    expect(await recordStudentMessage(admin.id, about)).toMatchObject({ ok: true });
  });

  it("“Not told yet” until somebody took the message, and again after a new mark", async () => {
    const teacher = await createStaff("TEACHER");
    const [student, other] = [await register(), await register()];
    await markEnrolled(teacher.id, [student, other], nextNow());
    const told = async () => (await listEnrolled(term.id)).rows.map((row) => row.told);
    expect(await told()).toEqual(["Not told yet", "Not told yet"]);
    const when = nextNow(); // 15 Nov
    await recordStudentMessage(teacher.id, { registrationId: student.registrationId, receiptId: null, kind: "enrolledOnHsu" }, when);
    expect(await told()).toEqual([`Message: 15 Nov by ${teacher.name}`, "Not told yet"]);
    expect((await enrollmentMessage(teacher.id, student.registrationId))!.told).toEqual({ at: when, by: teacher.name });
    await markNotEnrolled(teacher.id, [student]);
    await markEnrolled(teacher.id, [student], nextNow());
    expect(await told()).toEqual(["Not told yet", "Not told yet"]);
    expect((await enrollmentMessage(teacher.id, student.registrationId))!.told).toBeNull();
  });

  it("once the course has a result there is nothing left to tell", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await register();
    await markEnrolled(teacher.id, [student]);
    await setRegistrationResult(teacher.id, student.registrationId, "PASSED");
    expect((await listEnrolled(term.id)).rows).toMatchObject([{ told: null, result: "PASSED" }]);
    expect(await enrollmentMessage(teacher.id, student.registrationId)).toBeNull();
  });
});

describe("“Enrolled”", () => {
  it("the last marked first, with who and when", async () => {
    const [teacher, admin] = [await createStaff("TEACHER"), await createStaff("ADMIN")];
    const [a, b, c] = [await register(), await register(), await register()];
    await markEnrolled(teacher.id, [b], new Date("2027-01-03T13:05:00.000Z"));
    await markEnrolled(admin.id, [c, a], new Date("2027-01-03T14:05:00.000Z"));
    expect((await listEnrolled(term.id)).rows.map(({ name, marked }) => [name, marked])).toEqual([
      [a.name, "Marked by Test ADMIN, 3 Jan 2027, 5:05 PM"],
      [c.name, "Marked by Test ADMIN, 3 Jan 2027, 5:05 PM"],
      [b.name, "Marked by Test TEACHER, 3 Jan 2027, 4:05 PM"],
    ]);
  });
});

describe("the student page", () => {
  it("shows the mark on each course with who and when; past courses have none", async () => {
    const teacher = await createStaff("TEACHER");
    const [older, past] = [await createTermWith([courses.bible.id], { startsOn: "2026-06-01" }), await createTermWith([courses.bible.id], { startsOn: "2026-01-01" })];
    const student = await register({ course: courses.science.id });
    await register({ studentId: student.studentId, in: older });
    await register({ studentId: student.studentId, in: past, choice: "STAFF_SELECTED", result: "PASSED" });
    await markEnrolled(teacher.id, [student], new Date("2027-01-03T13:05:00.000Z"));
    const { history } = (await getStudentPage(student.studentId))!;
    expect(history.map((row) => row.enrollment)).toEqual([
      { termCourseId: student.termCourseId, marked: "Marked by Test TEACHER, 3 Jan 2027, 4:05 PM", told: "Not told yet" },
      { termCourseId: older.termCourses[0].id, marked: null, told: null },
      null,
    ]);
  });
});
