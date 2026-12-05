"use server";

import { redirect } from "next/navigation";
import { DEACTIVATED, INCORRECT, TOO_MANY, UNAVAILABLE } from "@/lib/auth-messages";
import { db } from "@/lib/db";
import { passwordProblem } from "@/lib/password";
import { safeNextPath } from "@/lib/paths";
import { clearFailures, lockedFor, lockedMessage, recordFailure } from "@/lib/sign-in-limit";
import { normalizeEmail, recordOwnPasswordChange } from "@/lib/staff-accounts";
import { requireStaff, sessionClient } from "@/lib/staff-session";
import { createStatelessClient, isAuthConfigured } from "@/lib/supabase";

export type FormState = { error?: string; message?: string; email?: string } | undefined;

type AuthError = { status?: number; code?: string };

function isRateLimited(error: AuthError) {
  return error.status === 429 || error.code === "over_request_rate_limit";
}

export async function signIn(_state: FormState, formData: FormData): Promise<FormState> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  const next = safeNextPath(String(formData.get("next") ?? ""));
  if (!email || !password) return { error: "Enter your email and password.", email };
  if (!isAuthConfigured()) return { error: UNAVAILABLE, email };

  const waitMinutes = await lockedFor(email);
  if (waitMinutes) return { error: lockedMessage(waitMinutes), email };

  const supabase = await sessionClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (isRateLimited(error)) return { error: TOO_MANY, email };
    if (error.code === "invalid_credentials" || error.status === 400) {
      await recordFailure(email);
      return { error: INCORRECT, email };
    }
    console.error("Staff sign-in failed", error.code, error.status);
    return { error: UNAVAILABLE, email };
  }
  await clearFailures(email);

  const staff = await db.staffUser.findUnique({ where: { authUserId: data.user.id } });
  if (!staff || !staff.active) {
    await supabase.auth.signOut({ scope: "local" });
    return { error: staff ? DEACTIVATED : INCORRECT, email };
  }

  redirect(staff.mustChangePassword ? "/set-password" : (next ?? "/home"));
}

function newPasswordProblem(password: string, confirm: string): string | null {
  return passwordProblem(password) ?? (password !== confirm ? "The two new passwords don't match." : null);
}

export async function setFirstPassword(_state: FormState, formData: FormData): Promise<FormState> {
  const staff = await requireStaff({ allowTemporaryPassword: true });
  if (!staff.mustChangePassword) redirect("/home");

  const password = String(formData.get("password") ?? "");
  const problem = newPasswordProblem(password, String(formData.get("confirm") ?? ""));
  if (problem) return { error: problem };

  const { error } = await (await sessionClient()).auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") return { error: "Choose a password different from the temporary one." };
    if (error.code === "weak_password") return { error: error.message };
    throw error;
  }
  await recordOwnPasswordChange(staff.id);
  redirect("/home");
}

export async function changePassword(_state: FormState, formData: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const current = String(formData.get("current") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!current) return { error: "Enter your current password." };
  const problem = newPasswordProblem(password, String(formData.get("confirm") ?? ""));
  if (problem) return { error: problem };
  if (password === current) return { error: "Choose a new password different from your current one." };

  const waitMinutes = await lockedFor(staff.email);
  if (waitMinutes) return { error: lockedMessage(waitMinutes) };

  const check = createStatelessClient();
  const { error: wrongCurrent } = await check.auth.signInWithPassword({ email: staff.email, password: current });
  if (wrongCurrent) {
    if (isRateLimited(wrongCurrent)) return { error: TOO_MANY };
    await recordFailure(staff.email);
    return { error: "Your current password is incorrect." };
  }
  await check.auth.signOut({ scope: "local" });
  await clearFailures(staff.email);

  const { error } = await (await sessionClient()).auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") return { error: "Choose a new password different from your current one." };
    if (error.code === "weak_password") return { error: error.message };
    throw error;
  }
  await recordOwnPasswordChange(staff.id);
  return { message: "Your password has been changed." };
}

export async function signOut(): Promise<void> {
  await (await sessionClient()).auth.signOut({ scope: "local" });
  redirect("/?reason=signed-out");
}
