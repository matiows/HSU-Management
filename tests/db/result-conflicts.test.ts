import { beforeEach, describe, expect, it } from "vitest";
import { laterRegistrationIdFromNote } from "@/lib/result-conflict-rules";
import {
  addPastHistory,
  deleteStaffHistory,
  resolveResultConflict,
  saveStudentResults,
  setRegistrationResult,
} from "@/lib/students";
import { createStaff, db, resetDatabase, termDates } from "./helpers";

async function course(code: string, nameEn: string, sequence: number) {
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

describe("result conflict flags", () => {
  it("creates a RESULT_CONFLICT when a Failed result contradicts a later next-course", async () => {
    const teacher = await createStaff("TEACHER");
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const science = await course("HMA-ETHM-502", "Science and Religion", 2);
    const firstTerm = await term("2025-2026: Fall 3 (cf1)", bible.id);
    const secondTerm = await term("2026-2027: Fall 3 (cf1)", science.id);
    const student = await db.student.create({
      data: { firstName: "Conflict", lastName: "Case", status: "ACTIVE", source: "STAFF" },
    });

    const first = await db.registration.create({
      data: {
        studentId: student.id,
        termId: firstTerm.id,
        termCourseId: firstTerm.termCourses[0]!.id,
        choice: "NEW_STUDENT",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });
    await db.registration.update({
      where: { id: first.id },
      data: { createdAt: new Date("2025-11-01"), updatedAt: new Date("2025-11-01") },
    });

    const later = await db.registration.create({
      data: {
        studentId: student.id,
        termId: secondTerm.id,
        termCourseId: secondTerm.termCourses[0]!.id,
        choice: "NEXT_COURSE",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });
    await db.registration.update({
      where: { id: later.id },
      data: { createdAt: new Date("2026-11-01"), updatedAt: new Date("2026-11-01") },
    });

    const result = await setRegistrationResult(teacher.id, first.id, "FAILED");
    expect(result.ok).toBe(true);

    const flags = await db.staffFlag.findMany({ where: { registrationId: first.id, type: "RESULT_CONFLICT" } });
    expect(flags).toHaveLength(1);
    expect(flags[0]?.resolved).toBe(false);
    expect(laterRegistrationIdFromNote(flags[0]?.note)).toBe(later.id);
    expect(flags[0]?.note).toContain("Science and Religion");
    // Later registration is unchanged.
    expect((await db.registration.findUniqueOrThrow({ where: { id: later.id } })).choice).toBe("NEXT_COURSE");
  });

  it("auto-resolves stale flags and avoids duplicate open flags for the same later registration", async () => {
    const teacher = await createStaff("TEACHER");
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const science = await course("HMA-ETHM-502", "Science and Religion", 2);
    const firstTerm = await term("2025-2026: Fall 3 (cf2)", bible.id);
    const secondTerm = await term("2026-2027: Fall 3 (cf2)", science.id);
    const student = await db.student.create({
      data: { firstName: "Auto", lastName: "Resolve", status: "ACTIVE", source: "STAFF" },
    });

    const first = await db.registration.create({
      data: {
        studentId: student.id,
        termId: firstTerm.id,
        termCourseId: firstTerm.termCourses[0]!.id,
        choice: "NEW_STUDENT",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });
    await db.registration.update({
      where: { id: first.id },
      data: { createdAt: new Date("2025-11-01"), updatedAt: new Date("2025-11-01") },
    });
    const later = await db.registration.create({
      data: {
        studentId: student.id,
        termId: secondTerm.id,
        termCourseId: secondTerm.termCourses[0]!.id,
        choice: "NEXT_COURSE",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });
    await db.registration.update({
      where: { id: later.id },
      data: { createdAt: new Date("2026-11-01"), updatedAt: new Date("2026-11-01") },
    });

    await setRegistrationResult(teacher.id, first.id, "FAILED");
    await setRegistrationResult(teacher.id, first.id, "FAILED");
    expect(await db.staffFlag.count({ where: { registrationId: first.id, resolved: false } })).toBe(1);

    await setRegistrationResult(teacher.id, first.id, "PASSED");
    const open = await db.staffFlag.findMany({ where: { registrationId: first.id, resolved: false } });
    expect(open).toHaveLength(0);
    const closed = await db.staffFlag.findMany({ where: { registrationId: first.id, resolved: true } });
    expect(closed.length).toBeGreaterThanOrEqual(1);
  });

  it("lets Teacher+ resolve a flag with an optional note; Assistant cannot", async () => {
    const teacher = await createStaff("TEACHER");
    const assistant = await createStaff("ASSISTANT");
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const science = await course("HMA-ETHM-502", "Science and Religion", 2);
    const firstTerm = await term("2025-2026: Fall 3 (cf3)", bible.id);
    const secondTerm = await term("2026-2027: Fall 3 (cf3)", science.id);
    const student = await db.student.create({
      data: { firstName: "Resolve", lastName: "Me", status: "ACTIVE", source: "STAFF" },
    });
    const first = await db.registration.create({
      data: {
        studentId: student.id,
        termId: firstTerm.id,
        termCourseId: firstTerm.termCourses[0]!.id,
        choice: "NEW_STUDENT",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });
    await db.registration.update({
      where: { id: first.id },
      data: { createdAt: new Date("2025-11-01"), updatedAt: new Date("2025-11-01") },
    });
    await db.registration.create({
      data: {
        studentId: student.id,
        termId: secondTerm.id,
        termCourseId: secondTerm.termCourses[0]!.id,
        choice: "NEXT_COURSE",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
        createdAt: new Date("2026-11-01"),
        updatedAt: new Date("2026-11-01"),
      },
    });
    // createdAt in create may be ignored by Prisma @default - update after
    const later = await db.registration.findFirstOrThrow({
      where: { studentId: student.id, termId: secondTerm.id },
    });
    await db.registration.update({
      where: { id: later.id },
      data: { createdAt: new Date("2026-11-01"), updatedAt: new Date("2026-11-01") },
    });

    await setRegistrationResult(teacher.id, first.id, "FAILED");
    const flag = await db.staffFlag.findFirstOrThrow({ where: { registrationId: first.id, resolved: false } });

    const denied = await resolveResultConflict(assistant.id, flag.id, "nope");
    expect(denied.ok).toBe(false);

    const resolved = await resolveResultConflict(teacher.id, flag.id, "Checked with the student");
    expect(resolved.ok).toBe(true);
    const updated = await db.staffFlag.findUniqueOrThrow({ where: { id: flag.id } });
    expect(updated.resolved).toBe(true);
    expect(updated.resolvedById).toBe(teacher.id);
    expect(updated.resolvedAt).toBeTruthy();
    expect(updated.note).toContain("Checked with the student");

    const audit = await db.auditEntry.findFirst({
      where: { entityType: "StaffFlag", entityId: flag.id, action: "staffFlag.resolve" },
    });
    expect(audit?.staffUserId).toBe(teacher.id);
  });

  /** Two courses in two terms; the row for the later term is added first. */
  async function addedInTheWrongOrder(tag: string) {
    const teacher = await createStaff("TEACHER");
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const science = await course("HMA-ETHM-502", "Science and Religion", 2);
    const firstTerm = await term(`2024-2025: Fall 3 (${tag})`, bible.id);
    const secondTerm = await term(`2025-2026: Fall 3 (${tag})`, science.id);
    const student = await db.student.create({
      data: { firstName: "Wrong", lastName: "Order", status: "ACTIVE", source: "STAFF" },
    });
    const register = (row: Awaited<ReturnType<typeof term>>, choice: "NEXT_COURSE" | "RETAKE" | "STAFF_SELECTED", at: string) =>
      db.registration.create({
        data: {
          studentId: student.id,
          termId: row.id,
          termCourseId: row.termCourses[0]!.id,
          choice,
          feeAmount: 1600,
          amountDue: 1600,
          createdAt: new Date(at),
          updatedAt: new Date(at),
        },
      });
    return { teacher, bible, science, firstTerm, secondTerm, student, register };
  }
  const openFlags = (registrationId: string) =>
    db.staffFlag.findMany({ where: { registrationId, type: "RESULT_CONFLICT", resolved: false } });

  it("later means a later term: history added in the wrong order still raises the warning", async () => {
    const { teacher, firstTerm, secondTerm, register } = await addedInTheWrongOrder("wo1");
    const second = await register(secondTerm, "NEXT_COURSE", "2026-01-01");
    const first = await register(firstTerm, "STAFF_SELECTED", "2026-02-01");

    expect((await setRegistrationResult(teacher.id, first.id, "FAILED")).ok).toBe(true);
    const flags = await openFlags(first.id);
    expect(flags).toHaveLength(1);
    expect(laterRegistrationIdFromNote(flags[0]?.note)).toBe(second.id);
    expect(flags[0]?.note).toContain("Science and Religion · 2025-2026: Fall 3 (wo1)");
  });

  it("a row for an earlier term, added later, never conflicts with a later term's result", async () => {
    const { teacher, firstTerm, secondTerm, register } = await addedInTheWrongOrder("wo2");
    const second = await register(secondTerm, "NEXT_COURSE", "2026-01-01");
    await register(firstTerm, "RETAKE", "2026-02-01");

    expect((await setRegistrationResult(teacher.id, second.id, "PASSED")).ok).toBe(true);
    expect(await openFlags(second.id)).toEqual([]);
  });

  it("saving several results together compares terms too", async () => {
    const { teacher, student, firstTerm, secondTerm, register } = await addedInTheWrongOrder("wo3");
    const second = await register(secondTerm, "NEXT_COURSE", "2026-01-01");
    const first = await register(firstTerm, "STAFF_SELECTED", "2026-02-01");
    const saved = await saveStudentResults(teacher.id, student.id, [
      { registrationId: second.id, result: "PASSED" },
      { registrationId: first.id, result: "FAILED" },
    ]);
    expect(saved).toEqual({ ok: true, value: { saved: 2 } });
    expect(await openFlags(first.id)).toHaveLength(1);
    expect(await openFlags(second.id)).toEqual([]);
  });

  it("Add past course history checks the result it saves against later terms", async () => {
    const { teacher, student, bible, firstTerm, secondTerm, register } = await addedInTheWrongOrder("wo4");
    const second = await register(secondTerm, "NEXT_COURSE", "2026-01-01");

    const failed = await addPastHistory(teacher.id, student.id, { termId: firstTerm.id, courseId: bible.id, result: "FAILED" });
    if (!failed.ok) throw new Error(failed.error);
    const flags = await openFlags(failed.value.registrationId);
    expect(flags.map((flag) => laterRegistrationIdFromNote(flag.note))).toEqual([second.id]);

    // A result that fits the later course raises nothing.
    await deleteStaffHistory(teacher.id, failed.value.registrationId);
    const passed = await addPastHistory(teacher.id, student.id, { termId: firstTerm.id, courseId: bible.id, result: "PASSED" });
    if (!passed.ok) throw new Error(passed.error);
    expect(await db.staffFlag.count()).toBe(0);
  });
});
