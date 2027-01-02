import type { Prisma, StaffRole, StaffUser } from "@prisma/client";
import { auditedChange } from "@/lib/audit";
import { db } from "@/lib/db";
import { generateTemporaryPassword } from "@/lib/password";
import { ROLES } from "@/lib/permissions";
import { fail, ok, type Result } from "@/lib/result";
import { clearFailures } from "@/lib/sign-in-limit";
import { staffEditProblem } from "@/lib/staff-rules";
import { createAdminClient } from "@/lib/supabase";

const DUPLICATE_EMAIL = "A staff account with this email already exists.";

export type StaffInput = { name: string; email: string; role: string };
type CleanInput = { name: string; email: string; role: StaffRole };

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function cleanInput(input: StaffInput): Result<CleanInput> {
  const name = input.name.trim().replace(/\s+/g, " ");
  const email = normalizeEmail(input.email);
  if (!name) return fail("Enter a name.");
  if (name.length > 100) return fail("Keep the name under 100 characters.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter a valid email address.");
  if (!ROLES.includes(input.role as StaffRole)) return fail("Choose a role.");
  return ok({ name, email, role: input.role as StaffRole });
}

/** What the audit history keeps about an account. Never passwords. */
function snapshot(staff: StaffUser) {
  return {
    name: staff.name,
    email: staff.email,
    role: staff.role,
    active: staff.active,
    mustChangePassword: staff.mustChangePassword,
  };
}

async function activeSuperAdmin(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || actor.role !== "SUPER_ADMIN") {
    return fail("Only a Super Admin can change staff accounts.");
  }
  return ok(actor);
}

/** Who reads "Temporary password" on the page Staff accounts: a deactivated account reads "Deactivated" there. */
export async function countTemporaryPasswords(tx: Prisma.TransactionClient): Promise<number> {
  return tx.staffUser.count({ where: { active: true, mustChangePassword: true } });
}

function activeSuperAdminCount() {
  return db.staffUser.count({ where: { role: "SUPER_ADMIN", active: true } });
}

function isEmailTaken(error: { code?: string; message: string }) {
  return error.code === "email_exists" || /already (been )?registered/i.test(error.message);
}

export async function createStaffAccount(
  actorId: string,
  input: StaffInput,
): Promise<Result<{ staffId: string; temporaryPassword: string }>> {
  const actor = await activeSuperAdmin(actorId);
  if (!actor.ok) return actor;
  const clean = cleanInput(input);
  if (!clean.ok) return clean;
  const { name, email, role } = clean.value;

  if (await db.staffUser.findUnique({ where: { email } })) return fail(DUPLICATE_EMAIL);

  const temporaryPassword = generateTemporaryPassword();
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: temporaryPassword,
    email_confirm: true,
  });
  if (error) {
    if (isEmailTaken(error)) return fail(DUPLICATE_EMAIL);
    throw error;
  }

  try {
    const staff = await auditedChange(
      { staffUserId: actor.value.id, action: "staff.create", entityType: "StaffUser" },
      async (tx) => {
        const created = await tx.staffUser.create({
          data: { name, email, role, authUserId: data.user.id, mustChangePassword: true },
        });
        return { before: null, after: snapshot(created), result: created, entityId: created.id };
      },
    );
    return ok({ staffId: staff.id, temporaryPassword });
  } catch (dbError) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw dbError;
  }
}

export async function updateStaffAccount(
  actorId: string,
  targetId: string,
  input: StaffInput,
): Promise<Result> {
  const actor = await activeSuperAdmin(actorId);
  if (!actor.ok) return actor;
  const target = await db.staffUser.findUnique({ where: { id: targetId } });
  if (!target) return fail("That staff account doesn't exist.");
  const clean = cleanInput(input);
  if (!clean.ok) return clean;
  const { name, email, role } = clean.value;

  const problem = staffEditProblem(actor.value, target, { role }, await activeSuperAdminCount());
  if (problem) return fail(problem);

  if (name === target.name && email === target.email && role === target.role) return ok(undefined);

  const emailChanges = email !== target.email;
  if (emailChanges && (await db.staffUser.findUnique({ where: { email } }))) return fail(DUPLICATE_EMAIL);

  const admin = createAdminClient();
  if (emailChanges && target.authUserId) {
    const { error } = await admin.auth.admin.updateUserById(target.authUserId, {
      email,
      email_confirm: true,
    });
    if (error) {
      if (isEmailTaken(error)) return fail(DUPLICATE_EMAIL);
      throw error;
    }
  }

  try {
    await auditedChange(
      { staffUserId: actor.value.id, action: "staff.update", entityType: "StaffUser", entityId: target.id },
      async (tx) => {
        const updated = await tx.staffUser.update({ where: { id: target.id }, data: { name, email, role } });
        return { before: snapshot(target), after: snapshot(updated), result: undefined };
      },
    );
  } catch (dbError) {
    if (emailChanges && target.authUserId) {
      await admin.auth.admin.updateUserById(target.authUserId, { email: target.email, email_confirm: true });
    }
    throw dbError;
  }
  return ok(undefined);
}

export async function setStaffActive(actorId: string, targetId: string, active: boolean): Promise<Result> {
  const actor = await activeSuperAdmin(actorId);
  if (!actor.ok) return actor;
  const target = await db.staffUser.findUnique({ where: { id: targetId } });
  if (!target) return fail("That staff account doesn't exist.");

  const problem = staffEditProblem(actor.value, target, { active }, await activeSuperAdminCount());
  if (problem) return fail(problem);
  if (target.active === active) return ok(undefined);

  await auditedChange(
    {
      staffUserId: actor.value.id,
      action: active ? "staff.reactivate" : "staff.deactivate",
      entityType: "StaffUser",
      entityId: target.id,
    },
    async (tx) => {
      const updated = await tx.staffUser.update({ where: { id: target.id }, data: { active } });
      return { before: snapshot(target), after: snapshot(updated), result: undefined };
    },
  );
  return ok(undefined);
}

export async function resetStaffPassword(
  actorId: string,
  targetId: string,
): Promise<Result<{ temporaryPassword: string }>> {
  const actor = await activeSuperAdmin(actorId);
  if (!actor.ok) return actor;
  const target = await db.staffUser.findUnique({ where: { id: targetId } });
  if (!target) return fail("That staff account doesn't exist.");
  if (!target.authUserId) return fail("This account has no sign-in yet.");
  const authUserId = target.authUserId;

  const temporaryPassword = generateTemporaryPassword();
  await auditedChange(
    { staffUserId: actor.value.id, action: "staff.password_reset", entityType: "StaffUser", entityId: target.id },
    async (tx) => {
      const updated = await tx.staffUser.update({
        where: { id: target.id },
        data: { mustChangePassword: true },
      });
      await clearFailures(target.email, tx);
      // Last step, so a failed password update rolls the flag back too.
      const { error } = await createAdminClient().auth.admin.updateUserById(authUserId, {
        password: temporaryPassword,
      });
      if (error) throw error;
      return { before: snapshot(target), after: snapshot(updated), result: undefined };
    },
  );
  return ok({ temporaryPassword });
}

/** Called after a staff member has set their own new password. */
export async function recordOwnPasswordChange(staffId: string): Promise<void> {
  await auditedChange(
    { staffUserId: staffId, action: "staff.password_change", entityType: "StaffUser", entityId: staffId },
    async (tx) => {
      const before = await tx.staffUser.findUniqueOrThrow({ where: { id: staffId } });
      const after = await tx.staffUser.update({ where: { id: staffId }, data: { mustChangePassword: false } });
      return { before: snapshot(before), after: snapshot(after), result: undefined };
    },
  );
}

/** One-time setup of the first Super Admin (run from the command line). */
export async function createFirstSuperAdmin(input: {
  name: string;
  email: string;
}): Promise<Result<{ staffId: string; temporaryPassword: string }>> {
  const clean = cleanInput({ ...input, role: "SUPER_ADMIN" });
  if (!clean.ok) return clean;
  const { name, email } = clean.value;

  if (await db.staffUser.findFirst({ where: { role: "SUPER_ADMIN" } })) {
    return fail("A Super Admin already exists. Create further accounts on the Staff accounts page.");
  }
  if (await db.staffUser.findUnique({ where: { email } })) return fail(DUPLICATE_EMAIL);

  const temporaryPassword = generateTemporaryPassword();
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: temporaryPassword,
    email_confirm: true,
  });
  if (error) {
    if (isEmailTaken(error)) return fail(DUPLICATE_EMAIL);
    throw error;
  }

  try {
    // No staff member exists yet to act, so the new Super Admin is recorded as the actor.
    const staff = await db.$transaction(async (tx) => {
      const created = await tx.staffUser.create({
        data: { name, email, role: "SUPER_ADMIN", authUserId: data.user.id, mustChangePassword: true },
      });
      await tx.auditEntry.create({
        data: {
          staffUserId: created.id,
          action: "staff.create_first_super_admin",
          entityType: "StaffUser",
          entityId: created.id,
          after: snapshot(created),
        },
      });
      return created;
    });
    return ok({ staffId: staff.id, temporaryPassword });
  } catch (dbError) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw dbError;
  }
}
