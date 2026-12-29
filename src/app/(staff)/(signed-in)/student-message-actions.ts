"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/staff-session";
import type { MessageAbout } from "@/lib/student-message-rules";
import { recordStudentMessage } from "@/lib/student-messages";

/**
 * This person copied a ready message or opened it in their email app (`StudentMessageBox`). Who may
 * send which message is checked in `recordStudentMessage`.
 */
export async function recordStudentMessageAction({ registrationId, receiptId, kind }: MessageAbout): Promise<{ error?: string }> {
  const staff = await requireStaff();
  const result = await recordStudentMessage(staff.id, {
    registrationId: String(registrationId),
    receiptId: receiptId === null ? null : String(receiptId),
    kind: String(kind),
  });
  if (!result.ok) return { error: result.error };
  revalidatePath("/payments", "layout");
  revalidatePath("/enrollment", "layout");
  revalidatePath("/scholarships", "layout");
  revalidatePath(`/students/${result.value.studentId}`);
  return {};
}
