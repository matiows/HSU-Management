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
  type WindowInput,
} from "@/lib/terms";
import type { TermRowInput } from "@/lib/term-rules";
import { createStaff, db, makeTerm as makeTermAs, registerStudent, resetDatabase, termRow } from "./helpers";

const FALL_1 = "2026-2027: Fall 1 (9-10/2026)";
const FALL_3 = "2026-2027: Fall 3 (11-12/2026)";
const SPRING_1 = "2026-2027: Spring 1 (1-2/2027)";
const SPRING_3 = "2026-2027: Spring 3 (3-4/2027)";
const NOW = new Date("2026-12-26T09:00:00Z");
const time = (date = "", hour = "", minute = "", period = "") => ({ date, hour, minute, period });
/** Both forms opening at the same time, with automatic opening off. */
const both = (opens = time(), closes = time()): WindowInput => ({ automatic: false, opens: { new: opens, existing: opens }, closes });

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
      true, // Spring 1 opens right away: Fall 3's halfway day has passed
      NOW,
    );
    if (!result.ok || !result.value.saved) throw new Error("Not saved");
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
    const result = await createTerms(adminId, [row(FALL_3), row(SPRING_1, { startsOn: "" }), row(SPRING_3)], false, NOW);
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
      const result = await createTerms(adminId, [row(label, overrides)], false, NOW);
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
    const result = await createTerms(adminId, [row(FALL_3, { courseIds: [courseIds[0]] }), row(SPRING_1)], false, NOW);
    expect(result).toMatchObject({ ok: false, problems: [null, "Science and Religion is retired and can't be added to a term."] });
    expect(await db.term.count()).toBe(0);
  });

  it("two Admins saving at the same time can't create overlapping terms", async () => {
    const results = await Promise.all([
      createTerms(adminId, [row(FALL_3, { endsOn: "2027-01-20" })], false, NOW),
      createTerms(adminId, [row(SPRING_1)], false, NOW),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await db.term.count()).toBe(1);
  });

  it("only lets Admins and Super Admins create or change terms", async () => {
    const id = await makeTerm();
    for (const role of ["TEACHER", "ASSISTANT"] as const) {
      const staff = await createStaff(role);
      expect(await createTerms(staff.id, [row(SPRING_1)], false, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/Only Admins/) });
      expect(await updateTerm(staff.id, id, row(SPRING_1))).toMatchObject({ ok: false, error: expect.stringMatching(/Only Admins/) });
    }
    expect((await db.term.findMany()).map((saved) => saved.label)).toEqual([FALL_3]);
  });

  it("opens New term with the next missing term, the last added term's fee and every active course", async () => {
    const empty = await newTermDefaults(NOW);
    expect(empty).toMatchObject({ fee: 1600, taken: [], suggested: { academicYear: "2026-2027", term: "Spring 1" } });
    expect(empty.years).toEqual(["2024-2025", "2025-2026", "2026-2027", "2027-2028"]);

    await makeTerm(SPRING_1, { fee: "1800" });
    await createTerms(adminId, [row(FALL_1, { fee: "1850" }), row(FALL_3, { fee: "1900" })], false, NOW);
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
    // Its halfway day is 16 Dec, so it can still be opened now.
    const current = await makeTerm(FALL_3, { startsOn: "2026-12-01" });
    await setTermWindow(adminId, scheduled, both(time("2027-02-15", "9", "00", "AM")), true, now);
    await openTermNow(adminId, open, true, now);
    const labels = async () => (await listTerms(now)).map((t) => t.label);

    expect(await labels()).toEqual([SPRING_1, FALL_3, SPRING_3, SUMMER_1, FALL_1, SUMMER_3]);
    // Open and current: once, under open.
    await openTermNow(adminId, current, true, now);
    expect(await labels()).toEqual([FALL_3, SPRING_1, SPRING_3, SUMMER_1, FALL_1, SUMMER_3]);
    // Past its halfway day it is only current again, though nobody closed it.
    expect((await listTerms(new Date("2026-12-16T21:00:00Z"))).map((t) => t.label).slice(0, 2)).toEqual([SPRING_1, FALL_3]);
  });
});

describe("editing and deleting terms", () => {
  it("before anyone registers: everything is editable and the term can be deleted", async () => {
    const id = await makeTerm();
    expect(await updateTerm(adminId, id, row(SPRING_1, { courseIds: [courseIds[0]] }))).toEqual({ ok: true, value: { saved: true } });
    expect(await term(id)).toMatchObject({
      label: SPRING_1,
      season: "Spring",
      seasonNumber: 1,
      startsOn: new Date("2027-01-01T00:00:00Z"),
      termCourses: [expect.anything()],
    });
    expect(await deleteTerm(adminId, id, true)).toEqual({ ok: true, value: { saved: true } });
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
    expect(await updateTerm(adminId, id, row(SPRING_1), false, NOW)).toEqual({ ok: false, error: "This term already exists." });
    expect(await updateTerm(adminId, id, row("2028-2029: Fall 3"), false, NOW)).toEqual({ ok: false, error: "Choose the academic year and the term." });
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
  /** 1 Jan – 28 Feb 2027: registration ends on 30 Jan 2027 at the latest. */
  const makeSpring = (overrides: Partial<TermRowInput> = {}) => makeTerm(SPRING_1, overrides);

  it("Open now opens the term at this moment; Close now closes it", async () => {
    const id = await makeSpring();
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
    const id = await makeSpring();
    const window = both(time("2026-12-15", "9", "00", "AM"), time("2026-12-31", "6", "00", "PM"));
    expect(await setTermWindow(adminId, id, window, false, now)).toEqual({ ok: true, value: { saved: true } });
    expect(await term(id)).toMatchObject({ opensAt: new Date("2026-12-15T06:00:00Z"), closesAt: new Date("2026-12-31T15:00:00Z") });
    expect(await setTermWindow(adminId, id, both(), false, now)).toMatchObject({ ok: true });
    expect(await term(id)).toMatchObject({ opensAt: null, closesAt: null });
    expect(await actions(id)).toEqual(["term.create", "term.schedule", "term.schedule"]);
  });

  it("dates without a time open at the start of the day and close at its end", async () => {
    const id = await makeSpring();
    await setTermWindow(adminId, id, both(time("2026-12-15"), time("2026-12-31")), false, now);
    expect(await term(id)).toMatchObject({ opensAt: new Date("2026-12-14T21:00:00Z"), closesAt: new Date("2026-12-31T20:59:59.999Z") });
  });

  it("saving the schedule keeps an Open now moment exactly, and an unchanged schedule records nothing", async () => {
    const id = await makeSpring();
    const openedAt = new Date("2026-12-11T07:37:42.123Z"); // 10:37 AM in Addis Ababa
    await openTermNow(adminId, id, false, openedAt);
    const opens = time("2026-12-11", "10", "37", "AM");
    expect(await setTermWindow(adminId, id, both(opens), false, openedAt)).toEqual({ ok: true, value: { saved: true } });
    expect(await actions(id)).toEqual(["term.create", "term.open_now"]);

    await setTermWindow(adminId, id, both(opens, time("2026-12-31", "6", "00", "PM")), false, openedAt);
    expect(await term(id)).toMatchObject({ opensAt: openedAt, closesAt: new Date("2026-12-31T15:00:00Z") });
  });

  it("refuses a closing time before the opening time", async () => {
    const id = await makeSpring();
    const window = both(time("2026-12-15", "9", "00", "AM"), time("2026-12-15", "8", "00", "AM"));
    expect(await setTermWindow(adminId, id, window, false, now)).toMatchObject({ ok: false, error: expect.stringMatching(/after the opening/) });
  });

  it("a term needs at least one course to be opened or scheduled", async () => {
    const id = await makeSpring({ courseIds: [] });
    const message = "Add at least one course to this term before opening or scheduling it.";
    expect(await openTermNow(adminId, id, false, now)).toEqual({ ok: false, error: message });
    expect(await setTermWindow(adminId, id, both(time("2026-12-15", "9", "00", "AM")), false, now)).toEqual({
      ok: false,
      error: message,
    });
  });

  it("an open term can't lose its last course", async () => {
    const id = await makeSpring();
    await openTermNow(adminId, id, false, now);
    expect(await updateTerm(adminId, id, row(SPRING_1, { courseIds: [] }), false, now)).toEqual({
      ok: false,
      error: "A term that's open or scheduled needs at least one course.",
    });
  });

  it("warns, without saving, when another term is open at the same time; saves when confirmed", async () => {
    const first = await makeSpring();
    const second = await makeTerm(SPRING_3);
    await openTermNow(adminId, first, false, now);

    const warned = await openTermNow(adminId, second, false, now);
    expect(warned).toEqual({
      ok: true,
      value: { saved: false, overlaps: [{ label: SPRING_1, description: "Open until 30 Jan 2027, 11:59 PM" }] },
    });
    expect((await term(second)).opensAt).toBeNull();

    expect(await openTermNow(adminId, second, true, now)).toEqual({ ok: true, value: { saved: true } });
    expect(await term(second)).toMatchObject({ opensAt: now });
    expect(await term(first)).toMatchObject({ opensAt: now, closesAt: null });
  });

  it("warns when a scheduled window overlaps another term's window, not when it doesn't", async () => {
    const first = await makeSpring();
    const second = await makeTerm(SPRING_3);
    const firstWindow = both(time("2026-12-15", "9", "00", "AM"), time("2026-12-20", "6", "00", "PM"));
    await setTermWindow(adminId, first, firstWindow, false, now);

    const overlapping = both(time("2026-12-20", "12", "00", "PM"));
    expect(await setTermWindow(adminId, second, overlapping, false, now)).toEqual({
      ok: true,
      value: {
        saved: false,
        question: {
          closing: null,
          openings: [],
          overlaps: [{ label: SPRING_1, description: "Opens on 15 Dec 2026, 9:00 AM, closes 20 Dec 2026, 6:00 PM" }],
        },
      },
    });
    const after = both(time("2026-12-20", "6", "00", "PM"));
    expect(await setTermWindow(adminId, second, after, false, now)).toEqual({ ok: true, value: { saved: true } });
  });
});

describe("registration closes by halfway", () => {
  // Fall 3 runs 1 Nov – 31 Dec 2026, so the last day to register is 1 Dec.
  const LAST_MINUTE = new Date("2026-12-01T20:59:30Z"); // 11:59 PM in Addis Ababa
  const MIDNIGHT = new Date("2026-12-01T21:00:00Z");
  const now = new Date("2026-11-10T09:00:00Z");

  it("Open now works until the end of the halfway day, then is refused with that day", async () => {
    const id = await makeTerm();
    expect(await openTermNow(adminId, id, false, MIDNIGHT)).toEqual({
      ok: false,
      error: "This term can't open any more: the last day to register was 1 Dec 2026, halfway through the term.",
    });
    expect((await term(id)).opensAt).toBeNull();
    expect(await actions(id)).toEqual(["term.create"]);
    expect(await openTermNow(adminId, id, false, LAST_MINUTE)).toEqual({ ok: true, value: { saved: true } });
  });

  it("an open term closes by itself after the halfway day, and can't be opened again", async () => {
    const id = await makeTerm();
    await openTermNow(adminId, id, false, now);
    expect(await openTermNow(adminId, id, false, LAST_MINUTE)).toEqual({ ok: false, error: "This term is already open." });
    expect(await closeTermNow(adminId, id, MIDNIGHT)).toEqual({ ok: false, error: "This term isn't open right now." });
    expect(await openTermNow(adminId, id, false, MIDNIGHT)).toMatchObject({ ok: false, error: expect.stringMatching(/1 Dec 2026/) });
  });

  it("refuses to schedule an opening or a closing time after the halfway day; 11:59 PM on that day is fine", async () => {
    const id = await makeTerm();
    const save = (opens: string, closes = "") => setTermWindow(adminId, id, both(time(opens), time(closes)), true, now);
    expect(await save("2026-12-02")).toEqual({
      ok: false,
      error: "The opening time is too late: the last day to register is 1 Dec 2026, halfway through the term.",
    });
    expect(await save("2026-11-15", "2026-12-02")).toEqual({
      ok: false,
      error: "The closing time is too late: the last day to register is 1 Dec 2026, halfway through the term.",
    });
    expect(await actions(id)).toEqual(["term.create"]);
    expect(await save("2026-11-15", "2026-12-01")).toEqual({ ok: true, value: { saved: true } });
  });

  it("another term's window counts for the overlap warning only until its halfway day", async () => {
    const fall = await makeTerm();
    const spring = await makeTerm(SPRING_1);
    await openTermNow(adminId, fall, false, now);
    const opens = (date: string) => setTermWindow(adminId, spring, both(time(date)), false, now);
    expect(await opens("2026-12-01")).toMatchObject({
      ok: true,
      value: { saved: false, question: { openings: [], overlaps: [{ label: FALL_3, description: "Open until 1 Dec 2026, 11:59 PM" }] } },
    });
    expect(await opens("2026-12-02")).toEqual({ ok: true, value: { saved: true } });
  });
});

describe("changing the dates of a term that has an opening time", () => {
  const now = new Date("2026-11-10T09:00:00Z");
  const DEC_1 = new Date("2026-12-01T20:59:59.999Z");
  const NOV_26 = new Date("2026-11-26T20:59:59.999Z");
  const dates = async (id: string) => {
    const { startsOn, endsOn } = await term(id);
    return [startsOn, endsOn].map((date) => date.toISOString().slice(0, 10));
  };
  const opened = async (overrides: Partial<TermRowInput> = {}) => {
    const id = await makeTerm(FALL_3, overrides);
    const result = await openTermNow(adminId, id, true, now);
    if (!result.ok) throw new Error(result.error);
    return id;
  };

  it("asks with the new closing date and saves nothing; confirmed, it saves with an audit entry", async () => {
    const id = await opened();
    const shorter = row(FALL_3, { endsOn: "2026-12-20" });
    expect(await updateTerm(adminId, id, shorter, false, now)).toEqual({
      ok: true,
      value: { saved: false, question: { closing: { effect: "moves", from: DEC_1, to: NOV_26 }, openings: [], overlaps: [] } },
    });
    expect(await dates(id)).toEqual(["2026-11-01", "2026-12-31"]);
    expect(await actions(id)).toEqual(["term.create", "term.open_now"]);

    expect(await updateTerm(adminId, id, shorter, true, now)).toEqual({ ok: true, value: { saved: true } });
    expect(await dates(id)).toEqual(["2026-11-01", "2026-12-20"]);
    expect(await actions(id)).toEqual(["term.create", "term.open_now", "term.update"]);
  });

  it("doesn't ask when the closing date stays the same, or the term was never opened", async () => {
    const id = await opened();
    const saves = async (termId: string, overrides: Partial<TermRowInput>) =>
      expect(await updateTerm(adminId, termId, row(FALL_3, overrides), false, now)).toEqual({ ok: true, value: { saved: true } });
    await saves(id, { fee: "1800" });
    await saves(id, { endsOn: "2026-12-30" }); // halfway is 1 Dec either way
    await setTermWindow(adminId, id, both(time("2026-11-10", "12", "00", "PM"), time("2026-11-20")), true, now);
    await saves(id, { endsOn: "2026-12-20" }); // the Admin closes it before either halfway day

    const never = await makeTerm(SPRING_1);
    expect(await updateTerm(adminId, never, row(SPRING_1, { endsOn: "2027-02-10" }), false, now)).toEqual({ ok: true, value: { saved: true } });
  });

  it("says when registration would close right away, open again or stay closed", async () => {
    const id = await opened();
    const effect = async (overrides: Partial<TermRowInput>, when: Date) => {
      const result = await updateTerm(adminId, id, row(FALL_3, overrides), false, when);
      return result.ok && !result.value.saved ? result.value.question.closing?.effect : result;
    };
    const later = new Date("2026-12-04T09:00:00Z");
    expect(await effect({ startsOn: "2026-10-20", endsOn: "2026-11-20" }, now)).toBe("closes");
    expect(await effect({ startsOn: "2026-11-20" }, later)).toBe("opens");
    expect(await effect({ startsOn: "2026-11-03" }, later)).toBe("stays_closed");
    expect(await actions(id)).toEqual(["term.create", "term.open_now"]);
  });

  it("refuses dates that end registration before a scheduled opening, confirmed or not", async () => {
    const id = await makeTerm();
    await setTermWindow(adminId, id, both(time("2026-11-28", "9", "00", "AM")), true, now);
    const shorter = row(FALL_3, { endsOn: "2026-12-20" });
    const refused = {
      ok: false,
      error:
        "With these dates, registration closes on 26 Nov 2026, 11:59 PM, before its scheduled opening on 28 Nov 2026, 9:00 AM. Move the opening time first, then change the dates.",
    };
    expect(await updateTerm(adminId, id, shorter, false, now)).toEqual(refused);
    expect(await updateTerm(adminId, id, shorter, true, now)).toEqual(refused);
    expect(await dates(id)).toEqual(["2026-11-01", "2026-12-31"]);

    await setTermWindow(adminId, id, both(time("2026-11-20", "9", "00", "AM")), true, now);
    expect(await updateTerm(adminId, id, shorter, true, now)).toEqual({ ok: true, value: { saved: true } });
  });

  it("keeps a saved closing time that is now after the halfway day; the earlier one counts", async () => {
    const id = await opened();
    await setTermWindow(adminId, id, both(time("2026-11-10", "12", "00", "PM"), time("2026-11-29")), true, now);
    const { closesAt } = await term(id);
    expect(await updateTerm(adminId, id, row(FALL_3, { endsOn: "2026-12-20" }), false, now)).toMatchObject({
      value: { saved: false, question: { closing: { from: closesAt, to: NOV_26 } } },
    });
    await updateTerm(adminId, id, row(FALL_3, { endsOn: "2026-12-20" }), true, now);
    expect((await term(id)).closesAt).toEqual(closesAt);
    expect(await closeTermNow(adminId, id, new Date("2026-11-27T09:00:00Z"))).toEqual({ ok: false, error: "This term isn't open right now." });
  });

  it("names a term that would now be open at the same time", async () => {
    const id = await opened();
    const spring = await makeTerm(SPRING_1);
    await setTermWindow(adminId, spring, both(time("2026-12-02")), true, now);
    const closing = async (overrides: Partial<TermRowInput>) => {
      const result = await updateTerm(adminId, id, row(FALL_3, overrides), false, now);
      return result.ok && !result.value.saved ? result.value.question.overlaps : result;
    };
    expect(await closing({ endsOn: "2026-12-20" })).toEqual([]);
    expect(await closing({ startsOn: "2026-11-05" })).toEqual([
      { label: SPRING_1, description: "Opens on 2 Dec 2026, 12:00 AM, closes 30 Jan 2027, 11:59 PM" },
    ]);
  });

  it("can't open a term again that has no courses left", async () => {
    const id = await opened();
    const later = new Date("2026-12-04T09:00:00Z");
    expect(await updateTerm(adminId, id, row(FALL_3, { courseIds: [] }), true, later)).toEqual({ ok: true, value: { saved: true } });
    expect(await updateTerm(adminId, id, row(FALL_3, { startsOn: "2026-11-20", courseIds: [] }), true, later)).toEqual({
      ok: false,
      error: "A term that's open or scheduled needs at least one course.",
    });
  });

  it("new dates and a new opening time saved at the same moment can't end up in the wrong order", async () => {
    const id = await makeTerm();
    const results = await Promise.all([
      updateTerm(adminId, id, row(FALL_3, { endsOn: "2026-12-20" }), true, now),
      setTermWindow(adminId, id, both(time("2026-11-28")), true, now),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
  });
});
