import { beforeEach, describe, expect, it } from "vitest";
import { createCourse, setCourseActive } from "@/lib/courses";
import {
  LABEL_LOCKED,
  closeTermNow,
  createTerms,
  deleteTerm,
  listTerms,
  newTermDefaults,
  openTermNow,
  setTermWindow,
  updateTerm,
} from "@/lib/terms";
import type { TermRowInput } from "@/lib/term-rules";
import { createStaff, db, makeTerm as makeTermAs, registerStudent, resetDatabase, termRow } from "./helpers";

const FALL_1 = "2026-2027: Fall 1 (9-10/2026)";
const FALL_3 = "2026-2027: Fall 3 (11-12/2026)";
const SPRING_1 = "2026-2027: Spring 1 (1-2/2027)";
const SPRING_3 = "2026-2027: Spring 3 (3-4/2027)";
const NOW = new Date("2026-12-26T09:00:00Z");
const time = (date = "", hour = "", minute = "", period = "") => ({ date, hour, minute, period });
const NO_WINDOW = { opens: time(), closes: time() };

let adminId: string;
let courseIds: string[];

const row = (label = FALL_3, overrides: Partial<TermRowInput> = {}) => termRow(label, { courseIds, ...overrides });
const makeTerm = (label = FALL_3, overrides: Partial<TermRowInput> = {}) => makeTermAs(adminId, label, { courseIds, ...overrides });

const term = (id: string) => db.term.findUniqueOrThrow({ where: { id }, include: { termCourses: true } });
const actions = async (entityId: string) =>
  (await db.auditEntry.findMany({ where: { entityId }, orderBy: { createdAt: "asc" } })).map((e) => e.action);

beforeEach(async () => {
  await resetDatabase();
  adminId = (await createStaff("ADMIN")).id;
  courseIds = [];
  for (const [code, nameEn] of [["HMA-ETHM-501", "Bible Study"], ["HMA-ETHM-502", "Science and Religion"], ["HMA-ETHM-503", "Apologetics"]]) {
    const result = await createCourse(adminId, { code, nameAm: "ኮርስ", nameEn });
    if (!result.ok) throw new Error(result.error);
    courseIds.push(result.value.courseId);
  }
});

describe("creating terms", () => {
  it("stores every term on the page with its label, dates, fee and courses, with one audit entry each", async () => {
    const result = await createTerms(
      adminId,
      [
        row(FALL_3, { startsOn: "2026-11-02", endsOn: "2026-12-27", fee: "1700" }),
        row(SPRING_1, { startsOn: "2027-01-04", endsOn: "2027-02-28", courseIds: [courseIds[0]] }),
      ],
      NOW,
    );
    if (!result.ok) throw new Error(result.error);
    const [fall, spring] = result.value.termIds;
    expect(await term(fall)).toMatchObject({
      label: FALL_3,
      academicYear: "2026-2027",
      season: "Fall",
      seasonNumber: 3,
      fee: 1700,
      startsOn: new Date("2026-11-02T00:00:00Z"),
      endsOn: new Date("2026-12-27T00:00:00Z"),
      opensAt: null,
      closesAt: null,
    });
    expect((await term(fall)).termCourses).toHaveLength(3);
    expect(await term(spring)).toMatchObject({ label: SPRING_1, fee: 1600, termCourses: [{ courseId: courseIds[0] }] });
    expect(await db.auditEntry.count({ where: { entityType: "Term" } })).toBe(2);
    for (const [id, label] of [[fall, FALL_3], [spring, SPRING_1]]) {
      const [entry, ...more] = await db.auditEntry.findMany({ where: { entityId: id } });
      expect(more).toEqual([]);
      expect(entry).toMatchObject({ action: "term.create", staffUserId: adminId, before: null, after: { label } });
    }
  });

  it("stores nothing when one row has a problem, and says which", async () => {
    const result = await createTerms(adminId, [row(FALL_3), row(SPRING_1, { startsOn: "" }), row(SPRING_3)], NOW);
    expect(result).toEqual({
      ok: false,
      error: `Nothing was saved. See the message under ${SPRING_1}.`,
      problems: [null, "Enter the start date.", null],
    });
    expect(await db.term.count()).toBe(0);
    expect(await db.auditEntry.count({ where: { entityType: "Term" } })).toBe(0);
  });

  it("refuses missing, reversed, overlapping and wrong-year dates, and a term that exists", async () => {
    await makeTerm(FALL_3, { startsOn: "2026-11-04", endsOn: "2026-12-30" });
    const problem = async (label: string, overrides: Partial<TermRowInput>) => {
      const result = await createTerms(adminId, [row(label, overrides)], NOW);
      return result.ok ? null : result.problems?.[0];
    };
    expect(await problem(SPRING_1, { endsOn: "" })).toBe("Enter the end date.");
    expect(await problem(SPRING_1, { startsOn: "2027-02-01", endsOn: "2027-01-01" })).toMatch(/can't be before/);
    expect(await problem(SPRING_1, { startsOn: "2026-12-30" })).toBe(
      `These dates overlap ${FALL_3}, which runs 4 Nov 2026 – 30 Dec 2026.`,
    );
    expect(await problem(SPRING_1, { startsOn: "2028-01-04", endsOn: "2028-02-28" })).toMatch(/outside this term's months/);
    expect(await problem(FALL_3, {})).toBe("This term already exists.");
    expect(await problem(SPRING_1, { fee: "0" })).toMatch(/above 0/);
    expect(await problem(SPRING_1, { term: "Winter 1" })).toBe("Choose the academic year and the term.");
    expect(await problem("2029-2030: Fall 1", {})).toBe("Choose the academic year and the term.");
    expect(await db.term.count()).toBe(1);
  });

  it("refuses a retired course on the row that has it", async () => {
    await setCourseActive(adminId, courseIds[1], false);
    const result = await createTerms(adminId, [row(FALL_3, { courseIds: [courseIds[0]] }), row(SPRING_1)], NOW);
    expect(result).toMatchObject({ ok: false, problems: [null, "Science and Religion is retired and can't be added to a term."] });
    expect(await db.term.count()).toBe(0);
  });

  it("two Admins saving at the same time can't create overlapping terms", async () => {
    const results = await Promise.all([
      createTerms(adminId, [row(FALL_3, { endsOn: "2027-01-20" })], NOW),
      createTerms(adminId, [row(SPRING_1)], NOW),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await db.term.count()).toBe(1);
  });

  it("only lets Admins and Super Admins create or change terms", async () => {
    const id = await makeTerm();
    for (const role of ["TEACHER", "ASSISTANT"] as const) {
      const staff = await createStaff(role);
      expect(await createTerms(staff.id, [row(SPRING_1)], NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/Only Admins/) });
      expect(await updateTerm(staff.id, id, row(SPRING_1))).toMatchObject({ ok: false, error: expect.stringMatching(/Only Admins/) });
    }
    expect((await db.term.findMany()).map((saved) => saved.label)).toEqual([FALL_3]);
  });

  it("opens New term with the next missing term, the last added term's fee and every active course", async () => {
    const empty = await newTermDefaults(NOW);
    expect(empty).toMatchObject({ fee: 1600, taken: [], suggested: { academicYear: "2026-2027", term: "Spring 1" } });
    expect(empty.years).toEqual(["2024-2025", "2025-2026", "2026-2027", "2027-2028"]);

    await makeTerm(SPRING_1, { fee: "1800" });
    await createTerms(adminId, [row(FALL_1, { fee: "1850" }), row(FALL_3, { fee: "1900" })], NOW);
    await setCourseActive(adminId, courseIds[1], false);
    const defaults = await newTermDefaults(NOW);
    expect(defaults).toMatchObject({ fee: 1900, suggested: { academicYear: "2026-2027", term: "Spring 3" } });
    expect([...defaults.taken].sort()).toEqual([FALL_1, FALL_3, SPRING_1]);
    expect(defaults.courses.map((c) => c.id)).toEqual([courseIds[0], courseIds[2]]);
  });

  it("lists terms open, current, upcoming (soonest first), then past (newest first)", async () => {
    const now = new Date("2026-12-11T07:00:00Z");
    const SUMMER_1 = "2026-2027: Summer 1 (5-6/2027)";
    const SUMMER_3 = "2025-2026: Summer 3 (7-8/2026)";
    await makeTerm(SUMMER_1);
    await makeTerm(SUMMER_3);
    await makeTerm(FALL_1);
    const scheduled = await makeTerm(SPRING_3);
    const open = await makeTerm(SPRING_1);
    const current = await makeTerm(FALL_3);
    await setTermWindow(adminId, scheduled, { opens: time("2027-02-15", "9", "00", "AM"), closes: time() }, true, now);
    await openTermNow(adminId, open, true, now);
    const labels = async () => (await listTerms(now)).map((t) => t.label);

    expect(await labels()).toEqual([SPRING_1, FALL_3, SPRING_3, SUMMER_1, FALL_1, SUMMER_3]);
    // Open and current: once, under open.
    await openTermNow(adminId, current, true, now);
    expect(await labels()).toEqual([FALL_3, SPRING_1, SPRING_3, SUMMER_1, FALL_1, SUMMER_3]);
  });
});

describe("editing and deleting terms", () => {
  it("before anyone registers: everything is editable and the term can be deleted", async () => {
    const id = await makeTerm();
    expect(await updateTerm(adminId, id, row(SPRING_1, { courseIds: [courseIds[0]] }))).toEqual({ ok: true, value: undefined });
    expect(await term(id)).toMatchObject({
      label: SPRING_1,
      season: "Spring",
      seasonNumber: 1,
      startsOn: new Date("2027-01-01T00:00:00Z"),
      termCourses: [expect.anything()],
    });
    expect(await deleteTerm(adminId, id)).toEqual({ ok: true, value: undefined });
    expect(await db.term.count()).toBe(0);
    expect(await actions(id)).toEqual(["term.create", "term.update", "term.delete"]);
  });

  it("after a registration: year and term locked, no delete; dates, fee and adding courses still work", async () => {
    const id = await makeTerm(FALL_3, { courseIds: [courseIds[0], courseIds[1]] });
    await registerStudent(id, courseIds[0]);

    expect(await updateTerm(adminId, id, row(SPRING_1))).toEqual({ ok: false, error: LABEL_LOCKED });
    expect(await updateTerm(adminId, id, row(FALL_3, { academicYear: "2025-2026" }))).toEqual({ ok: false, error: LABEL_LOCKED });
    expect(await deleteTerm(adminId, id)).toEqual({ ok: false, error: "This term can't be deleted: students have registered in it." });
    expect(await updateTerm(adminId, id, row(FALL_3, { startsOn: "2026-11-02", endsOn: "2026-12-27", fee: "1750" }))).toMatchObject({ ok: true });
    expect(await term(id)).toMatchObject({ label: FALL_3, fee: 1750, startsOn: new Date("2026-11-02T00:00:00Z"), termCourses: expect.any(Array) });
    expect((await term(id)).termCourses).toHaveLength(3);
  });

  it("changing a term gets the same checks as creating one, against the other terms only", async () => {
    await makeTerm(SPRING_1, { startsOn: "2027-01-04", endsOn: "2027-02-28" });
    const id = await makeTerm(FALL_3, { startsOn: "2026-11-04", endsOn: "2026-12-30" });
    await registerStudent(id, courseIds[0]);
    const save = (overrides: Partial<TermRowInput>) => updateTerm(adminId, id, row(FALL_3, { startsOn: "2026-11-04", endsOn: "2026-12-30", ...overrides }));

    expect(await save({ startsOn: "" })).toEqual({ ok: false, error: "Enter the start date." });
    expect(await save({ endsOn: "2026-11-03" })).toEqual({ ok: false, error: "The end date can't be before the start date." });
    expect(await save({ endsOn: "2027-01-04" })).toEqual({
      ok: false,
      error: `These dates overlap ${SPRING_1}, which runs 4 Jan 2027 – 28 Feb 2027.`,
    });
    expect(await save({ startsOn: "2025-11-04", endsOn: "2025-12-30" })).toMatchObject({ ok: false, error: expect.stringMatching(/outside this term's months/) });
    // Dates that overlap only the term's own old dates are fine, and so is ending the day before the next term.
    expect(await save({ startsOn: "2026-11-10", endsOn: "2027-01-03" })).toMatchObject({ ok: true });
    expect(await term(id)).toMatchObject({ startsOn: new Date("2026-11-10T00:00:00Z"), endsOn: new Date("2027-01-03T00:00:00Z") });
    expect(await actions(id)).toEqual(["term.create", "term.update"]);
  });

  it("can't change into a term that exists, or a year that isn't offered", async () => {
    await makeTerm(SPRING_1);
    const id = await makeTerm(FALL_3);
    expect(await updateTerm(adminId, id, row(SPRING_1), NOW)).toEqual({ ok: false, error: "This term already exists." });
    expect(await updateTerm(adminId, id, row("2028-2029: Fall 3"), NOW)).toEqual({ ok: false, error: "Choose the academic year and the term." });
    expect(await term(id)).toMatchObject({ label: FALL_3 });
  });

  it("a course with registrations can't be unticked; one without can", async () => {
    const id = await makeTerm();
    await registerStudent(id, courseIds[0]);
    expect(await updateTerm(adminId, id, row(FALL_3, { courseIds: [courseIds[1], courseIds[2]] }))).toEqual({
      ok: false,
      error: "Bible Study can't be removed: students have registered for it in this term.",
    });
    expect(await updateTerm(adminId, id, row(FALL_3, { courseIds: [courseIds[0]] }))).toMatchObject({ ok: true });
    expect((await term(id)).termCourses.map((tc) => tc.courseId)).toEqual([courseIds[0]]);
  });

  it("changing the fee keeps the fee earlier registrations were given", async () => {
    const id = await makeTerm(FALL_3, { fee: "1600" });
    const first = await registerStudent(id, courseIds[0]);
    await updateTerm(adminId, id, row(FALL_3, { fee: "2000" }));
    const second = await registerStudent(id, courseIds[0]);
    expect((await db.registration.findUniqueOrThrow({ where: { id: first.id } })).feeAmount).toBe(1600);
    expect(second.feeAmount).toBe(2000);
    const update = await db.auditEntry.findFirstOrThrow({ where: { entityId: id, action: "term.update" } });
    expect(update.before).toMatchObject({ fee: 1600 });
    expect(update.after).toMatchObject({ fee: 2000 });
  });

  it("saving without changes records nothing", async () => {
    const id = await makeTerm();
    expect(await updateTerm(adminId, id, row())).toMatchObject({ ok: true });
    expect(await actions(id)).toEqual(["term.create"]);
  });
});

describe("opening and closing registration", () => {
  const now = new Date("2026-12-11T07:00:00Z"); // 10:00 in Addis Ababa

  it("Open now opens the term at this moment; Close now closes it", async () => {
    const id = await makeTerm();
    expect(await openTermNow(adminId, id, false, now)).toEqual({ ok: true, value: { saved: true } });
    expect(await term(id)).toMatchObject({ opensAt: now, closesAt: null });
    expect(await openTermNow(adminId, id, false, now)).toEqual({ ok: false, error: "This term is already open." });

    const later = new Date("2026-12-11T09:00:00Z");
    expect(await closeTermNow(adminId, id, later)).toEqual({ ok: true, value: undefined });
    expect(await term(id)).toMatchObject({ opensAt: now, closesAt: later });
    expect(await closeTermNow(adminId, id, later)).toEqual({ ok: false, error: "This term isn't open right now." });
    expect(await actions(id)).toEqual(["term.create", "term.open_now", "term.close_now"]);
  });

  it("schedules opening and closing times in Addis Ababa time, and can clear them", async () => {
    const id = await makeTerm();
    const window = { opens: time("2026-12-15", "9", "00", "AM"), closes: time("2026-12-31", "6", "00", "PM") };
    expect(await setTermWindow(adminId, id, window, false, now)).toEqual({ ok: true, value: { saved: true } });
    expect(await term(id)).toMatchObject({ opensAt: new Date("2026-12-15T06:00:00Z"), closesAt: new Date("2026-12-31T15:00:00Z") });
    expect(await setTermWindow(adminId, id, NO_WINDOW, false, now)).toMatchObject({ ok: true });
    expect(await term(id)).toMatchObject({ opensAt: null, closesAt: null });
    expect(await actions(id)).toEqual(["term.create", "term.schedule", "term.schedule"]);
  });

  it("dates without a time open at the start of the day and close at its end", async () => {
    const id = await makeTerm();
    await setTermWindow(adminId, id, { opens: time("2026-12-15"), closes: time("2026-12-31") }, false, now);
    expect(await term(id)).toMatchObject({ opensAt: new Date("2026-12-14T21:00:00Z"), closesAt: new Date("2026-12-31T20:59:00Z") });
  });

  it("saving the schedule keeps an Open now moment exactly, and an unchanged schedule records nothing", async () => {
    const id = await makeTerm();
    const openedAt = new Date("2026-12-11T07:37:42.123Z"); // 10:37 AM in Addis Ababa
    await openTermNow(adminId, id, false, openedAt);
    const opens = time("2026-12-11", "10", "37", "AM");
    expect(await setTermWindow(adminId, id, { opens, closes: time() }, false, openedAt)).toEqual({ ok: true, value: { saved: true } });
    expect(await actions(id)).toEqual(["term.create", "term.open_now"]);

    await setTermWindow(adminId, id, { opens, closes: time("2026-12-31", "6", "00", "PM") }, false, openedAt);
    expect(await term(id)).toMatchObject({ opensAt: openedAt, closesAt: new Date("2026-12-31T15:00:00Z") });
  });

  it("refuses a closing time before the opening time", async () => {
    const id = await makeTerm();
    const window = { opens: time("2026-12-15", "9", "00", "AM"), closes: time("2026-12-15", "8", "00", "AM") };
    expect(await setTermWindow(adminId, id, window, false, now)).toMatchObject({ ok: false, error: expect.stringMatching(/after the opening/) });
  });

  it("a term needs at least one course to be opened or scheduled", async () => {
    const id = await makeTerm(FALL_3, { courseIds: [] });
    const message = "Add at least one course to this term before opening or scheduling it.";
    expect(await openTermNow(adminId, id, false, now)).toEqual({ ok: false, error: message });
    expect(await setTermWindow(adminId, id, { ...NO_WINDOW, opens: time("2026-12-15", "9", "00", "AM") }, false, now)).toEqual({
      ok: false,
      error: message,
    });
  });

  it("an open term can't lose its last course", async () => {
    const id = await makeTerm();
    await openTermNow(adminId, id, false, new Date());
    expect(await updateTerm(adminId, id, row(FALL_3, { courseIds: [] }))).toEqual({
      ok: false,
      error: "A term that's open or scheduled needs at least one course.",
    });
  });

  it("warns, without saving, when another term is open at the same time; saves when confirmed", async () => {
    const fall = await makeTerm();
    const spring = await makeTerm(SPRING_1);
    await openTermNow(adminId, fall, false, now);

    const warned = await openTermNow(adminId, spring, false, now);
    expect(warned).toEqual({ ok: true, value: { saved: false, overlaps: [{ label: FALL_3, description: "Open" }] } });
    expect((await term(spring)).opensAt).toBeNull();

    expect(await openTermNow(adminId, spring, true, now)).toEqual({ ok: true, value: { saved: true } });
    expect(await term(spring)).toMatchObject({ opensAt: now });
    expect(await term(fall)).toMatchObject({ opensAt: now, closesAt: null });
  });

  it("warns when a scheduled window overlaps another term's window, not when it doesn't", async () => {
    const fall = await makeTerm();
    const spring = await makeTerm(SPRING_1);
    const fallWindow = { opens: time("2026-12-15", "9", "00", "AM"), closes: time("2026-12-20", "6", "00", "PM") };
    await setTermWindow(adminId, fall, fallWindow, false, now);

    const overlapping = { opens: time("2026-12-20", "12", "00", "PM"), closes: time() };
    expect(await setTermWindow(adminId, spring, overlapping, false, now)).toEqual({
      ok: true,
      value: { saved: false, overlaps: [{ label: FALL_3, description: "Opens on 15 Dec 2026, 9:00 AM, closes 20 Dec 2026, 6:00 PM" }] },
    });
    const after = { opens: time("2026-12-20", "6", "00", "PM"), closes: time() };
    expect(await setTermWindow(adminId, spring, after, false, now)).toEqual({ ok: true, value: { saved: true } });
  });
});
