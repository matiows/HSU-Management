import type { StaffRole } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createFirstSuperAdmin,
  createStaffAccount,
  recordOwnPasswordChange,
  resetStaffPassword,
  setStaffActive,
  updateStaffAccount,
} from "@/lib/staff-accounts";
import { clearFailures, lockedFor, recordFailure } from "@/lib/sign-in-limit";
import { createAdminClient, createStatelessClient } from "@/lib/supabase";
import { db, resetAuthUsers, resetDatabase } from "./helpers";

async function canSignIn(email: string, password: string) {
  const client = createStatelessClient();
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (!error) await client.auth.signOut({ scope: "local" });
  return !error;
}

async function makeSuperAdmin(name = "Owner Super", email = "owner@test.local") {
  const result = await createFirstSuperAdmin({ name, email });
  if (!result.ok) throw new Error(result.error);
  return db.staffUser.findUniqueOrThrow({ where: { id: result.value.staffId } });
}

async function make(actorId: string, role: StaffRole, email: string) {
  const result = await createStaffAccount(actorId, { name: `Test ${role}`, email, role });
  if (!result.ok) throw new Error(result.error);
  return { ...result.value, staff: await db.staffUser.findUniqueOrThrow({ where: { id: result.value.staffId } }) };
}

function auditFor(entityId: string) {
  return db.auditEntry.findMany({ where: { entityId }, orderBy: { createdAt: "asc" } });
}

beforeEach(async () => {
  await resetDatabase();
  await resetAuthUsers();
});

describe("first Super Admin command", () => {
  it("creates a Super Admin with a temporary password that works for sign-in", async () => {
    const result = await createFirstSuperAdmin({ name: " Owner  Name ", email: " Owner@Test.Local " });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const staff = await db.staffUser.findUniqueOrThrow({ where: { id: result.value.staffId } });
    expect(staff).toMatchObject({
      name: "Owner Name",
      email: "owner@test.local",
      role: "SUPER_ADMIN",
      active: true,
      mustChangePassword: true,
    });
    expect(staff.authUserId).toBeTruthy();
    expect(await canSignIn("owner@test.local", result.value.temporaryPassword)).toBe(true);

    const [entry] = await auditFor(staff.id);
    expect(entry).toMatchObject({ action: "staff.create_first_super_admin", staffUserId: staff.id });
    expect(JSON.stringify(entry)).not.toContain(result.value.temporaryPassword);
  });

  it("refuses to run when a Super Admin already exists", async () => {
    await makeSuperAdmin();
    const again = await createFirstSuperAdmin({ name: "Second", email: "second@test.local" });
    expect(again).toEqual({ ok: false, error: expect.stringMatching(/already exists/) });
    expect(await db.staffUser.count()).toBe(1);
  });
});

describe("creating staff accounts", () => {
  it("creates the account, a sign-in with a temporary password, and an audit entry", async () => {
    const owner = await makeSuperAdmin();
    const result = await createStaffAccount(owner.id, {
      name: "Abebe Kebede",
      email: "Abebe@Test.Local",
      role: "TEACHER",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const staff = await db.staffUser.findUniqueOrThrow({ where: { id: result.value.staffId } });
    expect(staff).toMatchObject({ email: "abebe@test.local", role: "TEACHER", mustChangePassword: true });
    expect(await canSignIn("abebe@test.local", result.value.temporaryPassword)).toBe(true);

    const [entry] = await auditFor(staff.id);
    expect(entry).toMatchObject({ action: "staff.create", staffUserId: owner.id, entityType: "StaffUser" });
    expect(entry.before).toBeNull();
    expect(entry.after).toMatchObject({ name: "Abebe Kebede", role: "TEACHER" });
    expect(JSON.stringify(entry)).not.toContain(result.value.temporaryPassword);
  });

  it("refuses a duplicate email, whatever the capitals", async () => {
    const owner = await makeSuperAdmin();
    await make(owner.id, "TEACHER", "dup@test.local");
    const again = await createStaffAccount(owner.id, { name: "Other", email: "DUP@test.local", role: "ADMIN" });
    expect(again).toEqual({ ok: false, error: "A staff account with this email already exists." });
    expect(await db.staffUser.count()).toBe(2);
  });

  it.each([
    [{ name: "", email: "a@test.local", role: "TEACHER" }, /name/],
    [{ name: "A", email: "not-an-email", role: "TEACHER" }, /valid email/],
    [{ name: "A", email: "a@test.local", role: "OWNER" }, /role/],
  ])("rejects bad input %#", async (input, message) => {
    const owner = await makeSuperAdmin();
    const result = await createStaffAccount(owner.id, input);
    expect(result).toEqual({ ok: false, error: expect.stringMatching(message) });
  });

  it("refuses anyone who isn't a Super Admin", async () => {
    const owner = await makeSuperAdmin();
    const { staff: admin } = await make(owner.id, "ADMIN", "admin@test.local");
    const result = await createStaffAccount(admin.id, { name: "X", email: "x@test.local", role: "TEACHER" });
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/Only a Super Admin/) });
  });
});

describe("editing staff accounts", () => {
  it("changes name, email and role, moves the sign-in to the new email, and records before/after", async () => {
    const owner = await makeSuperAdmin();
    const { staff, temporaryPassword } = await make(owner.id, "TEACHER", "old@test.local");

    const result = await updateStaffAccount(owner.id, staff.id, {
      name: "New Name",
      email: "new@test.local",
      role: "ASSISTANT",
    });
    expect(result.ok).toBe(true);

    expect(await db.staffUser.findUniqueOrThrow({ where: { id: staff.id } })).toMatchObject({
      name: "New Name",
      email: "new@test.local",
      role: "ASSISTANT",
    });
    expect(await canSignIn("new@test.local", temporaryPassword)).toBe(true);
    expect(await canSignIn("old@test.local", temporaryPassword)).toBe(false);

    const entries = await auditFor(staff.id);
    expect(entries.at(-1)).toMatchObject({
      action: "staff.update",
      before: expect.objectContaining({ email: "old@test.local", role: "TEACHER" }),
      after: expect.objectContaining({ email: "new@test.local", role: "ASSISTANT" }),
    });
  });

  it("refuses an email another staff member uses", async () => {
    const owner = await makeSuperAdmin();
    const { staff } = await make(owner.id, "TEACHER", "one@test.local");
    const result = await updateStaffAccount(owner.id, staff.id, {
      name: staff.name,
      email: "owner@test.local",
      role: staff.role,
    });
    expect(result).toEqual({ ok: false, error: "A staff account with this email already exists." });
  });

  it("doesn't let a Super Admin change their own role", async () => {
    const owner = await makeSuperAdmin();
    await make(owner.id, "SUPER_ADMIN", "second@test.local");
    const result = await updateStaffAccount(owner.id, owner.id, {
      name: owner.name,
      email: owner.email,
      role: "ADMIN",
    });
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/own role/) });
  });

  it("never demotes the last active Super Admin", async () => {
    const owner = await makeSuperAdmin();
    const { staff: second } = await make(owner.id, "SUPER_ADMIN", "second@test.local");
    await setStaffActive(second.id, owner.id, false);

    const result = await updateStaffAccount(second.id, second.id, {
      name: second.name,
      email: second.email,
      role: "ADMIN",
    });
    expect(result.ok).toBe(false);
    expect((await db.staffUser.findUniqueOrThrow({ where: { id: second.id } })).role).toBe("SUPER_ADMIN");
  });

  it("writes nothing when nothing changed", async () => {
    const owner = await makeSuperAdmin();
    const { staff } = await make(owner.id, "TEACHER", "same@test.local");
    const before = await db.auditEntry.count();
    await updateStaffAccount(owner.id, staff.id, { name: staff.name, email: staff.email, role: staff.role });
    expect(await db.auditEntry.count()).toBe(before);
  });
});

describe("deactivating and reactivating", () => {
  it("switches the account off and on, recording both", async () => {
    const owner = await makeSuperAdmin();
    const { staff } = await make(owner.id, "ASSISTANT", "asst@test.local");

    expect((await setStaffActive(owner.id, staff.id, false)).ok).toBe(true);
    expect((await db.staffUser.findUniqueOrThrow({ where: { id: staff.id } })).active).toBe(false);
    expect((await setStaffActive(owner.id, staff.id, true)).ok).toBe(true);
    expect((await db.staffUser.findUniqueOrThrow({ where: { id: staff.id } })).active).toBe(true);

    const actions = (await auditFor(staff.id)).map((entry) => entry.action);
    expect(actions).toEqual(["staff.create", "staff.deactivate", "staff.reactivate"]);
  });

  it("doesn't let a Super Admin deactivate themselves", async () => {
    const owner = await makeSuperAdmin();
    await make(owner.id, "SUPER_ADMIN", "second@test.local");
    const result = await setStaffActive(owner.id, owner.id, false);
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/deactivate yourself/) });
  });

  it("never deactivates the last active Super Admin", async () => {
    const owner = await makeSuperAdmin();
    const { staff: second } = await make(owner.id, "SUPER_ADMIN", "second@test.local");
    expect((await setStaffActive(owner.id, second.id, false)).ok).toBe(true);
    const result = await setStaffActive(second.id, owner.id, false);
    expect(result.ok).toBe(false);
  });

  it("a deactivated Super Admin can no longer change accounts", async () => {
    const owner = await makeSuperAdmin();
    const { staff: second } = await make(owner.id, "SUPER_ADMIN", "second@test.local");
    await setStaffActive(owner.id, second.id, false);
    const result = await createStaffAccount(second.id, { name: "X", email: "x@test.local", role: "TEACHER" });
    expect(result.ok).toBe(false);
  });
});

describe("password reset", () => {
  it("replaces the password with a new temporary one and forces a change at next sign-in", async () => {
    const owner = await makeSuperAdmin();
    const { staff, temporaryPassword: first } = await make(owner.id, "TEACHER", "reset@test.local");
    await recordOwnPasswordChange(staff.id);

    const result = await resetStaffPassword(owner.id, staff.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.temporaryPassword).not.toBe(first);
    expect(await canSignIn("reset@test.local", result.value.temporaryPassword)).toBe(true);
    expect(await canSignIn("reset@test.local", first)).toBe(false);
    expect((await db.staffUser.findUniqueOrThrow({ where: { id: staff.id } })).mustChangePassword).toBe(true);

    const entry = (await auditFor(staff.id)).at(-1);
    expect(entry).toMatchObject({ action: "staff.password_reset", staffUserId: owner.id });
    expect(JSON.stringify(entry)).not.toContain(result.value.temporaryPassword);
  });

  it("refuses anyone who isn't a Super Admin", async () => {
    const owner = await makeSuperAdmin();
    const { staff: admin } = await make(owner.id, "ADMIN", "admin@test.local");
    expect((await resetStaffPassword(admin.id, owner.id)).ok).toBe(false);
  });
});

describe("wrong-password limit", () => {
  it("locks an email after 5 wrong tries and a successful sign-in clears it", async () => {
    for (let i = 0; i < 4; i++) await recordFailure("someone@test.local");
    expect(await lockedFor("someone@test.local")).toBeNull();
    await recordFailure("someone@test.local");
    expect(await lockedFor("someone@test.local")).toBe(15);
    expect(await lockedFor("other@test.local")).toBeNull();

    await clearFailures("someone@test.local");
    expect(await lockedFor("someone@test.local")).toBeNull();
  });

  it("a Super Admin password reset unlocks the account", async () => {
    const owner = await makeSuperAdmin();
    const { staff } = await make(owner.id, "TEACHER", "locked@test.local");
    for (let i = 0; i < 5; i++) await recordFailure("locked@test.local");
    expect(await lockedFor("locked@test.local")).toBe(15);

    await resetStaffPassword(owner.id, staff.id);
    expect(await lockedFor("locked@test.local")).toBeNull();
  });
});

describe("own password change", () => {
  it("clears the temporary-password flag and is recorded", async () => {
    const owner = await makeSuperAdmin();
    await recordOwnPasswordChange(owner.id);
    expect((await db.staffUser.findUniqueOrThrow({ where: { id: owner.id } })).mustChangePassword).toBe(false);
    expect((await auditFor(owner.id)).at(-1)).toMatchObject({
      action: "staff.password_change",
      staffUserId: owner.id,
      before: expect.objectContaining({ mustChangePassword: true }),
      after: expect.objectContaining({ mustChangePassword: false }),
    });
  });
});

describe("sign-in accounts stay in step with staff records", () => {
  it("every staff record points at a real sign-in account", async () => {
    const owner = await makeSuperAdmin();
    await make(owner.id, "TEACHER", "t@test.local");
    const admin = createAdminClient();
    for (const staff of await db.staffUser.findMany()) {
      const { data } = await admin.auth.admin.getUserById(staff.authUserId!);
      expect(data.user?.email).toBe(staff.email);
    }
  });
});
