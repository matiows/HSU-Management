"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { NO_ACCESS } from "@/lib/auth-messages";
import { canCancelRegistration } from "@/lib/permissions";
import { cancelRegistration, type CancelInput } from "@/lib/registration-cancel";
import { requireStaff } from "@/lib/staff-session";

/**
 * Cancels, then opens the student page with the message to send (`?cancelled=`), or "Not paid" when
 * the student was deleted too. Returns only when it was refused.
 */
export async function cancelRegistrationAction(
  registrationId: string,
  { reason, deleteStudent, seen }: CancelInput,
): Promise<{ error: string }> {
  const staff = await requireStaff();
  if (!canCancelRegistration(staff.role)) return { error: NO_ACCESS };
  const result = await cancelRegistration(staff.id, String(registrationId), {
    reason: String(reason),
    deleteStudent: deleteStudent === true,
    seen: {
      termCourseId: String(seen.termCourseId),
      enrolled: seen.enrolled === true,
      declinedReceipts: Number(seen.declinedReceipts),
      moneyReceipts: Number(seen.moneyReceipts),
      hasApplication: seen.hasApplication === true,
      covered: seen.covered === true,
    },
  });
  // Also when refused: something changed since the page was opened.
  revalidatePath("/payments", "layout");
  revalidatePath("/enrollment", "layout");
  revalidatePath("/students", "layout");
  revalidatePath("/scholarships", "layout");
  if (!result.ok) return { error: result.error };
  const { studentId, studentDeleted } = result.value;
  redirect(studentDeleted ? `/payments/not-paid?done=deleted-${registrationId}` : `/students/${studentId}?cancelled=${registrationId}`);
}
