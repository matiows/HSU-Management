import { beforeEach, describe, expect, it } from "vitest";
import { createStaff, db, resetDatabase, termDates } from "./helpers";
import { laterRegistrationIdFromNote } from "@/lib/result-conflict-rules";
import { saveStudentResults, setRegistrationResult, setStudentStatus } from "@/lib/students";

async function course(code: string, nameEn: string) {
  const sequence = (await db.course.count()) + 1;
  return db.course.create({ data: { code, nameAm: nameEn, nameEn, sequence } });
}

async function term(label: string, courseId: string) {
  return db.term.create({
    data: {
      label,
      academicYear: label.slice(0, 9),
      season: "Fall",
      seasonNumber: 3,
      ...termDates(label),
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

describe("saveStudentResults (Course history → Save results)", () => {
  /** A student with Bible Study, then Science as "next course", then Apologetics as "next course". */
  async function studentWithHistory(tag: string) {
    const student = await db.student.create({
      data: { firstName: tag, lastName: "Student", status: "ACTIVE", source: "STAFF" },
    });
    const rows = [];
    for (const [index, choice] of (["NEW_STUDENT", "NEXT_COURSE", "NEXT_COURSE"] as const).entries()) {
      const c = await course(`HMA-${tag}-${index}`, `${tag} course ${index}`);
      const t = await term(`202${index}-202${index + 1}: Fall 3 (${tag})`, c.id);
      const registration = await db.registration.create({
        data: { studentId: student.id, termId: t.id, termCourseId: t.termCourses[0]!.id, choice, feeAmount: 1600, amountDue: 1600 },
      });
      rows.push(
        await db.registration.update({
          where: { id: registration.id },
          data: { createdAt: new Date(`202${index}-11-01`) },
        }),
      );
    }
    return { student, rows };
  }

  const resultsOf = async (studentId: string) =>
    (await db.registration.findMany({ where: { studentId }, orderBy: { createdAt: "asc" } })).map((row) => row.result);
  const auditRows = () => db.auditEntry.findMany({ where: { action: "registration.setResult" } });

  it("saves every change, with an audit row and a conflict check for each", async () => {
    const teacher = await createStaff("TEACHER");
    const { student, rows } = await studentWithHistory("ALL");

    const saved = await saveStudentResults(teacher.id, student.id, [
      { registrationId: rows[0]!.id, result: "FAILED" },
      { registrationId: rows[1]!.id, result: "FAILED" },
    ]);
    expect(saved).toEqual({ ok: true, value: { saved: 2 } });
    expect(await resultsOf(student.id)).toEqual(["FAILED", "FAILED", "UNSET"]);

    const audit = await auditRows();
    expect(audit.map((entry) => entry.entityId).sort()).toEqual([rows[0]!.id, rows[1]!.id].sort());
    for (const entry of audit) {
      expect(entry).toMatchObject({ staffUserId: teacher.id, before: { result: "UNSET" }, after: { result: "FAILED" } });
    }

    const flags = await db.staffFlag.findMany({ where: { type: "RESULT_CONFLICT", resolved: false } });
    const conflictsOf = (id: string) =>
      flags.filter((flag) => flag.registrationId === id).map((flag) => laterRegistrationIdFromNote(flag.note));
    expect(conflictsOf(rows[0]!.id)).toContain(rows[1]!.id);
    expect(conflictsOf(rows[1]!.id)).toEqual([rows[2]!.id]);

    // Correcting both clears the flags of both.
    await saveStudentResults(teacher.id, student.id, [
      { registrationId: rows[0]!.id, result: "PASSED" },
      { registrationId: rows[1]!.id, result: "PASSED" },
    ]);
    expect(await db.staffFlag.count({ where: { resolved: false } })).toBe(0);
  });

  it("saves nothing when one of the changes is not allowed", async () => {
    const teacher = await createStaff("TEACHER");
    const { student, rows } = await studentWithHistory("ONE");
    const other = await studentWithHistory("TWO");
    const good = { registrationId: rows[0]!.id, result: "FAILED" };

    for (const bad of [
      { registrationId: "missing", result: "PASSED" },
      { registrationId: rows[1]!.id, result: "EXCELLENT" },
      { registrationId: other.rows[0]!.id, result: "PASSED" }, // another student's row
    ]) {
      expect((await saveStudentResults(teacher.id, student.id, [good, bad])).ok).toBe(false);
    }
    expect((await saveStudentResults(teacher.id, student.id, [])).ok).toBe(false);

    expect(await resultsOf(student.id)).toEqual(["UNSET", "UNSET", "UNSET"]);
    expect(await resultsOf(other.student.id)).toEqual(["UNSET", "UNSET", "UNSET"]);
    expect(await auditRows()).toHaveLength(0);
    expect(await db.staffFlag.count()).toBe(0);
  });

  it("undoes the first change when the database fails on a later one", async () => {
    const teacher = await createStaff("TEACHER");
    const { student, rows } = await studentWithHistory("UNDO");
    await db.$executeRawUnsafe(`create function test_fail_passed() returns trigger language plpgsql as
      $$ begin if new.result = 'PASSED' then raise exception 'test failure'; end if; return new; end $$`);
    await db.$executeRawUnsafe(
      `create trigger test_fail_passed before update on "Registration" for each row execute function test_fail_passed()`,
    );
    try {
      await expect(
        saveStudentResults(teacher.id, student.id, [
          { registrationId: rows[0]!.id, result: "FAILED" },
          { registrationId: rows[1]!.id, result: "PASSED" },
        ]),
      ).rejects.toThrow();
    } finally {
      await db.$executeRawUnsafe(`drop function test_fail_passed() cascade`);
    }
    expect(await resultsOf(student.id)).toEqual(["UNSET", "UNSET", "UNSET"]);
    expect(await auditRows()).toHaveLength(0);
    expect(await db.staffFlag.count()).toBe(0);
  });

  it("is refused for Assistants, and allowed for Admins and Super Admins", async () => {
    const { student, rows } = await studentWithHistory("ROLE");
    const change = (result: string) => [{ registrationId: rows[0]!.id, result }];
    const assistant = await createStaff("ASSISTANT");
    expect((await saveStudentResults(assistant.id, student.id, change("PASSED"))).ok).toBe(false);
    expect(await resultsOf(student.id)).toEqual(["UNSET", "UNSET", "UNSET"]);
    expect((await saveStudentResults((await createStaff("ADMIN")).id, student.id, change("PASSED"))).ok).toBe(true);
    expect((await saveStudentResults((await createStaff("SUPER_ADMIN")).id, student.id, change("FAILED"))).ok).toBe(true);
  });
});
