import type { StaffRole } from "@prisma/client";

type Person = { id: string; role: StaffRole; active: boolean };

export type StaffEdit = { role?: StaffRole; active?: boolean };

/**
 * Checks a Super Admin's change to a staff account (role or active switch).
 * Returns the reason it's not allowed, or null.
 */
export function staffEditProblem(
  actor: Person,
  target: Person,
  edit: StaffEdit,
  activeSuperAdminCount: number,
): string | null {
  if (actor.role !== "SUPER_ADMIN" || !actor.active) {
    return "Only a Super Admin can change staff accounts.";
  }

  const roleChanges = edit.role !== undefined && edit.role !== target.role;
  const deactivates = edit.active === false && target.active;

  if (actor.id === target.id && (roleChanges || deactivates)) {
    return "You can't change your own role or deactivate yourself. Ask another Super Admin.";
  }

  const losesSuperAdmin =
    target.role === "SUPER_ADMIN" && target.active && (deactivates || (roleChanges && edit.role !== "SUPER_ADMIN"));
  if (losesSuperAdmin && activeSuperAdminCount <= 1) {
    return "This is the last active Super Admin. Make someone else a Super Admin first.";
  }

  return null;
}
