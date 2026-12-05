"use server";

import { revalidatePath } from "next/cache";
import { NO_ACCESS } from "@/lib/auth-messages";
import { canAccess } from "@/lib/permissions";
import {
  createStaffAccount,
  resetStaffPassword,
  setStaffActive,
  updateStaffAccount,
  type StaffInput,
} from "@/lib/staff-accounts";
import { requireStaff } from "@/lib/staff-session";

export type AccountFormState =
  | {
      error?: string;
      message?: string;
      values?: StaffInput;
      created?: { name: string; temporaryPassword: string };
      temporaryPassword?: string;
    }
  | undefined;

async function requireSuperAdmin() {
  const staff = await requireStaff();
  return canAccess(staff.role, "staffAccounts") ? staff : null;
}

function readInput(formData: FormData): StaffInput {
  return {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    role: String(formData.get("role") ?? ""),
  };
}

export async function createStaff(_state: AccountFormState, formData: FormData): Promise<AccountFormState> {
  const actor = await requireSuperAdmin();
  if (!actor) return { error: NO_ACCESS };
  const values = readInput(formData);
  const result = await createStaffAccount(actor.id, values);
  if (!result.ok) return { error: result.error, values };
  revalidatePath("/staff-accounts");
  return { created: { name: values.name.trim(), temporaryPassword: result.value.temporaryPassword } };
}

export async function updateStaff(
  staffId: string,
  _state: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const actor = await requireSuperAdmin();
  if (!actor) return { error: NO_ACCESS };
  const values = readInput(formData);
  const result = await updateStaffAccount(actor.id, staffId, values);
  if (!result.ok) return { error: result.error, values };
  revalidatePath("/staff-accounts");
  revalidatePath(`/staff-accounts/${staffId}`);
  return { message: "Changes saved." };
}

export async function changeActive(staffId: string, active: boolean): Promise<AccountFormState> {
  const actor = await requireSuperAdmin();
  if (!actor) return { error: NO_ACCESS };
  const result = await setStaffActive(actor.id, staffId, active);
  if (!result.ok) return { error: result.error };
  revalidatePath("/staff-accounts");
  revalidatePath(`/staff-accounts/${staffId}`);
  return { message: active ? "Account reactivated." : "Account deactivated." };
}

export async function resetPassword(staffId: string): Promise<AccountFormState> {
  const actor = await requireSuperAdmin();
  if (!actor) return { error: NO_ACCESS };
  const result = await resetStaffPassword(actor.id, staffId);
  if (!result.ok) return { error: result.error };
  revalidatePath("/staff-accounts");
  revalidatePath(`/staff-accounts/${staffId}`);
  return { temporaryPassword: result.value.temporaryPassword };
}
