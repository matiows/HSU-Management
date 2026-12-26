import { beforeEach, describe, expect, it } from "vitest";
import { laterRegistrationIdFromNote } from "@/lib/result-conflict-rules";
import { resolveResultConflict, setRegistrationResult } from "@/lib/students";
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
});
