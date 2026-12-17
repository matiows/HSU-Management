import { beforeEach, describe, expect, it } from "vitest";
import { listStudentChangeHistory, setStudentStatus } from "@/lib/students";
import { createStaff, db, resetDatabase } from "./helpers";

beforeEach(async () => {
  await resetDatabase();
});

describe("listStudentChangeHistory", () => {
  it("lists recent student-scoped audit entries newest first, 20 per page", async () => {
    const teacher = await createStaff("TEACHER");
    const student = await db.student.create({
      data: { firstName: "Hist", lastName: "Ory", status: "PROSPECTIVE", source: "STAFF" },
    });

    await setStudentStatus(teacher.id, student.id, "ACTIVE");
    await setStudentStatus(teacher.id, student.id, "GRADUATED");

    const page = await listStudentChangeHistory(student.id, 1);
    expect(page.entries.length).toBeGreaterThanOrEqual(2);
    expect(page.entries[0]?.action).toBe("student.setStatus");
    expect(page.entries[0]?.summary).toMatch(/Graduated|status/i);
    expect(page.entries[0]?.staffName).toBe(teacher.name);
    expect(page.hasMore).toBe(false);

    // Pad beyond 20 to exercise pagination.
    for (let i = 0; i < 20; i++) {
      await setStudentStatus(teacher.id, student.id, i % 2 === 0 ? "ACTIVE" : "DEFERRED");
    }
    const first = await listStudentChangeHistory(student.id, 1);
    const second = await listStudentChangeHistory(student.id, 2);
    expect(first.entries).toHaveLength(20);
    expect(first.hasMore).toBe(true);
    expect(second.entries.length).toBeGreaterThan(0);
    expect(first.entries[0]?.id).not.toBe(second.entries[0]?.id);
  });
});
