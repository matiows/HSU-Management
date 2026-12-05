import type { StaffUser, Student } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import { auditedChange } from "@/lib/audit";
import { createStaff, db, resetDatabase } from "./helpers";

let staff: StaffUser;
let student: Student;

beforeEach(async () => {
  await resetDatabase();
  staff = await createStaff("TEACHER");
  student = await db.student.create({
    data: { firstName: "Abebe", lastName: "Kebede", source: "STAFF", status: "PROSPECTIVE" },
  });
});

function setStatusToActive(staffUserId: string) {
  return auditedChange(
    { staffUserId, action: "student.status.set", entityType: "Student", entityId: student.id },
    async (tx) => {
      const before = await tx.student.findUniqueOrThrow({ where: { id: student.id } });
      const after = await tx.student.update({ where: { id: student.id }, data: { status: "ACTIVE" } });
      return { before: { status: before.status }, after: { status: after.status }, result: after };
    },
  );
}

describe("audit history", () => {
  it("records who, when, what, which record, before and after", async () => {
    const started = new Date();
    await setStatusToActive(staff.id);

    const entries = await db.auditEntry.findMany();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      staffUserId: staff.id,
      action: "student.status.set",
      entityType: "Student",
      entityId: student.id,
      before: { status: "PROSPECTIVE" },
      after: { status: "ACTIVE" },
    });
    expect(entries[0].createdAt.getTime()).toBeGreaterThanOrEqual(started.getTime() - 1000);
  });

  it("saves nothing when the change itself fails", async () => {
    await expect(
      auditedChange(
        { staffUserId: staff.id, action: "student.status.set", entityType: "Student", entityId: student.id },
        async (tx) => {
          await tx.student.update({ where: { id: student.id }, data: { status: "ACTIVE" } });
          throw new Error("something went wrong after the update");
        },
      ),
    ).rejects.toThrow("something went wrong");

    expect(await db.auditEntry.count()).toBe(0);
    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).status).toBe("PROSPECTIVE");
  });

  it("undoes the change when the audit entry can't be saved", async () => {
    await expect(setStatusToActive("no-such-staff-member")).rejects.toThrow();

    expect(await db.auditEntry.count()).toBe(0);
    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).status).toBe("PROSPECTIVE");
  });

  it("stores a creation with an empty 'before'", async () => {
    await auditedChange(
      { staffUserId: staff.id, action: "student.create", entityType: "Student", entityId: "new" },
      async () => ({ before: null, after: { firstName: "Sara" }, result: null }),
    );
    const entry = await db.auditEntry.findFirstOrThrow();
    expect(entry.before).toBeNull();
    expect(entry.after).toEqual({ firstName: "Sara" });
  });

  describe("entries are add-only", () => {
    beforeEach(async () => {
      await setStatusToActive(staff.id);
    });

    it("can't be edited", async () => {
      const entry = await db.auditEntry.findFirstOrThrow();
      await expect(
        db.auditEntry.update({ where: { id: entry.id }, data: { action: "tampered" } }),
      ).rejects.toThrow(/add-only/);
      await expect(db.auditEntry.updateMany({ data: { action: "tampered" } })).rejects.toThrow(/add-only/);
    });

    it("can't be deleted", async () => {
      const entry = await db.auditEntry.findFirstOrThrow();
      await expect(db.auditEntry.delete({ where: { id: entry.id } })).rejects.toThrow(/add-only/);
      await expect(db.auditEntry.deleteMany()).rejects.toThrow(/add-only/);
      expect(await db.auditEntry.count()).toBe(1);
    });

    it("keeps the staff member who made a change from being deleted", async () => {
      await expect(db.staffUser.delete({ where: { id: staff.id } })).rejects.toThrow();
    });
  });
});
