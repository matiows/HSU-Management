import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { describeOpening, formatAddis, opening, type StudentForm, type TimeInput } from "@/lib/catalog-rules";
import { getExistingPickState, submitExistingStudentForm } from "@/lib/existing-student";
import { editExistingFormByToken, getExistingThankYouByToken } from "@/lib/existing-student-edit";
import { getNewFormEligibility, getThankYouByToken, submitNewStudentForm } from "@/lib/new-student";
import { addPastHistory } from "@/lib/students";
import type { TermRowInput } from "@/lib/term-rules";
import {
  closeTermNow,
  createTerms,
  deleteTerm,
  getTerm,
  listTerms,
  openTermNow,
  setTermWindow,
  updateTerm,
  type WindowInput,
} from "@/lib/terms";
import { createCatalog, createStudent } from "./existing-helpers";
import { createStaff, db, makeTerm, registerStudent, resetDatabase, termRow } from "./helpers";

// Next term opens automatically (owner, 26 Dec 2026), with the real dates of 2027.

const SPRING_1 = "2026-2027: Spring 1 (1-2/2027)";
const SPRING_3 = "2026-2027: Spring 3 (3-4/2027)";
const SUMMER_1 = "2026-2027: Summer 1 (5-6/2027)";
const DATES: Record<string, { startsOn: string; endsOn: string }> = {
  [SPRING_1]: { startsOn: "2027-01-04", endsOn: "2027-02-28" },
  [SPRING_3]: { startsOn: "2027-03-01", endsOn: "2027-04-25" },
  [SUMMER_1]: { startsOn: "2027-05-03", endsOn: "2027-06-27" },
};

const at = (iso: string) => new Date(iso);
const JAN_10 = at("2027-01-10T09:00:00Z");
/** 2 and 22 Feb 2027, 12:00 AM in Addis Ababa. */
const FEB_2 = at("2027-02-01T21:00:00Z");
const FEB_22 = at("2027-02-21T21:00:00Z");
const FEB_10 = at("2027-02-10T09:00:00Z"); // new students only
const secondBefore = (moment: Date) => new Date(moment.getTime() - 1000);

const time = (date = "", hour = "", minute = "", period = ""): TimeInput => ({ date, hour, minute, period });
const schedule = (window: { new?: string; existing?: string; closes?: string; automatic?: boolean }): WindowInput => ({
  automatic: window.automatic ?? true,
  opens: { new: time(window.new), existing: time(window.existing) },
  closes: time(window.closes),
});

let adminId: string;
let courseIds: string[];

const term = (label: string, overrides: Partial<TermRowInput> & { automatic?: boolean } = {}) =>
  makeTerm(adminId, label, { courseIds, automatic: true, ...DATES[label], ...overrides });
const row = (label: string, overrides: Partial<TermRowInput> = {}) => termRow(label, { courseIds, ...DATES[label], ...overrides });

/** When each form opens, as staff read it. */
async function times(termId: string) {
  const saved = (await getTerm(termId))!;
  return { new: describeOpening(saved, "new"), existing: describeOpening(saved, "existing") };
}
const automatic = (time: string) => ({ time, how: "Automatic" });

/** The terms each student form offers at a moment, through the same code as the forms. */
async function offered(form: StudentForm, now: Date): Promise<string[]> {
  if (form === "new") return (await getNewFormEligibility(now)).eligibleTerms.map(({ label }) => label);
  const student = (await db.student.findFirst({ where: { firstName: "Returning" } })) ?? (await createStudent({ firstName: "Returning" }));
  const state = await getExistingPickState(student.id, now);
  return state.kind === "ok" ? state.terms.map(({ label }) => label) : [];
}

const actions = async (entityId: string) =>
  (await db.auditEntry.findMany({ where: { entityId }, orderBy: { createdAt: "asc" } })).map((entry) => entry.action);

const answers = {
  situation: "employed" as const,
  canPay: "no" as const,
  needReason: "Need help with the fee.",
  courseHelp: "Want to study carefully.",
  other: "Nothing else.",
};
const newStudent = (termId: string, now: Date) =>
  submitNewStudentForm(
    {
      firstName: "Mulu",
      middleName: "Bekele",
      lastName: "",
      phone: "+251 911 000 001",
      email: "mulu@example.com",
      termId,
      wantsScholarship: true,
      scholarshipAnswers: answers,
    },
    now,
  );

beforeEach(async () => {
  await resetDatabase();
  adminId = (await createStaff("ADMIN")).id;
  courseIds = Object.values(await createCatalog()).map(({ id }) => id);
});

// Terms that open by themselves must not stay behind for the browser tests.
afterAll(resetDatabase);

describe("a term nobody touched", () => {
  it("opens for new students, then for existing ones, and closes for both", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    expect(await times(spring3)).toEqual({ new: automatic("2 Feb 2027, 12:00 AM"), existing: automatic("22 Feb 2027, 12:00 AM") });

    expect(await offered("new", secondBefore(FEB_2))).toEqual([]);
    expect(await offered("new", FEB_2)).toEqual([SPRING_3]);
    expect(await offered("existing", FEB_2)).toEqual([]);
    expect(await offered("existing", secondBefore(FEB_22))).toEqual([]);
    expect(await offered("existing", FEB_22)).toEqual([SPRING_3]);
    for (const form of ["new", "existing"] as const) {
      expect(await offered(form, at("2027-03-29T20:59:59Z")), form).toEqual([SPRING_3]);
      expect(await offered(form, at("2027-03-29T21:00:00Z")), form).toEqual([]);
    }
    // Nothing was written: the times are worked out when they are needed.
    expect(await db.term.findUniqueOrThrow({ where: { id: spring3 } })).toMatchObject({
      opensAt: null,
      newOpensAt: null,
      existingOpensAt: null,
      closesAt: null,
      opensAutomatically: true,
    });
    expect(await actions(spring3)).toEqual(["term.create"]);
  });

  it("is what New term makes; the first term of all doesn't open by itself", async () => {
    const result = await createTerms(adminId, [row(SPRING_1), row(SPRING_3)], false, JAN_10);
    if (!result.ok || !result.value.saved) throw new Error("Not saved");
    const [spring1, spring3] = result.value.termIds;
    const never = { time: "Doesn't open by itself", how: "There is no term before this one" };
    expect(await times(spring1)).toEqual({ new: never, existing: never });
    expect((await times(spring3)).new).toEqual(automatic("2 Feb 2027, 12:00 AM"));
    expect(await offered("new", JAN_10)).toEqual([]);
  });

  it("counts as open on the Terms tab once one form is open", async () => {
    await term(SPRING_1, { automatic: false });
    await term(SPRING_3);
    await term(SUMMER_1);
    const labels = async (now: Date) => (await listTerms(now)).map(({ label }) => label);
    expect(await labels(JAN_10)).toEqual([SPRING_1, SPRING_3, SUMMER_1]);
    expect(await labels(FEB_10)).toEqual([SPRING_3, SPRING_1, SUMMER_1]);
  });
});

describe("the server checks each form's own time", () => {
  it("on submit", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const student = await createStudent();
    const existing = (now: Date) =>
      submitExistingStudentForm({ studentId: student.id, termId: spring3, courseId: courseIds[0], hasScholarship: true }, now);

    expect(await newStudent(spring3, secondBefore(FEB_2))).toMatchObject({ ok: false, code: "UNAVAILABLE" });
    expect(await newStudent(spring3, FEB_10)).toMatchObject({ ok: true });
    expect(await existing(FEB_10)).toMatchObject({ ok: false, code: "UNAVAILABLE" });
    expect(await db.registration.count()).toBe(1);
    expect(await existing(FEB_22)).toMatchObject({ ok: true });
  });

  it("on the edit link of an existing student", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const student = await createStudent();
    const submitted = await submitExistingStudentForm(
      { studentId: student.id, termId: spring3, courseId: courseIds[0], hasScholarship: true },
      FEB_22,
    );
    if (!submitted.ok) throw new Error(submitted.error);
    const { editToken } = submitted.value;
    const later = new Date(FEB_22.getTime() + 3_600_000);
    expect((await getExistingThankYouByToken(editToken, later)).status).toBe("editable");

    // An Admin moves existing students to 25 Feb: new students can still register, they can't edit.
    expect(await setTermWindow(adminId, spring3, schedule({ existing: "2027-02-25" }), true, later)).toMatchObject({ ok: true });
    expect(await offered("new", later)).toEqual([SPRING_3]);
    expect((await getExistingThankYouByToken(editToken, later)).status).toBe("readonly");
    expect(await editExistingFormByToken(editToken, { termId: spring3, courseId: courseIds[1], hasScholarship: true }, later)).toMatchObject({
      ok: false,
      code: "EXPIRED",
    });
  });
});

describe("what a closed form says about the next opening", () => {
  const FIRST = { label: SPRING_3, opensOn: "2027-02-22" };
  const newForm = async (now: Date) => (await getNewFormEligibility(now)).nextOpening;
  /** The Existing form right after the student picks themselves. */
  const existingForm = async (studentId: string, now: Date) => {
    const state = await getExistingPickState(studentId, now);
    return state.kind === "blocked" ? [state.reason, state.nextOpening] : [state.kind];
  };

  it("each form names its own day, also when a new student's submit comes too early", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const student = await createStudent();
    expect(await newForm(JAN_10)).toEqual({ label: SPRING_3, opensOn: "2027-02-02" });
    expect(await existingForm(student.id, JAN_10)).toEqual(["NO_OPEN_TERM", FIRST]);
    expect(await newStudent(spring3, secondBefore(FEB_2))).toMatchObject({
      ok: false,
      code: "UNAVAILABLE",
      nextOpening: { label: SPRING_3, opensOn: "2027-02-02" },
    });

    // 10 Feb: new students can register, existing ones read when they can.
    expect(await offered("new", FEB_10)).toEqual([SPRING_3]);
    expect(await existingForm(student.id, FEB_10)).toEqual(["NO_OPEN_TERM", FIRST]);
    expect(await existingForm(student.id, secondBefore(FEB_22))).toEqual(["NO_OPEN_TERM", FIRST]);
    expect(await existingForm(student.id, FEB_22)).toEqual(["ok"]);

    // Registration for the last term on the site is over: nothing to name.
    const after = at("2027-03-30T09:00:00Z");
    expect(await newForm(after)).toBeNull();
    expect(await existingForm(student.id, after)).toEqual(["NO_OPEN_TERM", null]);
  });

  it("a student who registered on the New form reads that they are registered, not when a later term opens", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    await term(SUMMER_1);
    const registered = await newStudent(spring3, at("2027-02-05T09:00:00Z"));
    if (!registered.ok) throw new Error(registered.error);
    const { studentId } = registered.value;
    const bible = { nameEn: "Bible Study", nameAm: "መጽሐፍ ቅዱስ ጥናት" };
    expect(await getExistingPickState(studentId, FEB_10)).toMatchObject({
      kind: "blocked",
      reason: "REGISTERED_AHEAD",
      registeredTerm: SPRING_3,
      courses: [bible],
      nextOpening: null,
    });
    // Once their term is open for existing students: the usual message. Once it is closed: the next opening.
    expect(await getExistingPickState(studentId, FEB_22)).toMatchObject({ reason: "ALREADY_REGISTERED", registeredTerm: null, courses: [bible] });
    expect(await existingForm(studentId, at("2027-04-10T09:00:00Z"))).toEqual(["NO_OPEN_TERM", { label: SUMMER_1, opensOn: "2027-04-26" }]);
  });

  it("only a term with a course for them: the starter course, or a card", async () => {
    const [bible, science, apologetics] = courseIds;
    const spring1 = await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3, { courseIds: [science] });
    await term(SUMMER_1, { courseIds: [bible] });
    // New students start with the first course. Existing ones without history choose any course.
    const noHistory = await createStudent();
    const { studentId: inApologetics } = await registerStudent(spring1, apologetics);
    expect(await newForm(JAN_10)).toEqual({ label: SUMMER_1, opensOn: "2027-03-30" });
    expect(await existingForm(noHistory.id, JAN_10)).toEqual(["NO_OPEN_TERM", FIRST]);
    expect(await existingForm(inApologetics, JAN_10)).toEqual(["NO_OPEN_TERM", null]);
    await updateTerm(adminId, spring3, row(SPRING_3), false, JAN_10);
    expect(await newForm(JAN_10)).toEqual({ label: SPRING_3, opensOn: "2027-02-02" });
    expect(await existingForm(noHistory.id, JAN_10)).toEqual(["NO_OPEN_TERM", FIRST]);
    expect(await existingForm(inApologetics, JAN_10)).toEqual(["NO_OPEN_TERM", FIRST]);
  });

  it("the date only for a time an Admin set, and nothing after Close now", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const student = await createStudent();
    const evening = { ...schedule({}), opens: { new: time(), existing: time("2027-02-15", "9", "30", "PM") } };
    expect(await setTermWindow(adminId, spring3, evening, false, JAN_10)).toEqual({ ok: true, value: { saved: true } });
    expect(await existingForm(student.id, FEB_10)).toEqual(["NO_OPEN_TERM", { label: SPRING_3, opensOn: "2027-02-15" }]);
    expect(await closeTermNow(adminId, spring3, FEB_10)).toEqual({ ok: true, value: undefined });
    expect(await newForm(FEB_10)).toBeNull();
    expect(await existingForm(student.id, FEB_10)).toEqual(["NO_OPEN_TERM", null]);
  });
});

describe("the thank-you pages say when the student's term starts", () => {
  it("until the term is over, read-only or not", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const registered = await newStudent(spring3, FEB_10);
    if (!registered.ok) throw new Error(registered.error);
    const student = await createStudent();
    const submitted = await submitExistingStudentForm(
      { studentId: student.id, termId: spring3, courseId: courseIds[0], hasScholarship: true },
      FEB_22,
    );
    if (!submitted.ok) throw new Error(submitted.error);
    const shown = async (now: Date) => {
      const views = [await getThankYouByToken(registered.value.editToken, now), await getExistingThankYouByToken(submitted.value.editToken, now)];
      return views.map((view) => "termStart" in view && view.termStart);
    };
    const upcoming = { startsOn: "2027-03-01", started: false };
    const current = { startsOn: "2027-03-01", started: true };
    expect(await shown(FEB_22)).toEqual([upcoming, upcoming]);
    expect(await shown(at("2027-03-01T09:00:00Z"))).toEqual([current, current]);
    expect(await shown(at("2027-04-26T09:00:00Z"))).toEqual([null, null]);
  });
});

describe("when another term changes", () => {
  it("new dates, a new term and a deleted term move the automatic times; closing early doesn't", async () => {
    const spring1 = await term(SPRING_1, { automatic: false });
    const summer1 = await term(SUMMER_1);
    const summer = async () => (await times(summer1)).new;
    // Right after Spring 1 until Spring 3 is added.
    expect(await summer()).toEqual(automatic("2 Feb 2027, 12:00 AM"));
    const spring3 = await term(SPRING_3);
    expect(await summer()).toEqual(automatic("30 Mar 2027, 12:00 AM"));
    await updateTerm(adminId, spring3, row(SPRING_3, { endsOn: "2027-04-18" }), true, JAN_10);
    expect(await summer()).toEqual(automatic("26 Mar 2027, 12:00 AM"));
    expect(await deleteTerm(adminId, spring3, true)).toEqual({ ok: true, value: { saved: true } });
    expect(await summer()).toEqual(automatic("2 Feb 2027, 12:00 AM"));

    await openTermNow(adminId, spring1, true, JAN_10);
    expect(await closeTermNow(adminId, spring1, at("2027-01-12T09:00:00Z"))).toMatchObject({ ok: true });
    expect(await summer()).toEqual(automatic("2 Feb 2027, 12:00 AM"));
    // Existing students follow the term's own start date only.
    expect((await times(summer1)).existing).toEqual(automatic("26 Apr 2027, 12:00 AM"));
    expect(await actions(summer1)).toEqual(["term.create"]);
  });

  it("a time set by an Admin stays as it is", async () => {
    const spring1 = await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    await setTermWindow(adminId, spring3, schedule({ new: "2027-02-05" }), false, JAN_10);
    await updateTerm(adminId, spring1, row(SPRING_1, { endsOn: "2027-02-14" }), true, JAN_10);
    expect((await times(spring3)).new).toEqual({ time: "5 Feb 2027, 12:00 AM", how: "Set by an Admin" });
    await updateTerm(adminId, spring3, row(SPRING_3, { startsOn: "2027-03-08" }), true, JAN_10);
    expect(await times(spring3)).toEqual({
      new: { time: "5 Feb 2027, 12:00 AM", how: "Set by an Admin" },
      existing: automatic("1 Mar 2027, 12:00 AM"),
    });
  });
});

describe("what an Admin can change", () => {
  let spring3: string;
  beforeEach(async () => {
    await term(SPRING_1, { automatic: false });
    spring3 = await term(SPRING_3);
  });
  const save = (window: Parameters<typeof schedule>[0]) => setTermWindow(adminId, spring3, schedule(window), false, JAN_10);
  const saved = { ok: true, value: { saved: true } };

  it("either form's time, and back to automatic", async () => {
    expect(await save({ existing: "2027-02-15" })).toEqual(saved);
    expect(await times(spring3)).toEqual({
      new: automatic("2 Feb 2027, 12:00 AM"),
      existing: { time: "15 Feb 2027, 12:00 AM", how: "Set by an Admin" },
    });
    expect(await save({ new: "2027-02-04", existing: "2027-02-15" })).toEqual(saved);
    expect((await times(spring3)).new).toEqual({ time: "4 Feb 2027, 12:00 AM", how: "Set by an Admin" });
    // Saving the same again records nothing.
    expect(await save({ new: "2027-02-04", existing: "2027-02-15" })).toEqual(saved);
    expect(await save({})).toEqual(saved);
    expect(await times(spring3)).toEqual({ new: automatic("2 Feb 2027, 12:00 AM"), existing: automatic("22 Feb 2027, 12:00 AM") });

    expect(await actions(spring3)).toEqual(["term.create", "term.schedule", "term.schedule", "term.schedule"]);
    const entries = await db.auditEntry.findMany({ where: { entityId: spring3, action: "term.schedule" }, orderBy: { createdAt: "asc" } });
    const none = { opensAt: null, newOpensAt: null, existingOpensAt: null, closesAt: null, opensAutomatically: true };
    expect(entries[0]).toMatchObject({ staffUserId: adminId, before: none, after: { ...none, existingOpensAt: "2027-02-14T21:00:00.000Z" } });
    expect(entries[2].after).toEqual(none);
  });

  it("automatic opening off: nothing opens by itself, and it is in the history", async () => {
    expect(await save({ automatic: false })).toEqual(saved);
    const off = { time: "Doesn't open by itself", how: "Automatic opening is off" };
    expect(await times(spring3)).toEqual({ new: off, existing: off });
    for (const now of [FEB_10, FEB_22]) for (const form of ["new", "existing"] as const) expect(await offered(form, now)).toEqual([]);
    const entry = await db.auditEntry.findFirstOrThrow({ where: { entityId: spring3, action: "term.schedule" } });
    expect(entry).toMatchObject({ before: { opensAutomatically: true }, after: { opensAutomatically: false } });

    expect(await save({ automatic: false, new: "2027-02-04" })).toEqual(saved);
    expect(await offered("new", FEB_22)).toEqual([SPRING_3]);
    expect(await offered("existing", FEB_22)).toEqual([]);
    expect(await save({})).toEqual(saved);
    expect((await times(spring3)).existing).toEqual(automatic("22 Feb 2027, 12:00 AM"));
  });

  it("Open now opens both forms, also when new students could register already", async () => {
    expect(await offered("existing", FEB_10)).toEqual([]);
    expect(await openTermNow(adminId, spring3, false, FEB_10)).toEqual(saved);
    for (const form of ["new", "existing"] as const) expect(await offered(form, FEB_10)).toEqual([SPRING_3]);
    expect(await openTermNow(adminId, spring3, false, FEB_10)).toEqual({ ok: false, error: "This term is already open." });
    expect(await actions(spring3)).toEqual(["term.create", "term.open_now"]);
  });

  it("Close now closes both forms for good, though automatic opening is on", async () => {
    expect(await closeTermNow(adminId, spring3, JAN_10)).toEqual({ ok: false, error: "This term isn't open right now." });
    expect(await closeTermNow(adminId, spring3, FEB_10)).toEqual({ ok: true, value: undefined });
    for (const now of [FEB_10, FEB_22, at("2027-03-20T09:00:00Z")]) {
      for (const form of ["new", "existing"] as const) expect(await offered(form, now), `${form} ${now.toISOString()}`).toEqual([]);
    }
    expect((await getTerm(spring3))!.opensAutomatically).toBe(true);
    expect((await times(spring3)).existing).toEqual({
      time: "Doesn't open",
      how: "Registration closes before 22 Feb 2027, 12:00 AM",
    });
    // The other settings can still be changed, and Open now opens it again.
    const stillClosed = { ...schedule({ automatic: false }), closes: time("2027-02-10", "12", "00", "PM") };
    expect(await setTermWindow(adminId, spring3, stillClosed, false, FEB_10)).toEqual(saved);
    expect(await openTermNow(adminId, spring3, false, FEB_22)).toEqual(saved);
    expect(await offered("existing", FEB_22)).toEqual([SPRING_3]);
  });

  it("refuses times that can't work, naming the form", async () => {
    const error = async (window: Parameters<typeof schedule>[0]) => {
      const result = await save(window);
      return result.ok ? null : result.error;
    };
    expect(await error({ existing: "2027-03-30" })).toBe(
      "The opening time for existing students is too late: the last day to register is 29 Mar 2027, halfway through the term.",
    );
    expect(await error({ closes: "2027-02-10" })).toBe(
      "The closing time must be after the opening time for existing students (22 Feb 2027, 12:00 AM).",
    );
    expect(await error({ automatic: false, closes: "2027-02-10" })).toBe("Set an opening time before setting a closing time.");
    const halfPicked = { ...schedule({}), opens: { new: time("2027-02-10", "9"), existing: time() } };
    expect(await setTermWindow(adminId, spring3, halfPicked, false, JAN_10)).toEqual({
      ok: false,
      error: "Choose the hour, minutes and AM or PM for the opening time for new students.",
    });
    expect(await actions(spring3)).toEqual(["term.create"]);
  });
});

describe("the site before this change", () => {
  it("Open now pressed there on Spring 1 opens both forms here", async () => {
    const spring1 = await term(SPRING_1, { automatic: false });
    // It writes only the columns it knows.
    await db.$executeRaw`update "Term" set "opensAt" = ${JAN_10}, "closesAt" = null where "id" = ${spring1}`;
    const now = at("2027-01-15T09:00:00Z");
    for (const form of ["new", "existing"] as const) expect(await offered(form, now)).toEqual([SPRING_1]);
    const byAdmin = { time: formatAddis(JAN_10), how: "Set by an Admin" };
    expect(await times(spring1)).toEqual({ new: byAdmin, existing: byAdmin });
  });

  it("and so does a time saved there on a term that opens by itself", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    await db.$executeRaw`update "Term" set "opensAt" = ${JAN_10} where "id" = ${spring3}`;
    for (const form of ["new", "existing"] as const) expect(await offered(form, JAN_10)).toEqual([SPRING_3]);
  });
});

describe("a term without courses", () => {
  it("never opens by itself; with a course it does", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3, { courseIds: [] });
    const never = { time: "Doesn't open by itself", how: "This term has no courses" };
    expect(await times(spring3)).toEqual({ new: never, existing: never });
    expect(await offered("new", FEB_10)).toEqual([]);
    expect((await listTerms(FEB_10)).map(({ label }) => label)).toEqual([SPRING_1, SPRING_3]);
    await updateTerm(adminId, spring3, row(SPRING_3), true, FEB_10);
    expect(await offered("new", FEB_10)).toEqual([SPRING_3]);
  });

  it("can lose its last course before it opens, not while it is open", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const none = row(SPRING_3, { courseIds: [] });
    expect(await updateTerm(adminId, spring3, none, false, FEB_10)).toEqual({
      ok: false,
      error: "A term that's open or scheduled needs at least one course.",
    });
    expect(await updateTerm(adminId, spring3, none, false, JAN_10)).toEqual({ ok: true, value: { saved: true } });
    // Without courses, its other details can still be saved while it would have been open.
    expect(await updateTerm(adminId, spring3, { ...none, fee: "1700" }, false, FEB_10)).toEqual({ ok: true, value: { saved: true } });
  });

  it("isn't opened by past course history added to it", async () => {
    const teacher = await createStaff("TEACHER");
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3, { courseIds: [] });
    const student = await createStudent();
    const add = (now: Date) => addPastHistory(teacher.id, student.id, { termId: spring3, courseId: courseIds[0], result: "PASSED" }, now);
    expect(await add(at("2027-03-10T09:00:00Z"))).toMatchObject({ ok: false, error: expect.stringMatching(/open for registration/) });
    expect(await db.termCourse.count({ where: { termId: spring3 } })).toBe(0);
    expect(await add(at("2027-04-10T09:00:00Z"))).toMatchObject({ ok: true });
  });
});

describe("warnings about two terms open at once", () => {
  it("compare the same form's times and say which form", async () => {
    const spring1 = await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    expect(await openTermNow(adminId, spring1, false, JAN_10)).toEqual({ ok: true, value: { saved: true } });
    // One after the other: no warning for the automatic times, or for one form's gap in the other's.
    const save = (window: Parameters<typeof schedule>[0]) => setTermWindow(adminId, spring3, schedule(window), false, JAN_10);
    expect(await save({ existing: "2027-02-10" })).toEqual({ ok: true, value: { saved: true } });
    expect(await save({ existing: "2027-01-20" })).toEqual({
      ok: true,
      value: {
        saved: false,
        question: {
          closing: null,
          openings: [],
          overlaps: [{ label: SPRING_1, description: "Open until 1 Feb 2027, 11:59 PM (overlaps for existing students only)" }],
        },
      },
    });
    expect(await openTermNow(adminId, spring3, false, JAN_10)).toEqual({
      ok: true,
      value: { saved: false, overlaps: [{ label: SPRING_1, description: "Open until 1 Feb 2027, 11:59 PM" }] },
    });

    // Existing students of Spring 1 only: new students of Spring 3 don't meet them.
    await setTermWindow(adminId, spring1, schedule({ automatic: false, existing: "2027-01-10" }), true, JAN_10);
    expect(await save({ new: "2027-01-20", existing: "2027-02-10" })).toEqual({ ok: true, value: { saved: true } });
  });

  it("new dates that move the next term along don't warn about it", async () => {
    const spring1 = await term(SPRING_1, { automatic: false });
    await term(SPRING_3);
    await openTermNow(adminId, spring1, false, JAN_10);
    const later = row(SPRING_1, { startsOn: "2027-01-08" });
    expect(await updateTerm(adminId, spring1, later, false, JAN_10)).toMatchObject({
      ok: true,
      value: { saved: false, question: { closing: { effect: "moves" }, openings: [{ label: SPRING_3, effect: "moves" }], overlaps: [] } },
    });
  });
});

describe("new dates for a term that opens by itself", () => {
  it("ask before the closing date moves, like for a term an Admin opened", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const shorter = row(SPRING_3, { endsOn: "2027-04-18" });
    const question = await updateTerm(adminId, spring3, shorter, false, JAN_10);
    expect(question).toMatchObject({
      ok: true,
      value: { saved: false, question: { closing: { effect: "moves", to: at("2027-03-25T20:59:59.999Z") }, openings: [], overlaps: [] } },
    });
    expect(await updateTerm(adminId, spring3, shorter, true, JAN_10)).toEqual({ ok: true, value: { saved: true } });
    expect(await offered("new", at("2027-03-25T20:59:59Z"))).toEqual([SPRING_3]);
    expect(await offered("new", at("2027-03-25T21:00:00Z"))).toEqual([]);
  });
});

/** Runs the migration file on a table as it was before, in a transaction that is always undone. */
async function migrateOldTable(rows: { id: string; startsOn: string; opensAt: Date | null }[]) {
  const folder = readdirSync("prisma/migrations").find((name) => name.endsWith("_opening_times_per_form"))!;
  const sql = readFileSync(join("prisma/migrations", folder, "migration.sql"), "utf8");
  const statements = sql.replace(/--.*$/gm, "").split(";").map((part) => part.trim()).filter(Boolean);
  const undo = new Error("undo");
  let after: Record<string, unknown>[] = [];
  await db
    .$transaction(async (tx) => {
      // A temporary "Term" is found before the real one.
      await tx.$executeRaw`create temporary table "Term" (like public."Term" including defaults)`;
      await tx.$executeRaw`alter table "Term" drop column "newOpensAt", drop column "existingOpensAt", drop column "opensAutomatically"`;
      const insert = (id: string, startsOn: string, opensAt: Date | null) => tx.$executeRaw`
        insert into "Term" ("id", "label", "academicYear", "season", "seasonNumber", "fee", "startsOn", "endsOn", "opensAt")
        values (${id}, ${id}, '2026-2027', 'Spring', 1, 1600, ${startsOn}::date, ${startsOn}::date + 55, ${opensAt})`;
      for (const { id, startsOn, opensAt } of rows) await insert(id, startsOn, opensAt);
      for (const statement of statements) await tx.$executeRawUnsafe(statement);
      // The site before this change keeps adding terms with the columns it knows.
      await insert("added after", "2028-01-03", null);
      after = await tx.$queryRaw`
        select "id", "opensAt", "newOpensAt", "existingOpensAt", "closesAt", "opensAutomatically" from "Term" order by "startsOn"`;
      throw undo;
    })
    .catch((error) => {
      if (error !== undo) throw error;
    });
  return { statements, after };
}

describe("the opening_times_per_form migration", () => {
  it("only adds, keeps saved times, and leaves Spring 1 2027 and earlier closed until an Admin opens them", async () => {
    const { statements, after } = await migrateOldTable([
      { id: "fall 3", startsOn: "2026-11-02", opensAt: JAN_10 },
      { id: "spring 1", startsOn: "2027-01-04", opensAt: null },
      { id: "spring 3", startsOn: "2027-03-01", opensAt: null },
    ]);
    expect(statements.join(" ")).not.toMatch(/\b(drop|rename|alter column|delete)\b/i);
    const nothingSet = { opensAt: null, newOpensAt: null, existingOpensAt: null, closesAt: null };
    expect(after).toEqual([
      { id: "fall 3", ...nothingSet, opensAt: JAN_10, opensAutomatically: false },
      { id: "spring 1", ...nothingSet, opensAutomatically: false },
      { id: "spring 3", ...nothingSet, opensAutomatically: true },
      { id: "added after", ...nothingSet, opensAutomatically: true },
    ]);
  });

  it("with the terms of the live site, nothing is open on the day it is deployed", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    await term(SUMMER_1);
    const today = at("2026-12-26T09:00:00Z");
    for (const form of ["new", "existing"] as const) expect(await offered(form, today)).toEqual([]);
    expect(opening((await getTerm(spring3))!, "new")).toEqual({ at: FEB_2, automatic: true });
  });
});
