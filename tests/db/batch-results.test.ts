import { beforeEach, describe, expect, it } from "vitest";
import { batchSetRegistrationResults } from "@/lib/students";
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

beforeEach(async () => {
  await resetDatabase();
});

describe("batchSetRegistrationResults", () => {
  it("updates matching registrations and skips students without that course/term", async () => {
    const teacher = await createStaff("TEACHER");
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const science = await course("HMA-ETHM-502", "Science", 2);
    const t = await term("2026-2027: Fall 3 (batch)", [bible.id, science.id]);
    const a = await db.student.create({
      data: { firstName: "A", lastName: "One", status: "ACTIVE", source: "STAFF" },
    });
    const b = await db.student.create({
      data: { firstName: "B", lastName: "Two", status: "ACTIVE", source: "STAFF" },
    });
    const c = await db.student.create({
      data: { firstName: "C", lastName: "Skip", status: "ACTIVE", source: "STAFF" },
    });

    const bibleTc = t.termCourses.find((tc) => tc.courseId === bible.id)!;
    const scienceTc = t.termCourses.find((tc) => tc.courseId === science.id)!;
    await db.registration.create({
      data: {
        studentId: a.id,
        termId: t.id,
        termCourseId: bibleTc.id,
        choice: "STAFF_SELECTED",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });
    await db.registration.create({
      data: {
        studentId: b.id,
        termId: t.id,
        termCourseId: bibleTc.id,
        choice: "STAFF_SELECTED",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });
    await db.registration.create({
      data: {
        studentId: c.id,
        termId: t.id,
        termCourseId: scienceTc.id,
        choice: "STAFF_SELECTED",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });

    const result = await batchSetRegistrationResults(teacher.id, {
      courseId: bible.id,
      termId: t.id,
      studentIds: [a.id, b.id, c.id],
      result: "PASSED",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({ updated: 2, skipped: 1 });

    expect((await db.registration.findFirstOrThrow({ where: { studentId: a.id } })).result).toBe("PASSED");
    expect((await db.registration.findFirstOrThrow({ where: { studentId: b.id } })).result).toBe("PASSED");
    expect((await db.registration.findFirstOrThrow({ where: { studentId: c.id } })).result).toBe("UNSET");

    const audits = await db.auditEntry.count({
      where: { action: "registration.setResult", staffUserId: teacher.id },
    });
    expect(audits).toBe(2);
  });

  it("rejects Assistants and requires course, term and at least one student", async () => {
    const assistant = await createStaff("ASSISTANT");
    const teacher = await createStaff("TEACHER");
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const t = await term("2026-2027: Fall 3 (batch-deny)", [bible.id]);
    const student = await db.student.create({
      data: { firstName: "D", lastName: "Deny", status: "ACTIVE", source: "STAFF" },
    });
    await db.registration.create({
      data: {
        studentId: student.id,
        termId: t.id,
        termCourseId: t.termCourses[0]!.id,
        choice: "STAFF_SELECTED",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });

    const denied = await batchSetRegistrationResults(assistant.id, {
      courseId: bible.id,
      termId: t.id,
      studentIds: [student.id],
      result: "PASSED",
    });
    expect(denied.ok).toBe(false);
    expect((await db.registration.findFirstOrThrow({ where: { studentId: student.id } })).result).toBe("UNSET");

    const empty = await batchSetRegistrationResults(teacher.id, {
      courseId: bible.id,
      termId: t.id,
      studentIds: [],
      result: "PASSED",
    });
    expect(empty.ok).toBe(false);
  });
});
