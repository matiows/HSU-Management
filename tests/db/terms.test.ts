import { beforeEach, describe, expect, it } from "vitest";
import { createCourse, setCourseActive } from "@/lib/courses";
import {
  LABEL_LOCKED,
  closeTermNow,
  createTerm,
  deleteTerm,
  listTerms,
  newTermDefaults,
  openTermNow,
  setTermWindow,
  updateTerm,
  type TermInput,
} from "@/lib/terms";
import { createStaff, db, registerStudent, resetDatabase } from "./helpers";

const FALL_3 = "2026-2027: Fall 3 (11-12/2026)";
const SPRING_1 = "2027-2028: Spring 1 (1-2/2027)";
const time = (date = "", hour = "", minute = "", period = "") => ({ date, hour, minute, period });
const NO_WINDOW = { opens: time(), closes: time() };

let adminId: string;
let courseIds: string[];

const termInput = (overrides: Partial<TermInput> = {}): TermInput => ({
  label: FALL_3,
  startsOn: "",
  endsOn: "",
  fee: "1600",
  courseIds,
  ...overrides,
});

async function makeTerm(overrides: Partial<TermInput> = {}) {
  const result = await createTerm(adminId, termInput(overrides));
  if (!result.ok) throw new Error(result.error);
  return result.value.termId;
}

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
  it("creates a term from the pasted Populi label, with its dates, fee and courses, and records it", async () => {
    const id = await makeTerm({ label: ` ${FALL_3} `, startsOn: "2026-11-02", endsOn: "2026-12-27", fee: "1700" });
    const saved = await term(id);
    expect(saved).toMatchObject({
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
    expect(saved.termCourses).toHaveLength(3);
    expect(await actions(id)).toEqual(["term.create"]);
  });

  it("refuses a duplicate label, a bad label, bad dates and a bad fee", async () => {
    await makeTerm();
    expect(await createTerm(adminId, termInput())).toEqual({ ok: false, error: "A term with this label already exists." });
    expect(await createTerm(adminId, termInput({ label: "Backup" }))).toMatchObject({ ok: false, error: expect.stringMatching(/Populi term label/) });
    expect(await createTerm(adminId, termInput({ label: SPRING_1, startsOn: "2027-02-01", endsOn: "2027-01-01" }))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/can't be before/),
    });
    expect(await createTerm(adminId, termInput({ label: SPRING_1, fee: "0" }))).toMatchObject({ ok: false, error: expect.stringMatching(/above 0/) });
    expect(await db.term.count()).toBe(1);
  });

  it("only lets Admins and Super Admins create terms", async () => {
    const teacher = await createStaff("TEACHER");
    expect(await createTerm(teacher.id, termInput())).toMatchObject({ ok: false, error: expect.stringMatching(/Only Admins/) });
  });

  it("starts a new term with the last added term's fee (1600 when there is none) and every active course", async () => {
    expect((await newTermDefaults()).fee).toBe(1600);
    await makeTerm({ fee: "1800" });
    await makeTerm({ label: SPRING_1, fee: "1900" });
    await setCourseActive(adminId, courseIds[1], false);
    const defaults = await newTermDefaults();
    expect(defaults.fee).toBe(1900);
    expect(defaults.courses.map((c) => c.id)).toEqual([courseIds[0], courseIds[2]]);
  });

  it("lists open terms first, then scheduled, then newest first by start date or by the label", async () => {
    const now = new Date("2026-12-11T07:00:00Z");
    await makeTerm({ label: "2026-2027: Summer 1 (5-6/2027)" });
    await makeTerm({ label: "2026-2027: Fall 1 (9-10/2026)", startsOn: "2026-09-01" });
    await makeTerm({ label: "2026-2027: Spring 1 (1-2/2027)", startsOn: "2027-01-01" });
    await makeTerm({ label: "2025-2026: Summer 3 (7-8/2026)" });
    const scheduled = await makeTerm({ label: "2026-2027: Spring 3 (3-4/2027)" });
    const open = await makeTerm({ label: FALL_3 });
    await setTermWindow(adminId, scheduled, { opens: time("2027-02-15", "9", "00", "AM"), closes: time() }, true, now);
    await openTermNow(adminId, open, true, now);

    expect((await listTerms(now)).map((t) => t.label)).toEqual([
      FALL_3,
      "2026-2027: Spring 3 (3-4/2027)",
      "2026-2027: Summer 1 (5-6/2027)",
      "2026-2027: Spring 1 (1-2/2027)",
      "2026-2027: Fall 1 (9-10/2026)",
      "2025-2026: Summer 3 (7-8/2026)",
    ]);
  });
});

describe("editing and deleting terms", () => {
  it("before anyone registers: everything is editable and the term can be deleted", async () => {
    const id = await makeTerm();
    expect(await updateTerm(adminId, id, termInput({ label: SPRING_1, courseIds: [courseIds[0]] }))).toEqual({ ok: true, value: undefined });
    expect(await term(id)).toMatchObject({ label: SPRING_1, season: "Spring", seasonNumber: 1, termCourses: [expect.anything()] });
    expect(await deleteTerm(adminId, id)).toEqual({ ok: true, value: undefined });
    expect(await db.term.count()).toBe(0);
    expect(await actions(id)).toEqual(["term.create", "term.update", "term.delete"]);
  });

  it("after a registration: label locked, no delete; dates, fee and adding courses still work", async () => {
    const id = await makeTerm({ courseIds: [courseIds[0], courseIds[1]] });
    await registerStudent(id, courseIds[0]);

    expect(await updateTerm(adminId, id, termInput({ label: SPRING_1, courseIds: [courseIds[0], courseIds[1]] }))).toEqual({
      ok: false,
      error: LABEL_LOCKED,
    });
    expect(await deleteTerm(adminId, id)).toEqual({ ok: false, error: "This term can't be deleted: students have registered in it." });
    expect(await updateTerm(adminId, id, termInput({ startsOn: "2026-11-02", endsOn: "2026-12-27", fee: "1750" }))).toMatchObject({ ok: true });
    expect(await term(id)).toMatchObject({ label: FALL_3, fee: 1750, startsOn: new Date("2026-11-02T00:00:00Z"), termCourses: expect.any(Array) });
    expect((await term(id)).termCourses).toHaveLength(3);
  });

  it("a course with registrations can't be unticked; one without can", async () => {
    const id = await makeTerm();
    await registerStudent(id, courseIds[0]);
    expect(await updateTerm(adminId, id, termInput({ courseIds: [courseIds[1], courseIds[2]] }))).toEqual({
      ok: false,
      error: "Bible Study can't be removed: students have registered for it in this term.",
    });
    expect(await updateTerm(adminId, id, termInput({ courseIds: [courseIds[0]] }))).toMatchObject({ ok: true });
    expect((await term(id)).termCourses.map((tc) => tc.courseId)).toEqual([courseIds[0]]);
  });

  it("changing the fee keeps the fee earlier registrations were given", async () => {
    const id = await makeTerm({ fee: "1600" });
    const first = await registerStudent(id, courseIds[0]);
    await updateTerm(adminId, id, termInput({ fee: "2000" }));
    const second = await registerStudent(id, courseIds[0]);
    expect((await db.registration.findUniqueOrThrow({ where: { id: first.id } })).feeAmount).toBe(1600);
    expect(second.feeAmount).toBe(2000);
    const update = await db.auditEntry.findFirstOrThrow({ where: { entityId: id, action: "term.update" } });
    expect(update.before).toMatchObject({ fee: 1600 });
    expect(update.after).toMatchObject({ fee: 2000 });
  });

  it("saving without changes records nothing", async () => {
    const id = await makeTerm();
    expect(await updateTerm(adminId, id, termInput())).toMatchObject({ ok: true });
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
    const id = await makeTerm({ courseIds: [] });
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
    expect(await updateTerm(adminId, id, termInput({ courseIds: [] }))).toEqual({
      ok: false,
      error: "A term that's open or scheduled needs at least one course.",
    });
  });

  it("warns, without saving, when another term is open at the same time; saves when confirmed", async () => {
    const fall = await makeTerm();
    const spring = await makeTerm({ label: SPRING_1 });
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
    const spring = await makeTerm({ label: SPRING_1 });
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
