import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { SEED_COURSES } from "../../prisma/seed-data";
import { CODE_LOCKED, createCourse, listCourses, moveCourse, setCourseActive, updateCourse } from "@/lib/courses";
import { createTerm } from "@/lib/terms";
import { createStaff, db, registerStudent, resetDatabase } from "./helpers";

const course = (code: string, nameEn = code) => ({ code, nameAm: `ኮርስ ${code}`, nameEn });

async function codesInOrder() {
  return (await db.course.findMany({ orderBy: { sequence: "asc" } })).map((c) => c.code);
}

async function addCourse(actorId: string, code: string) {
  const result = await createCourse(actorId, course(code));
  if (!result.ok) throw new Error(result.error);
  return result.value.courseId;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("course catalog migration", () => {
  it("adds exactly the three confirmed courses, and is safe on a database that already has them", async () => {
    const folder = readdirSync("prisma/migrations").find((name) => name.endsWith("_terms_courses_settings"))!;
    const sql = readFileSync(`prisma/migrations/${folder}/migration.sql`, "utf8");
    const insert = sql.slice(sql.indexOf('INSERT INTO "Course"'));
    await db.$executeRawUnsafe(insert);
    await db.$executeRawUnsafe(insert);
    const rows = await db.course.findMany({ orderBy: { sequence: "asc" } });
    expect(rows.map(({ code, nameAm, nameEn, sequence, active }) => ({ code, nameAm, nameEn, sequence, active }))).toEqual(
      SEED_COURSES.map((c) => ({ ...c, active: true })),
    );
  });
});

describe("adding and editing courses", () => {
  it("adds a course at the end of the order and records it", async () => {
    const admin = await createStaff("ADMIN");
    await addCourse(admin.id, "HMA-ETHM-501");
    const id = await addCourse(admin.id, "hma-ethm-504");
    expect(await codesInOrder()).toEqual(["HMA-ETHM-501", "HMA-ETHM-504"]);
    const entry = await db.auditEntry.findFirstOrThrow({ where: { entityId: id } });
    expect(entry).toMatchObject({ action: "course.create", staffUserId: admin.id, entityType: "Course" });
  });

  it("only lets Admins and Super Admins change courses", async () => {
    for (const role of ["TEACHER", "ASSISTANT"] as const) {
      const staff = await createStaff(role);
      expect(await createCourse(staff.id, course("X-1"))).toEqual({ ok: false, error: expect.stringMatching(/Only Admins/) });
    }
    const superAdmin = await createStaff("SUPER_ADMIN");
    expect(await createCourse(superAdmin.id, course("X-1"))).toMatchObject({ ok: true });
    const gone = await db.staffUser.update({ where: { id: (await createStaff("ADMIN")).id }, data: { active: false } });
    expect(await createCourse(gone.id, course("X-2"))).toMatchObject({ ok: false });
    expect(await db.course.count()).toBe(1);
  });

  it("refuses a code that already exists", async () => {
    const admin = await createStaff("ADMIN");
    await addCourse(admin.id, "HMA-ETHM-501");
    expect(await createCourse(admin.id, course("HMA-ETHM-501"))).toEqual({ ok: false, error: "A course with this code already exists." });
    const other = await addCourse(admin.id, "HMA-ETHM-502");
    expect(await updateCourse(admin.id, other, course("HMA-ETHM-501"))).toMatchObject({ ok: false });
  });

  it("names stay editable after students register, but the code locks", async () => {
    const admin = await createStaff("ADMIN");
    const id = await addCourse(admin.id, "HMA-ETHM-501");
    expect(await updateCourse(admin.id, id, course("HMA-ETHM-511"))).toEqual({ ok: true, value: undefined });

    const term = await createTerm(admin.id, { label: "2026-2027: Fall 3 (11-12/2026)", startsOn: "", endsOn: "", fee: "1600", courseIds: [id] });
    if (!term.ok) throw new Error(term.error);
    await registerStudent(term.value.termId, id);

    expect((await listCourses())[0].used).toBe(true);
    expect(await updateCourse(admin.id, id, { code: "HMA-ETHM-511", nameAm: "አዲስ ስም", nameEn: "New name" })).toMatchObject({ ok: true });
    expect(await updateCourse(admin.id, id, course("HMA-ETHM-599"))).toEqual({ ok: false, error: CODE_LOCKED });
    expect(await db.course.findUniqueOrThrow({ where: { id } })).toMatchObject({ code: "HMA-ETHM-511", nameEn: "New name" });
    const actions = (await db.auditEntry.findMany({ where: { entityId: id }, orderBy: { createdAt: "asc" } })).map((e) => e.action);
    expect(actions).toEqual(["course.create", "course.update", "course.update"]);
  });
});

describe("course order", () => {
  it("moves a course up or down by swapping with its neighbour", async () => {
    const admin = await createStaff("ADMIN");
    const a = await addCourse(admin.id, "A-1");
    await addCourse(admin.id, "B-2");
    const c = await addCourse(admin.id, "C-3");
    expect(await moveCourse(admin.id, c, "up")).toMatchObject({ ok: true });
    expect(await codesInOrder()).toEqual(["A-1", "C-3", "B-2"]);
    expect(await moveCourse(admin.id, a, "down")).toMatchObject({ ok: true });
    expect(await codesInOrder()).toEqual(["C-3", "A-1", "B-2"]);
    const move = await db.auditEntry.findFirstOrThrow({ where: { entityId: c, action: "course.move" } });
    expect(move.after).toMatchObject({ swappedWith: "B-2" });
  });

  it("does nothing when the course is already first or last", async () => {
    const admin = await createStaff("ADMIN");
    const a = await addCourse(admin.id, "A-1");
    const b = await addCourse(admin.id, "B-2");
    await moveCourse(admin.id, a, "up");
    await moveCourse(admin.id, b, "down");
    expect(await codesInOrder()).toEqual(["A-1", "B-2"]);
    expect(await db.auditEntry.count({ where: { action: "course.move" } })).toBe(0);
  });
});

describe("retiring courses", () => {
  it("retires and brings back a course, recorded each time", async () => {
    const admin = await createStaff("ADMIN");
    const id = await addCourse(admin.id, "A-1");
    await setCourseActive(admin.id, id, false);
    expect((await db.course.findUniqueOrThrow({ where: { id } })).active).toBe(false);
    await setCourseActive(admin.id, id, true);
    expect((await db.course.findUniqueOrThrow({ where: { id } })).active).toBe(true);
    const actions = (await db.auditEntry.findMany({ where: { entityId: id }, orderBy: { createdAt: "asc" } })).map((e) => e.action);
    expect(actions).toEqual(["course.create", "course.retire", "course.restore"]);
  });

  it("a retired course can't be added to a term, but terms that have it keep it", async () => {
    const admin = await createStaff("ADMIN");
    const id = await addCourse(admin.id, "A-1");
    const term = await createTerm(admin.id, { label: "2026-2027: Fall 3 (11-12/2026)", startsOn: "", endsOn: "", fee: "1600", courseIds: [id] });
    if (!term.ok) throw new Error(term.error);
    await setCourseActive(admin.id, id, false);

    expect(await db.termCourse.count({ where: { termId: term.value.termId } })).toBe(1);
    expect(await createTerm(admin.id, { label: "2026-2027: Spring 1 (1-2/2027)", startsOn: "", endsOn: "", fee: "1600", courseIds: [id] })).toEqual({
      ok: false,
      error: "A-1 is retired and can't be added to a term.",
    });
  });
});
