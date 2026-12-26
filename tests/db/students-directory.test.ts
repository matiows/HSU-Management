import { beforeEach, describe, expect, it } from "vitest";
import { directoryFilterOptions, listDirectory, pastHistoryOptions } from "@/lib/students";
import { createStaff, db, resetDatabase, termDates } from "./helpers";

async function course(code: string, nameEn: string, sequence: number) {
  return db.course.create({ data: { code, nameAm: nameEn, nameEn, sequence } });
}

async function term(label: string, courseIds: string[]) {
  return db.term.create({
    data: {
      label,
      academicYear: label.slice(0, 9),
      season: "Fall",
      seasonNumber: 3,
      ...termDates(label),
      fee: 1600,
      termCourses: { create: courseIds.map((courseId) => ({ courseId })) },
    },
    include: { termCourses: true },
  });
}

async function student(data: {
  firstName: string;
  middleName?: string;
  lastName: string;
  title?: string;
  phone?: string;
  secondaryPhone?: string;
  email?: string;
  secondaryEmail?: string;
  status?: "ACTIVE" | "GRADUATED" | "PROSPECTIVE";
  updatedAt?: Date;
}) {
  const row = await db.student.create({
    data: {
      firstName: data.firstName,
      middleName: data.middleName,
      lastName: data.lastName,
      title: data.title,
      phone: data.phone,
      secondaryPhone: data.secondaryPhone,
      email: data.email,
      secondaryEmail: data.secondaryEmail,
      status: data.status ?? "ACTIVE",
      source: "STAFF",
    },
  });
  if (data.updatedAt) {
    await db.student.update({ where: { id: row.id }, data: { updatedAt: data.updatedAt } });
  }
  return db.student.findUniqueOrThrow({ where: { id: row.id } });
}

async function register(
  studentId: string,
  termRow: { id: string; termCourses: { id: string; courseId: string }[] },
  courseId: string,
  result: "UNSET" | "PASSED" | "FAILED" = "UNSET",
  dates?: { createdAt?: Date; updatedAt?: Date },
) {
  const termCourse = termRow.termCourses.find((tc) => tc.courseId === courseId)!;
  const row = await db.registration.create({
    data: {
      studentId,
      termId: termRow.id,
      termCourseId: termCourse.id,
      choice: "STAFF_SELECTED",
      result,
      feeAmount: 1600,
      amountDue: 1600,
    },
  });
  if (dates?.createdAt || dates?.updatedAt) {
    await db.registration.update({
      where: { id: row.id },
      data: {
        ...(dates.createdAt ? { createdAt: dates.createdAt } : {}),
        ...(dates.updatedAt ? { updatedAt: dates.updatedAt } : {}),
      },
    });
  }
  return row;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("listDirectory", () => {
  it("lists everyone when opened, 50 per page, newest activity first", async () => {
    await createStaff("ASSISTANT");
    const older = await student({
      firstName: "Older",
      lastName: "One",
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    });
    const newerProfile = await student({
      firstName: "Newer",
      lastName: "Profile",
      updatedAt: new Date("2026-06-01T00:00:00Z"),
    });
    const withReg = await student({
      firstName: "With",
      lastName: "Reg",
      updatedAt: new Date("2026-02-01T00:00:00Z"),
    });
    const c = await course("HMA-ETHM-501", "Bible Study", 1);
    const t = await term("2026-2027: Fall 3 (dir-sort)", [c.id]);
    await register(withReg.id, t, c.id, "PASSED", {
      createdAt: new Date("2026-03-01T00:00:00Z"),
      updatedAt: new Date("2026-07-01T00:00:00Z"),
    });

    const page = await listDirectory({ page: 1 });
    expect(page.total).toBe(3);
    expect(page.pageSize).toBe(50);
    expect(page.rows.map((r) => r.id)).toEqual([withReg.id, newerProfile.id, older.id]);
  });

  it("searches name, emails and phones (phones by digits only)", async () => {
    await student({
      title: "Dn.",
      firstName: "Mulu",
      middleName: "Kassa",
      lastName: "Ayele",
      phone: "+251 911-234-567",
      secondaryPhone: "09-88-11-22",
      email: "mulu@example.com",
      secondaryEmail: "mulu.work@test.local",
    });
    await student({ firstName: "Other", lastName: "Person", phone: "0911000000", email: "other@example.com" });

    expect((await listDirectory({ q: "kassa" })).rows).toHaveLength(1);
    expect((await listDirectory({ q: "911-234" })).rows[0]?.name).toBe("Dn. Mulu Kassa Ayele");
    expect((await listDirectory({ q: "098811" })).rows).toHaveLength(1);
    expect((await listDirectory({ q: "work@test" })).rows).toHaveLength(1);
    expect((await listDirectory({ q: "nobody" })).rows).toHaveLength(0);
  });

  it("filters by status on the student and course/term/result on any registration (AND)", async () => {
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const science = await course("HMA-ETHM-502", "Science and Religion", 2);
    const fall = await term("2026-2027: Fall 3 (dir-filter)", [bible.id, science.id]);
    const spring = await term("2026-2027: Spring 1 (dir-filter)", [bible.id]);

    const activePassed = await student({ firstName: "Active", lastName: "Passed", status: "ACTIVE" });
    const activeUnset = await student({ firstName: "Active", lastName: "Unset", status: "ACTIVE" });
    const graduated = await student({ firstName: "Grad", lastName: "uated", status: "GRADUATED" });

    await register(activePassed.id, fall, bible.id, "PASSED");
    await register(activeUnset.id, fall, science.id, "UNSET");
    await register(graduated.id, spring, bible.id, "PASSED");

    expect((await listDirectory({ status: "ACTIVE" })).rows.map((r) => r.name).sort()).toEqual([
      "Active Passed",
      "Active Unset",
    ]);
    expect((await listDirectory({ courseId: bible.id })).rows.map((r) => r.name).sort()).toEqual([
      "Active Passed",
      "Grad uated",
    ]);
    expect((await listDirectory({ courseId: bible.id, termId: fall.id, result: "PASSED" })).rows).toHaveLength(1);
    expect((await listDirectory({ courseId: bible.id, termId: fall.id, result: "PASSED" })).rows[0]?.id).toBe(
      activePassed.id,
    );
    expect((await listDirectory({ result: "UNSET" })).rows).toHaveLength(1);
  });

  it("fills row fields, including the empty latest-course state", async () => {
    const bare = await student({ firstName: "Bare", lastName: "Student", phone: "0911222333", email: "bare@test.local" });
    const withCourse = await student({ firstName: "Has", lastName: "Course" });
    const c = await course("HMA-ETHM-503", "Apologetics", 1);
    const t = await term("2025-2026: Fall 3 (dir-row)", [c.id]);
    await register(withCourse.id, t, c.id, "FAILED");

    const page = await listDirectory({});
    const bareRow = page.rows.find((r) => r.id === bare.id)!;
    const courseRow = page.rows.find((r) => r.id === withCourse.id)!;

    expect(bareRow).toMatchObject({
      name: "Bare Student",
      phone: "0911222333",
      email: "bare@test.local",
      status: "ACTIVE",
      statusLabel: "Active",
      latestCourseLabel: "No course yet",
    });
    expect(courseRow.latestCourseLabel).toBe("Apologetics · 2025-2026: Fall 3 (dir-row) · Failed");
  });

  it("splits the latest course into the course and its term · result", async () => {
    await student({ firstName: "Bare", lastName: "Student" });
    const withCourse = await student({ firstName: "Has", lastName: "Course" });
    const c = await course("HMA-ETHM-503", "Apologetics", 1);
    const t = await term("2025-2026: Fall 3 (dir-split)", [c.id]);
    await register(withCourse.id, t, c.id, "FAILED");

    const rows = (await listDirectory({})).rows;
    expect(rows.find((r) => r.id === withCourse.id)?.latestCourse).toEqual({
      course: "Apologetics",
      termResult: "2025-2026: Fall 3 (dir-split) · Failed",
    });
    expect(rows.find((r) => r.id !== withCourse.id)?.latestCourse).toBeNull();
  });

  it("the latest course is the one in the newest term, whatever was added or edited last", async () => {
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const science = await course("HMA-ETHM-502", "Science and Religion", 2);
    const older = await term("2025-2026: Fall 3 (dir-latest)", [bible.id]);
    const newer = await term("2026-2027: Fall 1 (dir-latest)", [science.id]);
    const upcoming = await term("2090-2091: Fall 1 (dir-latest)", [bible.id]);

    const [a, b, c] = [
      await student({ firstName: "Added", lastName: "Late", updatedAt: new Date("2026-01-01T00:00:00Z") }),
      await student({ firstName: "Edited", lastName: "Late", updatedAt: new Date("2026-01-01T00:00:00Z") }),
      await student({ firstName: "Next", lastName: "Term", updatedAt: new Date("2026-01-01T00:00:00Z") }),
    ];
    const on = (createdAt: string, updatedAt = createdAt) => ({ createdAt: new Date(createdAt), updatedAt: new Date(updatedAt) });
    // The older term's row was added after the newer one's.
    await register(a.id, newer, science.id, "UNSET", on("2026-10-01"));
    await register(a.id, older, bible.id, "PASSED", on("2026-10-05"));
    // The older term's result was edited last.
    await register(b.id, older, bible.id, "PASSED", on("2025-11-01", "2026-10-09"));
    await register(b.id, newer, science.id, "UNSET", on("2026-10-02"));
    // A registration for a term that hasn't started counts as the latest.
    await register(c.id, upcoming, bible.id, "UNSET", on("2026-10-03"));
    await register(c.id, older, bible.id, "FAILED", on("2026-10-04"));

    const rows = (await listDirectory({})).rows;
    const latest = Object.fromEntries(rows.map((row) => [row.id, row.latestCourse?.termResult]));
    expect(latest).toEqual({
      [a.id]: "2026-2027: Fall 1 (dir-latest) · Not set",
      [b.id]: "2026-2027: Fall 1 (dir-latest) · Not set",
      [c.id]: "2090-2091: Fall 1 (dir-latest) · Not set",
    });
    // The students themselves stay in order of last activity: 9, 5 and 4 Oct.
    expect(rows.map((row) => row.id)).toEqual([b.id, a.id, c.id]);
  });

  it("gives each row's result in the filtered course and term, not the latest one", async () => {
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const science = await course("HMA-ETHM-502", "Science and Religion", 2);
    const fall = await term("2026-2027: Fall 3 (dir-result)", [bible.id, science.id]);
    const spring = await term("2026-2027: Spring 1 (dir-result)", [bible.id, science.id]);

    const passed = await student({ firstName: "Passed", lastName: "Fall" });
    const failed = await student({ firstName: "Failed", lastName: "Fall" });
    const unset = await student({ firstName: "Unset", lastName: "Fall" });
    await register(passed.id, fall, bible.id, "PASSED", { updatedAt: new Date("2026-01-01T00:00:00Z") });
    await register(passed.id, spring, science.id, "FAILED");
    await register(failed.id, fall, bible.id, "FAILED");
    await register(unset.id, fall, bible.id, "UNSET");

    const both = (await listDirectory({ courseId: bible.id, termId: fall.id })).rows;
    expect(Object.fromEntries(both.map((r) => [r.id, r.filteredResult]))).toEqual({
      [passed.id]: "PASSED",
      [failed.id]: "FAILED",
      [unset.id]: "UNSET",
    });
    expect(both.find((r) => r.id === passed.id)?.latestCourse?.course).toBe("Science and Religion");

    for (const filters of [{}, { courseId: bible.id }, { termId: fall.id }]) {
      const rows = (await listDirectory(filters)).rows;
      expect(rows).toHaveLength(3);
      expect(rows.every((r) => r.filteredResult === null)).toBe(true);
    }
  });

  it("paginates at 50 per page", async () => {
    for (let i = 0; i < 51; i++) {
      await student({
        firstName: `P${String(i).padStart(2, "0")}`,
        lastName: "Page",
        updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
      });
    }
    const first = await listDirectory({ page: 1 });
    const second = await listDirectory({ page: 2 });
    expect(first.total).toBe(51);
    expect(first.pageCount).toBe(2);
    expect(first.rows).toHaveLength(50);
    expect(second.rows).toHaveLength(1);
    expect(second.rows[0]?.name).toBe("P00 Page");
    expect(first.rows[0]?.name).toBe("P50 Page");
  });
});

describe("terms offered to staff", () => {
  const NOW = new Date("2026-12-26T09:00:00Z");
  const OPENED = new Date("2026-12-01T00:00:00Z");
  const labels = {
    pastOlder: "2025-2026: Summer 3 (offer)",
    pastNewer: "2026-2027: Fall 1 (offer)",
    current: "2026-2027: Fall 3 (offer)",
    openUpcoming: "2026-2027: Spring 1 (offer)",
    upcomingSooner: "2026-2027: Spring 3 (offer)",
    upcomingLater: "2026-2027: Summer 1 (offer)",
  };

  beforeEach(async () => {
    const { pastOlder, upcomingLater, openUpcoming, current, upcomingSooner, pastNewer } = labels;
    for (const label of [pastOlder, upcomingLater, openUpcoming, current, upcomingSooner, pastNewer]) await term(label, []);
    await db.term.update({ where: { label: openUpcoming }, data: { opensAt: OPENED } });
  });

  it("the Term filter lists open, current, past (newest first), then upcoming (soonest first)", async () => {
    expect((await directoryFilterOptions(NOW)).terms.map((t) => t.label)).toEqual([
      labels.openUpcoming,
      labels.current,
      labels.pastNewer,
      labels.pastOlder,
      labels.upcomingSooner,
      labels.upcomingLater,
    ]);
  });

  it("Add past course history offers only terms that have started: current, then past (newest first)", async () => {
    expect((await pastHistoryOptions(NOW)).terms.map((t) => t.label)).toEqual([
      labels.current,
      labels.pastNewer,
      labels.pastOlder,
    ]);
    // Spring 1 starts on 1 Jan 2027, from midnight in Addis Ababa (21:00 UTC the day before).
    const offered = async (now: string) => (await pastHistoryOptions(new Date(now))).terms.map((t) => t.label)[0];
    expect(await offered("2026-12-31T20:59:59Z")).toBe(labels.current);
    expect(await offered("2026-12-31T21:00:00Z")).toBe(labels.openUpcoming);
  });
});
