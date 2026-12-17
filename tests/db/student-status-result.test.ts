import { beforeEach, describe, expect, it } from "vitest";
import { db, createStaff, resetDatabase } from "./helpers";
import { setRegistrationResult, setStudentStatus } from "@/lib/students";

async function course(code: string, nameEn: string) {
  return db.course.create({ data: { code, nameAm: nameEn, nameEn, sequence: 1 } });
}

async function term(label: string, courseId: string) {
  return db.term.create({
    data: {
      label,
      academicYear: label.slice(0, 9),
      season: "Fall",
      seasonNumber: 3,
      fee: 1600,
      termCourses: { create: [{ courseId }] },
    },
    include: { termCourses: true },
  });
}

beforeEach(async () => {
  await resetDatabase();
});

describe("setStudentStatus", () => {
  it("lets Teacher+ change status and writes an audit entry", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await db.student.create({
      data: { firstName: "A", lastName: "Student", status: "PROSPECTIVE", source: "STAFF" },
    });

    const result = await setStudentStatus(teacher.id, student.id, "ACTIVE");
    expect(result.ok).toBe(true);

    const updated = await db.student.findUniqueOrThrow({ where: { id: student.id } });
    expect(updated.status).toBe("ACTIVE");

    const audit = await db.auditEntry.findFirst({
      where: { entityType: "Student", entityId: student.id, action: "student.setStatus" },
    });
    expect(audit).toMatchObject({
      staffUserId: teacher.id,
      before: { status: "PROSPECTIVE" },
      after: { status: "ACTIVE" },
    });
  });

  it("rejects Assistants and invalid status values", async () => {
    const assistant = await createStaff("ASSISTANT");
    const student = await db.student.create({
      data: { firstName: "B", lastName: "Student", status: "ACTIVE", source: "STAFF" },
    });

    const denied = await setStudentStatus(assistant.id, student.id, "GRADUATED");
    expect(denied.ok).toBe(false);
    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).status).toBe("ACTIVE");

    const teacher = await createStaff("TEACHER");
    const bad = await setStudentStatus(teacher.id, student.id, "NOT_A_STATUS" as "ACTIVE");
    expect(bad.ok).toBe(false);
  });
});

describe("setRegistrationResult", () => {
  it("lets Teacher+ set result and writes an audit entry", async () => {
    const teacher = await createStaff("TEACHER");
    const c = await course("HMA-ETHM-501", "Bible Study");
    const t = await term("2026-2027: Fall 3 (result)", c.id);
    const student = await db.student.create({
      data: { firstName: "C", lastName: "Student", status: "ACTIVE", source: "STAFF" },
    });
    const reg = await db.registration.create({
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

    const result = await setRegistrationResult(teacher.id, reg.id, "PASSED");
    expect(result.ok).toBe(true);
    expect((await db.registration.findUniqueOrThrow({ where: { id: reg.id } })).result).toBe("PASSED");

    const audit = await db.auditEntry.findFirst({
      where: { entityType: "Registration", entityId: reg.id, action: "registration.setResult" },
    });
    expect(audit).toMatchObject({
      staffUserId: teacher.id,
      before: { result: "UNSET" },
      after: { result: "PASSED" },
    });
  });

  it("rejects Assistants", async () => {
    const assistant = await createStaff("ASSISTANT");
    const c = await course("HMA-ETHM-502", "Science");
    const t = await term("2026-2027: Fall 3 (deny)", c.id);
    const student = await db.student.create({
      data: { firstName: "D", lastName: "Student", status: "ACTIVE", source: "STAFF" },
    });
    const reg = await db.registration.create({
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

    const denied = await setRegistrationResult(assistant.id, reg.id, "FAILED");
    expect(denied.ok).toBe(false);
    expect((await db.registration.findUniqueOrThrow({ where: { id: reg.id } })).result).toBe("UNSET");
  });
});
